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

// lockstep.test.js — balls that meet, the same way on every machine.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  makeWorld,
  worldStep,
  bodyOf,
  simulate,
  quantise,
  ballAt,
} from "../physics.js";
import { makeLockstep, INPUT_DELAY } from "../net/lockstep.js";
import { makeClock } from "../net/clock.js";
import { makeRound } from "../course.js";
import { daySeed } from "../daily.js";
import { BALL_R, TILE, WALL_R } from "../constants.js";

// A long straight lane, north from (0, 0), nothing on it.
function lane(n = 8) {
  const tiles = [],
    walls = [];
  const H = TILE / 2;
  for (let i = 0; i < n; i++) {
    tiles.push({
      gx: 0,
      gz: -i,
      cx: 0,
      cz: -i * TILE,
      inDir: i ? [0, -1] : null,
      outDir: i < n - 1 ? [0, -1] : null,
      level: 0,
      ramp: null,
    });
    for (const x of [-H, H])
      walls.push({
        ax: x,
        az: -i * TILE - H,
        bx: x,
        bz: -i * TILE + H,
        r: WALL_R,
      });
  }
  walls.push({ ax: -H, az: H, bx: H, bz: H, r: WALL_R });
  walls.push({
    ax: -H,
    az: -(n - 0.5) * TILE,
    bx: H,
    bz: -(n - 0.5) * TILE,
    r: WALL_R,
  });
  return {
    tiles,
    walls,
    tee: { x: 0, z: 1 },
    cup: { x: 0, z: -(n - 1) * TILE - 0.7 },
    bumpers: [],
    spinners: [],
    gates: [],
    sands: [],
    waters: [],
    lookup: new Map(tiles.map((t, i) => [`${t.gx},${t.gz}`, i])),
  };
}
const NORTH = -Math.PI / 2;
const run = (w, shots = {}, until = 4000) => {
  const last = Math.max(0, ...Object.keys(shots).map(Number));
  while (w.k < until) {
    worldStep(w, shots[w.k] || []);
    if (w.k > last && w.balls.every((b) => b.done)) break;
  }
  return w;
};

test("one ball alone in a world rolls as a putt does", () => {
  const h = makeRound(daySeed(3), 9)[4];
  const shot = quantise(-1.1, 0.8);
  const alone = simulate(h, ballAt(h.tee.x, h.tee.z), shot, 50);
  const w = makeWorld(h, [{ seat: 0, x: h.tee.x, z: h.tee.z }]);
  run(w, { 50: [{ seat: 0, ...shot }] }, 50 + 4000);
  const b = bodyOf(w, 0);
  assert.deepEqual([b.x, b.z, b.result], [alone.x, alone.z, alone.result]);
});

test("a ball rolled into a resting one stops it, and sets it rolling on", () => {
  const h = lane();
  const w = makeWorld(h, [
    { seat: 0, x: 0, z: 0 },
    { seat: 1, x: 0, z: -3 },
  ]);
  let hit = false;
  worldStep(w, [{ seat: 0, ...quantise(NORTH, 0.35) }]);
  while (!w.balls.every((b) => b.done)) {
    worldStep(w);
    if (w.events.some((e) => e.hits?.includes("ball"))) hit = true;
  }
  const [a, b] = w.balls;
  assert.ok(hit, "they met");
  assert.ok(b.z < -3 - 0.5, "the struck ball went on up the lane");
  assert.ok(a.z > b.z, "the striker stayed behind it");
  assert.equal(b.strokes, 0, "no stroke for being hit");
  assert.equal(a.strokes, 1);
  assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= BALL_R * 2 - 1e-9);
});

test("a ball that stops as it hits another clicks once, not every tick", () => {
  // Head on, the striker keeps a twentieth of its pace and can stop in the
  // tick it hits: its hit must not be heard again on every tick after.
  const h = lane();
  for (const p of [0.12, 0.15, 0.2, 0.25, 0.35]) {
    const w = makeWorld(h, [
      { seat: 0, x: 0, z: 0 },
      { seat: 1, x: 0, z: -2 },
    ]);
    worldStep(w, [{ seat: 0, ...quantise(NORTH, p) }]);
    let clicks = 0;
    for (let n = 0; n < 2000; n++) {
      worldStep(w);
      for (const e of w.events)
        clicks += (e.hits || []).filter((x) => x === "ball").length;
    }
    assert.ok(
      w.balls.every((b) => b.done),
      "both at rest",
    );
    assert.ok(clicks <= 2, `power ${p}: ${clicks} clicks`);
  }
});

test("two balls putted head on bounce back off each other", () => {
  const h = lane();
  const w = makeWorld(h, [
    { seat: 0, x: 0, z: -2 },
    { seat: 1, x: 0, z: -10 },
  ]);
  worldStep(w, [
    { seat: 0, ...quantise(NORTH, 0.4) },
    { seat: 1, ...quantise(-NORTH, 0.4) },
  ]);
  run(w);
  const [a, b] = w.balls;
  assert.ok(a.z > -6 && b.z < -6, "each back on its own side");
});

