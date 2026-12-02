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
  DOOR_W,
  offBridge,
  makeHole,
  makeRound,
  holeSeed,
  tileAt,
  heightAt,
  slopeAt,
  LANE_HALF,
} from "../course.js";
import { daySeed, dayNumber, dayFromQuery } from "../daily.js";
import { hash, mulberry32 } from "../rng.js";
import { TILE, BALL_R } from "../constants.js";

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

test("rng: integer arithmetic, so every engine agrees", () => {
  const r = mulberry32(42);
  assert.deepEqual(
    [r.next(), r.next(), r.next()].map((x) => Math.round(x * 1e9)),
    [601103752, 448290559, 852465793],
  );
  assert.notEqual(holeSeed(1, 0), holeSeed(1, 1));
});

test("every hole is a lane: tee in the first tile, cup in the last, rails closed", () => {
  for (let day = 1; day <= 40; day++)
    for (const h of makeRound(daySeed(day), 9)) {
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
      // tile's two side rails stop at its gap, a piece on each platform.
      const open = (h.tiles.length - 1) * 2;
      const bridges = h.tiles.filter((t) => t.bridge).length;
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
        h.tiles.length * 4 - open - bridges * 2 - (h.blimp ? 1 : 0),
      );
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
        assert.ok(!t.ramp && !t.bridge, "never on a ramp or a bridge");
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
