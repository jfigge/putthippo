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
} from "./constants.js";
import {
  tileAt,
  slopeAt,
  heightAt,
  spinnerAngle,
  gateOffset,
  sailDown,
  offBridge,
  blimpAt,
  DOOR_W,
  STRUCT_FRONT,
  STRUCT_BACK,
  FACE_R,
} from "./course.js";

// A shot as it is struck and sent: angle and power rounded, so the sender
// and everyone replaying it start from the very same numbers.
export function quantise(angle, power) {
  const p = Math.max(MIN_POWER, Math.min(1, power));
  return {
    a: Math.round(angle * Q_ANGLE) / Q_ANGLE,
    p: Math.round(p * Q_POWER) / Q_POWER,
  };
}

// A ball at rest at (x, z), ready to be struck.
export const ballAt = (x, z) => ({ x, z, vx: 0, vz: 0, moving: false });

// Strike `ball` with shot {a, p} at hole tick `k`. Returns the putt in
// flight: step() it until `done`.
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
    result: null, // "rest" | "cup" | "water" | "fell" | "lost"
    tunnel: null, // inside a structure: {exit, left} until it comes out
    ride: null, // aboard the blimp: {until} the tick it reaches the far side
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
}
// Only the ones near enough to touch: a box round each, grown by its radius
// and the ball's. (collide() would find the rest out of reach anyway.)
function hitFixed(putt, list) {
  for (const c of list)
    if (putt.x >= c.x0 && putt.x <= c.x1 && putt.z >= c.z0 && putt.z <= c.z1)
      collide(putt, c);
}

// The blimp's barrier and ledge, and a windmill's sail when it is down.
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
    };
  }
  for (const g of hole.gates) {
    const off = gateOffset(g, k, DT);
    const cx = g.x + g.axis[0] * off,
      cz = g.z + g.axis[1] * off;
    const vel = g.amp * g.w * Math.cos(g.phase + g.w * k * DT);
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
  f = {
    walls: [...hole.walls, ...(hole.faces || [])].map((w) =>
      boxed({ ...w, kind: "wall", e: E_WALL }),
    ),
    posts: hole.bumpers.map((b) =>
      boxed({
        ax: b.x,
        az: b.z,
        bx: b.x,
        bz: b.z,
        r: b.r,
        kind: b.hub ? "wall" : "bumper",
        e: b.hub ? E_WALL : E_BUMPER,
      }),
    ),
  };
  FIXED.set(hole, f);
  return f;
}

const inside = (list, x, z) =>
  list.some((c) => (x - c.x) ** 2 + (z - c.z) ** 2 < c.r * c.r);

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

  // Gravity down a ramp, then rolling resistance against the motion.
  const [sx, sz] = slopeAt(h, putt.x, putt.z);
  putt.vx += sx * G * DT;
  putt.vz += sz * G * DT;
  let speed = Math.hypot(putt.vx, putt.vz);
  const roll = ROLL * (inside(h.sands, putt.x, putt.z) ? SAND : 1);
  if (speed > 0) {
    const lose = (roll + DRAG * speed) * DT;
    const k2 = speed > lose ? (speed - lose) / speed : 0;
    putt.vx *= k2;
    putt.vz *= k2;
    speed *= k2;
  }

  // The cup's lip draws a slow ball the last little way.
  const cdx = h.cup.x - putt.x,
    cdz = h.cup.z - putt.z;
  const cd = Math.hypot(cdx, cdz);
  if (cd < CUP_R * 1.6 && cd > 1e-6 && speed < CAPTURE) {
    putt.vx += (cdx / cd) * PULL * DT;
    putt.vz += (cdz / cd) * PULL * DT;
  }

  putt.x += putt.vx * DT;
  putt.z += putt.vz * DT;

  hitAll(putt, h, k);
  if (enterDoor(putt) || board(putt, k)) {
    putt.ticks++;
    return false;
  }

  putt.ticks++;
  putt.flat = sx === 0 && sz === 0;
  return true;
}

// The second half: has it dropped, gone in the water, off the lane, or
// stopped?
function settle(putt) {
  const h = putt.hole;
  const speed = Math.hypot(putt.vx, putt.vz);
  const flat = putt.flat;
  if (
    Math.hypot(h.cup.x - putt.x, h.cup.z - putt.z) < CUP_R - BALL_R * 0.35 &&
    speed < CAPTURE
  )
    return finish(putt, "cup", h.cup.x, h.cup.z);
  if (offBridge(h, putt.x, putt.z))
    return finish(putt, "fell", putt.from.x, putt.from.z);
  if (inside(h.waters, putt.x, putt.z))
    return finish(putt, "water", putt.from.x, putt.from.z);
  if (!tileAt(h, putt.x, putt.z))
    return finish(putt, "lost", putt.from.x, putt.from.z);
  if (flat && speed < STOP) return finish(putt, "rest", putt.x, putt.z);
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
      putt.hits.push("in");
      return true;
    }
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
  if (exit.kind === "cannons") {
    // Boom: out of whichever cannon the entry tick picks, hard.
    const gun = exit.cannons[pick(putt.hole.seed, k, exit.cannons.length)];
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
  t = Math.max(0, Math.min(1, t));
  const px = c.ax + ex * t,
    pz = c.az + ez * t;
  let nx = putt.x - px,
    nz = putt.z - pz;
  const dist = Math.hypot(nx, nz);
  const reach = BALL_R + c.r;
  if (dist >= reach) return;
  if (c.oneWay && putt.vx * c.oneWay[0] + putt.vz * c.oneWay[1] >= 0) return;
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
  if ((b.result === "water" || b.result === "fell") && b.byShot) b.strokes++;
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
