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

// board.js — the daily board's rules, kept free of Cloudflare's APIs so they
// run under plain Node. worker.js wires them to a Durable Object's SQLite
// storage; the tests use node:sqlite. Both are reached through
// `query(sql, ...binds) → rows`.
//
// One row per player per day: the first round they finished on that day's
// course. A player is the random id their game made the first time it ran,
// never shown to anyone, so two players who both pick "ACE" are two rows.
// A later round on the same day changes nothing but the initials, which is
// what makes it Wordle-like: you get one go that counts. Names are three
// letters A–Z, and the few rude ones (the game's rude.js) are refused here
// as well as in the game, and hidden on the way out if one got in before.
//
// Fewest strokes ranks first, then who got there first. Days are the game's
// own count (web/scripts/daily.js); a day is accepted only while it is today
// somewhere on Earth, one either side of the server's UTC day, so a score
// cannot be posted for a course that is long over or not out yet.

import { isRude } from "../web/scripts/rude.js";
import { utcDayNumber } from "../web/scripts/daily.js";

export const TOP = 10;
export const HIDDEN = "???";
// Nine holes at the eight strokes a hole picks you up at; nine at one each.
export const MIN_STROKES = 9;
export const MAX_STROKES = 72;
// Rows older than this are deleted as new ones arrive: the board is for today.
export const KEEP_DAYS = 14;

const ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const INITIALS = /^[A-Z]{3}$/;

export const parseId = (v) =>
  typeof v === "string" && ID.test(v.toLowerCase()) ? v.toLowerCase() : null;

export function parseInitials(v) {
  const s = typeof v === "string" ? v.trim().toUpperCase() : "";
  return INITIALS.test(s) && !isRude(s) ? s : null;
}

export function parseDay(v, now = Date.now()) {
  const d = typeof v === "string" ? Number(v) : v;
  if (!Number.isInteger(d)) return null;
  const today = utcDayNumber(now);
  return Math.abs(d - today) <= 1 ? d : null;
}

// A submission from the game: {id, n, day, st}. Anything else is refused,
// with a reason for the developer reading the response.
export function parseSubmit(body, now = Date.now()) {
  if (!body || typeof body !== "object") return { error: "not an object" };
  const id = parseId(body.id);
  if (!id) return { error: "bad id" };
  const n = parseInitials(body.n);
  if (!n) return { error: "initials are three letters, A to Z" };
  const day = parseDay(body.day, now);
  if (day === null) return { error: "that day's board is closed" };
  const st = body.st;
  if (!Number.isInteger(st) || st < MIN_STROKES || st > MAX_STROKES)
    return { error: "bad strokes" };
  return { entry: { id, n, day, st } };
}

const shown = (r) => ({ n: isRude(r.n) ? HIDDEN : r.n, st: Number(r.st) });

export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS daily (
     day INTEGER NOT NULL,
     id  TEXT NOT NULL,
     n   TEXT NOT NULL,
     st  INTEGER NOT NULL,
     at  INTEGER NOT NULL,
     PRIMARY KEY (day, id)
   )`,
  `CREATE INDEX IF NOT EXISTS daily_rank ON daily (day, st ASC, at ASC)`,
];

export function makeBoard(query) {
  for (const sql of SCHEMA) query(sql);

  function standing(day, id) {
    const [me] = query(
      `SELECT n, st, at FROM daily WHERE day = ? AND id = ?`,
      day,
      id,
    );
    if (!me) return null;
    const [{ ahead }] = query(
      `SELECT COUNT(*) AS ahead FROM daily
       WHERE day = ? AND (st < ? OR (st = ? AND at < ?))`,
      day,
      me.st,
      me.st,
      me.at,
    );
    return { rank: Number(ahead) + 1, ...shown(me) };
  }

  // A day's top ten, the player's own place, and how many played. Ids never
  // leave the server: the game finds its own row by its rank.
  function read(day, id = null) {
    const top = query(
      `SELECT n, st FROM daily WHERE day = ? ORDER BY st ASC, at ASC LIMIT ?`,
      day,
      TOP,
    ).map(shown);
    const [{ total }] = query(
      `SELECT COUNT(*) AS total FROM daily WHERE day = ?`,
      day,
    );
    return {
      day,
      top,
      me: id ? standing(day, id) : null,
      total: Number(total),
    };
  }

  // A finished round. The first of the day stands; a later one only renames.
  function submit({ id, n, day, st }, now = Date.now()) {
    query(
      `INSERT INTO daily (day, id, n, st, at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(day, id) DO UPDATE SET n = excluded.n`,
      day,
      id,
      n,
      st,
      now,
    );
    query(`DELETE FROM daily WHERE day < ?`, day - KEEP_DAYS);
    return read(day, id);
  }

  return { read, submit };
}
