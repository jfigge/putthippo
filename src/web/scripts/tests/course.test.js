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
    [3, 3, 3, 4, 3, 3, 5, 5, 5],
  );
  assert.equal(r[0].name, "Bubble Pond");
  assert.equal(hash(JSON.stringify(r, drop)), PINNED_DAY1);
});
const PINNED_DAY1 = 4283550756;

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
      assert.ok(h.tiles.length >= 3 && h.tiles.length <= 9, "length");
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
      // Four edges a tile, less the ones the lane passes through.
      const open = (h.tiles.length - 1) * 2;
      assert.equal(h.walls.length, h.tiles.length * 4 - open);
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
        assert.ok(!t.ramp, "never on a ramp");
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
  assert.equal(makeHole(5, 0, 1).tiles.length >= 3, true);
});

// JSON.stringify without the lookup map, which carries nothing new.
function drop(k, v) {
  return k === "lookup" ? undefined : v;
}
