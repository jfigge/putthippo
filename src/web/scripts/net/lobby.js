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

// lobby.js — the Multi-player screen: make or join a room, see who's in, and
// (the organiser) pick the course and start.
//
// Messages between players, inside the room's `g` envelope:
//
//   {k:"hi", v, name}                 who I am; sent on arrival and to each
//                                     newcomer
//   {k:"setup", course, holes}        the organiser's choice, as it changes
//   {k:"start", seed, day, holes, t} the organiser starts a round; its
//                                     first hole starts at room tick t
//   {k:"ping", n}                     to the organiser: what's the time?
//   {k:"pong", n, t}                  the organiser's room tick, in answer
//   {k:"shot", h, a, p, t}            a putt on hole h, to be struck at the
//                                     hole's tick t — game.js, lockstep.js
//   {k:"fix", h, t, b}                the organiser, once every ball has
//                                     stopped: where each one was at tick t,
//                                     [[seat, x, z, strokes, out]…]
//   {k:"chat", i}                     quick chat: message i of chat.js's
//                                     list, never text — game.js
//   {k:"next", h, t, s}               the organiser: hole h (or the end of
//                                     the round) starts at room tick t; s is
//                                     the hole just played, [[seat, strokes]…]
//
// The organiser is the authority: it keeps the room's clock (net/clock.js)
// and its fixes are where the balls are.
//
// A newer or older build (a different `v`) is told so and kept out of the
// round rather than let in to misbehave.

import { joinRoom, PROTO } from "./room.js";
import { makeClock } from "./clock.js";
import { serverUrl, serverHint } from "./config.js";
import { freshSeed } from "../rng.js";
import { PLAYER_COLORS } from "../constants.js";
import { inviteText, inviteLink } from "../share.js";

const START_TICKS = 180; // a round starts a second and a half after "start"

