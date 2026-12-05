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

// physics.js — one putt, rolled out in fixed steps.
//
// The ball lives in the ground plane (x, z); its height is the felt's under
// it (course.js heightAt), and a ramp only adds a pull along its fall line.
// Everything it can hit is a capsule — a segment with a radius — so rails,
// bumper posts (a segment of no length), a spinner's blade and a gate are
// one collision test. Moving obstacles are placed by the hole's clock `k`,
// counted in steps of DT from the hole's start, so a putt struck at the same
// tick from the same spot with the same angle and power rolls the same way
// every time on the same machine. Across machines Math.sin may differ in its
// last bit, which is why a finished putt also travels with where it stopped
// (share.js, net/room.js): the replay is for show, the rest is the truth.

import {
  TILE,
  BALL_R,
  CUP_R,
  V_MAX,
  G,
  ROLL,
  DRAG,
  SAND,
  E_WALL,
  E_BUMPER,
  E_BALL,
  CAPTURE,
  PULL,
  STOP,
  DT,
  MAX_TICKS,
  MIN_POWER,
  Q_ANGLE,
  Q_POWER,
  MAX_STROKES,
  STEP_H,
  WALL_H,
  WALL_R,
  HOP,
  E_LAND,
  LAND_KEEP,
  GRASS_Y,
  CHASM_FALL,
  WATER_DRAG,
} from "./constants.js";
import {
  tileAt,
  slopeAt,
  heightAt,
  feltOf,
  gapAt,
  bumpy,
  spinnerAngle,
  gateOffset,
  sailDown,
  offBridge,
  blimpAt,
  beltAt,
  flagAt,
  lampAngle,
  jawAt,
  HIPPO,
  LOOP,
  DOOR_W,
  STRUCT_FRONT,
  STRUCT_BACK,
  FACE_R,
  LIGHTHOUSE,
  BOWL,
  ERUPT,
  BELT,
} from "./course.js";

// The ways a putt can end that cost a stroke and put the ball back where it
// was putted from: in the water, off a bridge, into a jump's chasm, or out
// of bounds (over a rail, through the air).
export const penalty = (result) =>
  result === "water" ||
  result === "fell" ||
  result === "chasm" ||
  result === "out";

// How fast a ball let go from the lighthouse's lamp flies, so that it lands
// LIGHTHOUSE.land from the tower's middle.
const LAMP_V =
  (LIGHTHOUSE.land - LIGHTHOUSE.out) / Math.sqrt((2 * LIGHTHOUSE.top) / G);

// A shot as it is struck and sent: angle and power rounded, so the sender
// and everyone replaying it start from the very same numbers.
export function quantise(angle, power) {
  const p = Math.max(MIN_POWER, Math.min(1, power));
  return {
    a: Math.round(angle * Q_ANGLE) / Q_ANGLE,
    p: Math.round(p * Q_POWER) / Q_POWER,
  };
}

// How far a ball struck at speed v rolls on flat felt, slowed by ROLL and
// by DRAG·speed: the integral of v dv / (ROLL + DRAG·v).
const flatRoll = (v) =>
  v / DRAG - (ROLL / (DRAG * DRAG)) * Math.log(1 + (DRAG * v) / ROLL);
const FULL_ROLL = flatRoll(V_MAX);

// The power meter is a share of a full putt's roll on the flat: half the
// meter rolls half as far. Struck speed alone made the short end feel weak,
// since distance grows nearly as its square (a fifth of full speed rolls a
// twelfth as far). This only reads the player's input: what is struck and
// sent is still p (quantise), so links, rooms and replays are untouched.
export function powerFor(meter) {
  const m = Math.max(0, Math.min(1, meter));
  if (m === 0 || m === 1) return m;
  let lo = 0,
    hi = V_MAX;
  for (let n = 0; n < 40; n++) {
    const v = (lo + hi) / 2;
    if (flatRoll(v) < m * FULL_ROLL) lo = v;
    else hi = v;
  }
  return (lo + hi) / 2 / V_MAX;
}

// A ball at rest at (x, z), ready to be struck.
export const ballAt = (x, z) => ({ x, z, vx: 0, vz: 0, moving: false });

// Strike `ball` with shot {a, p} at hole tick `k`. Returns the putt in
// flight: step() it until `done`.
// Is the flagstick in for a putt from (ball)? On a course whose pin is
// solid, it is unless the ball lies on the cup's own square, where it's
// taken out, as on a green.
export const pinIn = (hole, ball) =>
  !!hole.pin && tileAt(hole, ball.x, ball.z) !== hole.tiles.at(-1);

export function strike(hole, ball, shot, k) {
  const v = shot.p * V_MAX;
  return {
    hole,
    x: ball.x,
    z: ball.z,
    vx: Math.cos(shot.a) * v,
    vz: Math.sin(shot.a) * v,
    from: { x: ball.x, z: ball.z },
    k,
    ticks: 0,
    done: false,
    result: null, // "rest" | "cup" | "lost" | a penalty() one
    tunnel: null, // inside a structure: {exit, left} until it comes out
    ride: null, // aboard the blimp: {until} the tick it reaches the far side
    air: false, // in flight: y is the ball's foot, vy its climb
    y: 0,
    vy: 0,
    wet: false, // skimming over water
    over: false, // has flown over a rail: out of bounds wherever it lands
    pin: pinIn(hole, ball), // the flagstick is in, to be hit
    hits: [], // what it struck this step, for sounds: "wall" | "bumper" | …
  };
}

// Everything the ball can hit at tick k, in a fixed order: the rails, the
// blimp's barrier and ledge, a windmill's sail, every post, then the
// spinners and gates where the clock puts them, each with the surface
// velocity of the point nearest the ball, for a moving obstacle's kick.
function hitAll(putt, hole, k) {
  const fixed = fixedOf(hole);
  hitFixed(putt, fixed.walls);
  for (const c of gates(hole, k)) collide(putt, c);
  hitFixed(putt, fixed.posts);
  for (const c of blades(hole, k)) collide(putt, c);
  if (putt.pin) collide(putt, pinOf(hole));
}

