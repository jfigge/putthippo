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

// course.js — lays out a hole from a seed.
//
// A hole is a lane of square tiles walked out on a grid from the tee: on
// straight tiles the lane may climb or drop a ramp, and some tiles carry an
// obstacle (bumper posts, a spinner, a sliding gate, sand, water). The rails
// run along every tile edge the lane does not pass through. Everything is
// drawn from rng.js, so a seed is the whole hole: Today's course is nine
// seeds made from the date, and a challenge link needs only the day or the
// seed to rebuild what its sender played.
//
// This module is pure data: physics.js rolls a ball over what it returns and
// scene.js builds the meshes. Neither may draw randomness of its own.

import { mulberry32, hash } from "./rng.js";
import { TILE, STEP_H, WALL_R } from "./constants.js";

// Grid directions, as [dx, dz]. North is −z: the camera starts at +z looking
// up the first tile.
export const N = [0, -1];
export const E = [1, 0];
export const S = [0, 1];
export const W = [-1, 0];
const DIRS = [N, E, S, W];
const left = (d) => [d[1], -d[0]];
const right = (d) => [-d[1], d[0]];
const same = (a, b) => a[0] === b[0] && a[1] === b[1];
const key = (gx, gz) => `${gx},${gz}`;

const HALF = TILE / 2;
// How far into a tile the felt reaches: the rails' inner faces.
export const LANE_HALF = HALF - WALL_R;

const NAMES_A = [
  "Mud",
  "Wallow",
  "River",
  "Lily",
  "Reed",
  "Hippo",
  "Bubble",
  "Sunny",
  "Muddy",
  "Lazy",
  "Grumpy",
  "Snorty",
];
const NAMES_B = [
  "Bend",
  "Bath",
  "Run",
  "Pond",
  "Hollow",
  "Hill",
  "Dip",
  "Drop",
  "Loop",
  "Crossing",
  "Shallows",
  "Stairs",
];

// The seed of hole `index` of the round seeded `seed`.
export const holeSeed = (seed, index) => hash(`${seed >>> 0}:${index}`);

// A whole round: `holes` holes, each harder than the last.
export function makeRound(seed, holes) {
  const list = [];
  for (let i = 0; i < holes; i++)
    list.push(makeHole(holeSeed(seed, i), i, holes));
  return list;
}

