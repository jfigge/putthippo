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

// rng.js — seeded randomness, the same on every machine.
//
// Everything that lays out a course draws from here and never from
// Math.random: two friends on Today's course must get the same nine holes,
// and a challenge link must rebuild the course its sender played. mulberry32
// is integer arithmetic throughout (Math.imul and shifts), so no engine can
// round it differently.

// A 32-bit hash of a string (FNV-1a), for turning names into seeds.
export function hash(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    // An integer in [lo, hi], both ends included.
    int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),
    range: (lo, hi) => lo + next() * (hi - lo),
    pick: (list) => list[Math.floor(next() * list.length)],
    chance: (p) => next() < p,
  };
}

// An integer hash of a seed and a tick, for "random" that replays: which
// flag a pirate ship flies, turn by turn. Integer arithmetic, so every engine
// agrees.
export function mix(seed, k) {
  let h = Math.imul((seed ^ Math.imul(k, 0x9e3779b1)) >>> 0, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

// A random seed for Free play, from crypto where there is one, so Math.random
// stays untouched (and the tests' stubs of it never shift a course).
export function freshSeed(c = globalThis.crypto) {
  if (c && c.getRandomValues) return c.getRandomValues(new Uint32Array(1))[0];
  return (Date.now() ^ 0x5bd1e995) >>> 0;
}
