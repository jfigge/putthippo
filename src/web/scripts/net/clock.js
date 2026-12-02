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

// clock.js — the room's clock, in physics ticks, shared by everyone in it.
//
// Lockstep needs every machine to agree what tick it is, near enough: a
// putt is played at the tick its message names, on every machine, and
// moving parts are placed by the tick. The authority (the room's
// organiser) keeps the clock; everyone else asks it the time now and then
// (a ping through the relay, answered with its tick) and sets theirs to its
// answer plus half the round trip. The clock runs on wall time, not frames,
// so a hidden tab or a slow frame doesn't fall behind; a machine that does
// fall behind simply simulates more ticks to catch up.

import { DT } from "../constants.js";

const PER_MS = 1 / (DT * 1000); // ticks a millisecond
const JUMP = 30; // further out than this (ticks) and the clock is set at once
const EASE = 0.3; // otherwise it moves this much of the way each answer

export function makeClock(now = () => globalThis.performance.now()) {
  let base = now();
  return {
    now,
    // The room's tick now.
    tick: () => Math.floor((now() - base) * PER_MS),
    // The authority said its clock read `t` when it answered a ping we sent
    // at `sentAt` and heard back at `heardAt` (both our now()).
    heard(t, sentAt, heardAt = now()) {
      const est = t + ((heardAt - sentAt) / 2) * PER_MS;
      const err = est - (heardAt - base) * PER_MS;
      base -= (Math.abs(err) > JUMP ? err : err * EASE) / PER_MS;
      return err;
    },
  };
}
