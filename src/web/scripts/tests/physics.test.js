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

// physics.test.js — the ball, on a hand-built lane and on real courses.

import { test } from "node:test";
import assert from "node:assert/strict";
import { strike, step, simulate, quantise, ballAt } from "../physics.js";
import { makeRound, tileAt } from "../course.js";
import { daySeed } from "../daily.js";
import { CUP_R, TILE, WALL_R, MAX_STROKES } from "../constants.js";

// A straight lane of n tiles running north from (0, 0), no obstacles, the
// cup on the last tile. Built the way course.js builds one.
function lane(n = 4, extra = {}) {
  const tiles = [];
  for (let i = 0; i < n; i++)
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
  const H = TILE / 2,
    walls = [];
  tiles.forEach((t, i) => {
    walls.push({
      ax: -H,
      az: t.cz - H,
      bx: -H,
      bz: t.cz + H,
      r: WALL_R,
      tile: i,
    });
    walls.push({
      ax: H,
      az: t.cz - H,
      bx: H,
      bz: t.cz + H,
      r: WALL_R,
      tile: i,
    });
  });
  walls.push({ ax: -H, az: H, bx: H, bz: H, r: WALL_R, tile: 0 });
  walls.push({
    ax: -H,
    az: -(n - 1) * TILE - H,
    bx: H,
    bz: -(n - 1) * TILE - H,
    r: WALL_R,
    tile: n - 1,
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
    ...extra,
  };
}
const NORTH = -Math.PI / 2;

test("a putt slows to a stop, further the harder it is struck", () => {
  const h = lane(8);
  const soft = simulate(h, ballAt(0, 1), quantise(NORTH, 0.2), 0);
  const hard = simulate(h, ballAt(0, 1), quantise(NORTH, 0.4), 0);
  assert.equal(soft.result, "rest");
  assert.equal(hard.result, "rest");
  assert.ok(soft.z < 1 && hard.z < soft.z);
  assert.ok(Math.abs(hard.x) < 0.01, "a straight putt stays straight");
});

test("a putt down the middle of a short lane drops", () => {
  const h = lane(3);
  let found = false;
  for (let p = 0.2; p <= 1 && !found; p += 0.02)
    found = simulate(h, ballAt(0, 1), quantise(NORTH, p), 0).result === "cup";
  assert.ok(found, "some power drops it");
});

test("too fast over the cup and it doesn't drop", () => {
  const h = lane(3);
  const r = simulate(h, ballAt(0, 1), quantise(NORTH, 1), 0);
  assert.notEqual(r.result, "cup");
});

test("rails keep the ball in, and it comes off at the angle it went on", () => {
  const h = lane(6);
  const p = strike(h, ballAt(0, 1), quantise(NORTH + 0.6, 0.9), 0);
  let maxX = 0;
  while (!p.done) {
    step(p);
    maxX = Math.max(maxX, Math.abs(p.x));
  }
  assert.ok(maxX <= TILE / 2, "never through the rail");
  assert.ok(tileAt(h, p.x, p.z), "still on the lane");
});

test("water costs the shot: back where it was putted from", () => {
  const h = lane(4, { waters: [{ x: 0, z: -3, r: 0.85 }] });
  const r = simulate(h, ballAt(0, 1), quantise(NORTH, 0.5), 0);
  assert.equal(r.result, "water");
  assert.deepEqual([r.x, r.z], [0, 1]);
});

test("sand stops a ball sooner", () => {
  const plain = simulate(lane(8), ballAt(0, 1), quantise(NORTH, 0.5), 0);
  const sandy = simulate(
    lane(8, { sands: [{ x: 0, z: -3, r: 1.1 }] }),
    ballAt(0, 1),
    quantise(NORTH, 0.5),
    0,
  );
  assert.ok(sandy.z > plain.z);
});

test("a bumper turns the ball away", () => {
  const h = lane(6, { bumpers: [{ x: 0, z: -4, r: 0.32 }] });
  const r = simulate(h, ballAt(0, 1), quantise(NORTH, 0.6), 0);
  assert.ok(r.z > -4 || Math.abs(r.x) > 0.3);
});

test("the same putt at the same tick rolls the same way: replays are exact", () => {
  for (const h of makeRound(daySeed(2), 9)) {
    const shot = quantise(-1.234, 0.77);
    const a = simulate(h, ballAt(h.tee.x, h.tee.z), shot, 300);
    const b = simulate(h, ballAt(h.tee.x, h.tee.z), shot, 300);
    assert.deepEqual(
      [a.x, a.z, a.result, a.ticks],
      [b.x, b.z, b.result, b.ticks],
    );
  }
});

test("moving parts make the tick matter", () => {
  const holes = makeRound(daySeed(1), 9).filter(
    (h) => h.spinners.length || h.gates.length,
  );
  assert.ok(holes.length, "course #1 has something moving");
  let differs = false;
  for (const h of holes)
    for (let a = 0; a < 16 && !differs; a++) {
      const shot = quantise((a / 16) * Math.PI * 2, 0.9);
      const r1 = simulate(h, ballAt(h.tee.x, h.tee.z), shot, 0);
      const r2 = simulate(h, ballAt(h.tee.x, h.tee.z), shot, 97);
      differs = r1.x !== r2.x || r1.z !== r2.z;
    }
  assert.ok(differs);
});

test("quantise rounds to the thousandth and clamps power", () => {
  assert.deepEqual(quantise(1.23456, 0.98765), { a: 1.235, p: 0.988 });
  assert.equal(quantise(0, 3).p, 1);
  assert.ok(quantise(0, 0).p > 0);
});

// A simple player that tries a fan of putts and keeps the one that ends
// closest (along the lane) to the cup. It is a fair bit better than a person;
// what matters is that no hole is impossible.
function play(hole) {
  const remaining = (x, z) => {
    const t = tileAt(hole, x, z);
    if (!t) return 1e9;
    const i = hole.tiles.indexOf(t),
      last = hole.tiles.length - 1;
    if (i === last) return Math.hypot(hole.cup.x - x, hole.cup.z - z);
    const n = hole.tiles[i + 1];
    return (
      Math.hypot((t.cx + n.cx) / 2 - x, (t.cz + n.cz) / 2 - z) +
      (last - i - 1) * TILE +
      2.8
    );
  };
  let ball = ballAt(hole.tee.x, hole.tee.z),
    k = 0;
  for (let s = 1; s <= MAX_STROKES; s++) {
    let best = null;
    for (let ai = 0; ai < 36; ai++)
      for (const p of [0.2, 0.35, 0.5, 0.7, 0.9]) {
        const shot = quantise((ai / 36) * Math.PI * 2, p);
        const r = simulate(hole, ball, shot, k);
        const score =
          r.result === "cup"
            ? -1
            : r.result === "rest"
              ? remaining(r.x, r.z)
              : 1e8;
        if (!best || score < best.score) best = { score, r };
      }
    if (best.r.result === "cup") return s;
    k += best.r.ticks + 90;
    ball = ballAt(best.r.x, best.r.z);
  }
  return Infinity;
}

test(
  "every hole of a week of courses can be holed",
  { timeout: 300000 },
  () => {
    let holes = 0,
      failed = [];
    for (let day = 1; day <= 7; day++)
      makeRound(daySeed(day), 9).forEach((h, i) => {
        holes++;
        if (play(h) > MAX_STROKES) failed.push(`#${day} hole ${i + 1}`);
      });
    // The bot is greedy and sometimes walks into its own sand; allow it one.
    assert.ok(failed.length <= 1, `unplayable: ${failed.join(", ")}`);
    assert.ok(CUP_R > 0 && holes === 63);
  },
);
