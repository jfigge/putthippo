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

// shares.js — a shared round's trip to the match server and back.
//
// The server (server/shares.js) keeps the round's text for SHARE_DAYS under a
// short id, which is all the challenge link carries. Neither call throws: the
// game always has something to show or share.

import { boardBase } from "../scores.js";
import { decodeRound, isShareId } from "../share.js";

// Safari and Chrome let a tap open the share sheet for about five seconds
// after it, so the upload must give up sooner.
const SAVE_MS = 4000;
const READ_MS = 10000;

// Fetch and parse, all within `ms`.
async function getJson(f, url, opts, ms) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await f(url, { ...opts, signal: ctl.signal });
    return { status: res.status, body: res.ok ? await res.json() : null };
  } finally {
    clearTimeout(timer);
  }
}

// Leave a round (share.js encodeRound) with the server: its id, or null.
export async function saveShare(
  code,
  { fetch: f = globalThis.fetch, base = boardBase(), ms = SAVE_MS } = {},
) {
  if (!base) return null;
  try {
    const { body } = await getJson(
      f,
      `${base}/share`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ c: code }),
      },
      ms,
    );
    return isShareId(body?.id) ? body.id : null;
  } catch {
    return null;
  }
}

// The round left under an id: {state: "ready", round}, or "gone" (expired, or
// never was), or "error" (the server can't be reached; worth another try).
export async function readShare(
  id,
  { fetch: f = globalThis.fetch, base = boardBase(), ms = READ_MS } = {},
) {
  if (!base) return { state: "error" };
  try {
    const { status, body } = await getJson(f, `${base}/share/${id}`, {}, ms);
    if (status === 404) return { state: "gone" };
    if (!body) return { state: "error" };
    const round = decodeRound(body.c);
    return round ? { state: "ready", round } : { state: "gone" };
  } catch {
    return { state: "error" };
  }
}