// The flagstick, as drawn (scene.js): thin, 2.3 tall, and dead, a ball off
// it keeping little of its pace, so a ball that strikes it often drops.
const PIN = { r: 0.02, h: 2.3, e: 0.3 };
const pins = new WeakMap();
function pinOf(hole) {
  let c = pins.get(hole);
  if (!c) {
    const { x, z } = hole.cup;
    c = { ax: x, az: z, bx: x, bz: z, r: PIN.r, kind: "pin", e: PIN.e };
    c.top = heightAt(hole, x, z) + PIN.h;
    pins.set(hole, c);
  }
  return c;
}
// Only the ones near enough to touch: a box round each, grown by its radius
// and the ball's. (collide() would find the rest out of reach anyway.)
function hitFixed(putt, list) {
  for (const c of list)
    if (putt.x >= c.x0 && putt.x <= c.x1 && putt.z >= c.z0 && putt.z <= c.z1)
      collide(putt, c);
}

// The blimp's barrier and ledge, and a windmill's sail when it is down.
// (Tall, all of them: no `top`, so a ball in the air hits them too.)
function* gates(hole, k) {
  const b = hole.blimp;
  if (b) {
    const t = hole.tiles[b.tile];
    const cr = [-b.dir[1], b.dir[0]];
    const ex = (s) => {
      const tx = t.cx + b.dir[0] * TILE_HALF,
        tz = t.cz + b.dir[1] * TILE_HALF;
      return [tx + cr[0] * s, tz + cr[1] * s];
    };
    // The barrier across the ramp's mouth, down while the blimp is away.
    if (blimpAt(b, k).leg !== "dock") {
      const [ax, az] = ex(b.c - b.ramp.half - 0.02),
        [bx, bz] = ex(b.c + b.ramp.half + 0.02);
      yield { ax, az, bx, bz, r: 0.06, kind: "wall", e: E_WALL };
    }
    // The ledge out of the corner: open going down, a wall coming back.
    const f = b.flap.dir,
      fc = [-f[1], f[0]];
    const mx = t.cx + f[0] * TILE_HALF,
      mz = t.cz + f[1] * TILE_HALF;
    yield {
      ax: mx - fc[0] * TILE_HALF,
      az: mz - fc[1] * TILE_HALF,
      bx: mx + fc[0] * TILE_HALF,
      bz: mz + fc[1] * TILE_HALF,
      r: 0.08,
      kind: "wall",
      e: E_WALL,
      oneWay: f,
    };
  }
  for (const st of hole.structures || []) {
    // A hippo's muzzle, shut: a bumper on its door's line, thick enough
    // that nothing reaches the door behind it.
    if (st.jaw && !jawAt(st.jaw, k).open) {
      const a = STRUCT_FRONT,
        h = HIPPO.half;
      yield {
        ax: st.x + st.dir[0] * a - st.cross[0] * h,
        az: st.z + st.dir[1] * a - st.cross[1] * h,
        bx: st.x + st.dir[0] * a + st.cross[0] * h,
        bz: st.z + st.dir[1] * a + st.cross[1] * h,
        r: HIPPO.r,
        kind: "hippo",
        e: E_BUMPER,
      };
    }
    // A windmill's sail, down across its middle door.
    if (!st.blades || !sailDown(st.blades, k, DT)) continue;
    const a = STRUCT_FRONT - 0.14,
      h = DOOR_W / 2;
    yield {
      ax: st.x + st.dir[0] * a - st.cross[0] * h,
      az: st.z + st.dir[1] * a - st.cross[1] * h,
      bx: st.x + st.dir[0] * a + st.cross[0] * h,
      bz: st.z + st.dir[1] * a + st.cross[1] * h,
      r: 0.05,
      kind: "sail",
      e: E_WALL,
    };
  }
}

// The spinners' blades and the sliding gates.
function* blades(hole, k) {
  for (const s of hole.spinners) {
    const th = spinnerAngle(s, k, DT);
    const top = heightAt(hole, s.x, s.z) + 0.21;
    const c = Math.cos(th) * s.half,
      n = Math.sin(th) * s.half;
    yield {
      ax: s.x - c,
      az: s.z - n,
      bx: s.x + c,
      bz: s.z + n,
      r: s.r,
      kind: "spinner",
      e: E_WALL,
      spin: s,
      top,
    };
  }
  for (const g of hole.gates) {
    const off = gateOffset(g, k, DT);
    const cx = g.x + g.axis[0] * off,
      cz = g.z + g.axis[1] * off;
    const vel = g.amp * g.w * Math.cos(g.phase + g.w * k * DT);
    const top = heightAt(hole, g.x, g.z) + 0.3;
    yield {
      ax: cx - g.axis[0] * g.half,
      az: cz - g.axis[1] * g.half,
      bx: cx + g.axis[0] * g.half,
      bz: cz + g.axis[1] * g.half,
      r: g.r,
      kind: "gate",
      e: E_WALL,
      vx: g.axis[0] * vel,
      vz: g.axis[1] * vel,
      top,
    };
  }
}

const TILE_HALF = TILE / 2;

