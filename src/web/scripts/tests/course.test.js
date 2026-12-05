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

// course.test.js — a seed is the whole hole, on every machine.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  blimpAt,
  gapAt,
  flagAt,
  FLAG,
  DOOR_W,
  offBridge,
  makeHole,
  makeRound,
  holeSeed,
  tileAt,
  heightAt,
  slopeAt,
  LANE_HALF,
  SAILS,
} from "../course.js";
import {
  daySeed,
  weekSeed,
  dayNumber,
  dayFromQuery,
  dayGen,
  weekGen,
  weekDays,
  GEN2_DAY,
  GEN2_WEEK,
} from "../daily.js";
import { hash, mulberry32 } from "../rng.js";
import { TILE, BALL_R, STEP_H } from "../constants.js";

test("the generator is pure: the same seed, the same hole", () => {
  const a = JSON.stringify(makeRound(daySeed(3), 9), drop);
  const b = JSON.stringify(makeRound(daySeed(3), 9), drop);
  assert.equal(a, b);
  assert.notEqual(a, JSON.stringify(makeRound(daySeed(4), 9), drop));
});

// The course a day gets must never change under players' feet: these pin
// course #1's shape. If a deliberate change to course.js moves them, the
// courses of days already played change too — bump nothing quietly; agree it
// (CLAUDE.md, "The invariant").
test("course #1 is the course #1 everyone played", () => {
  const r = makeRound(daySeed(1), 9);
  assert.deepEqual(
    r.map((h) => h.par),
    [3, 3, 4, 5, 4, 3, 5, 5, 5],
  );
  assert.equal(r[0].name, "Sunny Dip");
  assert.equal(hash(JSON.stringify(r, drop)), PINNED_DAY1);
});
// Re-pinned before release, as structures, bridges and blimp holes joined
// the course (no one had played course #1 yet). Re-pinned again for the
// realism pass (features/realism.md, December 2026): real-sized ball, cup
// and doors, slimmer rails, longer holes. Agreed with the owner that days
// #1–#4's courses change, and their old links no longer replay.
const PINNED_DAY1 = 2814117567;

// The second generator's courses, and the tours, pinned the same way: a
// change behind `gen >= 3` must leave every one of these alone. (Gen 2 lays
// out shared Free play rounds, `g2`; the tours of weeks before the third.)
test("the first two generators' courses and tours lay out as they did", () => {
  const pin = (r) => hash(JSON.stringify(r, drop));
  assert.equal(pin(makeRound(daySeed(1), 9, 0, 2)), 1287931435);
  assert.equal(pin(makeRound(0xf00dcafe, 9, 0, 2)), 2020517013);
  assert.equal(pin(makeRound(weekSeed(1), 18, 1, 1)), 3637158996);
  assert.equal(pin(makeRound(weekSeed(3), 18, 1, 2)), 2638035970);
});

test("rng: integer arithmetic, so every engine agrees", () => {
  const r = mulberry32(42);
  assert.deepEqual(
    [r.next(), r.next(), r.next()].map((x) => Math.round(x * 1e9)),
    [601103752, 448290559, 852465793],
  );
  assert.notEqual(holeSeed(1, 0), holeSeed(1, 1));
});

