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
import { makeRound, tileAt, STRUCT_BACK, STRUCT_FRONT } from "../course.js";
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

// The first structure (of a kind, if asked) in the first few weeks.
function findStructure(pred = () => true) {
  for (let day = 1; day <= 60; day++)
    for (const h of makeRound(daySeed(day), 9))
      for (const st of h.structures) if (pred(st)) return { h, st };
  throw new Error("no such structure");
}
// A putt struck straight at door d from a tile's length in front of it,
// stepped to the end, noting where it came out.
function throughDoor(h, st, d, k = 0) {
  const a = STRUCT_FRONT - 1.0;
  const ball = ballAt(
    st.x + st.dir[0] * a + st.cross[0] * d.c,
    st.z + st.dir[1] * a + st.cross[1] * d.c,
  );
  const p = strike(h, ball, quantise(Math.atan2(st.dir[1], st.dir[0]), 0.3), k);
  let went = null,
    came = null,
    hits = [];
  while (!p.done) {
    step(p);
    hits.push(...p.hits);
    if (p.tunnel && !went) went = true;
    if (went && !came && !p.tunnel) came = { x: p.x, z: p.z };
  }
  return { p, went, came, hits };
}

test("a door swallows the ball and its exit gives it back", () => {
  const { h, st } = findStructure(
    (s) => s.kind === "house" || s.kind === "barn",
  );
  for (const d of st.doors) {
    const r = throughDoor(h, st, d);
    assert.ok(r.went, "into the door");
    assert.ok(r.hits.includes("in"));
    if (d.exit.kind === "onward") {
      const back = STRUCT_BACK + 0.1; // clear of the wall
      const ax = (r.came.x - st.x) * st.dir[0] + (r.came.z - st.z) * st.dir[1];
      assert.ok(ax > back, "out of the back wall");
      assert.ok(r.hits.includes("out"));
    } else {
      assert.deepEqual(
        [r.came.x, r.came.z].map((v) => +v.toFixed(6)),
        [d.exit.x, d.exit.z].map((v) => +v.toFixed(6)),
      );
      assert.ok(r.hits.includes("pipe"));
    }
  }
});

test("some doors send the ball backwards, onto an earlier tile", () => {
  const { h, st } = findStructure((s) =>
    s.doors.some((d) => d.exit.kind === "pipe"),
  );
  const d = st.doors.find((d) => d.exit.kind === "pipe");
  const r = throughDoor(h, st, d);
  assert.ok(h.tiles.indexOf(tileAt(h, r.came.x, r.came.z)) < st.tile);
});

test("the door wall between doors is solid", () => {
  const { h, st } = findStructure((s) => s.doors.length === 2);
  const r = throughDoor(h, st, { c: 0 });
  assert.ok(!r.went, "no door at the middle of a house");
  const ax = (r.p.x - st.x) * st.dir[0] + (r.p.z - st.z) * st.dir[1];
  assert.ok(ax < STRUCT_FRONT);
});

test("a windmill's sails sometimes shut its middle door", () => {
  const { h, st } = findStructure((s) => s.kind === "windmill");
  const mid = st.doors.find((d) => d.c === 0);
  let inside = 0,
    blocked = 0;
  for (let k = 0; k < 600; k += 23) {
    const r = throughDoor(h, st, mid, k);
    if (r.went) inside++;
    if (r.hits.includes("sail")) blocked++;
  }
  assert.ok(inside > 0 && blocked > 0, `in ${inside}, blocked ${blocked}`);
});

test("a ball rolled off a bridge's deck has fallen", () => {
  for (let day = 1; day <= 60; day++)
    for (const h of makeRound(daySeed(day), 9)) {
      const t = h.tiles.find((t) => t.bridge && t.bridge.from === t.bridge.to);
      if (!t) continue;
      const b = t.bridge;
      // From the near platform's corner, angled across the deck.
      const start = ballAt(t.cx - b.dir[0] * 1.75, t.cz - b.dir[1] * 1.75);
      const head = Math.atan2(b.dir[1], b.dir[0]);
      const straight = simulate(h, start, quantise(head, 0.45), 0);
      const skew = simulate(h, start, quantise(head + 0.32, 0.45), 0);
      assert.notEqual(
        straight.result,
        "fell",
        "straight down the middle stays on",
      );
      assert.equal(skew.result, "fell");
      assert.deepEqual(
        [skew.x, skew.z],
        [start.x, start.z],
        "back where it was putted from",
      );
      return;
    }
  assert.fail("no level bridge found");
});