export function makeHole(seed, index = 0, total = 9) {
  const r = mulberry32(seed);
  const d = total > 1 ? index / (total - 1) : 0.5; // how far into the round
  const path = walk(r, d);
  const tiles = path.map(([gx, gz], i) => ({
    gx,
    gz,
    cx: gx * TILE,
    cz: gz * TILE,
    inDir: i > 0 ? [gx - path[i - 1][0], gz - path[i - 1][1]] : null,
    outDir:
      i < path.length - 1 ? [path[i + 1][0] - gx, path[i + 1][1] - gz] : null,
    level: 0,
    ramp: null,
    feature: null,
  }));
  const last = tiles.length - 1;
  const straight = (t) => t.inDir && t.outDir && same(t.inDir, t.outDir);

  // Ramps, on straight tiles between the tee and the cup, never two running.
  let level = 0;
  for (let i = 0; i <= last; i++) {
    const t = tiles[i];
    t.level = level;
    if (
      i > 0 &&
      i < last &&
      straight(t) &&
      !tiles[i - 1].ramp &&
      r.chance(0.22 + 0.25 * d)
    ) {
      const up = level <= -1 || (level < 2 && r.chance(0.62));
      t.ramp = { from: level, to: level + (up ? 1 : -1), dir: t.inDir };
      level = t.ramp.to;
    }
  }

  // Obstacles. The tee and the cup's tile stay clear; spinners and gates
  // want a straight tile, so the ball meets them head on.
  const bumpers = [],
    spinners = [],
    gates = [],
    sands = [],
    waters = [];
  let moving = 0;
  for (let i = 1; i < last; i++) {
    const t = tiles[i];
    if (t.ramp) continue;
    const dir = t.inDir,
      cross = right(dir);
    const at = (along, side) => [
      t.cx + dir[0] * along + cross[0] * side,
      t.cz + dir[1] * along + cross[1] * side,
    ];
    const roll = r.next();
    const sp = straight(t);
    const movingOk = sp && (d >= 0.3 || moving === 0);
    const f =
      roll < 0.34 - 0.18 * d
        ? null
        : roll < 0.52
          ? "bumpers"
          : roll < 0.66
            ? movingOk
              ? "spinner"
              : "sand"
            : roll < 0.78
              ? movingOk
                ? "gate"
                : "bumpers"
              : roll < 0.89
                ? "sand"
                : "water";
    t.feature = f;
    if (f === "bumpers") {
      const spots = [];
      for (const a of [-1.15, 0, 1.15])
        for (const s of [-1.1, 0, 1.1]) spots.push([a, s]);
      const n = r.int(1, sp ? 3 : 2);
      for (let k = 0; k < n; k++) {
        const [a, s] = spots.splice(r.int(0, spots.length - 1), 1)[0];
        const [x, z] = at(a, s);
        bumpers.push({ x, z, r: 0.32 });
      }
    } else if (f === "spinner") {
      moving++;
      const [x, z] = at(0, 0);
      spinners.push({
        x,
        z,
        half: 1.55,
        r: 0.12,
        w: r.range(1.0, 1.8) * (r.chance(0.5) ? 1 : -1),
        phase: r.range(0, Math.PI * 2),
      });
      bumpers.push({ x, z, r: 0.24, hub: true });
    } else if (f === "gate") {
      moving++;
      const [x, z] = at(r.range(-0.4, 0.4), 0);
      gates.push({
        x,
        z,
        axis: cross,
        half: 0.9,
        r: 0.22,
        amp: 0.72,
        w: r.range(1.2, 2.2),
        phase: r.range(0, Math.PI * 2),
      });
    } else if (f === "sand") {
      const [x, z] = at(r.range(-0.6, 0.6), r.range(-0.8, 0.8));
      sands.push({ x, z, r: 1.1 });
    } else if (f === "water") {
      const side = (r.chance(0.5) ? 1 : -1) * (d > 0.6 ? 0.75 : 1.0);
      const [x, z] = at(r.range(-0.8, 0.8), side);
      waters.push({ x, z, r: 0.85 });
    }
  }

  // The tee at the back of the first tile; the cup toward the far edge of the
  // last, off to one side or the other.
  const t0 = tiles[0],
    tl = tiles[last];
  const tee = { x: t0.cx - t0.outDir[0] * 1.0, z: t0.cz - t0.outDir[1] * 1.0 };
  const cs = r.range(-0.9, 0.9),
    cr = right(tl.inDir);
  const cup = {
    x: tl.cx + tl.inDir[0] * 0.7 + cr[0] * cs,
    z: tl.cz + tl.inDir[1] * 0.7 + cr[1] * cs,
  };

  const walls = railsOf(tiles);
  const turns = tiles.filter(
    (t) => t.inDir && t.outDir && !same(t.inDir, t.outDir),
  ).length;
  const hazards = spinners.length + gates.length + waters.length;
  const par = Math.max(
    2,
    Math.min(
      5,
      2 + (turns >= 1) + (turns >= 3) + (hazards >= 2) + (tiles.length >= 8),
    ),
  );

  const hole = {
    seed: seed >>> 0,
    index,
    name: `${r.pick(NAMES_A)} ${r.pick(NAMES_B)}`,
    par,
    tiles,
    tee,
    cup,
    cupLevel: tl.level,
    walls,
    bumpers,
    spinners,
    gates,
    sands,
    waters,
    lookup: new Map(tiles.map((t, i) => [key(t.gx, t.gz), i])),
  };
  hole.scenery = scenery(r, hole);
  return hole;
}

// A non-crossing walk from the tee, which also never runs alongside itself,
// so every rail belongs to one tile. Longer, and turnier, later in a round.
function walk(r, d) {
  const lo = 4 + Math.round(d * 2),
    hi = 6 + Math.round(d * 3);
  for (let attempt = 0; attempt < 200; attempt++) {
    const n = r.int(lo, hi);
    const path = [[0, 0]];
    const seen = new Set([key(0, 0)]);
    let dir = N,
      ok = true;
    for (let i = 1; i < n && ok; i++) {
      const [x, z] = path[path.length - 1];
      const turnW = 0.9 + d * 1.2;
      const opts = [
        [dir, 3],
        [left(dir), turnW],
        [right(dir), turnW],
      ].filter(([o]) => free(x + o[0], z + o[1], x, z, seen));
      if (!opts.length) {
        ok = false;
        break;
      }
      let w = r.next() * opts.reduce((s, o) => s + o[1], 0);
      let pick = opts[opts.length - 1][0];
      for (const [o, ow] of opts) {
        if ((w -= ow) < 0) {
          pick = o;
          break;
        }
      }
      dir = pick;
      path.push([x + dir[0], z + dir[1]]);
      seen.add(key(x + dir[0], z + dir[1]));
    }
    if (ok) return path;
  }
  return [
    [0, 0],
    [0, -1],
    [0, -2],
  ];
}