test("every hole is a lane: tee in the first tile, cup in the last, rails closed", () => {
  for (const gen of [1, 2])
    for (let day = 1; day <= 40; day++)
      for (const h of makeRound(daySeed(day), 9, 0, gen)) {
        assert.ok(h.tiles.length >= 7 && h.tiles.length <= 13, "length");
        assert.equal(tileAt(h, h.tee.x, h.tee.z), h.tiles[0]);
        assert.equal(tileAt(h, h.cup.x, h.cup.z), h.tiles.at(-1));
        assert.ok(h.par >= 2 && h.par <= 5);
        // Consecutive tiles touch; no tile is beside a non-consecutive one.
        h.tiles.forEach((t, i) => {
          h.tiles.forEach((u, j) => {
            const d = Math.abs(t.gx - u.gx) + Math.abs(t.gz - u.gz);
            if (Math.abs(i - j) === 1) assert.equal(d, 1);
            else if (i !== j)
              assert.ok(d > 1, `day ${day}: tiles ${i} and ${j} side by side`);
          });
        });
        // Four edges a tile, less the ones the lane passes through; a bridge
        // tile's two side rails stop at its gap, a piece on each platform; a
        // jump's stop at its lip, in two pieces (the flat, the kicker).
        const open = (h.tiles.length - 1) * 2;
        const bridges = h.tiles.filter((t) => t.bridge).length;
        const jumps = h.tiles.filter((t) => t.jump).length;
        const rails = h.walls.filter(
          (w) => !w.deck && !w.part && !w.mouth,
        ).length;
        const mouth = h.walls.filter((w) => w.mouth).length;
        assert.equal(
          mouth,
          h.blimp ? 2 : 0,
          "the blimp ramp's mouth splits one rail in two",
        );
        assert.equal(
          rails,
          h.tiles.length * 4 -
            open -
            bridges * 2 -
            (h.blimp ? 1 : 0) +
            jumps * 2,
        );
        assert.equal(h.walls.filter((w) => w.edge).length, jumps * 4);
        assert.equal(h.walls.filter((w) => w.part).length, bridges * 4);
        // Obstacles stand on the lane, inside its rails.
        for (const o of [
          ...h.bumpers,
          ...h.sands,
          ...h.waters,
          ...h.spinners,
          ...h.gates,
        ]) {
          const t = tileAt(h, o.x, o.z);
          assert.ok(t, "on the lane");
          assert.ok(
            !t.ramp && !t.bridge && !t.jump,
            "never on a ramp, a bridge or a jump",
          );
          assert.ok(
            Math.abs(o.x - t.cx) <= LANE_HALF &&
              Math.abs(o.z - t.cz) <= LANE_HALF,
          );
        }
        // Water leaves room to pass.
        for (const wv of h.waters) {
          const t = tileAt(h, wv.x, wv.z);
          const side = Math.abs(
            (wv.x - t.cx) * t.inDir[1] - (wv.z - t.cz) * t.inDir[0],
          );
          assert.ok(
            LANE_HALF - (side + wv.r) > BALL_R * 2 ||
              side - wv.r + LANE_HALF > BALL_R * 4,
          );
        }
      }
});

test("structures: cup-sized doors, each to one exit, at least one onwards", () => {
  const kinds = new Set();
  let back = 0;
  for (let day = 1; day <= 40; day++)
    for (const h of makeRound(daySeed(day), 9)) {
      assert.ok(h.structures.length <= 1);
      for (const st of h.structures) {
        kinds.add(st.kind);
        const t = h.tiles[st.tile];
        assert.equal(t.feature, "structure");
        assert.ok(st.tile > 0 && st.tile < h.tiles.length - 1);
        assert.ok(st.doors.length >= 1 && st.doors.length <= 3);
        if (st.kind === "ship") {
          assert.equal(st.doors.length, 1, "one hatch");
          const guns = st.doors[0].exit.cannons;
          assert.ok(
            guns.some((g) => g.side > 0) && guns.some((g) => g.side < 0),
          );
          assert.ok(h.tiles[st.tile].plank, "up a gangplank");
          continue;
        }
        assert.ok(
          st.doors.some((d) => d.exit.kind === "onward"),
          "a way on",
        );
        for (const d of st.doors) {
          assert.ok(
            Math.abs(d.c) + DOOR_W / 2 <= LANE_HALF,
            "door inside the rails",
          );
          if (d.exit.kind === "pipe") {
            back++;
            assert.ok(d.exit.tileOut < st.tile, "a pipe goes back");
            const u = tileAt(h, d.exit.x, d.exit.z);
            assert.equal(
              u,
              h.tiles[d.exit.tileOut],
              "and comes out on the lane",
            );
            assert.ok(Math.abs(Math.hypot(d.exit.dx, d.exit.dz) - 1) < 1e-9);
          }
        }
        // Onward exits use different slots in the back wall.
        const slots = st.doors
          .filter((d) => d.exit.kind === "onward")
          .map((d) => d.exit.c);
        assert.equal(new Set(slots).size, slots.length);
      }
    }
  assert.deepEqual([...kinds].sort(), ["barn", "house", "ship", "windmill"]);
  assert.ok(back > 10, "some doors send you back");
});

