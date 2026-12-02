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
import {
  makeStore,
  recordDaily,
  recordWeekly,
  streak,
  parseInitials,
  flushPending,
} from "../scores.js";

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

test("the weekly tour keeps your best round of the week, and sends it", () => {
  const store = makeStore(memory());
  const tour = (st) => ({ holes: [{ par: 70, strokes: st, shots: [] }] });
  assert.equal(recordWeekly(store, 2, tour(80)), true);
  assert.equal(recordWeekly(store, 2, tour(85)), false);
  assert.equal(recordWeekly(store, 2, tour(74)), true);
  assert.deepEqual(store.s.weeks[2], { st: 74, par: 70, rounds: 3 });
  assert.deepEqual(store.s.pending, [{ week: 2, st: 74 }], "only the best");
});

test("waiting scores go to their own boards", async () => {
  const store = makeStore(memory());
  store.s.initials = "ACE";
  recordDaily(store, 9, round(30));
  recordWeekly(store, 2, round(72));
  const sent = [];
  const fetch = async (url, opts) => {
    sent.push([url.replace(/^.*\/board/, "/board"), JSON.parse(opts.body)]);
    return { ok: true, status: 200, json: async () => ({ url }) };
  };
  const last = await flushPending(store, {
    fetch,
    kind: "weekly",
    base: "http://board.test",
  });
  assert.deepEqual(
    sent.map(([u, b]) => [u, b.day ?? b.week, b.st]),
    [
      ["/board/daily", 9, 30],
      ["/board/weekly", 2, 72],
    ],
  );
  assert.match(last.url, /weekly/);
  assert.deepEqual(store.s.pending, []);
});
