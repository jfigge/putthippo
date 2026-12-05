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

// scores.js — what the game keeps on the device, and the daily board's client.
//
// Kept in localStorage under one key: the player's random id (made once with
// crypto, never shown, and sent only to the boards), their initials and
// room name, the settings, one line per day they have finished Today's
// course, and one per week of the weekly tour. The first round of a day is
// the one that counts, as in Wordle: play it again for fun, but the board
// and the streak keep the first. The weekly tour is the other way about:
// play it as often as you like, and your best round of the week counts.
// A tour left part way is kept too (`tour`), to pick up later that week.
//
// The boards live on the match server (server/board.js). A score that
// cannot be sent yet (offline, or no initials) waits here and goes with the
// next try.

import { serverUrl } from "./net/config.js";
import { isRude } from "./rude.js";
import { weekGen } from "./daily.js";

const KEY = "putthippo";

function load(ls) {
  try {
    const s = JSON.parse(ls.getItem(KEY) || "{}");
    return s && typeof s === "object" ? s : {};
  } catch {
    return {};
  }
}

export function makeStore(ls = safeStorage()) {
  const s = load(ls);
  s.days ||= {};
  s.weeks ||= {};
  s.opt ||= {};
  s.pending ||= [];
  s.initials ||= "";
  s.name ||= "";
  if (!s.id) s.id = uuid();
  const save = () => {
    try {
      ls.setItem(KEY, JSON.stringify(s));
    } catch {
      // Private mode, or full: the game still plays, it just forgets.
    }
  };
  save();
  return { s, save };
}

function safeStorage() {
  try {
    const ls = globalThis.localStorage;
    ls.setItem(KEY + ".probe", "1");
    ls.removeItem(KEY + ".probe");
    return ls;
  } catch {
    const mem = new Map();
    return {
      getItem: (k) => (mem.has(k) ? mem.get(k) : null),
      setItem: (k, v) => mem.set(k, String(v)),
      removeItem: (k) => mem.delete(k),
    };
  }
}

function uuid(c = globalThis.crypto) {
  if (c?.randomUUID) return c.randomUUID();
  const b = c?.getRandomValues
    ? c.getRandomValues(new Uint8Array(16))
    : new Uint8Array(16);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function parseInitials(v) {
  const s = String(v || "")
    .trim()
    .toUpperCase();
  return /^[A-Z]{3}$/.test(s) && !isRude(s) ? s : null;
}

// Today's round, finished: kept if it is the day's first. True if it was.
export function recordDaily(store, day, round) {
  const { s, save } = store;
  if (s.days[day]) return false;
  const st = round.holes.reduce((n, h) => n + h.strokes, 0);
  const par = round.holes.reduce((n, h) => n + h.par, 0);
  s.days[day] = { st, par, sq: round.holes.map((h) => h.strokes - h.par) };
  s.pending.push({ day, st });
  save();
  return true;
}

// A weekly tour, finished: the week's best is kept, and sent if it is a new
// best. True if it was.
export function recordWeekly(store, week, round) {
  const { s, save } = store;
  const st = round.holes.reduce((n, h) => n + h.strokes, 0);
  const par = round.holes.reduce((n, h) => n + h.par, 0);
  const was = s.weeks[week];
  const best = !was || st < was.st;
  s.weeks[week] = {
    st: best ? st : was.st,
    par,
    rounds: (was?.rounds || 0) + 1,
  };
  if (best) {
    s.pending = s.pending.filter((p) => p.week !== week);
    s.pending.push({ week, st });
  }
  save();
  return best;
}

// A weekly tour left part way, to pick up later in the same week: the holes
// finished so far ({par, strokes, shots} each, shots kept for the card's
// link), and the hole being played, if it was left with strokes on it. That
// one is {strokes, shots, k, x, z, putt}: where the ball rests at hole tick
// k, or, with `putt` ({a, p}), where it was struck from at tick k, so the
// putt rolls again on the way back in. Leaving a hole never takes a stroke
// back. One tour at a time, under `tour`.
export function saveTour(store, week, results, cur = null) {
  store.s.tour = {
    week,
    gen: weekGen(week),
    holes: results.map(({ par, strokes, shots }) => ({ par, strokes, shots })),
  };
  if (cur) store.s.tour.cur = cur;
  store.save();
}

// This week's unfinished tour ({holes, cur}), or null. A tour from an
// earlier week is thrown away: a new week is a new course. So is one laid
// out by another generator (week #1's, begun before the third took it
// over): its holes are not this week's any more. (Saved before tours kept
// their generator, it was the first's.)
export function tourProgress(store, week) {
  const t = store.s.tour;
  if (!t) return null;
  if (
    t.week !== week ||
    (t.gen ?? 1) !== weekGen(week) ||
    !Array.isArray(t.holes)
  ) {
    clearTour(store);
    return null;
  }
  const c = t.cur;
  const cur =
    c &&
    [c.strokes, c.k, c.x, c.z].every(Number.isFinite) &&
    Array.isArray(c.shots)
      ? c
      : null;
  return t.holes.length || cur ? { holes: t.holes, cur } : null;
}

export function clearTour(store) {
  if (!store.s.tour) return;
  delete store.s.tour;
  store.save();
}

// Days in a row with Today's course finished, counting back from today (or
// from yesterday, if today's is still to play).
export function streak(store, today) {
  const days = store.s.days;
  let d = days[today] ? today : today - 1,
    n = 0;
  while (days[d]) {
    n++;
    d--;
  }
  return n;
}

// ── The boards ───────────────────────────────────────────────────────────────

export function boardBase(url = serverUrl()) {
  return url ? url.replace(/^ws/, "http") : null;
}

// A day's board, or with kind "weekly" a week's.
export async function readBoard(
  store,
  at,
  { fetch: f = globalThis.fetch, kind = "daily", base = boardBase() } = {},
) {
  if (!base) return null;
  const key = kind === "weekly" ? "week" : "day";
  const res = await f(`${base}/board/${kind}?${key}=${at}&id=${store.s.id}`);
  if (!res.ok) throw new Error(`board ${res.status}`);
  return res.json();
}

// Send whatever is waiting, daily and weekly. Quiet: a failure leaves it
// waiting. Returns the last answer from the `kind` board, which is that
// board as it now stands: with `at`, only an answer about that day (or
// week), since a score left waiting from another day is answered with that
// day's board.
export async function flushPending(
  store,
  { fetch: f = globalThis.fetch, kind = "daily", base = boardBase(), at } = {},
) {
  const { s, save } = store;
  if (!base || !s.initials || !s.pending.length) return null;
  let last = null;
  for (const p of [...s.pending]) {
    const weekly = p.week !== undefined;
    try {
      const res = await f(`${base}/board/${weekly ? "weekly" : "daily"}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          weekly
            ? { id: s.id, n: s.initials, week: p.week, st: p.st }
            : { id: s.id, n: s.initials, day: p.day, st: p.st },
        ),
      });
      if (res.ok || res.status === 400) {
        // Sent, or refused for good (a day too old to count): either way, done.
        s.pending = s.pending.filter((q) => q !== p);
        save();
        const on = weekly ? p.week : p.day;
        if (
          res.ok &&
          weekly === (kind === "weekly") &&
          (at === undefined || on === at)
        )
          last = await res.json();
      }
    } catch {
      break;
    }
  }
  return last;
}