test("bridges: a deck across a gap, sometimes climbing a level", () => {
  let n = 0,
    climbs = 0;
  for (let day = 1; day <= 40; day++)
    for (const h of makeRound(daySeed(day), 9))
      for (const t of h.tiles.filter((t) => t.bridge)) {
        n++;
        const b = t.bridge;
        if (b.to !== b.from) climbs++;
        const P = (a, c = 0) => [
          t.cx + b.dir[0] * a - b.dir[1] * c,
          t.cz + b.dir[1] * a + b.dir[0] * c,
        ];
        assert.equal(heightAt(h, ...P(-1.8)), b.from * 0.9);
        assert.equal(heightAt(h, ...P(1.8)), b.to * 0.9);
        assert.ok(!offBridge(h, ...P(0, 0.4)), "on the deck");
        assert.ok(offBridge(h, ...P(0, 0.8)), "off the side");
        assert.ok(!offBridge(h, ...P(-1.6, 1.4)), "the platforms are solid");
      }
  assert.ok(n > 15 && climbs > 3);
});

test("blimps: a ramp to a rail, and a ride several tiles on", () => {
  let n = 0,
    hairpins = 0;
  for (let day = 1; day <= 40; day++)
    for (const h of makeRound(daySeed(day), 9)) {
      const b = h.blimp;
      if (!b) continue;
      n++;
      assert.ok(b.to - b.tile >= 3, "a real shortcut");
      const t = h.tiles[b.tile];
      assert.equal(t.feature, "blimp");
      assert.ok(t.plank && Math.abs(t.plank.c) + t.plank.half <= LANE_HALF);
      assert.ok(
        !same(b.dir, t.outDir) && !same(b.dir, [-t.inDir[0], -t.inDir[1]]),
        "up to a rail",
      );
      assert.equal(
        tileAt(h, b.drop.x, b.drop.z),
        h.tiles[b.to],
        "set down on the lane",
      );
      assert.equal(
        tileAt(h, b.from.x, b.from.z),
        null,
        "the dock is off the lane",
      );
      assert.ok(
        Math.hypot(b.drop.x - h.cup.x, b.drop.z - h.cup.z) > 0.5,
        "never on the cup",
      );
      // The timetable: docked, out, staying, back, round again.
      const legs = new Set();
      for (let k = 0; k < b.period; k += 10) legs.add(blimpAt(b, k).leg);
      assert.deepEqual([...legs].sort(), ["back", "dock", "out", "stay"]);
      const at = blimpAt(b, b.period * 3 - b.phase);
      assert.equal(at.leg, "dock");
      assert.ok(Math.abs(at.x - b.from.x) < 1e-9);
      if (b.to - b.tile >= 4) hairpins++;
      // Straight ahead from the leg up to it, a little off the middle.
      assert.ok(same(b.dir, t.inDir), "straight ahead");
      assert.ok(Math.abs(b.c) >= 0.45, "not dead straight");
      // Miss it, and the lane drops off a ledge…
      const next = h.tiles[b.tile + 1];
      assert.ok(next.ledge && next.level < t.level);
      // …goes the long way round, climbing back up on the way…
      const between = h.tiles.slice(b.tile + 1, b.to);
      assert.ok(between.some((u) => u.ramp && u.ramp.to > u.ramp.from));
      // …to the blimp's stop, which is high, and winds down to the cup.
      const stop = h.tiles[b.to];
      assert.ok(stop.level > next.level);
      assert.ok(
        h.tiles.slice(b.to).some((u) => u.ramp && u.ramp.to < u.ramp.from),
      );
      assert.ok(h.tiles.at(-1).level < stop.level);
    }
  assert.ok(n > 20 && hairpins > 5, `${n} blimps`);
});

