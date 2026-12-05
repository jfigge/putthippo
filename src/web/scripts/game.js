/*
 * Copyright 2026 Jason Figge
 *
 * This file is part of Putt Hippo.
 *
 * Putt Hippo is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free
 * Software Foundation, either version 3 of the License, or (at your option)
 * any later version.
 *
 * Putt Hippo is distributed in the hope that it will be useful, but WITHOUT
 * ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or
 * FITNESS FOR A PARTICULAR PURPOSE. See the GNU General Public License for
 * more details.
 *
 * You should have received a copy of the GNU General Public License along
 * with Putt Hippo. If not, see <https://www.gnu.org/licenses/>.
 */

// game.js — flow, input, the frame loop and boot.
//
// A round is a list of holes (course.js) played one after another. On each
// hole the ball waits for a putt ("aim"), rolls in fixed steps of DT
// ("roll", physics.js), and either drops, goes in the water, or stops for the
// next putt. Every putt is recorded as {a, p, k, x, z, f} — angle, power, the
// hole tick it was struck at, where it stopped and how — which is all a
// challenge (share.js) or a room (net/lobby.js) needs to replay it.
//
// Only this module and main.js touch the renderer. The hole clock `k`
// advances only while the game runs, so a paused solo game freezes the
// spinners and gates where they were.

import * as THREE from "three";
import {
  BALL_R,
  CUP_R,
  CUP_DEPTH,
  DT,
  STEP_H,
  MAX_STROKES,
  HOLES_DAILY,
  GHOST_COLOR,
  PLAYER_COLORS,
} from "./constants.js";
import {
  makeRound,
  heightAt,
  tileAt,
  blimpAt,
  loopTrack,
  loopRide,
  GEN,
} from "./course.js";
import {
  strike,
  step,
  quantise,
  powerFor,
  ballAt,
  bodyOf,
  penalty,
} from "./physics.js";
import { makeScene } from "./scene.js";
import { holeBox, overheadView } from "./overview.js";
import {
  dayNumber,
  daySeed,
  dayFromQuery,
  weekOf,
  weekSeed,
  dayGen,
  weekGen,
} from "./daily.js";
import { freshSeed } from "./rng.js";
import {
  card,
  challengeFrom,
  encodeRound,
  shareIdFrom,
  shareLink,
  SHARE_DAYS,
  holeStrokes,
  toPar,
  square,
  seedCode,
  parseSeedCode,
  findSeedCode,
  roomFromQuery,
  SITE,
} from "./share.js";
import {
  makeStore,
  recordDaily,
  recordWeekly,
  saveTour,
  tourProgress,
  clearTour,
  streak,
  readBoard,
  flushPending,
  parseInitials,
  boardBase,
} from "./scores.js";
import { initAudio, sfx, setMuted, isMuted } from "./audio.js";
import { bindAbout } from "./about.js";
import { makeLobby } from "./net/lobby.js";
import { readShare, saveShare } from "./net/shares.js";
import { makeLockstep, INPUT_DELAY } from "./net/lockstep.js";
import { QUICK_CHAT } from "./flags.js";
import {
  QUICK_CHAT_MESSAGES,
  chatText,
  CHAT_SHOW_MS,
  CHAT_GAP_MS,
} from "./chat.js";

// The pull is measured on the felt, in course units, not on the screen: so
// once the view widens the same finger movement covers more of the course,
// and gives more power. This far back is a full putt; further, the pull
// (and the view) can go on, but the power stays at its most.
const PULL_LEN = 3.6;
// Less meter than this on letting go is a tap on the ball, not a putt. The
// meter is a share of a full putt's roll (powerFor), so 2% rolls about
// five balls' widths.
const MIN_METER = 0.02;
// Pulling back to the screen's edge, on a phone: a finger held within
// EDGE_PX of it widens the view, ZOOM_RATE a second (by e^rate), up to
// ZOOM_MAX, so the pull can keep growing. Off the edge the view holds.
const EDGE_PX = 28;
const ZOOM_RATE = 0.7;
const ZOOM_MAX = 4;
// The chase camera, close enough that a real-sized ball still reads.
const CAM_DIST = 4.4;
const CAM_H = 2.5;
const LOOK_AHEAD = 1.6;
// A closer look while aiming, as Duel Hippo's sights: Shift held (or, on a
// touch screen, the AIM button, tapped on and off as Duel Hippo's is). The
// view goes from the chase camera to a sight: low behind the ball, looking
// down the line it is aimed along, narrowed to AIM_FOV degrees, and framed
// so the ball sits at the bottom and the target fits above it, SIGHT_SPREAD
// degrees between the two. The target is the cup when the aim is within
// SIGHT_CONE of it (and the cup is inside the sight's width), else the next
// waypoint, SIGHT_NEAR to SIGHT_FAR ahead. It sits SIGHT_BACK behind the
// ball, or nearer (to SIGHT_CLOSE) where a higher platform is in between.
// It eases in and out at FOV_EASE a second.
//
// A pull is read on the chase camera's felt as ever, never the sight's, so
// what the sight shows cannot move the aim; down the sights the pointer
// moves it AIM_FINE as far (and the arrow keys slow too, keyInput). Only the
// picture and the pointer's gearing change: nothing here reaches the putt
// but the angle and power it is struck with.
const AIM_FOV = 22;
const FOV_EASE = 12;
const AIM_FINE = 0.4;
const SIGHT_BACK = 2.6;
const SIGHT_CLOSE = 0.8;
const SIGHT_NEAR = 4;
const SIGHT_FAR = 30;
const SIGHT_CONE = (20 * Math.PI) / 180;
const SIGHT_SPREAD = (16 * Math.PI) / 180;
const HOLE_PAUSE_MS = 1900; // between the drop and the next hole, alone
const BETWEEN_MS = 3600; // the hole's standings, in a room
const BETWEEN_TICKS = Math.round(BETWEEN_MS / 1000 / DT);
// A room's putt is for a tick a moment ahead (INPUT_DELAY): one for further
// ahead than this is no putt. And how many of the next hole's messages are
// kept while this machine has yet to start it.
const SHOT_AHEAD = 720;
const EARLY_MOST = 256;

const env = import.meta.env || {};

