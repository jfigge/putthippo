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

// constants.js — every number the course and the ball are built from.
//
// The unit is the course's: a tile is TILE units square, one real lane's
// width (about 3 ft), so a unit is about 9.7 in. DESIGN.md (features/)
// explains where the feel numbers came from; change them there first.

// ── The course ───────────────────────────────────────────────────────────────
export const TILE = 4; // one lane tile, edge to edge
export const STEP_H = 0.9; // the rise of one ramp
export const WALL_R = 0.08; // half a rail's thickness, as a capsule (1.5 in)
export const WALL_H = 0.28; // how far a rail stands above the felt
export const HOLES_DAILY = 9;
export const HOLES_FREE = [9, 18];
export const MAX_STROKES = 8; // a hole picks you up after this many

// ── The ball ─────────────────────────────────────────────────────────────────
// Real proportions: a golf ball is 1.68 in across and the cup 4.25 in, so the
// ball is 40% of the cup's width, and a lane is about 21 balls wide.
export const BALL_R = 0.087;
export const CUP_R = 0.22;
export const CUP_DEPTH = 0.41; // 4 in, as a real one: the picture's, not the physics
export const V_MAX = 20; // a full-power putt, units a second
export const MIN_POWER = 0.04; // a pull shorter than this is no putt at all
export const G = 18; // what a ramp pulls with
export const ROLL = 1.82; // rolling resistance on felt, units a second²
export const DRAG = 0.245; // and a little that grows with speed, per second
// (Both 30% below the first cut, 2.6 and 0.35: the ball rolls further.)
export const SAND = 5; // sand multiplies rolling resistance by this
export const E_WALL = 0.72; // restitution off a rail
export const E_BUMPER = 0.95; // off a bumper post: livelier
export const E_BALL = 0.9; // one ball off another, in a room
export const CAPTURE = 5; // slower than this over the cup and it drops
export const PULL = 0.9; // the cup's lip draws a slow ball in, units a second²
export const STOP = 0.06; // slower than this on the flat and it has stopped
export const DT = 1 / 120; // the simulation's fixed step: replays depend on it
export const MAX_TICKS = 120 * 30; // a putt that has not settled in 30 s has

// ── In the air, and over water (the second generator: course.js GEN) ────────
// Off a jump's lip or out of the lighthouse's lamp the ball flies, falling
// with G, the pull a ramp has; only what stands taller than it is high
// can stop it.
export const HOP = 3; // landing faster than this (falling), it hops again
export const E_LAND = 0.25; // with this much of its fall turned back up
export const LAND_KEEP = 0.65; // and keeps this much of its pace on landing
// The grass beyond the lane, which the lane's tiles stand on (scene.js): a
// ball in the air that reaches it is out. Low enough that a cup on the
// lowest level (-1, its felt at -0.9) still has its whole depth above it.
export const GRASS_Y = -1.4;
export const CHASM_FALL = 0.6; // this far below the lip, it's gone into the chasm
// Water the second generator lays out can be skimmed: faster than WATER_SKIM
// a ball runs across it, slowed as by WATER_DRAG felts, and sinks if it
// slows below that on the way over.
export const WATER_SKIM = 6;
export const WATER_DRAG = 3;

// ── Quantising a shot, so a replay is the same putt ──────────────────────────
// Angles to a thousandth of a radian and power to a thousandth: a challenge
// link carries these numbers, and the putt is simulated from them on both
// ends, so the shooter's own copy is quantised before it is played too.
export const Q_ANGLE = 1000;
export const Q_POWER = 1000;
export const Q_POS = 100;

// ── Look ─────────────────────────────────────────────────────────────────────
// The herd colour of Putt Hippo (src/icons/putthippo.svg, hippoherd's
// content/hippos.mjs). The others are the course's own.
export const COLORS = {
  brand: 0x769108,
  felt: 0x3fae4a,
  feltDark: 0x2f8f3b,
  ramp: 0x46b955,
  rail: 0xf4efe1,
  railTop: 0xe24a3b,
  grass: 0x1f5d2a,
  sand: 0xe8d29a,
  water: 0x3aa6e8,
  shore: 0xd9cfb4,
  cup: 0x101410,
  flag: 0xff5a4e,
  bumper: 0xffd23f,
  spinner: 0xff5a4e,
  gate: 0x4fc3f7,
  ball: 0xffffff,
  hippo: 0x8f8fb8,
};

// One per seat, for the other players' balls in a room.
export const PLAYER_COLORS = [
  0xffffff, 0xff5a4e, 0x4fc3f7, 0xffd23f, 0xb388ff, 0xff8a3d, 0x69f0ae,
  0xff80ab,
];
export const GHOST_COLOR = 0xb388ff;

// The scorecard's squares, best to worst (share.js).
export const EMOJI = {
  ace: "🌟",
  under: "🟩",
  par: "⬜",
  bogey: "🟨",
  worse: "🟥",
};

// The desktop app's automatic update check (updates.js): "1" for on. Off
// unless the player turns it on, as in the other hippos; Help ▸ Check for
// Updates… works either way.
export const UPDATES_KEY = "putthippo.updates";