test("ramps climb one step across one tile, and pull the ball back down", () => {
  let ramps = 0;
  for (let day = 1; day <= 20; day++)
    for (const h of makeRound(daySeed(day), 9))
      for (const t of h.tiles.filter((t) => t.ramp)) {
        ramps++;
        const [dx, dz] = t.ramp.dir;
        const foot = heightAt(
          h,
          t.cx - dx * (TILE / 2 - 0.01),
          t.cz - dz * (TILE / 2 - 0.01),
        );
        const head = heightAt(
          h,
          t.cx + dx * (TILE / 2 - 0.01),
          t.cz + dz * (TILE / 2 - 0.01),
        );
        assert.ok(Math.abs(head - foot) > 0.8, "a whole step");
        const [sx, sz] = slopeAt(h, t.cx, t.cz);
        assert.ok((sx * dx + sz * dz) * (head - foot) < 0, "downhill is down");
      }
  assert.ok(ramps > 10, "ramps happen");
});

test("days count from 28 November 2026, in the local calendar", () => {
  assert.equal(dayNumber(new Date(2026, 10, 28, 9)), 1);
  assert.equal(dayNumber(new Date(2026, 10, 28, 23, 59)), 1);
  assert.equal(dayNumber(new Date(2026, 10, 29, 0, 1)), 2);
  assert.equal(dayNumber(new Date(2027, 0, 1, 12)), 35);
  assert.equal(dayFromQuery({ search: "?day=12" }, true), 12);
  assert.equal(
    dayFromQuery({ search: "?day=12" }, false),
    null,
    "a built game ignores it",
  );
});

test("later holes in a round are longer", () => {
  let early = 0,
    late = 0;
  for (let day = 1; day <= 30; day++) {
    const r = makeRound(daySeed(day), 9);
    early += r[0].tiles.length + r[1].tiles.length;
    late += r[7].tiles.length + r[8].tiles.length;
  }
  assert.ok(late > early);
  assert.equal(makeHole(5, 0, 1).tiles.length >= 7, true);
});

function same(a, b) {
  return a[0] === b[0] && a[1] === b[1];
}

// JSON.stringify without the lookup map, which carries nothing new.
function drop(k, v) {
  return k === "lookup" ? undefined : v;
}

test("the weekly tour is harder: longer holes, more in the way", () => {
  let daily = 0,
    weekly = 0,
    hazards = 0,
    tourHazards = 0;
  const count = (h) =>
    h.spinners.length + h.gates.length + h.waters.length + h.structures.length;
  for (let w = 1; w <= 8; w++) {
    const tour = makeRound(hash(`w${w}`), 18, 1);
    const round = makeRound(hash(`w${w}`), 18);
    weekly += tour.reduce((n, h) => n + h.tiles.length, 0);
    daily += round.reduce((n, h) => n + h.tiles.length, 0);
    tourHazards += tour.reduce((n, h) => n + count(h), 0);
    hazards += round.reduce((n, h) => n + count(h), 0);
  }
  assert.ok(weekly > daily, `${weekly} tiles against ${daily}`);
  assert.ok(tourHazards > hazards, `${tourHazards} hazards against ${hazards}`);
});

// ── The second generator ─────────────────────────────────────────────────────