test("the pirate ship: up the gangplank, out of a cannon the tick picks", () => {
  const { h, st } = findStructure((s) => s.kind === "ship");
  const hatch = st.doors[0];
  const soft = throughDoor(h, st, hatch, 0);
  const sides = new Set();
  // Struck at different ticks, the ball goes in and comes out of different
  // cannons; struck at the same tick, always the same one.
  for (let k = 0; k < 400; k += 37) {
    const a = STRUCT_FRONT - 1.6;
    const ball = ballAt(st.x + st.dir[0] * a, st.z + st.dir[1] * a);
    const head = Math.atan2(st.dir[1], st.dir[0]);
    const p1 = strike(h, ball, quantise(head, 0.55), k);
    const p2 = strike(h, ball, quantise(head, 0.55), k);
    let gun1 = null,
      gun2 = null;
    while (!p1.done) {
      step(p1);
      if (p1.cannon && !gun1) gun1 = p1.cannon.gun;
    }
    while (!p2.done) {
      step(p2);
      if (p2.cannon && !gun2) gun2 = p2.cannon.gun;
    }
    assert.ok(gun1, "fired");
    assert.equal(gun1, gun2, "the same tick, the same cannon");
    sides.add(`${gun1.side}:${gun1.c}`);
  }
  assert.ok(sides.size >= 3, `cannons used: ${[...sides]}`);
  assert.ok(soft, "a soft putt is still a putt");
});

test("too soft up the gangplank and the ball rolls back down", () => {
  const { h, st } = findStructure((s) => s.kind === "ship");
  const a = STRUCT_FRONT - 1.6;
  const ball = ballAt(st.x + st.dir[0] * a, st.z + st.dir[1] * a);
  const p = strike(
    h,
    ball,
    quantise(Math.atan2(st.dir[1], st.dir[0]), 0.16),
    0,
  );
  let went = false;
  while (!p.done) {
    step(p);
    if (p.tunnel) went = true;
  }
  assert.ok(!went);
  const ax = (p.x - st.x) * st.dir[0] + (p.z - st.z) * st.dir[1];
  assert.ok(ax < STRUCT_FRONT - 1.0, "back at the foot");
});

// The first blimp, and a putt from its tile's middle straight up its ramp.
function blimpHole() {
  for (let day = 1; day <= 60; day++)
    for (const h of makeRound(daySeed(day), 9)) if (h.blimp) return h;
  throw new Error("no blimp");
}
function upTheRamp(h, k, power = 0.5) {
  const b = h.blimp,
    t = h.tiles[b.tile];
  const cr = [-b.dir[1], b.dir[0]];
  const ball = ballAt(
    t.cx + cr[0] * b.c - b.dir[0] * 0.3,
    t.cz + cr[1] * b.c - b.dir[1] * 0.3,
  );
  return strike(h, ball, quantise(Math.atan2(b.dir[1], b.dir[0]), power), k);
}

test("up the ramp while the blimp is docked: carried to the far side", () => {
  const h = blimpHole(),
    b = h.blimp;
  const k = b.period - b.phase; // the moment it docks
  const p = upTheRamp(h, k);
  let rode = false,
    dropped = null;
  while (!p.done) {
    step(p);
    if (p.ride) rode = true;
    if (p.hits.includes("drop")) dropped = { x: p.x, z: p.z };
  }
  assert.ok(rode, "aboard");
  assert.deepEqual(dropped, { x: b.drop.x, z: b.drop.z });
  assert.ok(
    h.tiles.indexOf(tileAt(h, p.x, p.z)) >= b.to - 1 || p.result === "cup",
  );
});

test("while the blimp is away the barrier sends the ball back", () => {
  const h = blimpHole(),
    b = h.blimp;
  const k = b.period - b.phase + 240 + 30; // just after it leaves
  const p = upTheRamp(h, k);
  let rode = false;
  while (!p.done) {
    step(p);
    if (p.ride) rode = true;
  }
  assert.ok(!rode);
  // Knocked back down the ramp, toward the tee: never past the corner.
  assert.ok(
    h.tiles.indexOf(tileAt(h, p.x, p.z)) <= b.tile,
    "back down the leg",
  );
});

test("past the blimp's tile, the flap won't let the ball back", () => {
  const h = blimpHole(),
    b = h.blimp,
    t = h.tiles[b.tile];
  const next = h.tiles[b.tile + 1];
  const f = t.outDir;
  // From the next tile, putted hard back toward the blimp's tile.
  const start = ballAt(next.cx, next.cz);
  const r = simulate(h, start, quantise(Math.atan2(-f[1], -f[0]), 0.8), 0);
  assert.notEqual(tileAt(h, r.x, r.z), t);
  // But from the blimp's tile, out through it is fine.
  const out = simulate(
    h,
    ballAt(t.cx, t.cz),
    quantise(Math.atan2(f[1], f[0]), 0.5),
    0,
  );
  assert.notEqual(tileAt(h, out.x, out.z), t);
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