// The capsules that never move — rails, structure walls and posts — made
// once a hole rather than every step. Kept off the hole object's own keys
// (a WeakMap), so a course's JSON, and its pinned hash, are untouched.
const FIXED = new WeakMap();
function fixedOf(hole) {
  let f = FIXED.get(hole);
  if (f) return f;
  const boxed = (c) => {
    const m = c.r + BALL_R + 1e-6;
    return {
      ...c,
      x0: Math.min(c.ax, c.bx) - m,
      x1: Math.max(c.ax, c.bx) + m,
      z0: Math.min(c.az, c.bz) - m,
      z1: Math.max(c.az, c.bz) + m,
    };
  };
  // How high each stands, for a ball in the air: a rail its height above
  // the felt it guards; a face that says (the lighthouse's) its own; the
  // other buildings' walls, all the way up.
  const topOf = (w) => {
    const t = hole.tiles[w.tile];
    if (!t) return Infinity;
    if (w.h !== undefined) return t.level * STEP_H + w.h;
    if (w.deck || w.r !== WALL_R) return Infinity;
    return Math.max(feltOf(t, w.ax, w.az), feltOf(t, w.bx, w.bz)) + WALL_H;
  };
  f = {
    walls: [
      ...hole.walls.map((w) => ({ ...w, rail: true })),
      ...(hole.faces || []),
    ].map((w) => boxed({ ...w, kind: "wall", e: E_WALL, top: topOf(w) })),
    posts: hole.bumpers.map((b) =>
      boxed({
        ax: b.x,
        az: b.z,
        bx: b.x,
        bz: b.z,
        r: b.r,
        kind: b.hub ? "wall" : "bumper",
        e: b.hub ? E_WALL : E_BUMPER,
        top: heightAt(hole, b.x, b.z) + (b.hub ? 0.46 : 0.32),
      }),
    ),
  };
  joinUp(f.walls);
  FIXED.set(hole, f);
  return f;
}

// Where one wall runs straight on into another (a rail from tile to tile,
// a face along a building's front), the end they share is no end: a ball
// meeting the wall there meets it flat, not the rounded end of either,
// which would turn it off at an angle. Marked on each such end (aJoin,
// bJoin) for collide().
function joinUp(walls) {
  const near = (x0, z0, x1, z1) => Math.abs(x0 - x1) + Math.abs(z0 - z1) < 1e-6;
  for (const w of walls)
    for (const v of walls) {
      if (v === w || v.r !== w.r) continue;
      const ex = w.bx - w.ax,
        ez = w.bz - w.az,
        fx = v.bx - v.ax,
        fz = v.bz - v.az;
      const len = Math.hypot(ex, ez) * Math.hypot(fx, fz);
      if (!len || Math.abs(ex * fz - ez * fx) > 1e-9 * len) continue;
      // Joined end to end, v running on beyond w's end, not back over it.
      for (const [x, z, ox, oz] of [
        [v.ax, v.az, v.bx, v.bz],
        [v.bx, v.bz, v.ax, v.az],
      ]) {
        // From the shared end, v's far end lies on the side away from w.
        const away = (px, pz, qx, qz) =>
          (ox - x) * (px - qx) + (oz - z) * (pz - qz) > 0;
        if (near(w.ax, w.az, x, z) && away(w.ax, w.az, w.bx, w.bz))
          w.aJoin = true;
        if (near(w.bx, w.bz, x, z) && away(w.bx, w.bz, w.ax, w.az))
          w.bJoin = true;
      }
    }
}

const inside = (list, x, z) =>
  list.some((c) => (x - c.x) ** 2 + (z - c.z) ** 2 < c.r * c.r);
// The spinner whose blade sweeps where a ball lies, if any: inside its
// reach, short of the very edge, where a ball the tip has just pushed out
// stands and is clear of it.
const sweeper = (h, x, z) =>
  h.spinners.find(
    (s) =>
      (x - s.x) ** 2 + (z - s.z) ** 2 < (s.half + s.r + BALL_R - 0.01) ** 2,
  );
const pool = (h, x, z) =>
  h.waters.find((c) => (x - c.x) ** 2 + (z - c.z) ** 2 < c.r * c.r);

// One step of DT. Mutates and returns the putt.
export function step(putt) {
  if (putt.done) return putt;
  if (move(putt)) settle(putt);
  return putt;
}