test("a day keeps the generator it was first laid out by", () => {
  const same = (a, b) => JSON.stringify(a, drop) === JSON.stringify(b, drop);
  for (let day = 1; day < GEN2_DAY; day++) {
    assert.equal(dayGen(day), 1, `day ${day}`);
    assert.ok(
      same(makeRound(daySeed(day), 9), makeRound(daySeed(day), 9, 0, 1)),
    );
  }
  assert.equal(dayGen(GEN2_DAY), 2);
  assert.equal(weekGen(GEN2_WEEK - 1), 1);
  assert.equal(weekGen(GEN2_WEEK), 2);
  // Both start on the same Monday.
  assert.equal(weekDays(GEN2_WEEK)[0], GEN2_DAY);
  // The new generator moves days already played, which is why it waits.
  assert.ok(
    !same(makeRound(daySeed(1), 9, 0, 1), makeRound(daySeed(1), 9, 0, 2)),
  );
});

test("jumps: a kicker to a lip, a chasm to the tile's edge, a corner beyond", () => {
  let n = 0;
  const gaps = [];
  for (let day = 1; day <= 60; day++)
    for (const h of makeRound(daySeed(day), 9, 0, 2)) {
      const i = h.tiles.findIndex((t) => t.jump);
      if (i < 0) continue;
      n++;
      assert.equal(h.tiles.filter((t) => t.jump).length, 1, "one a hole");
      const t = h.tiles[i],
        j = t.jump,
        next = h.tiles[i + 1];
      assert.ok(i > 0 && i < h.tiles.length - 1);
      assert.ok(
        i + 1 === h.tiles.length - 1 || !same(next.inDir, next.outDir),
        "a corner, or the cup's tile: a far rail to fly",
      );
      assert.ok(!next.ramp && next.level === t.level, "landing on the level");
      const gap = TILE / 2 - j.lip;
      gaps.push(gap);
      assert.ok(gap >= 1.3 && gap <= 2.4, `gap ${gap}`);
      assert.ok(j.lip - j.len >= -TILE / 2 + 0.6, "a run-up before the kicker");
      const P = (a) => [t.cx + j.dir[0] * a, t.cz + j.dir[1] * a];
      assert.equal(heightAt(h, ...P(j.lip - j.len - 0.2)), t.level * 0.9);
      assert.ok(
        Math.abs(heightAt(h, ...P(j.lip - 1e-6)) - (t.level * 0.9 + j.rise)) <
          1e-4,
      );
      assert.ok(!gapAt(h, ...P(j.lip - 0.01)) && gapAt(h, ...P(j.lip + 0.01)));
      const [sx, sz] = slopeAt(h, ...P(j.lip - j.len / 2));
      assert.ok(
        sx * j.dir[0] + sz * j.dir[1] < 0,
        "the kicker pulls back down",
      );
      // Nothing waits where it lands.
      for (const o of [
        ...h.bumpers,
        ...h.sands,
        ...h.waters,
        ...h.spinners,
        ...h.gates,
      ])
        assert.notEqual(tileAt(h, o.x, o.z), next);
    }
  assert.ok(n > 40 && n < 160, `${n} jumps in 540 holes`);
  assert.ok(Math.max(...gaps) - Math.min(...gaps) > 0.6, "gaps vary");
});

test("lighthouses: a door in the base, a wall across the lane, a lamp that turns", () => {
  let n = 0;
  for (let day = 1; day <= 60; day++)
    for (const h of makeRound(daySeed(day), 9, 0, 2))
      for (const st of h.structures.filter((s) => s.kind === "lighthouse")) {
        n++;
        assert.ok(st.tile < h.tiles.length - 1, "somewhere to land beyond");
        assert.equal(st.doors.length, 1);
        assert.equal(st.doors[0].exit.kind, "lamp");
        assert.ok(Math.abs(st.lamp.w) >= 0.5 && Math.abs(st.lamp.w) <= 0.8);
        const faces = h.faces.filter((f) => f.tile === st.tile);
        // The wall reaches rail to rail: nothing gets by on the felt.
        const across = faces.map((f) =>
          [f.ax, f.bx].map(
            (x, k) =>
              (x - st.x) * st.cross[0] + ([f.az, f.bz][k] - st.z) * st.cross[1],
          ),
        );
        const reach = across.flat();
        assert.ok(
          Math.min(...reach) <= -TILE / 2 + 1e-9 &&
            Math.max(...reach) >= TILE / 2 - 1e-9,
        );
        assert.ok(
          faces.every((f) => f.h > 0),
          "every face says how high it stands",
        );
      }
  assert.ok(n > 10, `${n} lighthouses`);
});

