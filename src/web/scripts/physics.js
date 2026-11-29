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
  BALL_R,
  CUP_R,
  V_MAX,
  G,
  ROLL,
  DRAG,
  SAND,
  E_WALL,
  E_BUMPER,
  CAPTURE,
  PULL,
  STOP,
  DT,
  MAX_TICKS,
  MIN_POWER,
  Q_ANGLE,
  Q_POWER,
} from "./constants.js";
import {
  tileAt,
  slopeAt,
  heightAt,
  spinnerAngle,
  gateOffset,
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
    result: null, // "rest" | "cup" | "water" | "lost"
    hits: [], // what it struck this step, for sounds: "wall" | "bumper" | …
  };
}

// The capsules at tick k: the rails, every post, and the moving parts where
// the clock puts them, each with the surface velocity of the point nearest
// (x, z), for a moving obstacle's kick.
function* capsules(hole, k) {
  for (const w of hole.walls) yield { ...w, kind: "wall", e: E_WALL };
  for (const b of hole.bumpers)
    yield {
      ax: b.x,
      az: b.z,
      bx: b.x,
      bz: b.z,
      r: b.r,
      kind: b.hub ? "wall" : "bumper",
      e: b.hub ? E_WALL : E_BUMPER,
    };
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

const inside = (list, x, z) =>
  list.some((c) => (x - c.x) ** 2 + (z - c.z) ** 2 < c.r * c.r);

// One step of DT. Mutates and returns the putt.
export function step(putt) {
  if (putt.done) return putt;
  const h = putt.hole;
  const k = putt.k + putt.ticks;
  putt.hits.length = 0;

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

  for (const c of capsules(h, k)) collide(putt, c);

  putt.ticks++;
  speed = Math.hypot(putt.vx, putt.vz);
  const flat = sx === 0 && sz === 0;

  if (
    Math.hypot(h.cup.x - putt.x, h.cup.z - putt.z) < CUP_R - BALL_R * 0.35 &&
    speed < CAPTURE
  )
    return finish(putt, "cup", h.cup.x, h.cup.z);
  if (inside(h.waters, putt.x, putt.z))
    return finish(putt, "water", putt.from.x, putt.from.z);
  if (!tileAt(h, putt.x, putt.z))
    return finish(putt, "lost", putt.from.x, putt.from.z);
  if (flat && speed < STOP) return finish(putt, "rest", putt.x, putt.z);
  if (putt.ticks >= MAX_TICKS) return finish(putt, "rest", putt.x, putt.z);
  return putt;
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