// The first half of a step: the ball rolls, and hits what it hits. False
// if it is out of play for the step (aboard the blimp, inside a structure,
// or just through a door), so there is nothing to settle.
function move(putt) {
  const h = putt.hole;
  const k = putt.k + putt.ticks;
  putt.hits.length = 0;

  // Aboard the blimp: carried until it reaches the far side, then set down.
  if (putt.ride) {
    putt.ticks++;
    const b = h.blimp;
    const at = blimpAt(b, k + 1);
    putt.x = at.x;
    putt.z = at.z;
    if (k + 1 >= putt.ride.until) {
      putt.ride = null;
      putt.x = b.drop.x;
      putt.z = b.drop.z;
      putt.vx = b.push[0] * 1.4;
      putt.vz = b.push[1] * 1.4;
      putt.hits.push("drop");
    }
    return false;
  }

  // Inside a structure: nothing to see until it comes out of its exit.
  if (putt.tunnel) {
    putt.ticks++;
    if (--putt.tunnel.left > 0) return false;
    emerge(putt);
    return false;
  }

  if (putt.air) {
    fly(putt, k);
    putt.ticks++;
    return true;
  }

  // Gravity down a ramp, then rolling resistance against the motion. On
  // rollers and moguls the other way about, and the resistance fading as
  // the ball comes to a stop, so the felt can't hold a ball on a crest or
  // its shoulder: it always rolls down into a trough.
  const [sx, sz] = slopeAt(h, putt.x, putt.z);
  const lumpy = bumpy(tileAt(h, putt.x, putt.z));
  if (!lumpy) {
    putt.vx += sx * G * DT;
    putt.vz += sz * G * DT;
  }
  // A belt grips a ball that rolls onto it and carries it straight along,
  // at the belt's speed plus the ball's own along it as it came on
  // (course.js BELT), and out of its end; never slower than BELT.least,
  // either way, so it can't hang on the belt. Only a putt that has met a
  // belt carries the key, so others' JSON (and the lockstep's copies) are
  // as they were.
  const belt = beltAt(h, putt.x, putt.z);
  if (belt && !putt.belt) {
    const own = putt.vx * belt.dir[0] + putt.vz * belt.dir[1];
    let on = belt.speed + own;
    if (Math.abs(on) < BELT.least) on = BELT.least;
    putt.belt = on;
    putt.hits.push("belt");
  } else if (!belt && putt.belt) putt.belt = 0;
  if (belt) {
    const tx = belt.dir[0] * putt.belt,
      tz = belt.dir[1] * putt.belt;
    putt.vx += (tx - putt.vx) * BELT.grip;
    putt.vz += (tz - putt.vz) * BELT.grip;
  }
  let speed = Math.hypot(putt.vx, putt.vz);
  const wet = pool(h, putt.x, putt.z);
  const roll =
    ROLL *
    (inside(h.sands, putt.x, putt.z) ? SAND : 1) *
    (wet?.skim ? WATER_DRAG : 1);
  if (speed > 0 && !belt) {
    const lose =
      ((lumpy ? roll * Math.min(1, speed / STOP) : roll) + DRAG * speed) * DT;
    const k2 = speed > lose ? (speed - lose) / speed : 0;
    putt.vx *= k2;
    putt.vz *= k2;
    speed *= k2;
  }
  if (lumpy) {
    putt.vx += sx * G * DT;
    putt.vz += sz * G * DT;
    speed = Math.hypot(putt.vx, putt.vz);
  }

  // The cup's lip draws a slow ball the last little way.
  const cdx = h.cup.x - putt.x,
    cdz = h.cup.z - putt.z;
  const cd = Math.hypot(cdx, cdz);
  if (cd < CUP_R * 1.6 && cd > 1e-6 && speed < CAPTURE) {
    putt.vx += (cdx / cd) * PULL * DT;
    putt.vz += (cdz / cd) * PULL * DT;
  }

  // Skimming onto water, fast enough to cross it: a splash to hear.
  if (wet?.skim && !putt.wet && speed > wet.skim) putt.hits.push("skim");
  putt.wet = !!wet;

  const y0 = heightAt(h, putt.x, putt.z);
  putt.x += putt.vx * DT;
  putt.z += putt.vz * DT;

  // Over a jump's lip (or back off the chasm's far edge): into the air,
  // climbing as the kicker had it climbing.
  if (gapAt(h, putt.x, putt.z)) {
    putt.air = true;
    putt.y = y0;
    putt.vy = -(sx * putt.vx + sz * putt.vz);
    putt.wet = false;
    putt.hits.push("jump");
    putt.ticks++;
    return true;
  }

  // Over a crest of rollers or moguls faster than the felt falls away
  // beneath it (v² × its curve > G): off the ground, as thrown. Only bumpy
  // felt is asked, so ramps' and bridges' putts roll as they always have.
  if (bumpy(tileAt(h, putt.x, putt.z))) {
    const vy = -(sx * putt.vx + sz * putt.vz);
    const y = y0 + vy * DT;
    if (heightAt(h, putt.x, putt.z) < y - (G * DT * DT) / 2 - 1e-5) {
      putt.air = true;
      putt.y = y;
      putt.vy = vy;
      putt.wet = false;
      putt.hits.push("hop");
      putt.ticks++;
      return true;
    }
  }

  hitAll(putt, h, k);
  if (
    enterDoor(putt) ||
    enterPipe(putt) ||
    enterVolcano(putt) ||
    enterLoop(putt) ||
    board(putt, k)
  ) {
    putt.ticks++;
    return false;
  }

  putt.ticks++;
  putt.flat = sx === 0 && sz === 0;
  return true;
}

// A step in the air: gravity, and nothing to roll on. It comes down on the
// felt if it falls onto it from above; one that meets a tile's side below
// its felt (the chasm's far wall) is knocked back, and keeps falling.
function fly(putt, k) {
  const h = putt.hole;
  const px = putt.x,
    pz = putt.z,
    py = putt.y;
  putt.vy -= G * DT;
  putt.x += putt.vx * DT;
  putt.z += putt.vz * DT;
  putt.y += putt.vy * DT;
  putt.flat = false;
  hitAll(putt, h, k);
  // Over a rail is out of bounds, wherever it comes down: even on the lane
  // further on. (The lighthouse's harbour wall is no rail: over it is the
  // way on.)
  if (!putt.over)
    for (const w of fixedOf(h).walls)
      if (w.rail && crosses(px, pz, putt.x, putt.z, w)) putt.over = true;
  const t = tileAt(h, putt.x, putt.z);
  if (!t || gapAt(h, putt.x, putt.z)) return;
  const fy = feltOf(t, putt.x, putt.z);
  if (putt.y > fy) return;
  if (bumpy(t)) return touchDown(putt, h);
  if (py < fy - 0.05) {
    putt.x = px;
    putt.z = pz;
    putt.vx *= -0.3;
    putt.vz *= -0.3;
    putt.hits.push("wall");
    return;
  }
  putt.y = fy;
  putt.hits.push("land");
  if (-putt.vy > HOP && !putt.over) {
    putt.vy = -putt.vy * E_LAND;
    putt.vx *= LAND_KEEP;
    putt.vz *= LAND_KEEP;
    return;
  }
  putt.air = false;
  putt.vy = 0;
  putt.vx *= LAND_KEEP;
  putt.vz *= LAND_KEEP;
}

// Is the ball at the bottom of a dip in the felt (nowhere lower just round
// it)?
function trough(h, putt) {
  const y = heightAt(h, putt.x, putt.z);
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const x = putt.x + Math.cos(a) * 0.04,
      z = putt.z + Math.sin(a) * 0.04;
    if (tileAt(h, x, z) && heightAt(h, x, z) < y - 1e-4) return false;
  }
  return true;
}

