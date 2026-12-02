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

// board.test.mjs — the daily board's rules, on node:sqlite in place of the
// Durable Object's database (the same SQLite dialect).

import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import {
  makeBoard,
  parseSubmit,
  parseDay,
  TOP,
  HIDDEN,
  KEEP_DAYS,
  KEEP_WEEKS,
} from "../board.js";
import {
  utcDayNumber,
  utcWeekNumber,
  weekOf,
  weekDays,
} from "../../web/scripts/daily.js";

const fresh = (kind = "daily") => {
  const db = new DatabaseSync(":memory:");
  return makeBoard((sql, ...binds) => db.prepare(sql).all(...binds), kind);
};
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const NOW = Date.UTC(2026, 11, 3, 12); // course #6, at noon UTC
const DAY = utcDayNumber(NOW);

test("the epoch: 28 November 2026 is course #1", () => {
  assert.equal(utcDayNumber(Date.UTC(2026, 10, 28, 0, 0, 1)), 1);
  assert.equal(DAY, 6);
});

test("a submission is checked: id, initials, day, strokes", () => {
  const ok = { id: id(1), n: "ace", day: DAY, st: 31 };
  assert.deepEqual(parseSubmit(ok, NOW).entry, {
    id: id(1),
    n: "ACE",
    day: DAY,
    st: 31,
  });
  assert.match(parseSubmit({ ...ok, id: "x" }, NOW).error, /id/);
  assert.match(parseSubmit({ ...ok, n: "AB" }, NOW).error, /initials/);
  assert.match(parseSubmit({ ...ok, n: "A1C" }, NOW).error, /initials/);
  assert.match(parseSubmit({ ...ok, st: 8 }, NOW).error, /strokes/);
  assert.match(parseSubmit({ ...ok, st: 73 }, NOW).error, /strokes/);
  assert.match(parseSubmit({ ...ok, st: 30.5 }, NOW).error, /strokes/);
  assert.match(parseSubmit({ ...ok, day: DAY - 2 }, NOW).error, /closed/);
  assert.match(parseSubmit({ ...ok, day: DAY + 2 }, NOW).error, /closed/);
  assert.ok(
    parseSubmit({ ...ok, day: DAY - 1 }, NOW).entry,
    "yesterday, somewhere west",
  );
  assert.ok(
    parseSubmit({ ...ok, day: DAY + 1 }, NOW).entry,
    "tomorrow, somewhere east",
  );
  assert.equal(parseDay("6", NOW), 6);
  assert.equal(parseDay("six", NOW), null);
});

test("fewest strokes first, then whoever got there first", () => {
  const b = fresh();
  b.submit({ id: id(1), n: "AAA", day: DAY, st: 30 }, 1);
  b.submit({ id: id(2), n: "BBB", day: DAY, st: 28 }, 2);
  b.submit({ id: id(3), n: "CCC", day: DAY, st: 30 }, 3);
  const r = b.read(DAY, id(3));
  assert.deepEqual(
    r.top.map((e) => e.n),
    ["BBB", "AAA", "CCC"],
  );
  assert.equal(r.me.rank, 3);
  assert.equal(r.total, 3);
});

test("the day's first round stands; a later one only renames", () => {
  const b = fresh();
  b.submit({ id: id(1), n: "AAA", day: DAY, st: 35 }, 1);
  const r = b.submit({ id: id(1), n: "ZED", day: DAY, st: 20 }, 2);
  assert.deepEqual(r.top, [{ n: "ZED", st: 35 }]);
});

test("each day is its own board", () => {
  const b = fresh();
  b.submit({ id: id(1), n: "AAA", day: DAY, st: 30 }, 1);
  b.submit({ id: id(1), n: "AAA", day: DAY + 1, st: 25 }, 2);
  assert.equal(b.read(DAY).top[0].st, 30);
  assert.equal(b.read(DAY + 1).top[0].st, 25);
});

test("the top ten, and a player below it still finds their place", () => {
  const b = fresh();
  for (let i = 0; i < 14; i++)
    b.submit({ id: id(i), n: "ABC", day: DAY, st: 20 + i }, i);
  const r = b.read(DAY, id(13));
  assert.equal(r.top.length, TOP);
  assert.deepEqual(r.me, { rank: 14, n: "ABC", st: 33 });
});

test("ids never leave the server", () => {
  const b = fresh();
  const r = b.submit({ id: id(7), n: "ABC", day: DAY, st: 30 }, 1);
  assert.ok(!JSON.stringify(r).includes(id(7)));
});