// May the walk step to (x, z) from (fx, fz)? Not onto the lane, and not next
// to any of it but the tile it came from.
function free(x, z, fx, fz, seen) {
  if (seen.has(key(x, z))) return false;
  for (const [dx, dz] of DIRS) {
    const nx = x + dx,
      nz = z + dz;
    if (nx === fx && nz === fz) continue;
    if (seen.has(key(nx, nz))) return false;
  }
  return true;
}

// The rails: a capsule along every tile edge the lane does not cross.
function railsOf(tiles) {
  const walls = [];
  tiles.forEach((t, i) => {
    for (const d of DIRS) {
      if (
        (t.inDir && same(d, [-t.inDir[0], -t.inDir[1]])) ||
        (t.outDir && same(d, t.outDir))
      )
        continue;
      const s = right(d);
      const mx = t.cx + d[0] * HALF,
        mz = t.cz + d[1] * HALF;
      walls.push({
        ax: mx - s[0] * HALF,
        az: mz - s[1] * HALF,
        bx: mx + s[0] * HALF,
        bz: mz + s[1] * HALF,
        r: WALL_R,
        tile: i,
      });
    }
  });
  return walls;
}

// Trees, rocks and hippos around the lane, never on it.
function scenery(r, hole) {
  let minX = Infinity,
    maxX = -Infinity,
    minZ = Infinity,
    maxZ = -Infinity;
  for (const t of hole.tiles) {
    minX = Math.min(minX, t.cx);
    maxX = Math.max(maxX, t.cx);
    minZ = Math.min(minZ, t.cz);
    maxZ = Math.max(maxZ, t.cz);
  }
  const pad = TILE * 3;
  const out = [];
  for (let k = 0; k < 90 && out.length < 34; k++) {
    const x = r.range(minX - pad, maxX + pad),
      z = r.range(minZ - pad, maxZ + pad);
    const near = hole.tiles.some(
      (t) =>
        Math.abs(t.cx - x) < TILE * 1.05 && Math.abs(t.cz - z) < TILE * 1.05,
    );
    if (near) continue;
    const roll = r.next();
    out.push({
      kind: roll < 0.62 ? "tree" : roll < 0.84 ? "rock" : "hippo",
      x,
      z,
      s: r.range(0.8, 1.4),
      rot: r.range(0, Math.PI * 2),
    });
  }
  return out;
}

// ── Lookups physics.js and scene.js share ────────────────────────────────────

// The tile under (x, z), or null off the lane.
export function tileAt(hole, x, z) {
  const i = hole.lookup.get(key(Math.round(x / TILE), Math.round(z / TILE)));
  return i === undefined ? null : hole.tiles[i];
}

// How far along a ramp (x, z) is, 0 at its foot … 1 at its head. Unclamped.
function rampT(t, x, z) {
  const [dx, dz] = t.ramp.dir;
  return ((x - t.cx) * dx + (z - t.cz) * dz) / TILE + 0.5;
}

// The felt's height at (x, z).
export function heightAt(hole, x, z) {
  const t = tileAt(hole, x, z);
  if (!t) return 0;
  if (!t.ramp) return t.level * STEP_H;
  const k = Math.max(0, Math.min(1, rampT(t, x, z)));
  return (t.ramp.from + (t.ramp.to - t.ramp.from) * k) * STEP_H;
}

// Which way, and how steeply, the felt falls at (x, z): [ax, az] is the
// downhill acceleration per unit of gravity (zero on the flat).
export function slopeAt(hole, x, z) {
  const t = tileAt(hole, x, z);
  if (!t || !t.ramp) return [0, 0];
  const rise = (t.ramp.to - t.ramp.from) * (STEP_H / TILE);
  return [-t.ramp.dir[0] * rise, -t.ramp.dir[1] * rise];
}

// Where a moving obstacle is at tick `k` of the hole's clock.
export function spinnerAngle(s, k, dt) {
  return s.phase + s.w * k * dt;
}
export function gateOffset(g, k, dt) {
  return g.amp * Math.sin(g.phase + g.w * k * dt);
}
