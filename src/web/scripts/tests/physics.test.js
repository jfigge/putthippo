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
import {
  strike,
  step,
  simulate,
  quantise,
  ballAt,
  penalty,
  powerFor,
} from "../physics.js";
import {
  makeRound,
  tileAt,
  heightAt,
  flagAt,
  lampAngle,
  LIGHTHOUSE,
  STRUCT_BACK,
  STRUCT_FRONT,
  ERUPT,
  BELT,
  LANE_HALF,
  jawAt,
  LOOP,
} from "../course.js";
import { daySeed } from "../daily.js";
import { hash } from "../rng.js";
import {
  CUP_R,
  BALL_R,
  MAX_TICKS,
  TILE,
  WALL_R,
  MAX_STROKES,
  DT,
  WATER_SKIM,
  STEP_H,
  G,
} from "../constants.js";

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

test("the power meter is a share of a full putt's roll on the flat", () => {
  assert.equal(powerFor(0), 0);
  assert.equal(powerFor(1), 1);
  let last = 0;
  for (let m = 0.01; m <= 1; m += 0.01) {
    assert.ok(powerFor(m) > last, "more meter, more power");
    last = powerFor(m);
  }
  // On a lane long enough that nothing but the felt stops the ball, a
  // quarter, a half and three quarters of the meter roll that share of a
  // full putt's distance (within the fixed steps' and STOP's error).
  const h = lane(14);
  const roll = (m) =>
    1 - simulate(h, ballAt(0, 1), quantise(NORTH, powerFor(m)), 0).z;
  const full = roll(1);
  for (const m of [0.1, 0.25, 0.5, 0.75])
    assert.ok(
      Math.abs(roll(m) / full - m) < 0.02,
      `${m}: rolled ${(roll(m) / full).toFixed(3)} of a full putt`,
    );
});

