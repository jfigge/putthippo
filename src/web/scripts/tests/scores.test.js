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
  saveTour,
  tourProgress,
  clearTour,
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

test("a score left waiting from another day isn't today's board", async () => {
  const store = makeStore(memory());
  store.s.initials = "ACE";
  recordDaily(store, 8, round(30)); // yesterday's, never sent
  const fetch = async (url, opts) => ({
    ok: true,
    status: 200,
    json: async () => ({ day: JSON.parse(opts.body).day }),
  });
  const opts = { fetch, base: "http://board.test" };
  assert.equal(await flushPending(store, { ...opts, at: 9 }), null);
  assert.deepEqual(store.s.pending, [], "sent all the same");
  recordDaily(store, 9, round(31));
  assert.deepEqual(await flushPending(store, { ...opts, at: 9 }), { day: 9 });
});

test("a tour left part way picks up that week, and a new week starts it again", () => {
  const ls = memory();
  let store = makeStore(ls);
  assert.equal(tourProgress(store, 3), null, "nothing yet");
  const shots = [{ a: 1, p: 0.5, k: 0, x: 1, z: 2, f: "c" }];
  saveTour(store, 3, [
    { par: 3, strokes: 2, shots },
    { par: 4, strokes: 5, shots: [] },
  ]);
  store = makeStore(ls); // a later visit
  const left = tourProgress(store, 3);
  assert.equal(left.holes.length, 2);
  assert.deepEqual(left.holes[0], { par: 3, strokes: 2, shots });
  assert.equal(left.cur, null, "between holes");
  clearTour(store);
  assert.equal(makeStore(ls).s.tour, undefined, "finished: gone");

  saveTour(store, 3, [{ par: 3, strokes: 3, shots: [] }]);
  store = makeStore(ls);
  assert.equal(tourProgress(store, 4), null, "Monday: last week's is dropped");
  // One begun on a generator that has since been replaced is dropped too.
  store.s.tour = { week: 1, holes: [{ par: 3, strokes: 3, shots: [] }] };
  assert.equal(tourProgress(store, 1), null, "week #1's first-generator tour");
  assert.equal(makeStore(ls).s.tour, undefined);
});

test("a hole left part way keeps its strokes, and a putt still rolling", () => {
  const ls = memory();
  let store = makeStore(ls);
  const cur = {
    strokes: 3,
    shots: [{ a: 1, p: 0.5, k: 10, x: 1, z: 2, f: "r" }],
    k: 400,
    x: 1,
    z: 2,
    putt: { a: 0.25, p: 0.75 },
  };
  saveTour(store, 5, [], cur);
  store = makeStore(ls);
  const left = tourProgress(store, 5);
  assert.deepEqual(left.holes, [], "still on hole 1");
  assert.deepEqual(left.cur, cur);
  store.s.tour.cur.k = "x";
  assert.equal(tourProgress(store, 5), null, "a broken hole is dropped");
});
