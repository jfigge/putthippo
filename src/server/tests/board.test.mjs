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
} from "../board.js";
import { utcDayNumber } from "../../web/scripts/daily.js";

const fresh = () => {
  const db = new DatabaseSync(":memory:");
  return makeBoard((sql, ...binds) => db.prepare(sql).all(...binds));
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