export function makeLobby({
  doc,
  store,
  today,
  onStart,
  onGame,
  onLeft,
  onClosed,
}) {
  const $ = (id) => doc.getElementById(id);
  const screen = $("online");
  let conn = null;
  const players = new Map(); // seat → {name, v, color}
  const setup = { course: "daily", holes: 9 };
  let playing = false;
  // The room's clock, set from the organiser's answers to our pings.
  let clock = makeClock();
  let pinger = null;
  const pings = new Map(); // n → when we sent it
  let pingN = 0;
  function ping() {
    if (!conn || conn.isOrganiser()) return;
    pings.set(++pingN, clock.now());
    pings.delete(pingN - 8);
    conn.send({ k: "ping", n: pingN }, conn.organiser());
  }

  const say = (text, bad = false) => {
    $("onMsg").textContent = text;
    $("onMsg").classList.toggle("bad", bad);
  };
  const show = (part) => {
    for (const id of ["onMenu", "onEnter", "onRoom"])
      $(id).classList.toggle("hidden", id !== part);
  };
  const myName = () => (store.s.name || "").trim() || "Putter";
  const colorOf = (seat) => PLAYER_COLORS[seat % PLAYER_COLORS.length];

  function open() {
    screen.classList.remove("hidden");
    $("onName").value = store.s.name || "";
    if (conn) {
      show("onRoom");
      render();
      return;
    }
    show("onMenu");
    $("onLink").textContent = "";
    say(
      serverUrl()
        ? ""
        : "This build has no match server, so multi-player is off.",
      !serverUrl(),
    );
    $("onHost").disabled = $("onJoin").disabled = !serverUrl();
  }

  function saveName() {
    store.s.name = $("onName").value.trim().slice(0, 12);
    store.save();
  }

  function connect(code) {
    // Enter held down, or Enter and then Go: one seat, not two.
    if (conn) return;
    saveName();
    say(code ? "Joining…" : "Making a room…");
    conn = joinRoom({ url: serverUrl(), code, onEvent });
  }

  function onEvent(e) {
    if (e.type === "room") {
      players.clear();
      players.set(e.seat, {
        name: myName(),
        v: PROTO,
        color: colorOf(e.seat),
        me: true,
      });
      show("onRoom");
      say("");
      $("onCodeShow").textContent = e.code;
      $("onLink").textContent = e.peers.length
        ? ""
        : "Give your friends this code.";
      conn.send({ k: "hi", v: PROTO, name: myName() });
      // The first in keeps the clock; everyone after asks it the time.
      clock = makeClock();
      clearInterval(pinger);
      pinger = setInterval(ping, 2000);
      ping();
      render();
    } else if (e.type === "peer") {
      conn.send({ k: "hi", v: PROTO, name: myName() }, e.seat);
      if (conn.isOrganiser()) conn.send({ k: "setup", ...setup }, e.seat);
    } else if (e.type === "left") {
      players.delete(e.seat);
      render();
      onLeft(e.seat);
    } else if (e.type === "msg") {
      const m = e.m || {};
      if (m.k === "hi") {
        players.set(e.from, {
          name: String(m.name || "Putter").slice(0, 12),
          v: m.v,
          color: colorOf(e.from),
        });
        if (m.v !== PROTO)
          say(
            "A player has a different version of Putt Hippo; they'll need to update.",
            true,
          );
        render();
      } else if (m.k === "setup" && e.from === conn.organiser()) {
        setup.course = m.course === "free" ? "free" : "daily";
        setup.holes = m.holes === 18 ? 18 : 9;
        render();
      } else if (m.k === "start" && e.from === conn.organiser()) {
        begin(m);
      } else if (m.k === "ping" && conn.isOrganiser()) {
        conn.send({ k: "pong", n: m.n, t: clock.tick() }, e.from);
      } else if (m.k === "pong" && e.from === conn.organiser()) {
        const sent = pings.get(m.n);
        if (sent !== undefined && Number.isFinite(m.t)) {
          pings.delete(m.n);
          clock.heard(m.t, sent);
        }
      } else onGame(e.from, m);
    } else if (e.type === "error") {
      say(e.text + serverHint(), true);
      drop();
      show(conn ? "onRoom" : "onMenu");
    } else if (e.type === "closed") {
      const was = playing;
      drop();
      onClosed(was);
      say("The connection to the room was lost.", true);
      show("onMenu");
    }
  }

  function render() {
    if (!conn) return;
    const boss = conn.isOrganiser();
    for (const b of $("onCourse").children)
      b.classList.toggle("on", b.dataset.course === setup.course);
    for (const b of $("onHoles").children) {
      b.classList.toggle(
        "on",
        Number(b.dataset.holes) ===
          (setup.course === "daily" ? 9 : setup.holes),
      );
      b.disabled = setup.course === "daily";
    }
    $("onCourse").classList.toggle("locked", !boss);
    $("onHoles").classList.toggle("locked", !boss || setup.course === "daily");
    const list = $("onPlayers");
    list.textContent = "";
    for (const seat of conn.room.order) {
      const p = players.get(seat);
      if (!p) continue;
      const li = doc.createElement("li");
      if (p.me) li.className = "mine";
      li.innerHTML = `<span class="rk"></span><span class="nm"><i></i></span><em></em><b></b>`;
      li.querySelector(".nm i").style.background =
        "#" + p.color.toString(16).padStart(6, "0");
      li.querySelector(".nm").append(p.name);
      li.querySelector("em").textContent =
        seat === conn.organiser() ? "organiser" : "";
      list.append(li);
    }
    const n = conn.room.order.length;
    $("onWho").textContent = boss
      ? n > 1
        ? `${n} players. Start when everyone's in.`
        : "Waiting for friends… or start alone."
      : `Waiting for ${players.get(conn.organiser())?.name || "the organiser"} to start.`;
    $("onStart").classList.toggle("hidden", !boss);
  }

  function pick(course, holes) {
    if (!conn?.isOrganiser()) return;
    if (course) setup.course = course;
    if (holes) setup.holes = holes;
    conn.send({ k: "setup", ...setup });
    render();
  }

  // The organiser starts a round, on Today's course or a new one.
  function start() {
    if (!conn?.isOrganiser()) return;
    // The first hole starts a moment from now, so the message is everywhere
    // by then.
    const t = clock.tick() + START_TICKS;
    const m =
      setup.course === "daily"
        ? { k: "start", day: today(), seed: null, holes: 9, t }
        : { k: "start", day: null, seed: freshSeed(), holes: setup.holes, t };
    conn.send(m);
    begin(m);
  }

  function begin(m) {
    playing = true;
    screen.classList.add("hidden");
    onStart({
      day: Number.isInteger(m.day) ? m.day : null,
      seed: Number.isInteger(m.seed) ? m.seed >>> 0 : null,
      holes: m.holes === 18 ? 18 : 9,
      t: Number.isInteger(m.t) ? m.t : clock.tick(),
    });
  }

  function drop() {
    clearInterval(pinger);
    pinger = null;
    conn?.close();
    conn = null;
    playing = false;
    players.clear();
  }

  // Send the room's code to friends: the share sheet on a phone, else the
  // clipboard.
  async function invite() {
    const code = conn?.room.code;
    if (!code) return;
    const w = doc.defaultView;
    const note = (t) => ($("onLink").textContent = t);
    const touch = w?.matchMedia?.("(pointer: coarse)").matches;
    if (touch && w.navigator.share) {
      try {
        await w.navigator.share({ text: inviteText(code) });
        note("Sent.");
        return;
      } catch (e) {
        if (e?.name === "AbortError") return;
      }
    }
    try {
      await w.navigator.clipboard.writeText(inviteText(code));
      note("Copied. Paste it to your friends.");
    } catch {
      note(`Couldn't copy it here: send them ${inviteLink(code)}`);
    }
  }

  $("onHost").addEventListener("click", () => connect(null));
  $("onInvite").addEventListener("click", invite);
  $("onJoin").addEventListener("click", () => {
    saveName();
    show("onEnter");
    say("");
    $("onCode").value = "";
    $("onCode").focus();
  });
  const go = () => {
    const code = $("onCode").value.trim().toUpperCase();
    if (code.length !== 4) return say("A room code is four letters.", true);
    connect(code);
  };
  $("onGo").addEventListener("click", go);
  $("onCode").addEventListener("keydown", (e) => e.key === "Enter" && go());
  $("onName").addEventListener("change", saveName);
  $("onStart").addEventListener("click", start);
  for (const b of $("onCourse").children)
    b.addEventListener("click", () => pick(b.dataset.course));
  for (const b of $("onHoles").children)
    b.addEventListener("click", () => pick(null, Number(b.dataset.holes)));

  return {
    open,
    start,
    // Opened from an invitation's link: straight to joining its room, the
    // code filled in, with a Join to press (and a name to give first, if
    // they want).
    invited(code) {
      open();
      if (conn) return;
      show("onEnter");
      $("onCode").value = code;
      say("");
      $("onLink").textContent = "You've been invited: press Join.";
      $("onGo").focus();
    },
    leave: () => drop(),
    close: () => screen.classList.add("hidden"),
    send: (m) => conn?.send(m),
    // The room's tick now.
    tick: () => clock.tick(),
    organiser: () => conn?.organiser(),
    get on() {
      return !!conn && playing;
    },
    get conn() {
      return conn;
    },
    players,
    seat: () => conn?.room.seat,
    order: () => conn?.room.order || [],
    isOrganiser: () => !!conn?.isOrganiser(),
    organiserName: () =>
      players.get(conn?.organiser())?.name || "the organiser",
    backToRoom() {
      playing = false;
      open();
    },
  };
}