test("a late putt, rolled back to, plays as one known in time", () => {
  const h = makeRound(daySeed(2), 9)[6];
  const spots = [0, 1, 2].map((seat) => ({
    seat,
    x: h.tee.x + (seat - 1) * 0.4,
    z: h.tee.z,
  }));
  const putts = [
    [0, -1.5, 0.7, 30],
    [1, -1.6, 0.75, 34],
    [2, -1.4, 0.6, 40],
  ];
  const early = makeLockstep(h, spots);
  for (const [s, a, p, t] of putts) early.shot(s, a, p, t);
  early.advanceTo(3000);
  const late = makeLockstep(h, spots);
  late.shot(0, ...putts[0].slice(1));
  late.advanceTo(80); // seat 1's and 2's putts arrive after their ticks
  late.shot(1, ...putts[1].slice(1));
  late.shot(2, ...putts[2].slice(1));
  late.advanceTo(3000);
  assert.deepEqual(
    late.world.balls.map((b) => [b.x, b.z, b.strokes, b.out]),
    early.world.balls.map((b) => [b.x, b.z, b.strokes, b.out]),
  );
  assert.ok(late.quiet());
  assert.equal(late.shot(1, -1.6, 0.75, 34), false, "a repeat is ignored");
});

test("the authority's fix puts resting balls where it says", () => {
  const h = lane();
  const ls = makeLockstep(h, [
    { seat: 0, x: 0, z: 0 },
    { seat: 1, x: 0.5, z: 0 },
  ]);
  ls.shot(0, NORTH, 0.3, INPUT_DELAY);
  ls.advanceTo(2000);
  const said = ls.fixNow().map((r) => [...r]);
  said[0][1] += 0.01; // a last-bit difference, made big enough to see
  ls.fix(1500, said);
  assert.equal(ls.world.balls[0].x, said[0][1]);
  ls.fix(2000, [[1, 0.6, -1, 0, 0]]);
  ls.advanceTo(2001);
  assert.deepEqual([ls.world.balls[1].x, ls.world.balls[1].z], [0.6, -1]);
});

test("a clock set from the authority's answers agrees with it", () => {
  let t = 1000;
  const mine = makeClock(() => t);
  t += 5000; // we joined five seconds after the authority's clock started
  const theirs = (at) => Math.floor((at - 1000 + 5000) * 0.12);
  // A ping sent now, answered 40 ms later, heard back 80 ms after sending.
  const sent = t;
  t += 80;
  mine.heard(theirs(sent + 40), sent, t);
  assert.ok(
    Math.abs(mine.tick() - theirs(t)) <= 1,
    `${mine.tick()} ${theirs(t)}`,
  );
  // A small drift is eased out, not jumped.
  const before = mine.tick();
  mine.heard(theirs(t) + 5, t, t);
  assert.ok(mine.tick() > before && mine.tick() < before + 5);
});

test("a player who has left stays gone through a roll back", () => {
  const h = lane();
  const ls = makeLockstep(h, [
    { seat: 0, x: -0.5, z: 0 },
    { seat: 1, x: 0.5, z: 0 },
  ]);
  ls.advanceTo(100);
  ls.remove(1);
  ls.advanceTo(130);
  // A putt for a tick before they left arrives late: the world is rolled
  // back to a copy that still has their ball in play.
  assert.ok(ls.shot(0, NORTH, 0.3, 90));
  const gone = bodyOf(ls.world, 1);
  assert.equal(gone.out, 2);
  assert.deepEqual(
    ls.fixNow().map((r) => r[0]),
    [0],
  );
  // And a fix that still lists them (sent before the authority heard)
  // doesn't put the ball back.
  ls.fix(120, [[1, 0.5, 0, 0, 0]]);
  ls.advanceTo(4000);
  assert.equal(bodyOf(ls.world, 1).out, 2);
  ls.fix(4000, [[0, 0, -1, 8, 2]]);
  ls.advanceTo(4001);
  assert.ok(ls.allOut());
});

test("a fix too old to roll back to still holds after a later roll back", () => {
  const h = lane();
  const ls = makeLockstep(h, [
    { seat: 0, x: -0.5, z: 0 },
    { seat: 1, x: 0.5, z: 0 },
  ]);
  ls.advanceTo(2000);
  ls.fix(100, [[1, 0.6, -1, 0, 0]]); // older than any copy kept
  ls.advanceTo(2010);
  assert.deepEqual([bodyOf(ls.world, 1).x, bodyOf(ls.world, 1).z], [0.6, -1]);
  ls.shot(0, NORTH, 0.2, 1990); // a late putt: back to before the fix landed
  assert.deepEqual([bodyOf(ls.world, 1).x, bodyOf(ls.world, 1).z], [0.6, -1]);
});

test("one putt a seat a tick, however late it comes", () => {
  const h = lane();
  const ls = makeLockstep(h, [{ seat: 0, x: 0, z: 0 }]);
  ls.advanceTo(2000);
  // Both too late to roll back to: both would be struck now.
  assert.equal(ls.shot(0, NORTH, 0.2, 10), true);
  assert.equal(ls.shot(0, NORTH, 0.2, 11), false);
  ls.advanceTo(2001);
  assert.equal(bodyOf(ls.world, 0).strokes, 1);
});
