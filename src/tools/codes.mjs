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

// codes.mjs — Free play codes that put each obstacle on a course's first
// hole, for trying one out: a few codes that between them show everything,
// and a code for each obstacle on its own.
//
//   node tools/codes.mjs > ../OBSTACLE-CODES.md
//
// Codes are laid out by the newest generator (course.js GEN), as Free play
// lays them out; a change to that generator changes what a code shows, so
// run it again after one.

import { courseHole, GEN } from "../web/scripts/course.js";
import { seedCode } from "../web/scripts/share.js";
import { hash } from "../web/scripts/rng.js";

// Every obstacle, and how to see it in a hole.
const OBSTACLES = [
  ["Bumpers", (h) => h.bumpers.some((b) => !b.hub)],
  ["Spinner", (h) => h.spinners.length > 0],
  ["Sliding gate", (h) => h.gates.length > 0],
  ["Sand", (h) => h.sands.length > 0],
  ["Water", (h) => h.waters.length > 0],
  ["Ramp up", (h) => h.tiles.some((t) => t.ramp && t.ramp.to > t.ramp.from)],
  ["Ramp down", (h) => h.tiles.some((t) => t.ramp && t.ramp.to < t.ramp.from)],
  ["Bridge", (h) => h.tiles.some((t) => t.bridge)],
  ["Jump over a chasm", (h) => h.tiles.some((t) => t.jump)],
  ["Rollers", (h) => h.tiles.some((t) => t.rollers)],
  ["Mogul field", (h) => h.tiles.some((t) => t.moguls)],
  ["Windmill", (h) => kind(h, "windmill")],
  ["House", (h) => kind(h, "house")],
  ["Barn (three doors)", (h) => kind(h, "barn")],
  [
    "A door that sends you back (pipe)",
    (h) =>
      h.structures.some((s) => s.doors.some((d) => d.exit.kind === "pipe")),
  ],
  ["Pirate ship (with its flag)", (h) => kind(h, "ship")],
  ["Lighthouse", (h) => kind(h, "lighthouse")],
  ["Blimp", (h) => !!h.blimp && h.blimp.kind !== "coaster"],
  ["Cambered tile", (h) => h.tiles.some((t) => t.camber)],
  ["Conveyor belt", (h) => h.tiles.some((t) => t.belt)],
  ["Bowl", (h) => h.tiles.some((t) => t.bowl?.kind === "bowl")],
  ["Volcano", (h) => h.tiles.some((t) => t.bowl?.kind === "volcano")],
  ["Tunnel pipe", (h) => h.pipes?.length > 0],
  ["Roller coaster", (h) => h.blimp?.kind === "coaster"],
  ["Yawning hippo", (h) => kind(h, "hippo")],
  ["Loop-the-loop", (h) => h.loops?.length > 0],
  ["Banked corner", (h) => h.tiles.some((t) => t.curve)],
];
const kind = (h, k) => h.structures.some((s) => s.kind === k);

// The first hole of a Free play course is the same at 9 holes or 18 (its
// place in the round counts from 0), and it is the round's gentlest; some
// things never come on it (the blimp wants a hole a sixth of the way in),
// so for those the earliest hole of a 9-hole round that has one stands in.
// (From the third generator a hole depends on the holes before it in its
// round: courseHole lays them out first.)
const holeOf = (seed, i) => courseHole(seed, i, 9, 0, GEN);
const seeds = [];
for (let n = 0; seeds.length < 40000; n++) seeds.push(hash(`codes:${n}`));
const first = seeds.map((s) => ({
  seed: s,
  has: OBSTACLES.map(([, see]) => see(holeOf(s, 0))),
}));

// Each obstacle's own code: the first seed whose first hole has it, with
// as little else on it as can be found.
const own = OBSTACLES.map(([name], i) => {
  let best = null;
  for (const f of first) {
    if (!f.has[i]) continue;
    const others = f.has.filter(Boolean).length - 1;
    if (!best || others < best.others) best = { seed: f.seed, others };
    if (others === 0) break;
  }
  if (best) return { name, code: seedCode(best.seed), hole: 1 };
  for (let k = 1; k < 9; k++)
    for (const s of seeds.slice(0, 2000))
      if (OBSTACLES[i][1](holeOf(s, k)))
        return { name, code: seedCode(s), hole: k + 1 };
  return { name, code: null };
});

// A few codes that show everything between them: greedily, the course
// whose first hole shows the most not yet shown.
const left = new Set(
  OBSTACLES.map((_, i) => i).filter((i) => own[i].hole === 1),
);
const tour = [];
while (left.size) {
  let best = null,
    n = 0;
  for (const f of first) {
    const k = [...left].filter((i) => f.has[i]).length;
    if (k > n) [best, n] = [f, k];
  }
  const shows = [...left].filter((i) => best.has[i]);
  for (const i of shows) left.delete(i);
  tour.push({ code: seedCode(best.seed), shows });
}

const out = [];
out.push("# Obstacle codes", "");
out.push(
  "Free play codes that put an obstacle on the course's **first hole**. On the",
  "title screen choose **Free play**, type the code, and play (9 holes or 18:",
  "the first hole is the same either way).",
  "",
  `Generated by \`src/tools/codes.mjs\` for generator ${GEN}. A change to the`,
  "generator changes what a code lays out, so run it again after one:",
  "",
  "    cd src && node tools/codes.mjs > ../OBSTACLE-CODES.md",
  "",
  "## A few codes that show everything",
  "",
  "| Code | First hole has |",
  "| --- | --- |",
);
for (const t of tour)
  out.push(
    `| \`${t.code}\` | ${t.shows.map((i) => OBSTACLES[i][0]).join(", ")} |`,
  );
out.push("", "## One code for each obstacle", "");
out.push(
  "Each with as little else on the hole as could be found.",
  "",
  "| Obstacle | Code | Hole |",
  "| --- | --- | --- |",
);
for (const o of own)
  out.push(
    `| ${o.name} | ${o.code ? `\`${o.code}\`` : "none found"} | ${o.hole ?? ""} |`,
  );
const later = own.filter((o) => o.hole > 1).map((o) => o.name.toLowerCase());
if (later.length)
  out.push(
    "",
    `Some things never come on a first hole (${later.join(", ")}): the`,
    "generator keeps them for holes further into a round. Their codes put",
    "them on the hole shown instead, in a **9-hole** round (at 18 holes,",
    "every hole after the first is laid out differently).",
  );
console.log(out.join("\n"));