test("rude initials that got in are hidden on the way out", () => {
  const db = new DatabaseSync(":memory:");
  const b = makeBoard((sql, ...binds) => db.prepare(sql).all(...binds));
  db.prepare(
    `INSERT INTO daily (day, id, n, st, at) VALUES (?, ?, ?, ?, ?)`,
  ).run(DAY, id(1), "ASS", 30, 1);
  assert.equal(b.read(DAY).top[0].n, HIDDEN);
});

test("old days are cleared as new rounds arrive", () => {
  const b = fresh();
  b.submit({ id: id(1), n: "AAA", day: DAY - KEEP_DAYS - 1, st: 30 }, 1);
  b.submit({ id: id(2), n: "BBB", day: DAY, st: 30 }, 2);
  assert.equal(b.read(DAY - KEEP_DAYS - 1).total, 0);
});

// ── The weekly tour ──────────────────────────────────────────────────────────
const WEEK = utcWeekNumber(NOW);

test("weeks run Monday to Sunday, from Monday 30 November 2026", () => {
  assert.equal(weekOf(3), 1, "course #3 is that Monday");
  assert.equal(weekOf(9), 1, "and #9 the Sunday");
  assert.equal(weekOf(10), 2);
  assert.equal(weekOf(2), 0);
  assert.deepEqual(weekDays(1), [3, 9]);
  assert.equal(WEEK, 1);
  assert.equal(new Date(Date.UTC(2026, 10, 30)).getUTCDay(), 1);
});

test("a tour is checked: eighteen holes' worth of strokes, this week", () => {
  const ok = { id: id(1), n: "ace", week: WEEK, st: 70 };
  assert.deepEqual(parseSubmit(ok, NOW, "weekly").entry, {
    id: id(1),
    n: "ACE",
    week: WEEK,
    st: 70,
  });
  assert.match(parseSubmit({ ...ok, st: 17 }, NOW, "weekly").error, /strokes/);
  assert.match(parseSubmit({ ...ok, st: 145 }, NOW, "weekly").error, /strokes/);
  assert.match(
    parseSubmit({ ...ok, week: WEEK + 2 }, NOW, "weekly").error,
    /closed/,
  );
  assert.ok(parseSubmit({ ...ok, week: WEEK - 1 }, NOW, "weekly").entry);
});

test("the week's best round stands; a worse one only renames", () => {
  const b = fresh("weekly");
  b.submit({ id: id(1), n: "AAA", week: WEEK, st: 80 }, 1);
  b.submit({ id: id(2), n: "BBB", week: WEEK, st: 75 }, 2);
  let r = b.submit({ id: id(1), n: "AAA", week: WEEK, st: 72 }, 3);
  assert.deepEqual(r.top, [
    { n: "AAA", st: 72 },
    { n: "BBB", st: 75 },
  ]);
  assert.equal(r.me.rank, 1);
  r = b.submit({ id: id(1), n: "ZED", week: WEEK, st: 90 }, 4);
  assert.deepEqual(r.top[0], { n: "ZED", st: 72 });
  assert.equal(r.total, 2);
});

test("a tie on the week goes to whoever reached it first", () => {
  const b = fresh("weekly");
  b.submit({ id: id(1), n: "AAA", week: WEEK, st: 80 }, 1);
  b.submit({ id: id(2), n: "BBB", week: WEEK, st: 74 }, 2);
  // AAA's round of 74 comes later than BBB's, so it ranks behind.
  b.submit({ id: id(1), n: "AAA", week: WEEK, st: 74 }, 3);
  const r = b.read(WEEK, id(1));
  assert.deepEqual(
    r.top.map((e) => e.n),
    ["BBB", "AAA"],
  );
  assert.equal(r.me.rank, 2);
});

test("the weekly board keeps its own table, and a month of weeks", () => {
  const db = new DatabaseSync(":memory:");
  const q = (sql, ...binds) => db.prepare(sql).all(...binds);
  const daily = makeBoard(q),
    weekly = makeBoard(q, "weekly");
  daily.submit({ id: id(1), n: "AAA", day: DAY, st: 30 }, 1);
  weekly.submit(
    { id: id(1), n: "AAA", week: WEEK - KEEP_WEEKS - 1, st: 80 },
    1,
  );
  weekly.submit({ id: id(2), n: "BBB", week: WEEK, st: 70 }, 2);
  assert.equal(daily.read(DAY).total, 1);
  assert.equal(weekly.read(WEEK).total, 1);
  assert.equal(weekly.read(WEEK - KEEP_WEEKS - 1).total, 0);
  assert.ok(!JSON.stringify(weekly.read(WEEK, id(2))).includes(id(2)));
});
