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

// daily.js — which day's course is today's.
//
// Days are counted in the player's own calendar, as Wordle's are: a course
// changes at local midnight, so friends in one town play the same one all
// day. #1 is 28 November 2026, the day Putt Hippo was first played.

import { hash } from "./rng.js";

const EPOCH = Date.UTC(2026, 10, 28); // months count from 0: 10 is November
const DAY_MS = 86_400_000;

// The day number of a date, in that date's local calendar.
export function dayNumber(date = new Date()) {
  const local = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.floor((local - EPOCH) / DAY_MS) + 1;
}

// The same, from the server's side: UTC, for checking that a submitted day
// is today somewhere on Earth (board.js allows one either side).
export const utcDayNumber = (ms = Date.now()) =>
  Math.floor((ms - EPOCH) / DAY_MS) + 1;

// The seed a day's course is laid out from.
export const daySeed = (day) => hash(`putthippo-daily-${day}`);

// Weeks, for the weekly tour: Monday to Sunday in the same local calendar.
// Week #1 starts on Monday 30 November 2026, course #3 (the two days before
// it are week #0).
export const weekOf = (day) => Math.floor((day + 4) / 7);
export const weekNumber = (date = new Date()) => weekOf(dayNumber(date));
export const utcWeekNumber = (ms = Date.now()) => weekOf(utcDayNumber(ms));
// The first and last day numbers of week w.
export const weekDays = (w) => [7 * w - 4, 7 * w + 2];
// The seed a week's tour is laid out from.
export const weekSeed = (w) => hash(`putthippo-weekly-${w}`);

// Which generator lays a course out (course.js GEN). A day's course never
// changes, so a new generator lays out only the days and weeks from its
// own. The second — the jump, the lighthouse, the ship's flag, water that
// varies and can be skimmed — was to start on Monday 14 December 2026 (day
// #17, week #3), but the third overtook it before any player had: longer
// holes of more shapes, a round that leans away from what it has used, and
// cambers, belts, bowls, volcanoes, pipes and the roller coaster. It lays
// out the days from GEN3_DAY and the tours from GEN3_WEEK (agreed with the
// owner while no one was playing yet, so today's course and this week's
// tour changed); days #1–#6 and week #0 keep the first. The second lays out
// only Free play rounds shared before it (share.js, sF00DCAFEg2).
// Free play takes the newest.
// The fourth — the yawning hippo, the loop-the-loop and the banked corner —
// starts on Monday 14 December 2026 (day #17, week #3), days ahead of its
// release, so no course anyone has played moves.
export const GEN2_DAY = 17;
export const GEN2_WEEK = 3;
export const GEN3_DAY = 7;
export const GEN3_WEEK = 1;
export const GEN4_DAY = 17;
export const GEN4_WEEK = 3;
export const dayGen = (day) =>
  day >= GEN4_DAY ? 4 : day >= GEN3_DAY ? 3 : day >= GEN2_DAY ? 2 : 1;
export const weekGen = (w) =>
  w >= GEN4_WEEK ? 4 : w >= GEN3_WEEK ? 3 : w >= GEN2_WEEK ? 2 : 1;

// A dev build may be asked for another day's course (make web DAY=n), to see
// it before players do. A built game ignores the request.
export function dayFromQuery(loc, dev) {
  if (!dev || !loc) return null;
  const m = /[?&]day=(\d{1,5})\b/.exec(loc.search || "");
  return m ? Number(m[1]) : null;
}