test("water varies in size, and the way past is always wider than it", () => {
  const sizes = [];
  for (let day = 1; day <= 40; day++)
    for (const h of makeRound(daySeed(day), 9, 0, 2))
      for (const wv of h.waters) {
        sizes.push(wv.r);
        assert.ok(wv.skim > 0, "fast enough, a ball skims it");
        const t = tileAt(h, wv.x, wv.z);
        const side = Math.abs(
          (wv.x - t.cx) * t.inDir[1] - (wv.z - t.cz) * t.inDir[0],
        );
        assert.ok(side + wv.r <= LANE_HALF, "inside the rails");
        assert.ok(side - wv.r + LANE_HALF > wv.r * 2, "more lane than water");
      }
  assert.ok(
    Math.min(...sizes) < 0.55 && Math.max(...sizes) > 0.8,
    "sizes vary",
  );
});

test("a ship's flag goes up and down, and is black about three times in five", () => {
  const { h, st } = (() => {
    for (let day = 1; day <= 60; day++)
      for (const h of makeRound(daySeed(day), 9, 0, 2))
        for (const st of h.structures) if (st.kind === "ship") return { h, st };
  })();
  const f = st.doors[0].exit.flag;
  assert.ok(f, "the second generator's ships fly one");
  let black = 0,
    hoists = 0,
    seen = new Set();
  const P = FLAG.up + f.fly + FLAG.down + FLAG.low;
  for (let n = 0; n < 400; n++) {
    const k = n * P + FLAG.up + 5 - f.phase + 100000 * P;
    const at = flagAt(f, h.seed, k);
    assert.equal(at.h, 1, "flying");
    seen.add(at.jolly);
    black += at.jolly;
    hoists++;
  }
  assert.ok(black / hoists > 0.5 && black / hoists < 0.7, `${black}/${hoists}`);
  assert.equal(seen.size, 2);
  assert.equal(flagAt(f, h.seed, P - f.phase + 1).h > 0, true);
  assert.equal(flagAt(f, h.seed, 2 * P - f.phase - 1).h, 0, "at the foot");
});

test("spinners: the second generator's are 60% to the whole of the first's", () => {
  const halves = [];
  for (let day = 1; day <= 40; day++) {
    for (const h of makeRound(daySeed(day), 9, 0, 1))
      for (const s of h.spinners) assert.equal(s.half, 1.55);
    for (const h of makeRound(daySeed(day), 9, 0, 2))
      for (const s of h.spinners) halves.push(s.half);
  }
  assert.ok(halves.every((v) => v >= 1.55 * 0.6 && v <= 1.55));
  assert.ok(Math.min(...halves) < 1.0 && Math.max(...halves) > 1.45);
});

