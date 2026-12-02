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

// fairness.mjs — can a course be finished? A greedy bot plays every hole of
// a run of daily courses and reports any it can't hole within MAX_STROKES.
//
//   node tools/fairness.mjs [firstDay] [lastDay]
//   node tools/fairness.mjs --weekly [firstWeek] [lastWeek]
//
// Each stroke it tries a fan of angles about the way on, and a range of
// powers, rolls each one out with the game's own physics (struck at the
// tick it would be, so the moving parts are where they'd be), and keeps the
// one that leaves the ball nearest the cup along the lane. It is no
// golfer, so its scores run above par; the point is that it gets round.

import { makeRound } from "../web/scripts/course.js";
import { simulate, quantise, ballAt } from "../web/scripts/physics.js";
import { daySeed, weekSeed } from "../web/scripts/daily.js";
import { MAX_STROKES, TILE } from "../web/scripts/constants.js";
import { tileAt } from "../web/scripts/course.js";

// How far (x, z) is from the cup, the way the lane goes.
export function laneDistance(hole, x, z) {
  const t = tileAt(hole, x, z);
  if (!t) return Infinity;
  const tiles = hole.tiles;
  const last = tiles.length - 1;
  let i = tiles.indexOf(t);
  if (i === last) return Math.hypot(hole.cup.x - x, hole.cup.z - z);
  const [ex, ez] = exitOf(tiles[i]);
  let d = Math.hypot(ex - x, ez - z);
  for (i++; i < last; i++) d += TILE;
  const tl = tiles[last];
  const [nx, nz] = [
    tl.cx - tl.inDir[0] * (TILE / 2),
    tl.cz - tl.inDir[1] * (TILE / 2),
  ];
  return d + Math.hypot(hole.cup.x - nx, hole.cup.z - nz);
}
const exitOf = (t) => [
  t.cx + t.outDir[0] * (TILE / 2),
  t.cz + t.outDir[1] * (TILE / 2),
];

const POWERS = [
  0.06, 0.09, 0.13, 0.18, 0.24, 0.31, 0.39, 0.48, 0.58, 0.7, 0.84, 1,
];

// Play one hole; returns {strokes, holed}.
export function playHole(hole) {
  let ball = ballAt(hole.tee.x, hole.tee.z);
  let k = 120;
  for (let strokes = 1; strokes <= MAX_STROKES; strokes++) {
    const t = tileAt(hole, ball.x, ball.z);
    const i = hole.tiles.indexOf(t);
    const last = i === hole.tiles.length - 1;
    const [tx, tz] = last ? [hole.cup.x, hole.cup.z] : exitOf(t);
    const head = Math.atan2(tz - ball.z, tx - ball.x);
    const angles = [];
    for (let a = -1.2; a <= 1.2001; a += 0.08) angles.push(head + a);
    for (let a = 0; a < 16; a++) angles.push((a / 16) * Math.PI * 2);
    let powers = POWERS;
    const near = Math.hypot(hole.cup.x - ball.x, hole.cup.z - ball.z);
    if (last && near < 6) {
      const direct = Math.atan2(hole.cup.z - ball.z, hole.cup.x - ball.x);
      for (let a = -0.12; a <= 0.1201; a += 0.01) angles.push(direct + a);
      powers = [...POWERS];
      for (let p = 0.03; p <= 0.5; p += 0.015) powers.push(p);
    }
    let best = null;
    for (const a of angles)
      for (const p of powers) {
        const r = simulate(hole, ball, quantise(a, p), k);
        const score =
          r.result === "cup" ? -1 : laneDistance(hole, r.x, r.z) + 0.001 * p;
        if (!best || score < best.score) best = { score, r };
      }
    if (best.r.result === "cup") return { strokes, holed: true };
    // Water or a fall is a stroke more, and back where it was.
    if (best.r.result === "water" || best.r.result === "fell") strokes++;
    ball = ballAt(best.r.x, best.r.z);
    k += best.r.ticks + 240;
  }
  return { strokes: MAX_STROKES, holed: false };
}

// Every hole of daily courses `from`..`to` (or weekly tours, `weekly`): the
// ones the bot couldn't hole, and its strokes against par.
export function survey(from, to, { weekly = false, log = null } = {}) {
  const stuck = [];
  let strokes = 0,
    par = 0;
  for (let day = from; day <= to; day++) {
    const round = weekly
      ? makeRound(weekSeed(day), 18, 1)
      : makeRound(daySeed(day), 9);
    const line = [];
    round.forEach((h, i) => {
      const r = playHole(h);
      strokes += r.strokes;
      par += h.par;
      line.push(r.holed ? `${r.strokes}/${h.par}` : `X/${h.par}`);
      if (!r.holed) stuck.push({ day, hole: i + 1, name: h.name });
    });
    log?.(`${weekly ? "week " : "#"}${day}  ${line.join(" ")}`);
  }
  return { stuck, strokes, par };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const weekly = args[0] === "--weekly";
  if (weekly) args.shift();
  const from = Number(args[0] || 1),
    to = Number(args[1] || (weekly ? 12 : 60));
  const { stuck, strokes, par } = survey(from, to, {
    weekly,
    log: console.log,
  });
  console.log(
    `\n${to - from + 1} ${weekly ? "tours" : "courses"}: the bot went round in ${strokes} against par ${par}.`,
  );
  if (stuck.length) {
    console.log("Holes it couldn't finish:");
    for (const s of stuck)
      console.log(
        `  ${weekly ? "week " : "#"}${s.day} hole ${s.hole}: ${s.name}`,
      );
    process.exitCode = 1;
  } else console.log("Every hole finished.");
}