// Down onto rollers or moguls, whose felt slopes: what counts is how fast it
// meets the felt, not how fast it falls, so a ball skimming a crest's far
// side comes down on it softly and keeps its pace.
function touchDown(putt, h) {
  const t = tileAt(h, putt.x, putt.z);
  const [sx, sz] = slopeAt(h, putt.x, putt.z);
  const vf = -(sx * putt.vx + sz * putt.vz); // the felt's own climb under it
  const into = vf - putt.vy;
  putt.y = feltOf(t, putt.x, putt.z);
  if (into > 0.4) putt.hits.push("land");
  if (into > HOP && !putt.over) {
    putt.vy = vf + into * E_LAND;
    putt.vx *= LAND_KEEP;
    putt.vz *= LAND_KEEP;
    return;
  }
  const keep = 1 - (1 - LAND_KEEP) * Math.min(1, Math.max(0, into) / HOP);
  putt.air = false;
  putt.vy = 0;
  putt.vx *= keep;
  putt.vz *= keep;
}

// Does the step from (ax, az) to (bx, bz) cross capsule c's line?
function crosses(ax, az, bx, bz, c) {
  const side = (px, pz, qx, qz, rx, rz) =>
    Math.sign((qx - px) * (rz - pz) - (qz - pz) * (rx - px));
  return (
    side(c.ax, c.az, c.bx, c.bz, ax, az) *
      side(c.ax, c.az, c.bx, c.bz, bx, bz) <
      0 &&
    side(ax, az, bx, bz, c.ax, c.az) * side(ax, az, bx, bz, c.bx, c.bz) < 0
  );
}

// The second half: has it dropped, gone in the water, off the lane, or
// stopped?
function settle(putt) {
  const h = putt.hole;
  const speed = Math.hypot(putt.vx, putt.vz);
  const flat = putt.flat;
  if (putt.over && !putt.air)
    return finish(putt, "out", putt.from.x, putt.from.z);
  if (putt.air) {
    // Down into a jump's chasm, or onto the grass beyond the rails.
    const t = tileAt(h, putt.x, putt.z);
    if (t && putt.y < feltOf(t, putt.x, putt.z) - CHASM_FALL)
      return finish(
        putt,
        gapAt(h, putt.x, putt.z) ? "chasm" : "out",
        putt.from.x,
        putt.from.z,
      );
    if (!t && putt.y <= GRASS_Y)
      return finish(putt, "out", putt.from.x, putt.from.z);
    if (putt.ticks >= MAX_TICKS)
      return finish(putt, "lost", putt.from.x, putt.from.z);
    return putt;
  }
  if (
    Math.hypot(h.cup.x - putt.x, h.cup.z - putt.z) < CUP_R - BALL_R * 0.35 &&
    speed < CAPTURE
  )
    return finish(putt, "cup", h.cup.x, h.cup.z);
  if (offBridge(h, putt.x, putt.z))
    return finish(putt, "fell", putt.from.x, putt.from.z);
  const wet = pool(h, putt.x, putt.z);
  if (wet && !(wet.skim && speed > wet.skim))
    return finish(putt, "water", putt.from.x, putt.from.z);
  if (!tileAt(h, putt.x, putt.z))
    return finish(putt, "lost", putt.from.x, putt.from.z);
  // Stopped where a spinner's blade sweeps, it isn't at rest: the blade
  // will come round and hit it, so it stays in play until it's knocked
  // out of reach. A ball the blade can't move (jammed against a rail by
  // it) is at rest once the blade has gone half round, both ends past it.
  // Off the flat, it's at rest once it has stayed put for half a second:
  // held on a slope against a rail, or come to the bottom of a trough.
  // On a belt it is never at rest, however slow over the ground: the belt
  // is about to carry it.
  if (speed < STOP && !putt.belt) {
    const s = sweeper(h, putt.x, putt.z);
    if (!putt.held) [putt.hx, putt.hz] = [putt.x, putt.z];
    putt.held = (putt.held || 0) + 1;
    const wait = s ? Math.PI / Math.abs(s.w) / DT + 1 : flat ? 0 : 60;
    if (putt.held > wait) {
      const still = Math.hypot(putt.x - putt.hx, putt.z - putt.hz) < 0.01;
      // On rollers and moguls, only in a trough: a ball creeping off a
      // crest is still going.
      const settled = !bumpy(tileAt(h, putt.x, putt.z)) || trough(h, putt);
      if (s || flat || (still && settled))
        return finish(putt, "rest", putt.x, putt.z);
      putt.held = 0;
    }
  } else putt.held = 0;
  if (putt.ticks >= MAX_TICKS) return finish(putt, "rest", putt.x, putt.z);
  return putt;
}

// Up the ramp and into the gondola, if the blimp is docked: the ball's
// centre crosses the rail's line inside the ramp's width, going out.
function board(putt, k) {
  const b = putt.hole.blimp;
  if (!b) return false;
  const t = putt.hole.tiles[b.tile];
  const rx = putt.x - t.cx,
    rz = putt.z - t.cz;
  const a = rx * b.dir[0] + rz * b.dir[1];
  const c = rx * -b.dir[1] + rz * b.dir[0];
  if (
    a < TILE_HALF - 0.16 ||
    a > TILE_HALF + 0.5 ||
    Math.abs(c - b.c) > b.ramp.half
  )
    return false;
  if (putt.vx * b.dir[0] + putt.vz * b.dir[1] <= 0) return false;
  const at = blimpAt(b, k);
  if (at.leg !== "dock") return false;
  putt.ride = { until: k + at.toFar };
  putt.x = at.x;
  putt.z = at.z;
  putt.vx = putt.vz = 0;
  putt.hits.push("aboard");
  return true;
}

