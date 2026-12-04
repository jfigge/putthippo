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

// share.js — the scorecard you paste to friends, and the challenge link in it.
//
// The card is Wordle's idea: one square per hole, so a group chat sees how a
// round went without seeing the course. The link under it leads to the whole
// round — which course, the player's name, and every putt (angle, power, the
// hole tick it was struck at, and where it stopped) — and whoever opens it
// plays the same course against the sender's ball as a ghost. No account.
//
// The link holds only an id; the round itself waits on the match server for
// SHARE_DAYS (server/shares.js, net/shares.js). Rounds used to travel whole in
// the link's #fragment, but that ran to thousands of characters, and Messages
// stops underlining an address well short of that, so the tap lost the round.
// Those older links still open.
//
// The server imports this module to check what it is sent, so it must not
// touch the DOM or the network.

import { EMOJI, Q_POS, MAX_STROKES } from "./constants.js";

export const SITE = "https://hippoherd.com/putthippo/";
const VERSION = "1";

// An invitation to a multi-player room: the code, and a link to the game
// that opens straight onto joining it (?room=ABCD, read by roomFromQuery).
// The link is always the website's: a desktop or iPhone app's own page
// address is no use to a friend.
export const inviteLink = (code) => `${SITE}?room=${code}`;
export const inviteText = (code) =>
  `Come and putt with me in Putt Hippo! Room ${code}\n${inviteLink(code)}`;
// A room code from the page's address, or null. (Codes are four letters:
// the server's room.js ALPHABET.)
export function roomFromQuery(loc) {
  const m = /[?&]room=([A-Za-z]{4})(?:&|$)/.exec(loc?.search || "");
  return m ? m[1].toUpperCase() : null;
}

// How long a shared round is kept, and the id it is kept under (Crockford's
// base 32: no i, l, o or u).
export const SHARE_DAYS = 3;
export const ID_ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz";
export const ID_LEN = 8;
const ID = new RegExp(`^[${ID_ALPHABET}]{${ID_LEN}}$`);
export const isShareId = (v) => typeof v === "string" && ID.test(v);

// One hole's square: strokes against par.
export function square(strokes, par) {
  if (strokes === 1) return EMOJI.ace;
  if (strokes < par) return EMOJI.under;
  if (strokes === par) return EMOJI.par;
  if (strokes === par + 1) return EMOJI.bogey;
  return EMOJI.worse;
}

// A hole's strokes from its putts: one each, one more for each in the water;
// a hole that never reached the cup was picked up at MAX_STROKES.
export function holeStrokes(shots) {
  const holed = shots.length && shots[shots.length - 1].f === "c";
  if (!holed) return MAX_STROKES;
  return Math.min(
    MAX_STROKES,
    shots.length + shots.filter((s) => s.f === "w").length,
  );
}

// "−2", "E", "+3": a total against par, the golf way (a real minus sign).
export function toPar(strokes, par) {
  const d = strokes - par;
  return d === 0 ? "E" : d < 0 ? `−${-d}` : `+${d}`;
}

export function roundTitle(round) {
  return round.day
    ? `Putt Hippo #${round.day}`
    : round.week
      ? `Putt Hippo · weekly tour #${round.week}`
      : `Putt Hippo · course ${seedCode(round.seed)}`;
}

// The text to share: title and total, the squares (nine to a row), and a
// link: the challenge's, or just the game's if there is no challenge to give.
export function card(round, link = SITE) {
  const strokes = round.holes.reduce((s, h) => s + h.strokes, 0);
  const par = round.holes.reduce((s, h) => s + h.par, 0);
  const squares = round.holes.map((h) => square(h.strokes, h.par));
  const rows = [];
  for (let i = 0; i < squares.length; i += 9)
    rows.push(squares.slice(i, i + 9).join(""));
  return [
    `⛳ ${roundTitle(round)} — ${strokes} (${toPar(strokes, par)})`,
    ...rows,
    link,
  ].join("\n");
}

// A Free play course's seed as people say it: eight hex digits.
export const seedCode = (seed) =>
  (seed >>> 0).toString(16).toUpperCase().padStart(8, "0");
export const parseSeedCode = (s) =>
  /^[0-9A-F]{1,8}$/i.test(String(s || "").trim())
    ? parseInt(s, 16) >>> 0
    : null;

