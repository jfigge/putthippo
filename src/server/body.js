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

// body.js — a POST's text, read no further than it may run to. Kept free of
// Cloudflare's APIs, as board.js and shares.js are, so it runs under plain
// Node.

// The request's body as text, or null if it is longer than `max`
// characters. What it says its length is turns it away before any of it is
// read; and whatever it says, reading stops once it could no longer fit
// (a character is at most four bytes), so nothing long is ever held whole.
export async function readBody(request, max) {
  if (Number(request.headers.get("content-length")) > max * 4) return null;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const text = new TextDecoder();
  let out = "",
    bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > max * 4) {
      await reader.cancel();
      return null;
    }
    out += text.decode(value, { stream: true });
  }
  out += text.decode();
  return out.length > max ? null : out;
}