test("rollers and moguls: the second generator's, rarer than the rest, level with the flat at their edges", () => {
  let rollers = 0,
    moguls = 0,
    spinners = 0;
  for (let day = 1; day <= 60; day++) {
    for (const h of makeRound(daySeed(day), 9, 0, 1))
      assert.ok(!h.tiles.some((t) => t.rollers || t.moguls), "not before");
    for (const h of makeRound(daySeed(day), 9, 0, 2)) {
      spinners += h.spinners.length;
      for (const t of h.tiles) {
        const flat = t.level * STEP_H;
        // The felt's slope agrees with its height, and the bumps rise from
        // the flat, never below it.
        const check = (x, z, top) => {
          if (tileAt(h, x, z) !== t) return;
          const y = heightAt(h, x, z);
          assert.ok(y >= flat - 1e-9 && y <= flat + top + 1e-9);
          const e = 1e-4;
          const [sx, sz] = slopeAt(h, x, z);
          const gx = (heightAt(h, x + e, z) - heightAt(h, x - e, z)) / (2 * e),
            gz = (heightAt(h, x, z + e) - heightAt(h, x, z - e)) / (2 * e);
          assert.ok(Math.abs(sx + gx) < 1e-3 && Math.abs(sz + gz) < 1e-3);
        };
        if (t.rollers) {
          rollers++;
          const ro = t.rollers;
          for (let a = -1.9; a <= 1.9; a += 0.05)
            for (const c of [-1.5, 0, 1.5])
              check(
                t.cx + ro.dir[0] * a + ro.dir[1] * c,
                t.cz + ro.dir[1] * a - ro.dir[0] * c,
                ro.amp,
              );
          // Each end of the band is on the flat, and flat.
          for (const a of [-ro.len / 2, ro.len / 2]) {
            const x = t.cx + ro.dir[0] * a,
              z = t.cz + ro.dir[1] * a;
            assert.ok(Math.abs(heightAt(h, x, z) - flat) < 1e-9);
            assert.ok(Math.hypot(...slopeAt(h, x, z)) < 1e-9);
          }
        }
        if (t.moguls) {
          moguls++;
          const m = t.moguls;
          // On the tile, clear of the rails.
          assert.equal(tileAt(h, m.x, m.z), t);
          const off = Math.abs(
            (m.x - t.cx) * t.inDir[1] - (m.z - t.cz) * t.inDir[0],
          );
          assert.ok(off + m.r <= LANE_HALF);
          const along = Math.abs(
            (m.x - t.cx) * t.inDir[0] + (m.z - t.cz) * t.inDir[1],
          );
          assert.ok(along + m.r <= TILE / 2);
          // Half as big again as a sand trap (1.1).
          assert.ok(Math.abs(m.r - 1.65) < 1e-9);
          for (let x = -1.8; x <= 1.8; x += 0.07)
            for (let z = -1.8; z <= 1.8; z += 0.07)
              check(m.x + x, m.z + z, m.amp);
          // Round its edge, on the flat and flat.
          for (let th = 0; th < 6.28; th += 0.2) {
            const x = m.x + Math.cos(th) * m.r,
              z = m.z + Math.sin(th) * m.r;
            assert.ok(Math.abs(heightAt(h, x, z) - flat) < 1e-9);
            assert.ok(Math.hypot(...slopeAt(h, x, z)) < 1e-9);
          }
        }
      }
    }
  }
  assert.ok(rollers > 5 && moguls > 5, "there are some");
  assert.ok(rollers < spinners && moguls < spinners, "and fewer than spinners");
});

test("the second generator's flagstick is solid; the first's isn't", () => {
  for (const h of makeRound(daySeed(3), 9, 0, 1))
    assert.equal(h.pin, undefined);
  for (const h of makeRound(daySeed(3), 9, 0, 2)) assert.equal(h.pin, true);
});

test("windmill sails: 55% gaps at the tips, and too low to roll under", () => {
  const q = (2 * Math.PI * SAILS.to) / 4;
  assert.ok(Math.abs(SAILS.outer / q - 0.45) < 1e-9);
  assert.ok(SAILS.hub - SAILS.to < 2 * BALL_R);
});

test("gates: the second generator's are 70% to the whole of the first's", () => {
  const halves = [];
  for (let day = 1; day <= 40; day++) {
    for (const h of makeRound(daySeed(day), 9, 0, 1))
      for (const g of h.gates) assert.equal(g.half, 0.9);
    for (const h of makeRound(daySeed(day), 9, 0, 2))
      for (const g of h.gates) halves.push(g.half);
  }
  assert.ok(halves.every((v) => v >= 0.9 * 0.7 && v <= 0.9));
  assert.ok(Math.min(...halves) < 0.7 && Math.max(...halves) > 0.85);
});