export function boot({ createRenderer, w = window }) {
  const doc = w.document;
  const $ = (id) => doc.getElementById(id);
  const store = makeStore();
  setMuted(!!store.s.opt.mute);

  const touch = w.matchMedia?.("(pointer: coarse)").matches;
  doc.body.classList.toggle("touch", !!touch);

  const renderer = createRenderer();
  renderer.setPixelRatio(Math.min(w.devicePixelRatio || 1, 2));
  $("view").appendChild(renderer.domElement);
  const view = makeScene(renderer);
  const FOV = view.camera.fov;

  // Today and this week, read again whenever the game is come back to
  // (newDay): the desktop app is left open overnight, and a phone's comes
  // back in the morning as it was.
  const askedDay = dayFromQuery(w.location, env.DEV);
  let today = askedDay ?? dayNumber();
  let thisWeek = weekOf(today);
  const WEEKLY_HOLES = 18;

  // The challenge the page was opened with: whole in an older link, or an id
  // to fetch. `chState` is null (no challenge), "fetching", "ready", "gone" or
  // "error"; `challenge` is set only when it is "ready".
  let challenge = challengeFrom(w.location);
  const shareId = challenge ? null : shareIdFrom(w.location);
  let chState = challenge ? "ready" : null;

  // ── State ──────────────────────────────────────────────────────────────────
  const G = {
    mode: null, // "daily" | "weekly" | "free" | "challenge" | "room"
    round: null, // {day, seed, week, holes: [hole…]}
    results: [], // per hole: {par, strokes, shots}
    hi: 0,
    hole: null,
    ball: null,
    mesh: null,
    strokes: 0,
    shots: [],
    k: 0,
    acc: 0,
    putt: null,
    cur: null,
    phase: "idle", // "aim" | "roll" | "done" | "between" | "over" | "idle"
    paused: false,
    aimA: 0,
    power: 0, // 0…1, what the putt will be struck with
    pull: 0, // how far back the pull is, in course units: past PULL_LEN too
    ghost: null,
    others: new Map(), // seat → {name, color, mesh, ball, putt, strokes, done, results}
    // A room's hole, in lockstep (net/lockstep.js): the world every machine
    // steps, the room tick the hole started at, and the authority's
    // bookkeeping.
    ls: null,
    out: 0, // my ball, in a room: 1 holed, 2 picked up
    room: null, // {startAt, fixedAt, quietAt, nextH, nextAt, wait}
    yaw: -Math.PI / 2,
    yawTo: -Math.PI / 2,
    camH: CAM_H,
    camDist: CAM_DIST,
    zoom: 1, // the view widened by a pull at the screen's edge
    aimLock: false, // the AIM button (a touch screen's Shift), on until tapped off
    aimT: 0, // 0 the chase camera … 1 down the sights
    sightA: 0, // the sight's heading, easing after the aim
    sightB: SIGHT_BACK, // how far behind the ball the sight is, easing too
    overhead: false,
    timers: [],
  };

  // Quick chat said in a room, still showing: seat → {el, text, until}.
  const said = new Map();

  const later = (fn, ms) => G.timers.push(w.setTimeout(fn, ms));
  const clearTimers = () => {
    G.timers.forEach((t) => w.clearTimeout(t));
    G.timers = [];
  };

  // ── Screens ────────────────────────────────────────────────────────────────
  const OVERLAYS = [
    "title",
    "free",
    "settings",
    "controls",
    "between",
    "over",
    "scores",
    "pause",
    "online",
  ];
  const showOnly = (id) =>
    OVERLAYS.forEach((o) => $(o).classList.toggle("hidden", o !== id));
  const hud = (on) => $("hud").classList.toggle("off", !on);

  function msg(text, sub = "", ms = 1600, gold = false) {
    const el = $("msg");
    el.textContent = text;
    if (sub) {
      const s = doc.createElement("small");
      s.textContent = sub;
      el.append(s);
    }
    el.classList.toggle("gold", gold);
    el.classList.add("on");
    w.clearTimeout(msg.t);
    msg.t = w.setTimeout(() => el.classList.remove("on"), ms);
  }

  function title() {
    clearTimers();
    endRound();
    G.mode = null;
    G.paused = false;
    newDay();
    showOnly("title");
    hud(false);
    const done = store.s.days[today];
    $("dNum").textContent = `#${today}`;
    $("dSub").textContent = done
      ? `You went round in ${done.st} (${toPar(done.st, done.par)}). Play it again for fun.`
      : "Nine new holes, the same for everyone.";
    $("streak").textContent = streak(store, today);
    const wk = store.s.weeks[thisWeek];
    // A tour left part way through this week; an older one is dropped here.
    const left = tourProgress(store, thisWeek);
    $("wNum").textContent = `#${thisWeek}`;
    if (left) {
      const n = left.holes.length,
        st = sum(left.holes.map((h) => h.strokes)),
        par = sum(left.holes.map((h) => h.par)),
        on = left.cur?.strokes;
      $("wSub").textContent =
        `Pick up at hole ${n + 1} of ${WEEKLY_HOLES}` +
        (on ? `, ${on} ${on === 1 ? "stroke" : "strokes"} in` : "") +
        (n ? `: ${st} (${toPar(st, par)}) so far.` : ".");
    } else
      $("wSub").textContent = wk
        ? `Your best this week: ${wk.st} (${toPar(wk.st, wk.par)}). Go again?`
        : "Eighteen harder holes, new each Monday. Your best round counts.";
    drawChallenge();
    showIdleHole();
  }

  // The title's challenge card. Safe at any time: it touches nothing else.
  function drawChallenge() {
    const b = $("bChallenge");
    b.classList.toggle("hidden", !chState);
    b.classList.toggle("off", chState === "fetching" || chState === "gone");
    b.setAttribute("aria-disabled", b.classList.contains("off"));
    if (chState === "ready") {
      const st = challenge.holes.reduce((n, h) => n + holeStrokes(h), 0);
      $("chTitle").textContent = `Beat ${challenge.name}: ${st}`;
      $("chSub").textContent = challenge.day
        ? `on course #${challenge.day}, against their ball.`
        : challenge.week
          ? `on weekly tour #${challenge.week}, against their ball.`
          : `on course ${seedCode(challenge.seed)}, against their ball.`;
    } else if (chState === "fetching") {
      $("chTitle").textContent = "Challenge";
      $("chSub").textContent = "Fetching your friend's round…";
    } else if (chState === "gone") {
      $("chTitle").textContent = "That challenge has expired";
      $("chSub").textContent =
        `Challenges last ${SHARE_DAYS} days. Ask for a new link.`;
    } else if (chState === "error") {
      $("chTitle").textContent = "Challenge";
      $("chSub").textContent = "It can't be reached right now. Try again?";
    }
  }

  async function fetchChallenge() {
    chState = "fetching";
    drawChallenge();
    const r = await readShare(shareId);
    chState = r.state;
    if (r.round) challenge = r.round;
    drawChallenge();
  }

  // Behind the title, a hole of today's course to look at.
  function showIdleHole() {
    const h = makeRound(daySeed(today), 1, 0, dayGen(today))[0];
    G.hole = h;
    view.build(h);
    G.phase = "idle";
    G.overhead = false;
    G.idleT = 0;
  }

  // ── Starting rounds ────────────────────────────────────────────────────────
  function startRound(
    mode,
    {
      day = null,
      seed = null,
      week = null,
      holes = HOLES_DAILY,
      t = 0,
      tour = null, // a weekly tour left part way ({holes, cur}; scores.js)
      gen = GEN, // a free seed's generator: a shared round's may be older
    } = {},
  ) {
    initAudio();
    clearTimers();
    endRound();
    // A round paused as it ended (the last ball dropping) starts the next
    // one running.
    G.paused = false;
    G.mode = mode;
    const s = day ? daySeed(day) : week ? weekSeed(week) : seed >>> 0;
    const g = day ? dayGen(day) : week ? weekGen(week) : gen;
    G.round = {
      day,
      week,
      seed: day || week ? null : s,
      gen: g,
      holes: makeRound(s, holes, week ? 1 : 0, g),
    };
    const done = tour?.holes || [];
    G.results = done.length < holes ? done.map((r) => ({ ...r })) : [];
    showOnly(null);
    hud(true);
    $("hOf").textContent = `/ ${holes}`;
    G.room = null;
    if (mode === "room") {
      for (const seat of lobby.order()) {
        if (seat === lobby.seat()) continue;
        const p = lobby.players.get(seat);
        if (p) addOther(seat, p);
      }
      G.room = { startAt: t };
    }
    $("bChat").classList.toggle("hidden", !(QUICK_CHAT && mode === "room"));
    startHole(G.results.length);
    if (tour?.cur && G.results.length === done.length) pickUpHole(tour.cur);
  }

  // Back to a hole left part way: its strokes, its clock and where the ball
  // was. A putt that was still rolling is struck again from where it was
  // struck, at the same tick, so it rolls the same way (physics.js) and
  // counts once.
  function pickUpHole(cur) {
    G.k = cur.k;
    G.strokes = cur.strokes;
    G.shots = cur.shots.map((sh) => ({ ...sh }));
    G.ball = ballAt(cur.x, cur.z);
    G.mesh.userData.y = undefined;
    if (cur.putt) {
      G.cur = { a: cur.putt.a, p: cur.putt.p, k: cur.k };
      G.putt = strike(G.hole, G.ball, cur.putt, cur.k);
      G.phase = "roll";
      G.yaw = G.yawTo = cur.putt.a;
    } else beginAim(true);
    hudUpdate();
  }

  // This week's tour, played alone, keeps where it is as it goes, so it can
  // be left at any moment and picked up again (scores.js saveTour).
  const touring = () => G.mode === "weekly" && G.round?.week === thisWeek;
  function keepTour(cur = null) {
    if (touring()) saveTour(store, thisWeek, G.results, cur);
  }
  function keepHole(putt = null) {
    keepTour({
      strokes: G.strokes,
      shots: G.shots,
      k: G.k,
      x: G.ball.x,
      z: G.ball.z,
      ...(putt && { putt }),
    });
  }

  function addOther(seat, p) {
    G.others.set(seat, {
      name: p.name,
      color: p.color ?? PLAYER_COLORS[seat % PLAYER_COLORS.length],
      mesh: null,
      ball: null,
      putt: null,
      strokes: 0,
      done: false,
      out: 0,
      results: [],
    });
  }

  function endRound() {
    G.putt = null;
    G.ls = null;
    view.removeBall(G.mesh);
    G.mesh = null;
    if (G.ghost) view.removeBall(G.ghost.mesh);
    G.ghost = null;
    for (const o of G.others.values()) view.removeBall(o.mesh);
    G.others.clear();
    view.hideAim();
    view.hideMark();
    $("power").classList.add("hidden");
    $("bChat").classList.add("hidden");
    $("chatBar").classList.add("hidden");
    for (const b of said.values()) b.el.remove();
    said.clear();
    $("others").classList.add("hidden");
  }

  function startHole(i) {
    G.hi = i;
    const h = (G.hole = G.round.holes[i]);
    view.build(h);
    G.k = 0;
    G.acc = 0;
    G.strokes = 0;
    G.shots = [];
    G.putt = null;
    G.out = 0;
    G.ball = ballAt(h.tee.x, h.tee.z);
    view.removeBall(G.mesh);
    G.mesh = view.makeBall(0xffffff);
    G.overhead = store.s.opt.view === "overhead";
    G.zoom = 1;
    $("bView").classList.toggle("on", G.overhead);

    if (G.ghost) view.removeBall(G.ghost.mesh);
    G.ghost = null;
    if (G.mode === "challenge" && challenge?.holes[i]) {
      G.ghost = {
        shots: challenge.holes[i],
        idx: 0,
        ball: ballAt(h.tee.x, h.tee.z),
        putt: null,
        strokes: 0,
        holed: false,
        mesh: view.makeBall(GHOST_COLOR, {
          ghost: true,
          label: challenge.name,
        }),
      };
    }
    for (const o of G.others.values()) {
      view.removeBall(o.mesh);
      o.mesh = view.makeBall(o.color, { label: o.name });
      o.ball = ballAt(h.tee.x, h.tee.z);
      o.putt = null;
      o.strokes = 0;
      o.done = false;
      o.out = 0;
    }
    if (G.mode === "room") {
      // Every ball in the room on the course at once, each at its own spot
      // on the tee, stepped together.
      const seats = [lobby.seat(), ...G.others.keys()];
      const spots = teeSpots(h, seats);
      G.ls = makeLockstep(h, spots);
      G.ball = ballAt(...spotOf(spots, lobby.seat()));
      for (const [seat, o] of G.others) o.ball = ballAt(...spotOf(spots, seat));
      const early = G.room.early || [];
      Object.assign(G.room, {
        fixedAt: -1,
        quietAt: null,
        nextH: null,
        nextAt: null,
        wait: -1,
        early: [],
      });
      // What the room said of this hole before this machine started it.
      for (const [from, m] of early) if (m.h === i) onGame(from, m);
    }
    hudUpdate();
    msg(`Hole ${i + 1} · Par ${h.par}`, h.name, 1800);
    if (!store.s.opt.taught)
      later(
        () =>
          msg(
            touch
              ? "Pull back from the ball, let go"
              : "Drag back from the ball, let go",
            "the further you pull, the harder the putt",
            3800,
          ),
        1900,
      );
    beginAim(true);
  }

  // The next putt: point the camera, and the arrow, at the next tile.
  function beginAim(first = false) {
    G.phase = "aim";
    G.power = 0;
    const [tx, tz] = waypoint();
    const a = Math.atan2(tz - G.ball.z, tx - G.ball.x);
    G.aimA = a;
    G.yawTo = a;
    if (first) G.yaw = a;
  }

  function waypoint() {
    const h = G.hole;
    const t = tileAt(h, G.ball.x, G.ball.z);
    const i = t ? h.tiles.indexOf(t) : 0;
    const last = h.tiles.length - 1;
    if (i >= last - 1) return [h.cup.x, h.cup.z];
    const n = h.tiles[i + 1];
    return [n.cx, n.cz];
  }

  // ── The putt ───────────────────────────────────────────────────────────────
  function putt(angle, power) {
    if (G.phase !== "aim" || G.paused) return;
    // `power` is the meter; what is struck and sent is the speed it maps to.
    const shot = quantise(angle, powerFor(power));
    G.phase = "roll";
    // Swing round behind the putt as it goes. The arrow keys turn the view
    // with the aim, but a pull can't (the pull is read off the view's own
    // felt, so turning it would move the aim under a still finger): on a
    // touch screen, without this, the view never came round behind the ball.
    G.yawTo = shot.a;
    view.hideAim();
    $("power").classList.add("hidden");
    sfx.putt(shot.p);
    if (!store.s.opt.taught) {
      store.s.opt.taught = true;
      store.save();
    }
    if (G.mode === "room") {
      // Struck a moment from now, here and everywhere (lockstep.js).
      const t = G.ls.world.k + INPUT_DELAY;
      G.cur = { a: shot.a, p: shot.p, k: t };
      G.ls.shot(lobby.seat(), shot.a, shot.p, t);
      G.room.wait = t;
      lobby.send({ k: "shot", h: G.hi, a: shot.a, p: shot.p, t });
    } else {
      G.cur = { a: shot.a, p: shot.p, k: G.k };
      G.putt = strike(G.hole, G.ball, shot, G.k);
      G.strokes++;
      keepHole({ a: shot.a, p: shot.p });
    }
    hudUpdate();
  }

  function settled(p) {
    // Off a bridge, into a chasm or out of bounds counts as the water
    // does: a stroke, and back.
    const f = p.result === "cup" ? "c" : penalty(p.result) ? "w" : "r";
    G.shots.push({ ...G.cur, x: p.x, z: p.z, f });
    G.ball = ballAt(p.x, p.z);
    G.putt = null;
    let done = false;
    if (f === "w") {
      G.strokes++;
      const fall = {
        fell: "Off the bridge!",
        chasm: "Into the chasm!",
        out: "Out of bounds!",
      }[p.result];
      if (fall) {
        sfx.fell();
        msg(fall, "one stroke, and back where you putted from", 1500);
      } else {
        sfx.water();
        msg("Splash!", "one stroke, and back where you putted from", 1500);
      }
    }
    if (f === "c") {
      done = true;
      holedOut();
    } else if (G.strokes >= MAX_STROKES) {
      done = true;
      G.strokes = MAX_STROKES;
      msg(
        "Picked up",
        `${MAX_STROKES} strokes is the most a hole counts`,
        1800,
      );
      if (G.mode !== "room") later(finishHole, HOLE_PAUSE_MS);
      G.phase = "done";
    } else beginAim();
    // Finished, the hole is kept as finished: left now, during the drop,
    // it still counts as played. Not the last one, which stays as the putt
    // that finished it, so coming back plays it in and ends the round.
    if (done && touring() && G.hi + 1 < G.round.holes.length)
      saveTour(store, thisWeek, [
        ...G.results.slice(0, G.hi),
        { par: G.hole.par, strokes: G.strokes, shots: G.shots },
      ]);
    else if (!done) keepHole();
    hudUpdate();
    return done;
  }

  function holedOut() {
    G.phase = "done";
    const d = G.strokes - G.hole.par;
    const name =
      G.strokes === 1
        ? "Hole in one!"
        : d <= -3
          ? "Albatross!"
          : d === -2
            ? "Eagle!"
            : d === -1
              ? "Birdie!"
              : d === 0
                ? "Par"
                : d === 1
                  ? "Bogey"
                  : d === 2
                    ? "Double bogey"
                    : `+${d}`;
    sfx.cup();
    const cup = G.hole.cup;
    view.confetti(
      cup.x,
      heightAt(G.hole, cup.x, cup.z),
      cup.z,
      G.strokes === 1,
    );
    if (d < 0)
      sfx.cheer(G.strokes === 1 ? [523, 659, 784, 1047, 1319] : undefined);
    msg(
      name,
      `${G.strokes} ${G.strokes === 1 ? "stroke" : "strokes"}`,
      1800,
      d < 0,
    );
    // In a room the hole ends when the authority says so (roomFrame).
    if (G.mode !== "room") later(finishHole, HOLE_PAUSE_MS);
  }

  function finishHole() {
    G.results[G.hi] = { par: G.hole.par, strokes: G.strokes, shots: G.shots };
    keepTour();
    hudUpdate();
    nextHole();
  }

  function nextHole() {
    if (G.hi + 1 < G.round.holes.length) startHole(G.hi + 1);
    else roundOver();
  }

  // ── A room: everyone putts at once, in lockstep ───────────────────────────
  //
  // Every machine steps every ball (net/lockstep.js) on the room's clock;
  // what arrives here is each putt (to be struck at its tick), and from the
  // authority — the organiser — where the balls stopped and when the next
  // hole starts.
  function onGame(from, m) {
    if (m.k === "chat") return heardChat(from, m);
    if (G.mode !== "room" || !G.ls) return;
    const boss = from === lobby.organiser();
    // For the hole after this one, which this machine has yet to start (a
    // hidden window gets no frames, but still hears the room): kept until
    // it does (startHole).
    if ((m.k === "shot" || m.k === "fix") && m.h === G.hi + 1) {
      if (G.room.early.length < EARLY_MOST) G.room.early.push([from, m]);
      return;
    }
    if (m.k === "shot") {
      if (!G.others.has(from) || m.h !== G.hi) return;
      const a = Number(m.a),
        p = Number(m.p);
      if (![a, p].every(Number.isFinite) || !Number.isInteger(m.t)) return;
      // A putt is struck INPUT_DELAY after it is made: one for a tick far
      // off would keep the hole from ever going quiet. And it is struck as
      // the sender struck it: rounded, its power a putt's.
      if (m.t > lobby.tick() - G.room.startAt + SHOT_AHEAD) return;
      const shot = quantise(a, p);
      G.ls.shot(from, shot.a, shot.p, m.t);
    } else if (m.k === "fix" && boss) {
      if (m.h !== G.hi || !Number.isInteger(m.t) || !Array.isArray(m.b)) return;
      const list = m.b.filter(
        (r) =>
          Array.isArray(r) &&
          r.length === 5 &&
          r.every(Number.isFinite) &&
          [0, 1, 2].includes(r[4]),
      );
      G.ls.fix(m.t, list);
      G.room.fixedAt = Math.max(G.room.fixedAt, m.t);
    } else if (m.k === "next" && boss) {
      if (m.h !== G.hi + 1 || !Number.isInteger(m.t)) return;
      const scores = new Map(
        (Array.isArray(m.s) ? m.s : [])
          .filter((r) => Array.isArray(r) && r.every(Number.isInteger))
          .map(([seat, st]) => [seat, st]),
      );
      nextAt(m.h, m.t, scores);
    }
  }

  function onLeft(seat) {
    const o = G.others.get(seat);
    if (!o) return;
    view.removeBall(o.mesh);
    G.others.delete(seat);
    G.ls?.remove(seat);
    msg(`${o.name} left`, "", 1400);
    hudUpdate();
  }

  // Each seat's spot on the tee, side by side across the lane, so no two
  // balls start touching.
  function teeSpots(h, seats) {
    const t0 = h.tiles[0];
    const cr = [-t0.outDir[1], t0.outDir[0]];
    const sorted = [...seats].sort((a, b) => a - b);
    const gap = Math.min(0.4, 2.8 / Math.max(1, sorted.length - 1));
    return sorted.map((seat, i) => {
      const c = (i - (sorted.length - 1) / 2) * gap;
      return { seat, x: h.tee.x + cr[0] * c, z: h.tee.z + cr[1] * c };
    });
  }
  const spotOf = (spots, seat) => {
    const s = spots.find((p) => p.seat === seat);
    return [s.x, s.z];
  };

  // A room's frame: the world played on to the room's clock, the balls read
  // back out of it, and (on the authority) the fixes and the next hole.
  function roomFrame() {
    const R = G.room;
    const now = lobby.tick();
    if (G.phase === "between") {
      if (R.nextAt !== null && now >= R.nextAt) {
        showOnly(null);
        if (R.nextH < G.round.holes.length) {
          R.startAt = R.nextAt;
          startHole(R.nextH);
        } else roundOver();
      }
      return;
    }
    const events = G.ls.advanceTo(now - R.startAt);
    G.k = Math.max(0, G.ls.world.k);
    const me = bodyOf(G.ls.world, lobby.seat());
    for (const e of events) roomEvent(e, me);
    readWorld(me);
    if (lobby.isOrganiser()) authority();
  }

  function roomEvent(e, me) {
    const mine = e.seat === me.seat;
    if (e.hits) {
      for (const h of e.hits)
        if (mine || h === "ball" || h === "cannon") (sfx[h] || sfx.wall)();
      const b = bodyOf(G.ls.world, e.seat);
      if (e.hits.includes("cannon")) cannonFired(b, mine);
      if (e.hits.includes("erupt")) {
        view.erupt(b.x, b.y, b.z);
        if (mine) shake(0.1);
      }
      const on = [b.x, heightAt(G.hole, b.x, b.z), b.z];
      if (e.hits.includes("land")) view.dust(...on);
      if (e.hits.includes("skim")) view.splash(...on, 0.5);
      if (mine) hitMessages(e.hits);
      return;
    }
    // Into the water, the ball is back where it lay already: its picture
    // is still where it went in, a frame ago.
    const drawn = (mine ? G.mesh : G.others.get(e.seat)?.mesh)?.position;
    if (e.result === "water" && drawn)
      view.splash(drawn.x, heightAt(G.hole, drawn.x, drawn.z), drawn.z);
    if (!mine) {
      if (e.result === "water") sfx.water();
      if (e.result === "cup") {
        const cup = G.hole.cup;
        view.confetti(cup.x, heightAt(G.hole, cup.x, cup.z), cup.z);
      }
      return;
    }
    // My ball has come to rest: after my putt, or knocked by another.
    const p = { result: e.result, x: me.x, z: me.z };
    if (e.byShot) {
      G.strokes = me.strokes - penalty(e.result);
      settled(p);
      G.strokes = me.strokes;
      if (me.out === 2) G.strokes = MAX_STROKES;
    } else if (e.result === "cup") {
      G.strokes = me.strokes;
      msg("Knocked in!", "someone else's ball did it for you", 1800, true);
      sfx.cup();
      view.confetti(
        G.hole.cup.x,
        heightAt(G.hole, G.hole.cup.x, G.hole.cup.z),
        G.hole.cup.z,
      );
      G.phase = "done";
    } else if (penalty(e.result)) {
      msg(
        e.result === "water" ? "Knocked in the water!" : "Knocked off!",
        "back where it lay, no stroke",
        1500,
      );
      sfx.water();
    }
    hudUpdate();
  }

  // The balls where the world has them.
  function readWorld(me) {
    G.ball = ballAt(me.x, me.z);
    G.putt = me.done ? null : me;
    G.strokes = me.strokes;
    G.out = me.out;
    // Knocked while aiming: wait for it to stop; then aim again.
    if (G.phase === "aim" && !me.done) G.phase = "roll";
    else if (
      G.phase === "roll" &&
      me.done &&
      !me.out &&
      G.ls.world.k > G.room.wait
    )
      beginAim();
    // Holed here, but not by the authority's word (a fix): play on.
    else if (
      G.phase === "done" &&
      me.done &&
      !me.out &&
      G.ls.world.k > G.room.wait
    ) {
      hudUpdate();
      beginAim();
    }
    // Out without our hearing it come to rest (a late putt replayed), or by
    // the authority's word.
    if (me.out && G.phase !== "done" && G.phase !== "over") {
      if (me.out === 1) holedOut();
      G.phase = "done";
      view.hideAim();
    }
    for (const [seat, o] of G.others) {
      const b = bodyOf(G.ls.world, seat);
      if (!b) continue;
      o.ball = ballAt(b.x, b.z);
      o.putt = b.done ? null : b;
      if (o.strokes !== b.strokes || o.out !== b.out) {
        o.strokes = b.strokes;
        o.out = b.out;
        o.done = !!b.out;
        hudUpdate();
      }
    }
  }

  // The authority: once every ball has stopped (and stayed stopped long
  // enough for a late putt to have arrived), where they are; once every
  // ball is out, when the next hole starts.
  function authority() {
    const R = G.room,
      k = G.ls.world.k;
    if (!G.ls.quiet()) {
      R.quietAt = null;
      return;
    }
    R.quietAt ??= k;
    if (k - R.quietAt < INPUT_DELAY) return;
    const allOut = G.ls.allOut();
    if (R.fixedAt < G.ls.lastShot() || (allOut && R.fixedAt < 0)) {
      const b = G.ls.fixNow();
      R.fixedAt = k;
      lobby.send({ k: "fix", h: G.hi, t: k, b });
    }
    if (allOut && R.nextH === null) {
      const t = lobby.tick() + BETWEEN_TICKS;
      const s = G.ls.world.balls.map((b) => [b.seat, b.strokes]);
      lobby.send({ k: "next", h: G.hi + 1, t, s });
      nextAt(G.hi + 1, t);
    }
  }

  // The hole is over everywhere: its standings, and the next at room tick
  // t. The authority's scores (seat → strokes) are the hole's; this
  // machine's world may not have caught up with its last fix yet.
  function nextAt(h, t, scores = new Map()) {
    const R = G.room;
    if (R.nextH !== null) return;
    R.nextH = h;
    R.nextAt = t;
    const strokes = (seat) =>
      Math.min(
        MAX_STROKES,
        scores.get(seat) ?? bodyOf(G.ls.world, seat)?.strokes ?? MAX_STROKES,
      );
    G.results[G.hi] = {
      par: G.hole.par,
      strokes: strokes(lobby.seat()),
      shots: G.shots,
    };
    for (const [seat, o] of G.others)
      o.results[G.hi] = { strokes: strokes(seat) };
    G.phase = "between";
    view.hideAim();
    const rows = standings(G.hi + 1);
    $("bwTitle").textContent = `Hole ${G.hi + 1} · ${G.hole.name}`;
    fillBoard($("bwList"), rows, (r) => [r.hole, toPar(r.total, r.par)]);
    $("bwNote").textContent =
      h < G.round.holes.length ? `Hole ${h + 1} next…` : "That's the round!";
    later(() => G.phase === "between" && showOnly("between"), 900);
    hudUpdate();
  }

  // Everyone's totals over the first n holes, best first.
  function standings(n) {
    const par = G.round.holes.slice(0, n).reduce((s, h) => s + h.par, 0);
    const rows = [
      {
        name: lobby.players.get(lobby.seat())?.name || "You",
        color: 0xffffff,
        me: true,
        total: sum(G.results.slice(0, n).map((r) => r?.strokes ?? MAX_STROKES)),
        hole: G.results[n - 1]?.strokes ?? "–",
        par,
      },
    ];
    for (const o of G.others.values())
      rows.push({
        name: o.name,
        color: o.color,
        total: sum(
          Array.from(
            { length: n },
            (_, i) => o.results[i]?.strokes ?? MAX_STROKES,
          ),
        ),
        hole: o.results[n - 1]?.strokes ?? "–",
        par,
      });
    return rows.sort((a, b) => a.total - b.total);
  }

  function fillBoard(list, rows, cells) {
    list.textContent = "";
    let rank = 0,
      prev = null;
    rows.forEach((r, i) => {
      if (r.total !== prev) rank = i + 1;
      prev = r.total;
      const li = doc.createElement("li");
      if (r.me) li.className = "mine";
      const [mid, right] = cells(r);
      li.innerHTML = `<span class="rk">${rank}</span><span class="nm"><i></i></span><em></em><b></b>`;
      li.querySelector(".nm i").style.background = hex(r.color);
      li.querySelector(".nm").append(r.name);
      li.querySelector("em").textContent = mid;
      li.querySelector("b").textContent = right;
      list.append(li);
    });
  }

  // ── The end of a round ─────────────────────────────────────────────────────
  function roundOver() {
    G.phase = "over";
    view.hideAim();
    const holes = G.results.map((r) => ({
      par: r.par,
      strokes: r.strokes,
      shots: r.shots,
    }));
    const st = sum(holes.map((h) => h.strokes)),
      par = sum(holes.map((h) => h.par));
    const round = {
      day: G.round.day,
      week: G.round.week,
      seed: G.round.seed,
      gen: G.round.gen,
      name: store.s.name || store.s.initials || "A friend",
      holes,
    };
    G.lastRound = round;
    $("oStrokes").textContent = st;
    $("oPar").textContent = toPar(st, par);
    $("oSquares").textContent = holes
      .map((h) => square(h.strokes, h.par))
      .join("");
    $("oVs").classList.add("hidden");
    $("oDaily").classList.add("hidden");
    $("oTable").classList.add("hidden");
    $("oShareNote").textContent = "Send your card; the link plays your ball.";
    $("oNameRow").classList.toggle(
      "hidden",
      !!store.s.name || G.mode === "room",
    );

    const isToday = G.round.day === today;
    const isWeek = G.round.week === thisWeek && G.mode !== "room";
    let first = false,
      best = false;
    if (isToday && G.mode !== "room") first = recordDaily(store, today, round);
    if (isWeek) best = recordWeekly(store, thisWeek, round);
    if (G.mode === "weekly") clearTour(store);
    if (G.round.week) {
      $("oThirdL").textContent = "Week's best";
      $("oThird").textContent = store.s.weeks[G.round.week]?.st ?? "–";
      $("oTitle").textContent =
        `Weekly tour #${G.round.week}${best ? " — a new best!" : ""}`;
    } else if (G.round.day) {
      $("oThirdL").textContent = "Streak";
      $("oThird").textContent = streak(store, today);
      $("oTitle").textContent =
        `Course #${G.round.day}${isToday ? " — today's" : ""}`;
    } else {
      $("oThirdL").textContent = "Course";
      $("oThird").textContent = seedCode(G.round.seed);
      $("oTitle").textContent = "Free play";
    }
    if (G.mode === "challenge") {
      const theirs = sum(challenge.holes.map(holeStrokes));
      const vs = $("oVs");
      vs.classList.remove("hidden");
      vs.textContent =
        st < theirs
          ? `You beat ${challenge.name} by ${theirs - st}!`
          : st > theirs
            ? `${challenge.name} wins by ${st - theirs}. Send it back?`
            : `All square with ${challenge.name}.`;
    }
    if (G.mode === "room") {
      $("oTitle").textContent = "Final standings";
      $("oTable").classList.remove("hidden");
      fillBoard($("oTable"), standings(G.round.holes.length), (r) => [
        "",
        `${r.total} (${toPar(r.total, r.par)})`,
      ]);
      const boss = lobby.isOrganiser();
      $("oAgainB").textContent = boss ? "Another round" : "Back to the room";
      $("oAgainS").textContent = boss
        ? "Same friends, back to the room."
        : `${lobby.organiserName()} starts the next one.`;
    } else {
      $("oAgainB").textContent = "Play again";
      $("oAgainS").textContent = isWeek
        ? "Same tour. Your best round this week counts."
        : isToday && !first && G.mode !== "free"
          ? "Same course. Your first round is the one that counts."
          : "Same course, new try.";
    }
    if (isWeek) showBoard("weekly");
    else if (isToday && G.mode !== "room") showBoard("daily");
    later(() => {
      showOnly("over");
    }, 900);
  }

  // The round-over screen's board: today's, or this week's.
  let overKind = "daily";
  async function showBoard(kind = overKind) {
    overKind = kind;
    if (!boardBase()) return;
    $("oDaily").classList.remove("hidden");
    $("oBoardTitle").textContent =
      kind === "weekly" ? "This week's board" : "Today's board";
    $("oInit").classList.toggle("hidden", !!store.s.initials);
    $("oBoard").innerHTML = `<li class="none">Loading…</li>`;
    try {
      renderBoard($("oBoard"), await fetchBoard(kind), kind);
    } catch {
      $("oBoard").innerHTML =
        `<li class="none">The board can't be reached right now.</li>`;
    }
  }

  // Send what's waiting, and the board as it now stands.
  async function fetchBoard(kind) {
    const at = kind === "weekly" ? thisWeek : today;
    return (
      (await flushPending(store, { kind, at })) ||
      (await readBoard(store, at, { kind }))
    );
  }

  // Today's par and this week's, for the boards' "−3"s: the server keeps
  // strokes only.
  const parsOf = () => ({
    daily: sum(
      makeRound(daySeed(today), HOLES_DAILY, 0, dayGen(today)).map(
        (h) => h.par,
      ),
    ),
    weekly: sum(
      makeRound(weekSeed(thisWeek), WEEKLY_HOLES, 1, weekGen(thisWeek)).map(
        (h) => h.par,
      ),
    ),
  });
  let pars = parsOf();

  // Has the day turned since it was last read? Then today's course is the
  // new day's (and the week's tour the new week's). Never during a round,
  // which ends as the day it began on: the title asks as it comes up.
  function newDay() {
    if (askedDay !== null || G.mode) return false;
    const d = dayNumber();
    if (d === today) return false;
    today = d;
    thisWeek = weekOf(d);
    pars = parsOf();
    return true;
  }

  function renderBoard(list, r, kind = "daily") {
    const par = pars[kind];
    list.textContent = "";
    if (!r || !r.top?.length) {
      list.innerHTML = `<li class="none">Nobody on ${kind === "weekly" ? "this week's" : "today's"} board yet.</li>`;
      return;
    }
    const mine = r.me?.rank;
    r.top.forEach((e, i) => {
      const li = doc.createElement("li");
      if (mine === i + 1) li.className = "mine";
      li.innerHTML = `<span class="rk">${i + 1}</span><span class="nm"></span><em></em><b></b>`;
      li.querySelector(".nm").textContent = e.n;
      li.querySelector("em").textContent = toPar(e.st, par);
      li.querySelector("b").textContent = e.st;
      list.append(li);
    });
    if (r.me && r.me.rank > r.top.length) {
      list.insertAdjacentHTML("beforeend", `<li class="gap">⋯</li>`);
      const li = doc.createElement("li");
      li.className = "mine";
      li.innerHTML = `<span class="rk">${r.me.rank}</span><span class="nm"></span><em></em><b></b>`;
      li.querySelector(".nm").textContent = r.me.n;
      li.querySelector("em").textContent = toPar(r.me.st, par);
      li.querySelector("b").textContent = r.me.st;
      list.append(li);
    }
  }

  // ── Sharing ────────────────────────────────────────────────────────────────
  // The last link made: {code, link, ok, until}. `ok` is whether it carries
  // the challenge. A second press in the hour needs no server; a new round, or
  // a changed name, is a new code and so a new link.
  let shared = null;
  let sharing = false;

  const siteBase = () =>
    w.location.protocol.startsWith("http") &&
    !/localhost|127\.0\.0\.1/.test(w.location.host)
      ? w.location.origin + w.location.pathname
      : SITE;

  const linkMade = (code) =>
    shared && shared.code === code && Date.now() < shared.until ? shared : null;

  // Leave the round with the server. If it can't be reached the card still
  // goes, with the game's own address.
  async function makeLink(code) {
    const id = await saveShare(code);
    const made = id
      ? { code, link: shareLink(id, siteBase()), ok: true }
      : { code, link: siteBase(), ok: false };
    if (id) shared = { ...made, until: Date.now() + 60 * 60 * 1000 };
    return made;
  }

  async function share() {
    const round = G.lastRound;
    if (!round || sharing) return;
    const typed = $("oName").value.trim().slice(0, 12);
    if (typed) {
      store.s.name = typed;
      store.save();
      round.name = typed;
    }
    const code = encodeRound(round);
    const had = linkMade(code);
    // Not one await before the share sheet or the clipboard when the link is
    // already made: the browser allows them only close to the tap.
    const making = had ? null : makeLink(code);
    const note = (text) => {
      if (G.lastRound === round) $("oShareNote").textContent = text;
    };
    sharing = true;
    $("oShare").disabled = true;
    if (making) note("Making your link…");
    try {
      if (touch && w.navigator.share) {
        const made = had || (await making);
        // They left the screen while it was being made.
        if (G.lastRound !== round || $("over").classList.contains("hidden"))
          return;
        try {
          await w.navigator.share({ text: card(round, made.link) });
          note(made.ok ? "Sent." : "Sent, but without the challenge link.");
          return;
        } catch (e) {
          if (e?.name === "AbortError") {
            note("Send your card; the link plays your ball.");
            return;
          }
          if (e?.name === "NotAllowedError" && !had) {
            // Too long since the tap: the next one has the link to hand.
            if (!made.ok) shared = { ...made, until: Date.now() + 15000 };
            note("Ready. Tap Share again.");
            return;
          }
        }
      }
      const text = had
        ? card(round, had.link)
        : making.then((m) => card(round, m.link));
      const copied = await copyText(text);
      const made = had || (await making);
      if (copied)
        note(
          made.ok
            ? "Copied. Paste it to your friends."
            : "Copied, but without the challenge link: the server can't be reached.",
        );
      else if (!had && made.ok) note("Ready. Press Share again to copy it.");
      else note("Couldn't copy it here.");
    } finally {
      sharing = false;
      $("oShare").disabled = false;
    }
  }

  // Copy text, or a promise of it: Safari takes the promise while the tap is
  // fresh and waits. True if it was copied.
  async function copyText(text) {
    if (typeof text !== "string") {
      try {
        await w.navigator.clipboard.write([
          new w.ClipboardItem({
            "text/plain": text.then(
              (t) => new w.Blob([t], { type: "text/plain" }),
            ),
          }),
        ]);
        return true;
      } catch {
        // No ClipboardItem, or not one that takes a promise.
      }
      text = await text;
    }
    try {
      await w.navigator.clipboard.writeText(text);
      return true;
    } catch {
      // No clipboard (an insecure page, or refused): a selectable copy.
    }
    const ta = doc.createElement("textarea");
    ta.value = text;
    doc.body.append(ta);
    ta.select();
    let ok = false;
    try {
      ok = doc.execCommand("copy");
    } catch {
      // Not here, then.
    }
    ta.remove();
    return ok;
  }

  // ── HUD ────────────────────────────────────────────────────────────────────
  function hudUpdate() {
    if (!G.hole) return;
    $("hHole").textContent = G.hi + 1;
    $("hName").textContent = G.hole.name;
    $("hPar").textContent = G.hole.par;
    $("hStrokes").textContent = G.strokes;
    const done = G.results.filter(Boolean);
    const st = sum(done.map((r) => r.strokes)),
      par = sum(done.map((r) => r.par));
    $("hTotal").textContent = done.length ? `${st} (${toPar(st, par)})` : "E";

    const box = $("others");
    const rows = [];
    if (G.ghost)
      rows.push({
        name: challenge.name,
        color: GHOST_COLOR,
        txt: G.ghost.holed ? `in ${G.ghost.strokes}` : String(G.ghost.strokes),
        done: G.ghost.holed,
      });
    for (const [seat, o] of G.others)
      rows.push({
        name: o.name,
        color: o.color,
        txt: o.done ? `✓ ${o.strokes}` : String(o.strokes),
        done: o.done,
        said: said.get(seat)?.text,
      });
    box.classList.toggle("hidden", !rows.length);
    box.textContent = "";
    for (const r of rows) {
      const d = doc.createElement("div");
      if (r.done) d.className = "done";
      d.innerHTML = "<i></i><span></span><b></b>";
      d.querySelector("i").style.background = hex(r.color);
      d.querySelector("span").textContent = r.name;
      d.querySelector("b").textContent = r.txt;
      if (r.said) {
        const q = doc.createElement("em");
        q.className = "said";
        q.textContent = `“${r.said}”`;
        d.querySelector("span").after(q);
      }
      box.append(d);
    }
  }

  // ── Input ──────────────────────────────────────────────────────────────────
  const canvas = renderer.domElement;
  const ray = new THREE.Raycaster();
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const ndc = new THREE.Vector2();
  const hit = new THREE.Vector3();
  let drag = null;
  // The chase camera, which the view is whenever it isn't down the sights.
  // A pull is always read on it (groundPoint), so the sight's picture never
  // moves the aim.
  const chase = new THREE.PerspectiveCamera(FOV, 1, 0.1, 600);

  function ballScreen(cam = view.camera) {
    const v = new THREE.Vector3(G.ball.x, ballY(G.ball), G.ball.z).project(cam);
    const r = canvas.getBoundingClientRect();
    return {
      x: r.left + ((v.x + 1) / 2) * r.width,
      y: r.top + ((1 - v.y) / 2) * r.height,
    };
  }

  function groundPoint(x, y) {
    const r = canvas.getBoundingClientRect();
    ndc.set(
      ((x - r.left) / r.width) * 2 - 1,
      -((y - r.top) / r.height) * 2 + 1,
    );
    ray.setFromCamera(ndc, chase);
    plane.constant = -ballY(G.ball);
    return ray.ray.intersectPlane(plane, hit) ? hit : null;
  }

  canvas.addEventListener("pointerdown", (e) => {
    initAudio();
    if (drag || G.phase === "idle") return;
    canvas.setPointerCapture?.(e.pointerId);
    const b = ballScreen();
    const near =
      Math.hypot(e.clientX - b.x, e.clientY - b.y) < (touch ? 70 : 48);
    // The pull's own pointer, on the chase camera's screen: the real one
    // where the view is the chase camera's, and geared down by AIM_FINE
    // down the sights, from the ball where both show it.
    const c = ballScreen(chase),
      f = fine();
    drag = {
      id: e.pointerId,
      aim: near && G.phase === "aim" && !G.paused,
      x: e.clientX,
      y: e.clientY,
      vx: c.x + (e.clientX - b.x) * f,
      vy: c.y + (e.clientY - b.y) * f,
    };
    if (drag.aim) {
      G.power = 0;
      $("power").classList.remove("hidden");
    }
  });
  // The pull, from where the pointer is over the felt now: on every move,
  // and every frame, since the ground under a still finger moves as the
  // view widens.
  function aimFromPointer() {
    const p = groundPoint(drag.vx, drag.vy);
    if (!p) return;
    const dx = G.ball.x - p.x,
      dz = G.ball.z - p.z;
    G.pull = Math.hypot(dx, dz);
    G.power = Math.min(1, G.pull / PULL_LEN);
    if (G.pull > 0.05) G.aimA = Math.atan2(dz, dx);
  }

  // At (or past) the screen's edge?
  function atEdge(x, y) {
    const r = canvas.getBoundingClientRect();
    return (
      x <= r.left + EDGE_PX ||
      x >= r.right - EDGE_PX ||
      y <= r.top + EDGE_PX ||
      y >= r.bottom - EDGE_PX
    );
  }

  canvas.addEventListener("pointermove", (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    if (drag.aim) {
      const f = fine();
      drag.vx += (e.clientX - drag.x) * f;
      drag.vy += (e.clientY - drag.y) * f;
      drag.x = e.clientX;
      drag.y = e.clientY;
      aimFromPointer();
    } else {
      G.yawTo = G.yaw += (e.clientX - drag.x) * 0.008;
      G.camH = Math.max(0.9, Math.min(9, G.camH + (e.clientY - drag.y) * 0.02));
      drag.x = e.clientX;
      drag.y = e.clientY;
    }
  });
  const release = (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const was = drag;
    drag = null;
    if (was.aim) {
      $("power").classList.add("hidden");
      if (G.power >= MIN_METER) putt(G.aimA, G.power);
      else G.power = 0;
    }
  };
  canvas.addEventListener("pointerup", release);
  canvas.addEventListener("pointercancel", (e) => {
    if (drag?.id === e.pointerId) {
      drag = null;
      G.power = 0;
      $("power").classList.add("hidden");
    }
  });

  const keys = new Set();
  w.addEventListener("keydown", (e) => {
    if (e.target?.tagName === "INPUT") return;
    initAudio();
    keys.add(e.code);
    const playing =
      G.phase !== "idle" &&
      G.phase !== "over" &&
      $("title").classList.contains("hidden");
    if (e.code === "Space" || e.code === "Enter") {
      // A HUD button keeps the focus from the click that pressed it (VIEW,
      // II), and Space would press it again as well as putt: during a hole
      // the key is the putt's. (P and V do what those buttons do.)
      if (playing && e.target?.closest?.("#hud button")) {
        e.preventDefault();
        e.target.blur();
      }
      if (playing && G.phase === "aim" && G.power >= MIN_METER) {
        e.preventDefault();
        putt(G.aimA, G.power);
      }
    } else if (e.code === "KeyV" && playing) toggleView();
    else if (e.code === "KeyH" && playing) $("help").classList.toggle("hidden");
    else if (e.code === "KeyM") toggleMute();
    else if ((e.code === "KeyP" || e.code === "Escape") && playing)
      togglePause();
    if (e.code.startsWith("Arrow") && playing) e.preventDefault();
  });
  w.addEventListener("keyup", (e) => keys.delete(e.code));
  w.addEventListener("blur", () => keys.clear());

  const shift = () => keys.has("ShiftLeft") || keys.has("ShiftRight");

  function keyInput(dt) {
    if (G.phase !== "aim" || G.paused) return;
    const fine = shift() ? 0.2 : 1;
    let touched = false;
    if (keys.has("ArrowLeft")) ((G.aimA -= 1.1 * fine * dt), (touched = true));
    if (keys.has("ArrowRight")) ((G.aimA += 1.1 * fine * dt), (touched = true));
    if (keys.has("ArrowUp"))
      ((G.power = Math.min(1, G.power + 0.55 * fine * dt)), (touched = true));
    if (keys.has("ArrowDown"))
      ((G.power = Math.max(0, G.power - 0.55 * fine * dt)), (touched = true));
    if (keys.has("KeyQ")) G.yawTo = G.yaw -= 1.6 * dt;
    if (keys.has("KeyE")) G.yawTo = G.yaw += 1.6 * dt;
    if (touched && !drag) {
      $("power").classList.toggle("hidden", G.power <= 0);
      if (keys.has("ArrowLeft") || keys.has("ArrowRight")) G.yawTo = G.aimA;
    }
  }

  function toggleView() {
    G.overhead = !G.overhead;
    $("bView").classList.toggle("on", G.overhead);
  }
  function toggleMute() {
    setMuted(!isMuted());
    store.s.opt.mute = isMuted();
    store.save();
    labels();
  }
  function pause() {
    if (G.mode !== "room") G.paused = true;
    showOnly("pause");
  }
  function togglePause() {
    if (!$("pause").classList.contains("hidden")) return resume();
    pause();
  }
  function resume() {
    G.paused = false;
    G.acc = 0;
    showOnly(null);
  }

  // ── The frame ──────────────────────────────────────────────────────────────
  const clock = new THREE.Clock();
  let time = 0;
  const ballY = (b) => heightAt(G.hole, b.x, b.z) + BALL_R;

  function frame() {
    w.requestAnimationFrame(frame);
    const dt = Math.min(clock.getDelta(), 0.1);
    time += dt;
    if (G.phase === "idle") {
      G.aimT = 0;
      if (view.camera.fov !== FOV) {
        view.camera.fov = FOV;
        view.camera.updateProjectionMatrix();
      }
      G.idleT = (G.idleT || 0) + dt;
      // The hole's moving parts keep the game's time, whatever the
      // screen's refresh: whole ticks of DT, as in play.
      G.acc += dt;
      const n = Math.floor(G.acc / DT);
      G.acc -= n * DT;
      G.k += n;
      view.animate(G.k, time);
      idleCamera(dt);
      renderer.render(view.scene, view.camera);
      return;
    }
    if (G.mode === "room" && G.ls) {
      keyInput(dt);
      roomFrame();
    } else if (!G.paused) {
      keyInput(dt);
      G.acc += dt;
      let n = 0;
      while (G.acc >= DT && n++ < 24) {
        G.acc -= DT;
        tick();
      }
      if (n >= 24) G.acc = 0;
    }
    draw(dt);
    if (G.shake > 0.003) {
      // Thrown for this frame only: the camera's own easing never sees it.
      const at = view.camera.position,
        [x, y] = [at.x, at.y];
      at.x += (Math.random() - 0.5) * 2 * G.shake;
      at.y += (Math.random() - 0.5) * 2 * G.shake;
      renderer.render(view.scene, view.camera);
      at.x = x;
      at.y = y;
      G.shake *= Math.exp(-dt * 14);
    } else renderer.render(view.scene, view.camera);
  }

  // What one's own ball just did, said.
  function hitMessages(hits) {
    if (hits.includes("pipe"))
      msg("Back you go!", "that door leads backwards", 1500);
    if (hits.includes("aboard"))
      if (G.hole.blimp?.kind === "coaster")
        msg("Hold on tight!", "next stop: the far side", 1600, true);
      else msg("All aboard!", "next stop: the far side", 1600, true);
    if (hits.includes("lamp"))
      msg("Lights out!", "wherever the lamp was pointing", 1300, true);
    if (hits.includes("spout"))
      msg("Down the pipe!", "and out further on", 1300, true);
    if (hits.includes("erupt"))
      msg("Eruption!", "it goes where it likes", 1300, true);
    if (hits.includes("gulp")) msg("Gulp!", "down the hatch", 1200, true);
    if (hits.includes("looped")) msg("Loop the loop!", "", 1100, true);
    if (hits.includes("rollback"))
      msg("Not fast enough!", "the loop wants a firm putt", 1500);
  }

  function tick() {
    G.k++;
    if (G.putt) {
      const was = [G.putt.x, G.putt.z];
      step(G.putt);
      for (const h of G.putt.hits) (sfx[h] || sfx.wall)();
      if (G.putt.hits.includes("cannon")) cannonFired(G.putt, true);
      if (G.putt.hits.includes("erupt")) {
        view.erupt(G.putt.x, G.putt.y, G.putt.z);
        shake(0.1);
      }
      hitEffects(G.putt, was);
      hitMessages(G.putt.hits);
      if (G.putt.done) settled(G.putt);
    }
    const gh = G.ghost;
    if (gh && !gh.holed) {
      if (!gh.putt && gh.idx < gh.shots.length && G.k >= gh.shots[gh.idx].k) {
        const s = gh.shots[gh.idx];
        gh.putt = strike(G.hole, gh.ball, s, s.k);
        gh.strokes++;
      }
      if (gh.putt) {
        const was = [gh.putt.x, gh.putt.z];
        step(gh.putt);
        hitEffects(gh.putt, was);
        if (gh.putt.hits.includes("cannon")) cannonFired(gh.putt, false);
        if (gh.putt.hits.includes("erupt"))
          view.erupt(gh.putt.x, gh.putt.y, gh.putt.z);
        if (gh.putt.done) {
          const s = gh.shots[gh.idx++];
          gh.ball = ballAt(s.x, s.z);
          gh.putt = null;
          if (s.f === "w") gh.strokes++;
          if (s.f === "c") gh.holed = true;
          hudUpdate();
        }
      }
    }
  }

  // What a putt's last step shows, beyond its sounds: dust where it landed,
  // a splash where it skipped off the water or went in. A putt that ends in
  // the water is already back where it was struck from, so the splash is
  // where it was a tick before (`was`).
  function hitEffects(p, was) {
    const on = (x, z) => [x, heightAt(G.hole, x, z), z];
    if (p.hits.includes("land")) view.dust(...on(p.x, p.z));
    if (p.hits.includes("skim")) view.splash(...on(p.x, p.z), 0.5);
    if (p.done && p.result === "water") view.splash(...on(...was));
  }

  // A jolt to the picture (a cannon, an eruption): `by` is how far the
  // camera is thrown, dying away in a quarter of a second. Not for those
  // who have asked their device for less motion.
  const calm = w.matchMedia?.("(prefers-reduced-motion: reduce)");
  function shake(by) {
    if (!calm?.matches) G.shake = Math.max(G.shake || 0, by);
  }

  function cannonFired(p, mine) {
    const sp = Math.hypot(p.vx, p.vz) || 1;
    view.puff(
      p.x,
      heightAt(G.hole, p.x, p.z) + 0.36,
      p.z,
      p.vx / sp,
      p.vz / sp,
    );
    if (!mine) return;
    shake(0.08);
    msg(
      p.cannon.gun.side > 0 ? "Boom!" : "Boom! Backwards!",
      "",
      1100,
      p.cannon.gun.side > 0,
    );
  }

  const spin = new THREE.Quaternion();
  const axis = new THREE.Vector3();
  function placeBall(mesh, b, p, dt, sunk = false) {
    if (!mesh) return;
    // Holed: it drops into the cup, carrying on to its far wall, and lies
    // at the bottom there, where a camera behind it can see it.
    const u0 = mesh.userData;
    if (sunk) {
      const { x: cx, z: cz } = G.hole.cup;
      const cy = heightAt(G.hole, cx, cz);
      if (!u0.sunk) {
        u0.sunk = true;
        u0.vy = 0;
        u0.y = Math.min(u0.y ?? cy + BALL_R, cy + BALL_R);
        const dx = cx - mesh.position.x,
          dz = cz - mesh.position.z,
          d = Math.hypot(dx, dz);
        const reach = CUP_R - BALL_R - 0.01;
        u0.rx = cx + (d > 1e-3 ? dx / d : 1) * reach;
        u0.rz = cz + (d > 1e-3 ? dz / d : 0) * reach;
      }
      u0.vy += 12 * dt;
      u0.y = Math.max(cy - CUP_DEPTH + BALL_R, u0.y - u0.vy * dt);
      const k = Math.min(1, dt * 14);
      mesh.position.set(
        mesh.position.x + (u0.rx - mesh.position.x) * k,
        u0.y,
        mesh.position.z + (u0.rz - mesh.position.z) * k,
      );
      mesh.visible = true;
      return;
    }
    u0.sunk = false;
    // Round a loop-the-loop it is in plain sight, on the track (the
    // physics only gives it back at the end: course.js loopRide).
    const lp = p?.tunnel?.exit.kind === "loop" && p.tunnel.exit;
    if (lp) {
      const l = lp.l;
      const at = loopTrack(l, loopRide(lp, 1 - p.tunnel.left / lp.ticks));
      const lift = BALL_R + 0.05;
      const a = at.a + at.na * lift;
      mesh.visible = true;
      mesh.position.set(
        l.x + l.dir[0] * a + l.cross[0] * at.c,
        G.hole.tiles[l.tile].level * STEP_H + at.y + at.ny * lift,
        l.z + l.dir[1] * a + l.cross[1] * at.c,
      );
      u0.y = mesh.position.y;
      return;
    }
    // Out of sight inside a windmill, house or barn.
    mesh.visible = !p?.tunnel;
    const x = p ? p.x : b.x,
      z = p ? p.z : b.z;
    // Aboard the blimp it rides in the gondola, above the felt; in the air
    // it is where the physics has it.
    const at = p?.ride && blimpAt(G.hole.blimp, p.k + p.ticks);
    const y = at
      ? at.y + 0.22 * (at.up ? at.up[1] : 1)
      : p?.air
        ? p.y
        : heightAt(G.hole, x, z);
    // Off a ledge it falls rather than jumps: the picture eases down to
    // the felt (the physics has it there already).
    let to = y + BALL_R;
    const u = mesh.userData;
    if (u.y !== undefined && to < u.y - 0.05 && !p?.ride && !p?.air) {
      u.vy = (u.vy || 0) + 22 * dt;
      to = Math.max(to, u.y - u.vy * dt);
    } else u.vy = 0;
    u.y = to;
    mesh.position.set(x, to, z);
    if (p) {
      const sp = Math.hypot(p.vx, p.vz);
      // Through sand at any pace, it kicks the grains up behind it.
      if (
        sp > 1 &&
        mesh.visible &&
        !p.air &&
        !p.ride &&
        G.hole.sands.some((c) => (x - c.x) ** 2 + (z - c.z) ** 2 < c.r * c.r)
      ) {
        u.grit = (u.grit || 0) + dt;
        if (u.grit > 0.04) {
          u.grit = 0;
          view.spray(x, y, z, p.vx / sp, p.vz / sp);
        }
      }
      if (sp > 0.01) {
        axis.set(p.vz / sp, 0, -p.vx / sp);
        spin.setFromAxisAngle(axis, (sp * dt) / BALL_R);
        mesh.quaternion.premultiply(spin);
      }
    }
  }

  // Shift (or AIM) while aiming, in the chase view: down the sights, and
  // back out when it is let go or the ball is struck; AIM, left on, goes
  // down them again for the next putt.
  function zoomView(dt) {
    const want =
      G.phase === "aim" && !G.paused && !G.overhead && (shift() || G.aimLock)
        ? 1
        : 0;
    if (G.aimT === want) return;
    if (G.aimT === 0) {
      G.sightA = G.aimA;
      G.sightB = SIGHT_BACK;
    }
    G.aimT += (want - G.aimT) * (1 - Math.exp(-dt * FOV_EASE));
    if (Math.abs(G.aimT - want) < 0.003) G.aimT = want;
  }
  // How far a pull moves for the pointer's move: 1 on the chase camera,
  // AIM_FINE down the sights.
  const fine = () => 1 + (AIM_FINE - 1) * G.aimT;

  function draw(dt) {
    view.animate(G.k, time);
    zoomView(dt);
    if (drag?.aim && G.phase === "aim") {
      if (atEdge(drag.x, drag.y))
        G.zoom = Math.min(ZOOM_MAX, G.zoom * Math.exp(ZOOM_RATE * dt));
      aimFromPointer();
    } else if (G.phase !== "aim" && G.zoom !== 1) {
      // Rolling: back in to the usual view.
      G.zoom += (1 - G.zoom) * Math.min(1, dt * 1.5);
      if (Math.abs(G.zoom - 1) < 0.002) G.zoom = 1;
    }
    const cup = G.hole.cup;
    // The flagstick is out while your ball lies on the cup's square, in
    // while it lies further off (physics.js pinIn). It is settled only as
    // you line up a putt, and stays as it was for that putt to the end,
    // even when the ball drops in.
    if (G.phase === "aim")
      view.showPin(tileAt(G.hole, G.ball.x, G.ball.z) !== G.hole.tiles.at(-1));
    placeBall(
      G.mesh,
      G.ball,
      G.putt,
      dt,
      !G.putt && Math.hypot(G.ball.x - cup.x, G.ball.z - cup.z) < 0.02,
    );
    // Picked up, in a room: off the course, out of everyone's way.
    if (G.mode === "room" && G.out === 2) G.mesh.visible = false;
    if (G.ghost) {
      placeBall(G.ghost.mesh, G.ghost.ball, G.ghost.putt, dt, G.ghost.holed);
    }
    for (const o of G.others.values()) {
      placeBall(o.mesh, o.ball, o.putt, dt, o.out === 1);
      if (o.mesh && o.out === 2) o.mesh.visible = false;
    }
    view.shade(G.mesh, G.hole);
    for (const o of G.others.values()) view.shade(o.mesh, G.hole);
    if (G.phase === "aim" && !G.paused)
      view.showMark(G.ball.x, ballY(G.ball) - BALL_R, G.ball.z);
    else view.hideMark();
    if (G.phase === "aim" && (G.power > 0 || !drag)) {
      view.showAim(G.ball.x, ballY(G.ball) - BALL_R, G.ball.z, G.aimA, G.power);
      showPower();
    } else view.hideAim();
    camera(dt);
    // Nothing between the camera and the ball: a building or tree in the
    // way fades (scene.js occlude). Not while the ball is out of sight in
    // a tunnel, where there is nothing to see.
    view.occlude(
      view.camera,
      G.mesh && G.mesh.visible && !G.putt?.tunnel ? G.mesh.position : null,
      dt,
      G.aimT > 0,
    );
    placeBubbles();
  }

  // ── Quick chat ─────────────────────────────────────────────────────────────
  // A row of set messages; a tap sends its number to the room, and it shows
  // over the sender's ball and by their name for a moment.
  let lastChat = -Infinity;
  if (QUICK_CHAT) {
    const bar = $("chatBar");
    QUICK_CHAT_MESSAGES.forEach((text, i) => {
      const b = doc.createElement("button");
      b.textContent = text;
      b.addEventListener("click", () => sendChat(i));
      bar.append(b);
    });
  }
  function sendChat(i) {
    $("chatBar").classList.add("hidden");
    $("bChat").classList.remove("on");
    const now = w.performance.now();
    if (now - lastChat < CHAT_GAP_MS || G.mode !== "room") return;
    lastChat = now;
    lobby.send({ k: "chat", i });
    say(lobby.seat(), i);
  }
  function heardChat(from, m) {
    if (!QUICK_CHAT || G.mode !== "room" || !G.others.has(from)) return;
    const o = G.others.get(from);
    const now = w.performance.now();
    // One at a time from each player, however fast they arrive.
    if (now - (o.chatAt ?? -Infinity) < CHAT_GAP_MS / 2) return;
    o.chatAt = now;
    say(from, m.i);
  }
  function say(seat, i) {
    const text = chatText(i);
    if (!text) return;
    said.get(seat)?.el.remove();
    const el = doc.createElement("div");
    el.className = "bubble";
    el.textContent = text;
    const o = G.others.get(seat);
    el.style.setProperty("--c", hex(o ? o.color : 0xffffff));
    $("bubbles").append(el);
    said.set(seat, { el, text, until: w.performance.now() + CHAT_SHOW_MS });
    hudUpdate();
  }
  // Each bubble over its ball, as the ball and the camera move.
  const over = new THREE.Vector3();
  function placeBubbles() {
    if (!said.size) return;
    const now = w.performance.now();
    const r = canvas.getBoundingClientRect();
    for (const [seat, b] of said) {
      if (now > b.until) {
        b.el.remove();
        said.delete(seat);
        hudUpdate();
        continue;
      }
      const ball = seat === lobby.seat() ? G.ball : G.others.get(seat)?.ball;
      if (!ball) continue;
      over.set(ball.x, ballY(ball) + 0.25, ball.z).project(view.camera);
      const x = r.left + ((over.x + 1) / 2) * r.width,
        y = r.top + ((1 - over.y) / 2) * r.height;
      b.el.style.visibility = over.z < 1 ? "visible" : "hidden";
      b.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
    }
  }

  function showPower() {
    const pct = Math.round(G.power * 100);
    $("powerFill").style.width = `${pct}%`;
    $("powerPct").textContent = `${pct}%`;
    $("power").classList.toggle("max", pct >= 100);
  }

  const look = new THREE.Vector3();
  const camPos = new THREE.Vector3();
  function camera(dt) {
    const c = chase;
    const target = G.putt || G.ball;
    if (!target) return;
    // In the air the camera follows the flight, but no lower than the felt
    // it flew from, so it doesn't dive into a chasm after the ball.
    const ty = target.ride
      ? blimpAt(G.hole.blimp, target.k + target.ticks).y
      : target.air
        ? Math.max(target.y, heightAt(G.hole, target.from.x, target.from.z))
        : heightAt(G.hole, target.x, target.z);
    if (G.overhead) {
      const ov = overview();
      look.fromArray(ov.look);
      camPos.fromArray(ov.pos).sub(look).multiplyScalar(G.zoom).add(look);
    } else {
      // Ease toward the aim's direction while aiming; hold it while rolling.
      let d = G.yawTo - G.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      G.yaw += d * Math.min(1, dt * 3);
      const fx = Math.cos(G.yaw),
        fz = Math.sin(G.yaw);
      camPos.set(
        target.x - fx * G.camDist * G.zoom,
        ty + G.camH * G.zoom,
        target.z - fz * G.camDist * G.zoom,
      );
      look.set(target.x + fx * LOOK_AHEAD, ty, target.z + fz * LOOK_AHEAD);
    }
    const k = Math.min(1, dt * (G.overhead ? 3 : 5));
    c.position.lerp(camPos, k);
    if (!c.userData.look) c.userData.look = look.clone();
    c.userData.look.lerp(look, k);
    c.lookAt(c.userData.look);
    c.aspect = view.camera.aspect;
    c.updateProjectionMatrix();
    c.updateMatrixWorld(true);
    sights(dt, ty);
    // Overhead, the light and the haze widen to the whole hole.
    const box = holeBox(G.hole);
    const [sx, sz] = G.overhead ? [box.cx, box.cz] : [target.x, target.z];
    sunOver(sx, sz, G.overhead ? spanOf(box) / 2 + 6 : 26);
    const far = G.overhead
      ? overview().dist * G.zoom
      : CAM_DIST * (G.zoom - 1) * 1.5;
    view.scene.fog.near = 45 + far;
    view.scene.fog.far = 110 + far;
  }

  // The view: the chase camera, blended toward the sight by G.aimT.
  const sightPos = new THREE.Vector3();
  const sightLook = new THREE.Vector3();
  function sights(dt, ty) {
    const v = view.camera,
      t = G.aimT;
    const fov = FOV + (AIM_FOV - FOV) * t;
    if (v.fov !== fov) {
      v.fov = fov;
      v.updateProjectionMatrix();
    }
    if (t === 0) {
      v.position.copy(chase.position);
      v.quaternion.copy(chase.quaternion);
      return;
    }
    let d = G.aimA - G.sightA;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    G.sightA += d * Math.min(1, dt * 12);
    const fx = Math.cos(G.sightA),
      fz = Math.sin(G.sightA);
    // What the putt is going for: the cup if it is down the line, else
    // the next waypoint; how far ahead, and how far below the ball.
    const bx = G.ball.x,
      bz = G.ball.z,
      cup = G.hole.cup;
    const off = Math.atan2(cup.z - bz, cup.x - bx) - G.sightA;
    // Within the cone, and within the sight's width on this screen.
    const wide = Math.atan(Math.tan((AIM_FOV * Math.PI) / 360) * v.aspect);
    const [tx, tz] =
      Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) <
      Math.min(SIGHT_CONE, wide * 0.8)
        ? [cup.x, cup.z]
        : waypoint();
    const L = Math.min(
      SIGHT_FAR,
      Math.max(SIGHT_NEAR, Math.hypot(tx - bx, tz - bz)),
    );
    const dy = ty - heightAt(G.hole, tx, tz);
    // The height, b back, that puts SIGHT_SPREAD between the ball and the
    // target: the spread grows with the height (up to about sqrt(b(b + L))),
    // so halve toward it; past that the most there is will do.
    const heightFor = (b) => {
      const spread = (h) => Math.atan(h / b) - Math.atan((h + dy) / (b + L));
      let lo = 0.2,
        hi = Math.max(lo, Math.sqrt(b * (b + L)));
      if (spread(lo) >= SIGHT_SPREAD) return lo;
      if (spread(hi) <= SIGHT_SPREAD) return hi;
      for (let i = 0; i < 24; i++) {
        const m = (lo + hi) / 2;
        if (spread(m) < SIGHT_SPREAD) lo = m;
        else hi = m;
      }
      return hi;
    };
    // Whether the felt behind the ball stands above the line to it.
    const buried = (b) => {
      const h = heightFor(b);
      for (let s = 0.2; s <= b; s += 0.2) {
        const x = bx - fx * s,
          z = bz - fz * s;
        if (
          tileAt(G.hole, x, z) &&
          heightAt(G.hole, x, z) > ty + (h * s) / b + 0.02
        )
          return true;
      }
      return false;
    };
    let back = SIGHT_BACK;
    while (back > SIGHT_CLOSE && buried(back))
      back = Math.max(SIGHT_CLOSE, back - 0.2);
    G.sightB += (back - G.sightB) * Math.min(1, dt * 12);
    const b = G.sightB,
      h = heightFor(b);
    const below = (h) => Math.atan((h + dy) / (b + L));
    const down = (Math.atan(h / b) + below(h)) / 2;
    sightPos.set(G.ball.x - fx * b, ty + h, G.ball.z - fz * b);
    sightLook.set(
      sightPos.x + fx * Math.cos(down),
      sightPos.y - Math.sin(down),
      sightPos.z + fz * Math.cos(down),
    );
    v.position.lerpVectors(chase.position, sightPos, t);
    look.lerpVectors(
      chase.userData.look,
      sightLook.sub(sightPos).multiplyScalar(L).add(sightPos),
      t,
    );
    v.lookAt(look);
  }

  // Where the sun shines from, and how wide its shadows reach.
  function sunOver(x, z, half) {
    view.sun.position.set(x + 12, 22, z + 8);
    view.sun.target.position.set(x, 0, z);
    const sc = view.sun.shadow.camera;
    if (sc.right !== half) {
      sc.left = sc.bottom = -half;
      sc.right = sc.top = half;
      sc.updateProjectionMatrix();
    }
  }

  // The whole-course view of this hole on this screen, worked out once.
  let ovCache = null;
  function overview() {
    const c = view.camera;
    if (ovCache?.hole !== G.hole || ovCache.aspect !== c.aspect)
      ovCache = {
        hole: G.hole,
        aspect: c.aspect,
        v: overheadView(holeBox(G.hole), FOV, c.aspect, G.hole.tee),
      };
    return ovCache.v;
  }

  function idleCamera() {
    const box = holeBox(G.hole);
    const [cx, cz, span] = [box.cx, box.cz, spanOf(box)];
    const a = G.idleT * 0.12;
    const r = span * 0.9 + 9;
    view.camera.position.set(
      cx + Math.cos(a) * r,
      7 + span * 0.25,
      cz + Math.sin(a) * r,
    );
    view.camera.lookAt(cx, 0, cz);
    // A round starts by swooping down from here.
    chase.position.copy(view.camera.position);
    (chase.userData.look ||= new THREE.Vector3()).set(cx, 0, cz);
    sunOver(cx, cz, span / 2 + 10);
  }

  function resize() {
    const wd = w.innerWidth,
      ht = w.innerHeight;
    // Read again each time: the window may have moved to another screen.
    renderer.setPixelRatio(Math.min(w.devicePixelRatio || 1, 2));
    renderer.setSize(wd, ht);
    view.resize(wd, ht);
  }
  w.addEventListener("resize", resize);
  resize();

  // Any tap or key, on the course or a button, starts the sound or brings
  // it back (audio.js); the browser allows it only then.
  for (const type of ["pointerdown", "pointerup", "click", "keydown"])
    doc.addEventListener(type, initAudio, true);

  doc.addEventListener("visibilitychange", () => {
    // Come back to on the title after midnight: the new day's course.
    if (!doc.hidden && newDay() && !$("title").classList.contains("hidden"))
      title();
    if (
      doc.hidden &&
      G.mode &&
      G.mode !== "room" &&
      G.phase !== "over" &&
      G.phase !== "idle"
    )
      // Only ever pauses: hidden while already paused, it stays paused.
      pause();
  });

  // ── Buttons ────────────────────────────────────────────────────────────────
  const click = (id, fn) => $(id).addEventListener("click", fn);
  click("bDaily", () => startRound("daily", { day: today }));
  click("bWeekly", () =>
    startRound("weekly", {
      week: thisWeek,
      holes: WEEKLY_HOLES,
      tour: tourProgress(store, thisWeek),
    }),
  );
  click("bChallenge", () => {
    if (chState === "error") fetchChallenge();
    if (chState !== "ready") return;
    startRound("challenge", {
      day: challenge.day,
      seed: challenge.seed,
      week: challenge.week,
      gen: challenge.gen || 1,
      holes: challenge.holes.length,
    });
  });
  click("bFree", () => showOnly("free"));
  click("fBack", title);
  for (const b of $("fHoles").children)
    b.addEventListener("click", () => {
      for (const o of $("fHoles").children) o.classList.toggle("on", o === b);
    });
  // A code pasted in arrives as itself, whatever came with it (a card's
  // line, a table's backticks); the box's eight characters would cut
  // those short.
  $("fCode").addEventListener("paste", (e) => {
    const text = e.clipboardData?.getData("text") ?? "";
    const seed = findSeedCode(text);
    e.preventDefault();
    $("fCode").value =
      seed === null ? text.trim().slice(0, 8).toUpperCase() : seedCode(seed);
    $("fCode").classList.toggle("bad", seed === null);
  });
  $("fCode").addEventListener("input", () =>
    $("fCode").classList.remove("bad"),
  );
  click("fGo", () => {
    const holes = Number($("fHoles").querySelector(".on")?.dataset.holes) || 9;
    const text = $("fCode").value.trim();
    const code = parseSeedCode(text);
    // A code that isn't one is said so, not quietly swapped for a new course.
    if (text && code === null) {
      $("fCode").classList.add("bad");
      $("fCode").focus();
      return;
    }
    $("fCode").value = "";
    $("fCode").classList.remove("bad");
    startRound("free", { seed: code ?? freshSeed(), holes });
  });
  click("bOnline", () => {
    showOnly(null);
    lobby.open();
  });
  click("onBack", () => {
    lobby.leave();
    lobby.close();
    title();
  });
  click("bSettings", () => {
    labels();
    showOnly("settings");
  });
  click("setBack", title);
  click("bControls", () => showOnly("controls"));
  click("ctBack", title);
  click("bScores", () => openScores());
  click("scBack", title);
  click("bMute", toggleMute);
  click("bMutePause", toggleMute);
  click("bCam", () => {
    store.s.opt.view = store.s.opt.view === "overhead" ? "chase" : "overhead";
    store.save();
    labels();
  });
  click("bView", toggleView);
  // On pointerdown, as Duel Hippo's, so a thumb already on the ball can tap
  // it without waiting for a click.
  $("bAim").addEventListener("pointerdown", (e) => {
    e.preventDefault();
    G.aimLock = !G.aimLock;
    $("bAim").classList.toggle("on", G.aimLock);
  });
  click("bChat", () => {
    const open = $("chatBar").classList.toggle("hidden");
    $("bChat").classList.toggle("on", !open);
  });
  click("bPause", togglePause);
  click("resume", resume);
  click("quit", () => {
    G.paused = false;
    if (G.mode === "room") {
      lobby.leave();
    }
    title();
  });
  click("oShare", share);
  click("oMenu", () => {
    if (G.mode === "room") lobby.leave();
    title();
  });
  click("oAgain", () => {
    if (G.mode === "room") {
      endRound();
      G.mode = null;
      hud(false);
      showOnly(null);
      lobby.backToRoom();
      return;
    }
    const r = G.round;
    startRound(G.mode, {
      day: r.day,
      seed: r.seed,
      week: r.week,
      gen: r.gen,
      holes: r.holes.length,
    });
  });
  const saveInitials = (input, then) => {
    const v = parseInitials($(input).value);
    if (!v) {
      $(input).value = "";
      $(input).placeholder = "A–Z";
      return;
    }
    store.s.initials = v;
    store.save();
    then();
  };
  click("oInitSave", () => saveInitials("oInitials", () => showBoard()));
  click("scSave", () => saveInitials("scInitials", () => openScores()));
  for (const b of $("scKind").querySelectorAll("button"))
    b.addEventListener("click", () => openScores(b.dataset.kind));

  let scoresKind = "daily";
  async function openScores(kind = scoresKind) {
    scoresKind = kind;
    showOnly("scores");
    for (const b of $("scKind").querySelectorAll("button"))
      b.classList.toggle("on", b.dataset.kind === kind);
    const weekly = kind === "weekly";
    $("scTitle").textContent = weekly
      ? `Weekly tour · #${thisWeek}`
      : `Today's board · #${today}`;
    $("scNote").textContent = weekly
      ? "Fewest strokes on this week's tour. Your best round counts."
      : "Fewest strokes on Today's course. Your first round counts.";
    $("scInitials").value = store.s.initials || "";
    const list = $("scList");
    if (!boardBase()) {
      const mine = Object.entries(weekly ? store.s.weeks : store.s.days)
        .sort((a, b) => b[0] - a[0])
        .slice(0, 7);
      list.innerHTML = mine.length
        ? ""
        : `<li class="none">Finish ${weekly ? "a weekly tour" : "Today's course"} and your rounds show here.</li>`;
      for (const [d, r] of mine) {
        const li = doc.createElement("li");
        li.innerHTML = `<span class="rk"></span><span class="nm"></span><em></em><b></b>`;
        li.querySelector(".nm").textContent =
          `${weekly ? "Week" : "Course"} #${d}`;
        li.querySelector("em").textContent = toPar(r.st, r.par);
        li.querySelector("b").textContent = r.st;
        list.append(li);
      }
      $("scMsg").textContent =
        "This build has no board server, so these are your own rounds.";
      return;
    }
    $("scMsg").textContent = "";
    list.innerHTML = `<li class="none">Loading…</li>`;
    try {
      renderBoard(list, await fetchBoard(kind), kind);
    } catch {
      list.innerHTML = `<li class="none">The board can't be reached right now.</li>`;
    }
  }

  function labels() {
    const s = isMuted() ? "off" : "on";
    $("bMute").innerHTML = `<i>Sound</i> ${s}`;
    $("bMutePause").innerHTML = `<i>Sound</i> ${s}`;
    $("bCam").innerHTML =
      `<i>Camera</i> ${store.s.opt.view === "overhead" ? "overhead" : "behind the ball"}`;
  }

  // ── Multi-player ───────────────────────────────────────────────────────────
  const lobby = makeLobby({
    doc,
    store,
    today: () => today,
    onStart: (r) => startRound("room", r),
    onGame,
    onLeft,
    onClosed: (wasPlaying) => {
      if (wasPlaying && G.mode === "room") {
        title();
        showOnly(null);
        lobby.open();
      }
    },
  });

  bindAbout({
    w,
    beforeOpen: () =>
      G.mode && G.mode !== "room" && G.phase !== "over" && (G.paused = true),
    afterClose: () => {
      if ($("pause").classList.contains("hidden") && G.phase !== "over")
        G.paused = false;
    },
  });

  flushPending(store).catch(() => {});
  labels();
  title();
  if (shareId) fetchChallenge();
  // An invitation to a room (lobby.js): to the Multi-player screen, ready to
  // join it. A challenge link wins if a page has both.
  const invitedTo = roomFromQuery(w.location);
  if (invitedTo && !challenge && !shareId) {
    showOnly(null);
    lobby.invited(invitedTo);
  }
  frame();

  const api = {
    G,
    startRound,
    putt,
    title,
    view,
    ballScreen: () => ballScreen(),
    hole: (i) => startHole(i),
    roundOver: () => roundOver(),
  };
  // A handle for the browser play-tests (and a curious developer's console).
  if (env.DEV || /[?&]debug\b/.test(w.location.search)) w.__putt = api;
  return api;
}

const sum = (a) => a.reduce((s, v) => s + v, 0);
const spanOf = (b) => Math.max(b.x1 - b.x0, b.z1 - b.z0);
const hex = (c) => "#" + (c >>> 0).toString(16).padStart(6, "0");