// Through a doorway? The ball crosses the door wall's line inside a door's
// width, moving inward, and is swallowed.
function enterDoor(putt) {
  for (const st of putt.hole.structures || []) {
    const rx = putt.x - st.x,
      rz = putt.z - st.z;
    const along = rx * st.dir[0] + rz * st.dir[1];
    if (along < STRUCT_FRONT - BALL_R * 0.25 || along > STRUCT_FRONT + 0.5)
      continue;
    if (putt.vx * st.dir[0] + putt.vz * st.dir[1] <= 0) continue;
    const c = rx * st.cross[0] + rz * st.cross[1];
    for (const d of st.doors) {
      if (Math.abs(c - d.c) > DOOR_W / 2 - FACE_R) continue;
      putt.tunnel = {
        st,
        exit: d.exit,
        left: d.exit.ticks,
        speed: Math.hypot(putt.vx, putt.vz),
        k: putt.k + putt.ticks,
      };
      putt.x = st.x + st.dir[0] * (STRUCT_FRONT + 0.3) + st.cross[0] * d.c;
      putt.z = st.z + st.dir[1] * (STRUCT_FRONT + 0.3) + st.cross[1] * d.c;
      putt.vx = putt.vz = 0;
      putt.hits.push(st.jaw ? "gulp" : "in");
      return true;
    }
  }
  return false;
}

// Into a tunnel pipe's mouth (third generator): as through a door, the
// ball crosses the mouth's line inside it, moving in, and is swallowed.
function enterPipe(putt) {
  for (const p of putt.hole.pipes || []) {
    const rx = putt.x - p.x,
      rz = putt.z - p.z;
    const along = rx * p.dir[0] + rz * p.dir[1];
    if (along < -BALL_R * 0.25 || along > 0.5) continue;
    if (putt.vx * p.dir[0] + putt.vz * p.dir[1] <= 0) continue;
    const c = rx * p.cross[0] + rz * p.cross[1];
    if (Math.abs(c) > p.half - FACE_R) continue;
    putt.tunnel = {
      st: null,
      exit: p.exit,
      left: p.exit.ticks,
      speed: Math.hypot(putt.vx, putt.vz),
      k: putt.k + putt.ticks,
    };
    putt.x = p.x + p.dir[0] * 0.3 + p.cross[0] * c;
    putt.z = p.z + p.dir[1] * 0.3 + p.cross[1] * c;
    putt.vx = putt.vz = 0;
    putt.hits.push("in");
    return true;
  }
  return false;
}

// Down a volcano's crater (third generator): rolling into its middle, the
// ball goes in, to be thrown out when the volcano erupts (emerge).
function enterVolcano(putt) {
  const t = tileAt(putt.hole, putt.x, putt.z);
  const v = t?.bowl;
  if (v?.kind !== "volcano") return false;
  if (Math.hypot(putt.x - v.x, putt.z - v.z) > v.r * BOWL.crater * 0.5)
    return false;
  putt.tunnel = {
    st: null,
    exit: { kind: "volcano", v, ticks: ERUPT.wait },
    left: ERUPT.wait,
    speed: 0,
    k: putt.k + putt.ticks,
  };
  putt.x = v.x;
  putt.z = v.z;
  putt.vx = putt.vz = 0;
  putt.hits.push("in");
  return true;
}

// Into a loop-the-loop's mouth (fourth generator), going on or coming back:
// as through a door. Over the top the track must still press on the ball,
// which takes speed² ≥ 5 × G × the loop's radius at the bottom (G to hold
// it at the top, and 4 to have climbed there); slower, it runs part way up
// and rolls back out of the mouth it went in by.
function enterLoop(putt) {
  for (const l of putt.hole.loops || []) {
    const fwd = putt.vx * l.dir[0] + putt.vz * l.dir[1];
    if (fwd === 0) continue;
    const s = fwd > 0 ? 1 : -1;
    const rx = putt.x - l.x,
      rz = putt.z - l.z;
    // Past the mouth it is heading for, and inside it.
    const deep = s * (rx * l.dir[0] + rz * l.dir[1]) - LOOP.mouth;
    if (deep < -BALL_R * 0.25 || deep > 0.5) continue;
    const mid = -s * l.side * LOOP.aside;
    const c = rx * l.cross[0] + rz * l.cross[1];
    if (Math.abs(c - mid) > LOOP.half - FACE_R) continue;
    const v = s * fwd;
    const ok = v * v >= 5 * G * l.r;
    const round = 2 * Math.PI * l.r,
      len = round - 2 * LOOP.mouth;
    // How far up it gets, as an angle round the loop (never over the top),
    // and so how far along the track.
    const up = Math.acos(Math.max(-0.6, 1 - (v * v) / (2 * G * l.r)));
    const ticks = ok
      ? Math.max(30, Math.min(110, Math.round((len / (0.7 * v)) * 120)))
      : Math.max(30, Math.min(150, Math.round(((2.4 * v) / G) * 120) + 20));
    putt.tunnel = {
      st: null,
      exit: {
        kind: "loop",
        l,
        s,
        ok,
        ticks,
        peak: (-LOOP.mouth + l.r * up) / len,
      },
      left: ticks,
      speed: v,
      k: putt.k + putt.ticks,
    };
    putt.x = l.x + l.dir[0] * s * LOOP.mouth + l.cross[0] * mid;
    putt.z = l.z + l.dir[1] * s * LOOP.mouth + l.cross[1] * mid;
    putt.vx = putt.vz = 0;
    putt.hits.push("loop");
    return true;
  }
  return false;
}