// A code found in pasted text: the code alone, or within whatever came with
// it ("`983A70F0`", "course 983A70F0, against their ball."), as eight hex
// digits standing on their own.
export function findSeedCode(text) {
  const s = String(text || "").trim();
  const alone = parseSeedCode(s.replace(/^[`'"#\s]+|[`'".,;\s]+$/g, ""));
  if (alone !== null) return alone;
  const m = /(?:^|[^0-9A-Z])(?:0x)?([0-9A-F]{8})(?![0-9A-Z])/i.exec(s);
  return m ? parseInt(m[1], 16) >>> 0 : null;
}

// ── The round, as text ───────────────────────────────────────────────────────
//
//   1|d42|Jason|a,p,k,x,z,f/…;…        (d42: daily #42; sF00DCAFE: free seed;
//                                        w3: the weekly tour of week #3)
//
// A free seed is laid out by the generator it was played on (course.js
// GEN): sF00DCAFE is the first, sF00DCAFEg2 the second. A day or a week
// says which itself (daily.js).
//
// Numbers are integers: angle and power in thousandths, positions in
// hundredths. f is how the putt ended: c in the cup, w in the water, r at
// rest. A hole whose ball was picked up (MAX_STROKES) ends without a c.

export function encodeRound(round) {
  const course = round.day
    ? `d${round.day}`
    : round.week
      ? `w${round.week}`
      : `s${seedCode(round.seed)}${round.gen > 1 ? `g${round.gen}` : ""}`;
  const holes = round.holes.map((h) =>
    h.shots
      .map((s) =>
        [
          Math.round(s.a * 1000),
          Math.round(s.p * 1000),
          s.k,
          Math.round(s.x * Q_POS),
          Math.round(s.z * Q_POS),
          s.f || "r",
        ].join(","),
      )
      .join("/"),
  );
  const name = String(round.name || "")
    .replace(/[|;/,]/g, "")
    .slice(0, 12);
  return toB64(
    `${VERSION}|${course}|${name}|${round.holes.length}|${holes.join(";")}`,
  );
}

export function decodeRound(code) {
  try {
    const parts = fromB64(code).split("|");
    if (parts[0] !== VERSION || parts.length !== 5) return null;
    const [, course, name, count, body] = parts;
    const n = Number(count);
    if (!Number.isInteger(n) || n < 1 || n > 18) return null;
    let day = null,
      seed = null,
      week = null,
      gen = null;
    const free = /^s([0-9A-F]{8})(?:g(\d))?$/.exec(course);
    if (/^d\d{1,5}$/.test(course)) day = Number(course.slice(1));
    else if (/^w\d{1,4}$/.test(course)) week = Number(course.slice(1));
    else if (free) {
      seed = parseSeedCode(free[1]);
      gen = Number(free[2] || 1);
    } else return null;
    const holes = body.split(";").map((h) =>
      h
        ? h.split("/").map((s) => {
            const [a, p, k, x, z, f] = s.split(",");
            const shot = {
              a: Number(a) / 1000,
              p: Number(p) / 1000,
              k: Number(k),
              x: Number(x) / Q_POS,
              z: Number(z) / Q_POS,
              f: f === "c" || f === "w" ? f : "r",
            };
            if (
              ![shot.a, shot.p, shot.k, shot.x, shot.z].every(Number.isFinite)
            )
              throw 0;
            return shot;
          })
        : [],
    );
    if (holes.length !== n) return null;
    return {
      day,
      seed,
      week,
      ...(gen && { gen }),
      name: name || "A friend",
      holes,
    };
  } catch {
    return null;
  }
}

// ── The challenge link ───────────────────────────────────────────────────────

// A query, not a #fragment: a link pasted into a tab that already has the
// game open must load the page again, and a new fragment alone doesn't.
export function shareLink(id, base = SITE) {
  return `${base.replace(/[?#].*$/, "")}?s=${id}`;
}

export function shareIdFrom(loc) {
  const m = /[?&]s=([^&#]*)/.exec((loc && loc.search) || "");
  return m && isShareId(m[1]) ? m[1] : null;
}

// The challenge held whole in an older link's #fragment, if there is one.
export function challengeFrom(loc) {
  const m = /[#&]c=([A-Za-z0-9_-]+)/.exec((loc && loc.hash) || "");
  return m ? decodeRound(m[1]) : null;
}

// base64url of UTF-8, so a name may be anything a keyboard types.
function toB64(s) {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function fromB64(s) {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}
