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

// shares.js — the rules for shared rounds, kept free of Cloudflare's APIs so
// they run under plain Node. worker.js wires them to a Durable Object's SQLite
// storage and its alarm; the tests use node:sqlite.
//
// A round is the text the game makes of it (web/scripts/share.js). It is kept
// for SHARE_DAYS under a random id, for whoever has the link, then deleted.
// Anyone may leave one, so it is read with the game's own decoder and written
// out again: the table holds rounds of golf and nothing else. No player id
// comes with it.

import {
  SHARE_DAYS,
  ID_ALPHABET,
  ID_LEN,
  decodeRound,
  encodeRound,
} from "../web/scripts/share.js";

export const KEEP_MS = SHARE_DAYS * 24 * 60 * 60 * 1000;
// A tour of eighteen holes at eight strokes each is about 6,000 characters.
export const MAX_CODE = 8192;
// A flood guard: 15,000 of the longest rounds is about 120 MB.
export const MAX_LIVE = 15000;

export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS shares (
     id TEXT PRIMARY KEY,
     c  TEXT NOT NULL,
     at INTEGER NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS shares_at ON shares (at)`,
];

// 40 bits: too many to find a live one by guessing.
export function makeShareId(
  bytes = crypto.getRandomValues(new Uint8Array(ID_LEN)),
) {
  return Array.from(bytes, (b) => ID_ALPHABET[b & 31]).join("");
}

// What the game posts, {c: code}, as {code} to keep, or {error, status}.
export function parseShare(body) {
  const c = body && typeof body === "object" ? body.c : null;
  if (typeof c !== "string") return { error: "not a round", status: 400 };
  if (c.length > MAX_CODE) return { error: "too long", status: 413 };
  const round = decodeRound(c);
  if (!round) return { error: "not a round", status: 400 };
  const code = encodeRound({
    ...round,
    holes: round.holes.map((shots) => ({ shots })),
  });
  if (code.length > MAX_CODE) return { error: "too long", status: 413 };
  return { code };
}

export function makeShares(
  query,
  { makeId = makeShareId, max = MAX_LIVE } = {},
) {
  for (const sql of SCHEMA) query(sql);

  // Delete what has expired; when the next one will, or null if none is left.
  function sweep(now = Date.now()) {
    query(`DELETE FROM shares WHERE at <= ?`, now - KEEP_MS);
    const [{ first }] = query(`SELECT MIN(at) AS first FROM shares`);
    return first === null ? null : Number(first) + KEEP_MS;
  }

  // The new round's id, or null if there is no room for it.
  function save(code, now = Date.now()) {
    const [{ n }] = query(
      `SELECT COUNT(*) AS n FROM shares WHERE at > ?`,
      now - KEEP_MS,
    );
    if (Number(n) >= max) return null;
    for (let tries = 0; tries < 8; tries++) {
      const id = makeId();
      const [row] = query(
        `INSERT INTO shares (id, c, at) VALUES (?, ?, ?)
         ON CONFLICT(id) DO NOTHING RETURNING id`,
        id,
        code,
        now,
      );
      if (row) return id;
    }
    return null;
  }

  // Expired is gone, whether or not the sweep has been by.
  function read(id, now = Date.now()) {
    const [row] = query(
      `SELECT c FROM shares WHERE id = ? AND at > ?`,
      id,
      now - KEEP_MS,
    );
    return row ? row.c : null;
  }

  return { save, read, sweep };
}
