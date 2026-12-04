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

// fairness.test.mjs — a course the bot can't get round is not a fair one.
// `node tools/fairness.mjs 1 60` plays two months of courses; this plays a
// couple, to catch a change that leaves a hole unfinishable.

import { test } from "node:test";
import assert from "node:assert/strict";
import { survey, laneDistance } from "../fairness.mjs";
import { makeRound } from "../../web/scripts/course.js";
import { daySeed } from "../../web/scripts/daily.js";

test("the lane distance shrinks toward the cup", () => {
  const h = makeRound(daySeed(1), 9)[3];
  const d0 = laneDistance(h, h.tee.x, h.tee.z);
  const t = h.tiles[2];
  assert.ok(laneDistance(h, t.cx, t.cz) < d0);
  assert.ok(laneDistance(h, h.cup.x, h.cup.z) < 1e-9);
});

test("the bot finishes every hole of the first daily courses", () => {
  const { stuck } = survey(1, 2);
  assert.deepEqual(stuck, []);
});

test("and of the second generator's, with its jumps and lighthouses", () => {
  const { stuck } = survey(19, 20, { gen: 2 });
  assert.deepEqual(stuck, []);
});