// How putts roll on every generator's courses, pinned: a challenge
// link replays its putts, so physics may only follow new data (a new
// generator's keys), never change how old holes roll. Every hole of days
// 1–3, putted from the tee three ways at three powers and two ticks, and
// once more toward the cup from wherever it stopped.
// The third generator's joined the pin the day its first course (#7) was
// played: from then its putts are history too.
test("putts on every generator's courses roll as they did", () => {
  const pins = { 1: 4133663269, 2: 2481855600, 3: 3515048431 };
  for (const gen of [1, 2, 3]) {
    const out = [];
    const rec = (r) =>
      out.push([r.result, r.x.toFixed(9), r.z.toFixed(9), r.ticks]);
    for (let day = 1; day <= 3; day++)
      for (const h of makeRound(daySeed(day), 9, 0, gen)) {
        const [dx, dz] = h.tiles[0].outDir;
        const a0 = Math.atan2(dz, dx);
        for (const da of [-0.3, 0, 0.3])
          for (const p of [0.3, 0.65, 1])
            for (const k of [0, 137]) {
              const tee = ballAt(h.tee.x, h.tee.z);
              const r = simulate(h, tee, quantise(a0 + da, p), k);
              rec(r);
              if (r.result !== "rest") continue;
              const a1 = Math.atan2(h.cup.z - r.z, h.cup.x - r.x);
              const at = ballAt(r.x, r.z);
              rec(simulate(h, at, quantise(a1, 0.55), k + r.ticks));
            }
      }
    assert.equal(hash(JSON.stringify(out)), pins[gen], `generator ${gen}`);
  }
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

test("a ball stopped where a spinner sweeps stays in play until it's knocked clear", () => {
  const s = {
    x: 0,
    z: -6,
    half: 1.55,
    r: 0.07,
    w: 1.2,
    phase: 0,
  };
  const h = lane(4, {
    spinners: [s],
    bumpers: [{ x: 0, z: -6, r: 0.16, hub: true }],
  });
  const reach = s.half + s.r + BALL_R;
  for (const [x, z] of [
    [0.8, -6.3],
    [-1.2, -5.6],
    [0.3, -7.1],
  ]) {
    // Struck with nothing: still, where the blade will come round.
    const p = strike(h, ballAt(x, z), { a: 0, p: 0 }, 0);
    let moved = false;
    while (!p.done) {
      step(p);
      if (p.x !== x || p.z !== z) moved = true;
    }
    assert.ok(moved, "the blade found it");
    assert.equal(p.result, "rest");
    assert.ok(Math.hypot(p.x - s.x, p.z - s.z) >= reach - 0.01, "out of reach");
    assert.ok(p.ticks < MAX_TICKS, "and it settled");
  }
  // Out of reach, a still ball is at rest at once.
  const far = strike(h, ballAt(0, -3.5), { a: 0, p: 0 }, 0);
  step(far);
  assert.equal(far.result, "rest");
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

// ── The second generator: in the air, and over water ─────────────────────────

function findGen2(pred) {
  for (let day = 1; day <= 60; day++)
    for (const h of makeRound(daySeed(day), 9, 0, 2)) {
      const got = pred(h);
      if (got) return { h, ...got };
    }
  throw new Error("none found");
}

test("a jump: too soft rolls back, too short falls in, too hard flies the far rail", () => {
  const { h, i } = findGen2((h) => {
    const i = h.tiles.findIndex((t) => t.jump);
    return i >= 0 && { i };
  });
  const t = h.tiles[i],
    j = t.jump;
  const from = ballAt(t.cx - j.dir[0] * 1.9, t.cz - j.dir[1] * 1.9);
  const head = Math.atan2(j.dir[1], j.dir[0]);
  const ends = new Set();
  let flew = false;
  for (let pw = 0.1; pw <= 1.0001; pw += 0.05) {
    const p = strike(h, from, quantise(head, pw), 0);
    while (!p.done) {
      step(p);
      if (p.air) flew = true;
    }
    const u = tileAt(h, p.x, p.z);
    ends.add(p.result === "rest" ? h.tiles.indexOf(u) - i : p.result);
    if (penalty(p.result)) assert.deepEqual([p.x, p.z], [from.x, from.z]);
  }
  assert.ok(flew, "off the lip, into the air");
  assert.ok(ends.has(0) || ends.has(-1), "too soft: back down the kicker");
  assert.ok(ends.has("chasm"), "too short: into the chasm");
  assert.ok(ends.has(1), "just right: over, and on");
  assert.ok(ends.has("out"), "too hard: over the far rail");
});

test("in the air a ball clears what is lower than it, and rails stop the rest", () => {
  const h = lane(4);
  const p = strike(h, ballAt(0, -4), quantise(0, 0.3), 0);
  p.air = true;
  p.y = 3; // well above a rail
  p.vy = 0;
  while (!p.done) step(p);
  assert.equal(p.result, "out", "over the rail, and out of bounds");
  const q = strike(h, ballAt(0, -4), quantise(0, 0.3), 0);
  q.air = true;
  q.y = 0.05; // below a rail's top
  q.vy = 0;
  while (!q.done) step(q);
  assert.equal(q.result, "rest");
  assert.ok(Math.abs(q.x) < TILE / 2, "kept in");
});

test("the lighthouse: in at the door, out of the lamp the way it pointed then", () => {
  const { h, st } = findGen2((h) => {
    const st = h.structures.find((s) => s.kind === "lighthouse");
    return st && { st };
  });
  const a = st.front - 1.2;
  const from = ballAt(st.x + st.dir[0] * a, st.z + st.dir[1] * a);
  const head = Math.atan2(st.dir[1], st.dir[0]);
  const ends = new Set();
  for (let k = 0; k < 1200; k += 25) {
    const p = strike(h, from, quantise(head, 0.2), k);
    let lit = false,
      entered = null;
    while (!p.done) {
      step(p);
      if (p.tunnel && entered === null) entered = p.tunnel.k;
      if (p.hits.includes("lamp")) {
        lit = true;
        // Where the lamp pointed as the ball went in, not as it came out.
        const th = lampAngle(st.lamp, entered, DT);
        const dx = p.x - st.tower.x,
          dz = p.z - st.tower.z;
        assert.ok(
          Math.abs(
            Math.atan2(
              Math.sin(Math.atan2(dz, dx) - th),
              Math.cos(Math.atan2(dz, dx) - th),
            ),
          ) < 1e-6,
        );
        const floor = h.tiles[st.tile].level * STEP_H;
        assert.ok(p.air && p.y - floor > LIGHTHOUSE.top - 0.01, "from the top");
      }
    }
    assert.ok(lit, `struck at ${k}: through the door and up`);
    const u = tileAt(h, p.x, p.z);
    const past =
      u &&
      (h.tiles.indexOf(u) > st.tile ||
        (u === h.tiles[st.tile] &&
          (p.x - st.x) * st.dir[0] + (p.z - st.z) * st.dir[1] > 0.3));
    ends.add(p.result === "rest" ? (past ? "over" : "back") : p.result);
  }
  assert.ok(ends.has("over"), "over the wall, with the lamp pointing on");
  assert.ok(ends.has("out"), "off the course, with it pointing away");
});

test("the ship's flag: black fires onwards, red back at you", () => {
  const { h, st } = findGen2((h) => {
    const st = h.structures.find((s) => s.kind === "ship");
    return st && { st };
  });
  const exit = st.doors[0].exit;
  const a = STRUCT_FRONT - 1.6;
  const ball = ballAt(st.x + st.dir[0] * a, st.z + st.dir[1] * a);
  const head = Math.atan2(st.dir[1], st.dir[0]);
  const sides = new Set();
  for (let k = 0; k < 3000; k += 61) {
    const p = strike(h, ball, quantise(head, 0.55), k);
    let entered = null,
      gun = null;
    while (!p.done) {
      step(p);
      if (p.tunnel && entered === null) entered = p.tunnel.k;
      if (p.cannon && !gun) gun = p.cannon.gun;
    }
    assert.ok(gun, "fired");
    const flag = flagAt(exit.flag, h.seed, entered);
    assert.equal(gun.side, flag.jolly ? 1 : -1);
    sides.add(gun.side);
  }
  assert.equal(sides.size, 2, "both flags flown");
});

test("water: a firm putt skims across it, a soft one sinks", () => {
  const pool = { x: 0, z: -3, r: 0.85, skim: WATER_SKIM };
  const fast = simulate(
    lane(8, { waters: [pool] }),
    ballAt(0, 1),
    quantise(NORTH, 0.7),
    0,
  );
  assert.equal(fast.result, "rest");
  assert.ok(fast.z < pool.z - pool.r, "beyond the water");
  const slow = simulate(
    lane(5, { waters: [pool] }),
    ballAt(0, 1),
    quantise(NORTH, 0.3),
    0,
  );
  assert.equal(slow.result, "water");
  // The first generator's water takes any ball.
  const old = simulate(
    lane(5, { waters: [{ x: 0, z: -3, r: 0.85 }] }),
    ballAt(0, 1),
    quantise(NORTH, 0.7),
    0,
  );
  assert.equal(old.result, "water");
});

test("a chasm or out of bounds costs a stroke, as the water does", () => {
  for (const r of ["water", "fell", "chasm", "out"]) assert.ok(penalty(r));
  for (const r of ["rest", "cup", "lost"]) assert.ok(!penalty(r));
});

// A lane with rollers across its second tile, running north.
function rollersLane(extra = {}) {
  const h = lane(4);
  h.tiles[1].rollers = {
    dir: [0, -1],
    len: 3.2,
    waves: 2,
    amp: 0.1,
    ...extra,
  };
  return h;
}
const north = (p) => quantise(-Math.PI / 2, p);
function roll(h, p) {
  const pt = strike(h, ballAt(0, -TILE + 1.9), north(p), 0);
  let hops = 0;
  while (!pt.done) {
    step(pt);
    if (pt.hits.includes("hop")) hops++;
  }
  return { ...pt, hops, along: -TILE - pt.z };
}

test("rollers: too soft and it settles in a trough", () => {
  const h = rollersLane();
  let trough = 0;
  for (let p = 0.1; p < 0.3; p += 0.01) {
    const r = roll(h, p);
    assert.equal(r.result, "rest");
    // Between the crests: at the bottom of a trough, on the flat level.
    if (r.along > -1.5 && r.along < 1.5) {
      trough++;
      assert.ok(heightAt(h, r.x, r.z) < 0.02, `p ${p}: at ${r.along}`);
    }
  }
  assert.ok(trough >= 2);
});

test("rollers: firm and it rolls over them; too hard and it leaves the crests", () => {
  const h = rollersLane();
  const over = [],
    hopped = [];
  for (let p = 0.15; p <= 0.6; p += 0.025) {
    const r = roll(h, p);
    if (r.along > 1.6 && !r.hops) over.push(p);
    if (r.hops) hopped.push(p);
  }
  assert.ok(over.length, "a putt that rolls every wave");
  assert.ok(hopped.length, "and one that flies some");
  assert.ok(Math.min(...hopped) > Math.min(...over), "the harder ones");
});

test("off a crest it flies, and comes down on the felt", () => {
  const h = rollersLane();
  const pt = strike(h, ballAt(0, -TILE + 1.9), north(0.5), 0);
  let flew = false;
  while (!pt.done) {
    step(pt);
    if (pt.air) {
      flew = true;
      assert.ok(pt.y >= heightAt(h, pt.x, pt.z) - 1e-9, "never under it");
    }
  }
  assert.ok(flew);
  assert.notEqual(pt.result, "out");
});

test("the flagstick: in for a putt from off the cup's square, and solid", () => {
  const h = lane(3);
  h.pin = true;
  const { x, z } = h.cup;
  // From two squares back, hard, straight at the cup: it strikes the pin.
  const far = strike(h, ballAt(x, z + 2 * TILE), north(0.9), 0);
  assert.ok(far.pin);
  let pinged = false;
  while (!far.done) {
    step(far);
    if (far.hits.includes("pin")) pinged = true;
  }
  assert.ok(pinged, "off the pin");
  // From the cup's own square it's out: the same putt rolls through.
  const near = strike(h, ballAt(x, z + 1.2), north(0.9), 0);
  assert.equal(near.pin, false);
  while (!near.done) {
    step(near);
    assert.ok(!near.hits.includes("pin"));
  }
  // And a course without a solid pin (the first generator's) never has one.
  delete h.pin;
  assert.equal(strike(h, ballAt(x, z + 2 * TILE), north(0.9), 0).pin, false);
});

test("the sails shut the middle door most of the time, not always", () => {
  const { h, st } = findStructure((s) => s.kind === "windmill");
  const mid = st.doors.find((d) => d.c === 0);
  let blocked = 0,
    n = 0;
  for (let k = 0; k < 1200; k += 7, n++)
    if (throughDoor(h, st, mid, k).hits.includes("sail")) blocked++;
  // Down for 2 × SAILS.down of each quarter turn: about 70%.
  assert.ok(blocked / n > 0.55 && blocked / n < 0.85, `blocked ${blocked / n}`);
});

test("a rail meets the ball flat where one tile's runs into the next", () => {
  const h = lane(4);
  // At the east rail, right on the seam between the first two tiles and
  // just either side of it, at 45°: it comes off as off any flat rail,
  // its pace along the rail kept and across it turned back.
  for (const off of [-0.06, 0, 0.06]) {
    const tz = -TILE / 2 + off;
    const pt = strike(h, ballAt(0.6, tz + 1.2), quantise(-Math.PI / 4, 0.5), 0);
    let before = null;
    while (!pt.done && !before) {
      const v = [pt.vx, pt.vz];
      step(pt);
      if (pt.hits.includes("wall")) before = v;
    }
    assert.ok(before, "it reached the rail");
    assert.ok(Math.abs(pt.vz - before[1]) < 0.05, `along, at ${off}`);
    assert.ok(Math.abs(pt.vx + 0.72 * before[0]) < 0.05, `across, at ${off}`);
  }
});

// ── The third generator ──────────────────────────────────────────────────────

function findGen3(pred) {
  for (let day = 7; day <= 80; day++)
    for (const h of makeRound(daySeed(day), 9, 0, 3)) {
      const got = pred(h);
      if (got) return { h, ...got };
    }
  throw new Error("none found");
}
const LANE_IN = TILE / 2 - WALL_R;

test("a camber curves the ball downhill, and a ball on it runs to the low rail", () => {
  const h = lane(4);
  // High on the +x side (the tile's right, going north).
  h.tiles[1].camber = { dir: [0, -1], tilt: 0.13, blend: 1.2 };
  const r = simulate(h, ballAt(0, -2.3), north(0.3), 0);
  assert.ok(r.x < -0.3, `drifted to x ${r.x.toFixed(2)}`);
  const still = simulate(h, ballAt(0.5, -TILE), north(0.04), 0);
  assert.equal(still.result, "rest");
  assert.ok(still.x < -LANE_IN + BALL_R + 0.05, "against the low rail");
});

test("a belt grips a ball, carries it straight along at its speed plus the ball's, and throws it off the end", () => {
  const S = BELT.size * LANE_HALF;
  const belt = (dir, speed) => {
    const h = lane(4);
    h.tiles[1].belt = { dir, c0: -S, c1: S, a0: -S, a1: S, speed };
    return h;
  };
  // Where a putt comes on and goes off the belt (on tile 1, around z =
  // -TILE), and how fast each way.
  const ride = (h, ball, shot) => {
    const p = strike(h, ball, shot, 0);
    let on = null,
      off = null;
    while (!p.done) {
      const was = p.belt,
        vz = p.vz;
      step(p);
      // As it came on: before the belt took hold.
      if (!was && p.belt) on = { vz };
      if (was && !p.belt) off = { vx: p.vx, vz: p.vz, x: p.x, z: p.z };
    }
    return { on, off, p };
  };
  // A soft putt that on plain felt would stop on the belt.
  const shot = north(0.15);
  const plain = simulate(lane(4), ballAt(0, -1.5), shot, 0);
  assert.ok(plain.z < -TILE + S && plain.z > -TILE - S, `${plain.z}`);

  // Toward the cup: carried off the far end, at the belt's speed and the
  // ball's own, added.
  const fwd = ride(belt([0, -1], 3.5), ballAt(0, -1.5), shot);
  assert.ok(fwd.off && fwd.off.z < -TILE - S + 0.1, "off the far end");
  const want = 3.5 - fwd.on.vz;
  assert.ok(Math.abs(-fwd.off.vz - want) < 0.05, `${-fwd.off.vz} vs ${want}`);
  assert.ok(fwd.p.z < plain.z - 3, "much further than on plain felt");

  // Toward the tee: a putt slower than the belt is sent back off the near
  // end; one faster than it gets across, slowed.
  const back = ride(belt([0, 1], 3.5), ballAt(0, -1.5), shot);
  assert.ok(back.off.z > -TILE + S - 0.1 && back.off.vz > 0, "sent back");
  const firm = ride(belt([0, 1], 3.5), ballAt(0, -1.5), north(0.6));
  assert.ok(firm.off.z < -TILE - S + 0.1 && firm.off.vz < 0, "got across");
  assert.ok(Math.abs(firm.off.vz - (firm.on.vz + 3.5)) < 0.05);

  // Gripped: a ball that comes on at a slant leaves straight.
  const slant = ride(
    belt([0, -1], 3.5),
    ballAt(-0.4, -1.5),
    quantise(-1.35, 0.2),
  );
  assert.ok(Math.abs(slant.off.vx) < 0.02, `${slant.off.vx}`);

  // The strip beside it goes round it.
  const by = ride(belt([0, 1], 3.5), ballAt(S + 0.2, -1.5), shot);
  assert.equal(by.on, null);

  // Anything on a belt is a function of the putt alone: it replays.
  const again = ride(belt([0, 1], 3.5), ballAt(0, -1.5), shot).p;
  assert.deepEqual(
    [again.x, again.z, again.ticks],
    [back.p.x, back.p.z, back.p.ticks],
  );
});

test("a bowl gathers a soft ball to its middle; a firm one climbs out", () => {
  const h = lane(4);
  h.tiles[1].bowl = { kind: "bowl", x: 0, z: -TILE, r: 1.6, depth: 0.3 };
  const soft = simulate(h, ballAt(0.2, -1.2), north(0.12), 0);
  assert.equal(soft.result, "rest");
  assert.ok(Math.hypot(soft.x, soft.z + TILE) < 0.3, "at the bottom");
  const firm = simulate(h, ballAt(0.2, -1.2), north(0.5), 0);
  assert.ok(firm.z < -TILE - 1.6, "out the far side");
});

test("a volcano turns a ball aside", () => {
  const h = lane(4);
  h.tiles[1].bowl = { kind: "volcano", x: 0, z: -TILE, r: 1.6, depth: 0.35 };
  const r = simulate(h, ballAt(0.25, -1.2), north(0.22), 0);
  const plain = simulate(lane(4), ballAt(0.25, -1.2), north(0.22), 0);
  assert.ok(Math.abs(r.x - 0.25) > 0.4 && Math.abs(plain.x - 0.25) < 0.01);
});

test("a volcano swallows a ball that reaches its crater, and erupts it a second later", () => {
  const h = lane(4);
  const v = { kind: "volcano", x: 0, z: -TILE, r: 1.6, depth: 0.35 };
  h.tiles[1].bowl = v;
  const outs = [];
  for (let p = 0.2; p <= 0.6; p += 0.02) {
    const pt = strike(h, ballAt(0, -1.2), north(p), 0);
    let inAt = null,
      outAt = null;
    while (!pt.done) {
      step(pt);
      if (pt.hits.includes("in")) inAt = pt.ticks;
      if (pt.hits.includes("erupt")) {
        outAt = pt.ticks;
        assert.ok(pt.air && pt.vy > 0, "thrown up");
      }
      if (pt.tunnel) assert.deepEqual([pt.x, pt.z], [v.x, v.z]);
    }
    if (inAt == null) continue;
    assert.equal(outAt - inAt, ERUPT.wait);
    outs.push([pt.x, pt.z]);
  }
  assert.ok(outs.length >= 2, "some putts reach the crater");
  // Each comes out its own way (a hash of the hole and the tick), and
  // ends off the crater.
  for (const [x, z] of outs) assert.ok(Math.hypot(x - v.x, z - v.z) > 0.6);
  assert.ok(
    new Set(outs.map(([x, z]) => `${x.toFixed(1)},${z.toFixed(1)}`)).size > 1,
  );
});

test("a tunnel pipe swallows a ball and gives it back tiles on", () => {
  const { h, p } = findGen3((h) => h.pipes[0] && { p: h.pipes[0] });
  const ball = ballAt(p.x - p.dir[0] * 1.2, p.z - p.dir[1] * 1.2);
  const pt = strike(h, ball, quantise(Math.atan2(p.dir[1], p.dir[0]), 0.3), 0);
  let under = false,
    out = null;
  while (!pt.done) {
    step(pt);
    if (pt.tunnel) under = true;
    if (pt.hits.includes("spout")) out = tileAt(h, pt.x, pt.z);
  }
  assert.ok(under, "swallowed");
  assert.equal(out, h.tiles[p.exit.tileOut]);
});

test("third-generator ramps rise where they're drawn, at the rail", () => {
  const { h } = findGen3((h) => h.blimp && {});
  const b = h.blimp,
    t = h.tiles[b.tile],
    p = t.plank;
  const P = (a, c) => [
    t.cx + b.dir[0] * a - b.dir[1] * c,
    t.cz + b.dir[1] * a + b.dir[0] * c,
  ];
  const y0 = t.level * STEP_H;
  assert.ok(heightAt(h, ...P(p.end - 0.01, p.c)) > y0 + p.rise * 0.95);
  assert.equal(
    heightAt(h, ...P(-1.2, 0)),
    y0,
    "the middle of the tile is flat",
  );
});

test("the roller coaster: aboard while the car is in, set down on the far side", () => {
  const { h } = findGen3((h) => h.blimp?.kind === "coaster" && {});
  const b = h.blimp;
  const p = upTheRamp(h, b.period - b.phase, 0.6);
  let rode = false,
    dropped = null;
  while (!p.done) {
    step(p);
    if (p.ride) rode = true;
    if (p.hits.includes("drop")) dropped = { x: p.x, z: p.z };
  }
  assert.ok(rode, "aboard");
  assert.deepEqual(dropped, { x: b.drop.x, z: b.drop.z });
  // While the car is out, the barrier is down.
  const away = upTheRamp(h, b.period - b.phase + b.wait + 20, 0.6);
  while (!away.done) {
    step(away);
    assert.ok(!away.ride, "no ride while the car is away");
  }
});

test(
  "every hole of three third-generator courses can be holed",
  { timeout: 300000 },
  () => {
    const failed = [];
    for (let day = 7; day <= 9; day++)
      makeRound(daySeed(day), 9, 0, 3).forEach((h, i) => {
        if (play(h) > MAX_STROKES) failed.push(`#${day} hole ${i + 1}`);
      });
    assert.ok(failed.length <= 1, `unplayable: ${failed.join(", ")}`);
  },
);

// ── The fourth generator ─────────────────────────────────────────────────────

function findGen4(pred) {
  for (let day = 17; day <= 120; day++)
    for (const h of makeRound(daySeed(day), 9, 0, 4)) {
      const got = pred(h);
      if (got) return { h, ...got };
    }
  throw new Error("none found");
}
// A putt rolled out, with everything it hit and where it was at each hit.
function watch(h, ball, shot, k = 0) {
  const pt = strike(h, ball, shot, k);
  const hits = [],
    at = {};
  while (!pt.done) {
    step(pt);
    for (const hit of pt.hits) {
      hits.push(hit);
      at[hit] ??= { x: pt.x, z: pt.z, k: pt.k + pt.ticks };
    }
  }
  return { pt, hits, at };
}

test("a hippo: shut, its muzzle turns the ball away; open, it swallows it and gives it back beyond", () => {
  const { h, st } = findGen4((h) => {
    const st = h.structures.find((s) => s.kind === "hippo");
    return st && { st };
  });
  const along = (p) => (p.x - st.x) * st.dir[0] + (p.z - st.z) * st.dir[1];
  const from = ballAt(
    st.x + st.dir[0] * (STRUCT_FRONT - 1.6),
    st.z + st.dir[1] * (STRUCT_FRONT - 1.6),
  );
  const shot = quantise(Math.atan2(st.dir[1], st.dir[0]), 0.4);
  let eaten = 0,
    turned = 0;
  for (let k = 0; k < st.jaw.open + st.jaw.shut; k += 7) {
    const { hits, at } = watch(h, from, shot, k);
    if (hits.includes("gulp")) {
      eaten++;
      assert.ok(!hits.includes("hippo"), `k ${k}: in without a bump`);
      assert.ok(
        jawAt(st.jaw, at.gulp.k - 1).open,
        `k ${k}: its mouth was open`,
      );
      assert.ok(along(at.out) > STRUCT_BACK, "out of the far side");
    } else {
      turned++;
      assert.equal(hits[0], "hippo", `k ${k}: off its muzzle`);
      // Never nearer the door than the muzzle is thick.
      assert.ok(along(at.hippo) < STRUCT_FRONT - 0.3);
    }
  }
  assert.ok(eaten > 5 && turned > 5, `${eaten} eaten, ${turned} turned away`);
});

test("a loop: fast enough and the ball goes round and on; too slow and it rolls back out", () => {
  const { h, l } = findGen4((h) => h.loops[0] && { l: h.loops[0] });
  const along = (p) => (p.x - l.x) * l.dir[0] + (p.z - l.z) * l.dir[1];
  const across = (p) => (p.x - l.x) * l.cross[0] + (p.z - l.z) * l.cross[1];
  const spot = (a, c) =>
    ballAt(
      l.x + l.dir[0] * a + l.cross[0] * c,
      l.z + l.dir[1] * a + l.cross[1] * c,
    );
  const on = Math.atan2(l.dir[1], l.dir[0]);
  const near = -l.side * LOOP.aside;
  const tee = spot(LOOP.mouth - 1, near);
  // What it takes: speed² ≥ 5 G r at the mouth.
  assert.ok(Math.sqrt(5 * G * l.r) > 6 && Math.sqrt(5 * G * l.r) < 8);

  const slow = watch(h, tee, quantise(on, 0.2));
  assert.deepEqual(slow.hits.slice(0, 2), ["loop", "rollback"]);
  assert.ok(along(slow.at.rollback) < LOOP.mouth, "back out of the near mouth");
  assert.ok(Math.abs(across(slow.at.rollback) - near) < 1e-9);

  const fast = watch(h, tee, quantise(on, 0.6));
  assert.deepEqual(fast.hits.slice(0, 2), ["loop", "looped"]);
  assert.ok(along(fast.at.looped) > -LOOP.mouth, "out of the far mouth");
  assert.ok(Math.abs(across(fast.at.looped) + near) < 1e-9, "the other side");
  assert.ok(fast.at.looped.k - fast.at.loop.k >= 30, "a while going round");

  // Beside the mouth is wall.
  const wide = watch(h, spot(LOOP.mouth - 1, -near), quantise(on, 0.6));
  assert.ok(!wide.hits.includes("loop"));

  // And coming back, it is a loop the other way.
  const back = watch(
    h,
    spot(-LOOP.mouth + 1, -near),
    quantise(on + Math.PI, 0.6),
  );
  assert.deepEqual(back.hits.slice(0, 2), ["loop", "looped"]);
  assert.ok(along(back.at.looped) < LOOP.mouth);
});

test("a banked corner turns a putt on its outside line toward the way out; a ball left high on it rolls down", () => {
  const clear = (t) => t && !t.feature && !t.ramp && !t.bridge;
  const { h, i } = findGen4((h) => {
    const i = h.tiles.findIndex(
      (t, k) =>
        t.bank &&
        clear(h.tiles[k - 1]) &&
        clear(h.tiles[k + 1]) &&
        h.tiles[k - 1].level === t.level &&
        h.tiles[k + 1].level === t.level,
    );
    return i > 0 && { i };
  });
  const t = h.tiles[i],
    pv = h.tiles[i - 1];
  const out = (p) => (p.x - t.cx) * t.outDir[0] + (p.z - t.cz) * t.outDir[1];
  const on = Math.atan2(t.inDir[1], t.inDir[0]);
  // The same corner laid flat, to tell the bank's doing from the rail's.
  const flat = {
    ...h,
    tiles: h.tiles.map((x) => (x === t ? { ...x, bank: undefined } : x)),
  };
  // Straight at the corner along its outside: the flat one sends it back
  // the way it came, the bank brings it in toward the way out.
  for (const side of [1.2, 1.6])
    for (const p of [0.35, 0.5]) {
      const from = ballAt(
        pv.cx - t.outDir[0] * side,
        pv.cz - t.outDir[1] * side,
      );
      const banked = simulate(h, from, quantise(on, p), 0),
        dead = simulate(flat, from, quantise(on, p), 0);
      assert.ok(Math.abs(out(dead) + side) < 0.01, "flat: straight back");
      assert.ok(out(banked) > out(dead) + 0.8, `side ${side}, power ${p}`);
    }
  // Down the middle it never reaches the bank: as on the flat.
  const mid = ballAt(pv.cx + t.outDir[0], pv.cz + t.outDir[1]);
  const [m1, m2] = [h, flat].map((c) => simulate(c, mid, quantise(on, 0.5), 0));
  assert.deepEqual([m1.x, m1.z, m1.result], [m2.x, m2.z, m2.result]);
  // Set down high on the bank, it can't stay: down toward the middle.
  const high = ballAt(
    t.cx + (t.inDir[0] - t.outDir[0]) * 1.7,
    t.cz + (t.inDir[1] - t.outDir[1]) * 1.7,
  );
  const y0 = heightAt(h, high.x, high.z);
  const r = simulate(h, high, quantise(on, 0.01), 0);
  assert.equal(r.result, "rest");
  assert.ok(heightAt(h, r.x, r.z) < y0 - 0.2, "it rolled down");
});

test(
  "every hole of three fourth-generator courses can be holed",
  { timeout: 300000 },
  () => {
    const failed = [];
    for (let day = 17; day <= 19; day++)
      makeRound(daySeed(day), 9, 0, 4).forEach((h, i) => {
        if (play(h) > MAX_STROKES) failed.push(`#${day} hole ${i + 1}`);
      });
    assert.ok(failed.length <= 1, `unplayable: ${failed.join(", ")}`);
  },
);