// Out of the exit the door leads to: the back wall, onwards, or a pipe in
// an earlier rail, backwards. It keeps most of its pace, and always enough
// to clear the exit.
function emerge(putt) {
  const { st, exit, speed, k } = putt.tunnel;
  putt.tunnel = null;
  const v = Math.max(3.2, Math.min(9, speed * 0.8));
  if (exit.kind === "lamp") {
    // Up the stairs and out of the lamp, the way it was pointing as the
    // ball went in the door: so the beam, when you get the ball there,
    // shows where it will land.
    const th = lampAngle(st.lamp, k, DT);
    const c = Math.cos(th),
      s = Math.sin(th);
    const tile = putt.hole.tiles[st.tile];
    putt.x = st.tower.x + c * LIGHTHOUSE.out;
    putt.z = st.tower.z + s * LIGHTHOUSE.out;
    putt.air = true;
    putt.y = tile.level * STEP_H + LIGHTHOUSE.top;
    putt.vy = 0;
    putt.vx = c * LAMP_V;
    putt.vz = s * LAMP_V;
    putt.hits.push("lamp");
    return;
  }
  if (exit.kind === "cannons") {
    // Boom: out of whichever cannon the entry tick picks, hard; or, under a
    // flag, one on the side it says (black: onwards; red: back at you).
    let guns = exit.cannons;
    if (exit.flag) {
      const side = flagAt(exit.flag, putt.hole.seed, k).jolly ? 1 : -1;
      guns = guns.filter((g) => g.side === side);
    }
    const gun = guns[pick(putt.hole.seed, k, guns.length)];
    const a =
      gun.side > 0
        ? STRUCT_BACK + FACE_R + BALL_R + 0.06
        : STRUCT_FRONT - FACE_R - BALL_R - 0.06;
    putt.x = st.x + st.dir[0] * a + st.cross[0] * gun.c;
    putt.z = st.z + st.dir[1] * a + st.cross[1] * gun.c;
    putt.vx = st.dir[0] * gun.side * 8.5;
    putt.vz = st.dir[1] * gun.side * 8.5;
    putt.cannon = { st, gun };
    putt.hits.push("cannon");
    return;
  }
  if (exit.kind === "volcano") {
    // The eruption: up out of the crater and away, whichever way the hole
    // and the tick it went in say, as random to look at as a cannon's.
    const { v } = exit;
    const th = (pick(putt.hole.seed ^ 0x701ca40, k, 3600) / 3600) * 2 * Math.PI;
    const flight = (2 * ERUPT.rise) / G;
    const vh = ERUPT.throw / flight;
    putt.x = v.x;
    putt.z = v.z;
    putt.air = true;
    putt.y = heightAt(putt.hole, v.x, v.z) + 0.05;
    putt.vy = ERUPT.rise;
    putt.vx = Math.cos(th) * vh;
    putt.vz = Math.sin(th) * vh;
    putt.hits.push("erupt");
    return;
  }
  if (exit.kind === "loop") {
    // Round and out of the far mouth, on the way it was going; or back out
    // of the one it went in by.
    const { l, s, ok } = exit;
    const way = ok ? s : -s;
    const a = way * (-LOOP.mouth + FACE_R + BALL_R + 0.06),
      c = way * l.side * LOOP.aside;
    const pace = ok ? v : Math.max(1.5, speed * 0.6);
    putt.x = l.x + l.dir[0] * a + l.cross[0] * c;
    putt.z = l.z + l.dir[1] * a + l.cross[1] * c;
    putt.vx = l.dir[0] * way * pace;
    putt.vz = l.dir[1] * way * pace;
    putt.hits.push(ok ? "looped" : "rollback");
    return;
  }
  if (exit.kind === "under") {
    // Out of a tunnel pipe's far end, in a rail further on.
    putt.x = exit.x;
    putt.z = exit.z;
    putt.vx = exit.dx * v;
    putt.vz = exit.dz * v;
    putt.hits.push("spout");
    return;
  }
  if (exit.kind === "onward") {
    const a = STRUCT_BACK + FACE_R + BALL_R + 0.06;
    putt.x = st.x + st.dir[0] * a + st.cross[0] * exit.c;
    putt.z = st.z + st.dir[1] * a + st.cross[1] * exit.c;
    putt.vx = st.dir[0] * v;
    putt.vz = st.dir[1] * v;
    putt.hits.push("out");
  } else {
    putt.x = exit.x;
    putt.z = exit.z;
    putt.vx = exit.dx * v;
    putt.vz = exit.dz * v;
    putt.hits.push("pipe");
  }
}

// An integer hash of the hole and a tick, for "random" that replays.
function pick(seed, k, n) {
  let h = Math.imul((seed ^ Math.imul(k, 0x9e3779b1)) >>> 0, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) % n;
}

function finish(putt, result, x, z) {
  putt.done = true;
  putt.result = result;
  putt.x = x;
  putt.z = z;
  putt.vx = putt.vz = 0;
  return putt;
}

// Push the ball out of capsule `c` and bounce it, relative to the surface's
// own velocity where it touched.
function collide(putt, c) {
  const ex = c.bx - c.ax,
    ez = c.bz - c.az;
  const len2 = ex * ex + ez * ez;
  let t = len2 > 0 ? ((putt.x - c.ax) * ex + (putt.z - c.az) * ez) / len2 : 0;
  t = Math.max(c.aJoin ? -1 : 0, Math.min(c.bJoin ? 2 : 1, t));
  const px = c.ax + ex * t,
    pz = c.az + ez * t;
  let nx = putt.x - px,
    nz = putt.z - pz;
  const dist = Math.hypot(nx, nz);
  const reach = BALL_R + c.r;
  if (dist >= reach) return;
  if (c.oneWay && putt.vx * c.oneWay[0] + putt.vz * c.oneWay[1] >= 0) return;
  if (putt.air && c.top !== undefined && putt.y >= c.top) return;
  if (dist < 1e-9) {
    nx = -putt.vx;
    nz = -putt.vz;
    const l = Math.hypot(nx, nz) || 1;
    nx /= l;
    nz /= l;
  } else {
    nx /= dist;
    nz /= dist;
  }
  putt.x = px + nx * reach;
  putt.z = pz + nz * reach;

  let svx = c.vx || 0,
    svz = c.vz || 0;
  if (c.spin) {
    svx = -c.spin.w * (pz - c.spin.z);
    svz = c.spin.w * (px - c.spin.x);
  }
  const rvx = putt.vx - svx,
    rvz = putt.vz - svz;
  const vn = rvx * nx + rvz * nz;
  if (vn < 0) {
    putt.vx = rvx - (1 + c.e) * vn * nx + svx;
    putt.vz = rvz - (1 + c.e) * vn * nz + svz;
    if (-vn > 0.4) putt.hits.push(c.kind);
  } else if (c.kind === "spinner" || c.kind === "gate") {
    // Caught by a moving part while slower than it: carried along.
    putt.vx += svx * 0.2;
    putt.vz += svz * 0.2;
  }
  // Never faster than a full putt, however hard a blade swats it.
  const sp = Math.hypot(putt.vx, putt.vz);
  if (sp > V_MAX * 1.1) {
    putt.vx *= (V_MAX * 1.1) / sp;
    putt.vz *= (V_MAX * 1.1) / sp;
  }
}

