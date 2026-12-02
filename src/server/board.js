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

// board.js — the boards' rules, kept free of Cloudflare's APIs so they run
// under plain Node. worker.js wires them to a Durable Object's SQLite
// storage; the tests use node:sqlite. Both are reached through
// `query(sql, ...binds) → rows`.
//
// Two boards, the same shape:
//
// - The daily board: one row per player per day, the first round they
//   finished on that day's course. A later round on the same day changes
//   nothing but the initials, which is what makes it Wordle-like: you get
//   one go that counts.
// - The weekly board: one row per player per week of the weekly tour, an
//   18-hole course played as often as you like. Your best round of the week
//   stands, as Duel Hippo's board keeps a player's best.
//
// A player is the random id their game made the first time it ran, never
// shown to anyone, so two players who both pick "ACE" are two rows. Names
// are three letters A–Z, and the few rude ones (the game's rude.js) are
// refused here as well as in the game, and hidden on the way out if one got
// in before.
//
// Fewest strokes ranks first, then who got there first. Days and weeks are
// the game's own count (web/scripts/daily.js); one is accepted only while
// it is current somewhere on Earth, one either side of the server's UTC
// day or week, so a score cannot be posted for a course that is long over
// or not out yet.

import { isRude } from "../web/scripts/rude.js";
import { utcDayNumber, utcWeekNumber } from "../web/scripts/daily.js";

export const TOP = 10;
export const HIDDEN = "???";
// Nine holes at the eight strokes a hole picks you up at; nine at one each.
export const MIN_STROKES = 9;
export const MAX_STROKES = 72;
// Rows older than this are deleted as new ones arrive: the board is for today.
export const KEEP_DAYS = 14;
// The weekly tour: eighteen holes, and a month of weeks kept.
export const WEEK_MIN_STROKES = 18;
export const WEEK_MAX_STROKES = 144;
export const KEEP_WEEKS = 4;

const ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const INITIALS = /^[A-Z]{3}$/;

export const parseId = (v) =>
  typeof v === "string" && ID.test(v.toLowerCase()) ? v.toLowerCase() : null;

export function parseInitials(v) {
  const s = typeof v === "string" ? v.trim().toUpperCase() : "";
  return INITIALS.test(s) && !isRude(s) ? s : null;
}

const near = (v, now) => {
  const d = typeof v === "string" ? Number(v) : v;
  if (!Number.isInteger(d)) return null;
  return Math.abs(d - now) <= 1 ? d : null;
};
export const parseDay = (v, now = Date.now()) => near(v, utcDayNumber(now));
export const parseWeek = (v, now = Date.now()) => near(v, utcWeekNumber(now));

// The rules of each board: the table, the column it is kept by, how its
// rounds are checked, and whether a later round can better an earlier one.
const KINDS = {
  daily: {
    key: "day",
    parse: parseDay,
    closed: "that day's board is closed",
    min: MIN_STROKES,
    max: MAX_STROKES,
    keep: KEEP_DAYS,
    best: false,
  },
  weekly: {
    key: "week",
    parse: parseWeek,
    closed: "that week's board is closed",
    min: WEEK_MIN_STROKES,
    max: WEEK_MAX_STROKES,
    keep: KEEP_WEEKS,
    best: true,
  },
};

// A submission from the game: {id, n, day, st} for the daily board, {id, n,
// week, st} for the weekly. Anything else is refused, with a reason for the
// developer reading the response.
export function parseSubmit(body, now = Date.now(), kind = "daily") {
  const K = KINDS[kind];
  if (!body || typeof body !== "object") return { error: "not an object" };
  const id = parseId(body.id);
  if (!id) return { error: "bad id" };
  const n = parseInitials(body.n);
  if (!n) return { error: "initials are three letters, A to Z" };
  const at = K.parse(body[K.key], now);
  if (at === null) return { error: K.closed };
  const st = body.st;
  if (!Number.isInteger(st) || st < K.min || st > K.max)
    return { error: "bad strokes" };
  return { entry: { id, n, [K.key]: at, st } };
}

const shown = (r) => ({ n: isRude(r.n) ? HIDDEN : r.n, st: Number(r.st) });

export const SCHEMA = Object.entries(KINDS).flatMap(([table, K]) => [
  `CREATE TABLE IF NOT EXISTS ${table} (
     ${K.key} INTEGER NOT NULL,
     id  TEXT NOT NULL,
     n   TEXT NOT NULL,
     st  INTEGER NOT NULL,
     at  INTEGER NOT NULL,
     PRIMARY KEY (${K.key}, id)
   )`,
  `CREATE INDEX IF NOT EXISTS ${table}_rank ON ${table} (${K.key}, st ASC, at ASC)`,
]);

// The daily board (as it always was), or the weekly with kind "weekly".
export function makeBoard(query, kind = "daily") {
  for (const sql of SCHEMA) query(sql);
  const K = KINDS[kind];
  const T = kind,
    C = K.key;

  function standing(at, id) {
    const [me] = query(
      `SELECT n, st, at FROM ${T} WHERE ${C} = ? AND id = ?`,
      at,
      id,
    );
    if (!me) return null;
    const [{ ahead }] = query(
      `SELECT COUNT(*) AS ahead FROM ${T}
       WHERE ${C} = ? AND (st < ? OR (st = ? AND at < ?))`,
      at,
      me.st,
      me.st,
      me.at,
    );
    return { rank: Number(ahead) + 1, ...shown(me) };
  }

  // A day's (or week's) top ten, the player's own place, and how many
  // played. Ids never leave the server: the game finds its own row by its
  // rank.
  function read(at, id = null) {
    const top = query(
      `SELECT n, st FROM ${T} WHERE ${C} = ? ORDER BY st ASC, at ASC LIMIT ?`,
      at,
      TOP,
    ).map(shown);
    const [{ total }] = query(
      `SELECT COUNT(*) AS total FROM ${T} WHERE ${C} = ?`,
      at,
    );
    return {
      [C]: at,
      top,
      me: id ? standing(at, id) : null,
      total: Number(total),
    };
  }

  // A finished round. On the daily board the first of the day stands and a
  // later one only renames; on the weekly a better round replaces the best
  // (and takes its time, for the tie-break), a worse one only renames.
  function submit(entry, now = Date.now()) {
    const { id, n, st } = entry,
      at = entry[C];
    const update = K.best
      ? `n = excluded.n,
         at = CASE WHEN excluded.st < ${T}.st THEN excluded.at ELSE ${T}.at END,
         st = MIN(${T}.st, excluded.st)`
      : `n = excluded.n`;
    query(
      `INSERT INTO ${T} (${C}, id, n, st, at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(${C}, id) DO UPDATE SET ${update}`,
      at,
      id,
      n,
      st,
      now,
    );
    query(`DELETE FROM ${T} WHERE ${C} < ?`, at - K.keep);
    return read(at, id);
  }

  return { read, submit };
}
