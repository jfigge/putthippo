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

// scores.test.js — the day's first round counts, and the streak counts days.

import { test } from "node:test";
import assert from "node:assert/strict";
import { makeStore, recordDaily, streak, parseInitials } from "../scores.js";

const memory = () => {
  const m = new Map();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => m.set(k, v),
    removeItem: (k) => m.delete(k),
  };
};
const round = (st) => ({ holes: [{ par: 27, strokes: st, shots: [] }] });

test("a player gets a random id once, kept on the device", () => {
  const ls = memory();
  const a = makeStore(ls).s.id;
  assert.match(a, /^[0-9a-f-]{36}$/);
  assert.equal(makeStore(ls).s.id, a);
});

test("the first round of the day is the one that counts", () => {
  const store = makeStore(memory());
  assert.equal(recordDaily(store, 5, round(30)), true);
  assert.equal(recordDaily(store, 5, round(22)), false);
  assert.equal(store.s.days[5].st, 30);
  assert.deepEqual(store.s.pending, [{ day: 5, st: 30 }]);
});

test("a streak is days in a row, today's still allowed to come", () => {
  const store = makeStore(memory());
  for (const d of [3, 4, 5]) recordDaily(store, d, round(30));
  assert.equal(streak(store, 5), 3);
  assert.equal(
    streak(store, 6),
    3,
    "today not played yet: yesterday's streak holds",
  );
  assert.equal(streak(store, 7), 0);
});

test("initials: three letters, nothing rude", () => {
  assert.equal(parseInitials(" jjf "), "JJF");
  assert.equal(parseInitials("ab"), null);
  assert.equal(parseInitials("ass"), null);
});