// Roll a putt to the end, for the tests, the replays of a link and the
// others' putts in a room that arrive while the game is busy elsewhere.
export function simulate(hole, ball, shot, k) {
  const p = strike(hole, ball, shot, k);
  while (!p.done) step(p);
  return p;
}

export const ballY = (hole, x, z) => heightAt(hole, x, z);

// ── A room's balls, together ────────────────────────────────────────────────
//
// In a room every ball is on the course at once and they can hit each
// other, so they are stepped together on one clock: the world. Each body is
// a putt (above) that is `done` while it rests, plus whose it is (`seat`),
// its strokes, and whether it is out of the hole (`out`: 1 holed, 2 picked
// up). Every machine steps the same world from the same putts at the same
// ticks (net/lockstep.js); a step is fixed in its order — the tick's putts
// in seat order, every ball's move, the contacts pair by pair in seat
// order, then every ball's settle — and draws on nothing but its inputs.

// A world for `hole`, a ball for each seat at its spot [{seat, x, z}].
export function makeWorld(hole, spots) {
  return {
    hole,
    k: 0,
    balls: [...spots]
      .sort((a, b) => a.seat - b.seat)
      .map(({ seat, x, z }) => ({
        ...strike(hole, ballAt(x, z), { a: 0, p: 0 }, 0),
        done: true,
        result: "rest",
        seat,
        strokes: 0,
        out: 0,
        byShot: false,
      })),
    events: [],
  };
}

export const bodyOf = (world, seat) => world.balls.find((b) => b.seat === seat);

// One tick: `shots` [{seat, a, p}] are struck at its start. Afterwards
// world.events holds what happened, for sounds: {seat, hits} and
// {seat, result, byShot} as a ball comes to rest.
export function worldStep(world, shots = []) {
  const k = world.k;
  const ev = (world.events = []);
  // A ball's hits are cleared as it moves, but a ball that comes to rest in
  // the tick it hit something doesn't move again: without this its last
  // hit would be heard on every tick after. Sounds only: nothing reads it.
  for (const b of world.balls) b.hits.length = 0;
  for (const s of [...shots].sort((a, b) => a.seat - b.seat)) {
    const b = bodyOf(world, s.seat);
    if (!b || b.out) continue;
    Object.assign(b, strike(world.hole, b, s, k), { byShot: true });
    b.strokes++;
  }
  const free = world.balls.map((b) => !b.done && !b.out && move(b));
  const list = world.balls;
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++)
      contact(world, list[i], list[j], k);
  list.forEach((b, i) => {
    if (b.hits.length) ev.push({ seat: b.seat, hits: [...b.hits] });
    if (!free[i] || b.done) return;
    settle(b);
    if (b.done) rested(b, ev);
  });
  world.k++;
  return world;
}

function rested(b, ev) {
  // Knocked into the water by someone else's ball: put back, no stroke.
  if (penalty(b.result) && b.byShot) b.strokes++;
  if (b.result === "cup") b.out = 1;
  else if (b.strokes >= MAX_STROKES) {
    b.strokes = MAX_STROKES;
    b.out = 2;
  }
  ev.push({ seat: b.seat, result: b.result, byShot: b.byShot, out: b.out });
}

// Two balls touching: pushed apart, and an impulse along the line between
// them, as two equal masses. A ball at rest is woken; a ball inside a
// structure, aboard the blimp or out of the hole is in nobody's way.
function contact(world, a, b, k) {
  if (a.out || b.out || a.tunnel || b.tunnel || a.ride || b.ride) return;
  if (a.air || b.air) return;
  if (a.done && b.done) return;
  let nx = b.x - a.x,
    nz = b.z - a.z;
  const d = Math.hypot(nx, nz);
  const reach = BALL_R * 2;
  if (d >= reach) return;
  if (d < 1e-9) {
    nx = 1;
    nz = 0;
  } else {
    nx /= d;
    nz /= d;
  }
  for (const body of [a, b]) if (body.done) wake(body, k + 1);
  const push = (reach - d) / 2;
  a.x -= nx * push;
  a.z -= nz * push;
  b.x += nx * push;
  b.z += nz * push;
  const vn = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
  if (vn <= 0) return;
  const j = ((1 + E_BALL) / 2) * vn;
  a.vx -= j * nx;
  a.vz -= j * nz;
  b.vx += j * nx;
  b.vz += j * nz;
  if (vn > 0.4) {
    a.hits.push("ball");
    b.hits.push("ball");
  }
}

// A resting ball set rolling by another: from where it lay, on the world's
// clock, and not by its own putt.
function wake(b, k) {
  Object.assign(b, {
    from: { x: b.x, z: b.z },
    k,
    ticks: 0,
    held: 0,
    pin: pinIn(b.hole, b),
    done: false,
    result: null,
    byShot: false,
  });
}

// A copy of the world's state, to roll back to; and back to it.
export function snapshot(world) {
  return {
    k: world.k,
    balls: world.balls.map((b) => ({
      ...b,
      from: { ...b.from },
      tunnel: b.tunnel && { ...b.tunnel },
      ride: b.ride && { ...b.ride },
      hits: [],
    })),
  };
}
export function restore(world, snap) {
  const s = snapshot(snap);
  world.k = s.k;
  world.balls = s.balls;
  world.events = [];
}
