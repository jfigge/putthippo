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

// lockstep.js — a room's hole, played the same on every machine.
//
// Everyone in a room putts at once, and the balls can hit each other, so
// every machine runs every ball (physics.js, the world) rather than only
// its own. What travels is tiny: each putt as its angle, power and the tick
// it is to be struck at. A putt is struck INPUT_DELAY ticks after the one
// it was made on, on the shooter's machine too, so by then it has reached
// everyone and the balls meet at the same moment everywhere.
//
// A putt that arrives late anyway (a slow network) is not lost: the world
// is rolled back to a copy taken at the putt's tick, the putt struck there,
// and the ticks since played again. And because two machines may still
// differ in the last bit of a Math.sin, the authority (the room's
// organiser) says where every ball is once they have all stopped (a fix),
// and everyone puts them there.

import { makeWorld, worldStep, snapshot, restore, bodyOf } from "../physics.js";

export const INPUT_DELAY = 24; // ticks: a fifth of a second
const HISTORY = 720; // ticks of copies kept to roll back to: six seconds

export function makeLockstep(hole, spots) {
  const world = makeWorld(hole, spots);
  const shots = new Map(); // tick → [{seat, a, p}]
  const fixes = new Map(); // tick → [[seat, x, z, strokes, out]]
  const snaps = new Map(); // tick → the world as that tick began
  const left = new Map(); // seat → the tick its player left at
  let events = [];
  let lastShot = -1; // the latest tick a putt is struck at

  function stepOnce(live) {
    const k = world.k;
    snaps.set(k, snapshot(world));
    snaps.delete(k - HISTORY);
    const f = fixes.get(k);
    if (f) applyFix(f);
    // A copy rolled back to knows nothing of who has left since it was
    // taken: their balls go out again at the tick they went.
    for (const [seat, t] of left) if (t <= k) takeOut(seat);
    worldStep(world, shots.get(k) || []);
    if (live) events.push(...world.events);
  }

  // Back to tick t, and forward again to where we were, quietly.
  function replayFrom(t) {
    const snap = snaps.get(t);
    if (!snap) return false;
    const to = world.k;
    restore(world, snap);
    while (world.k < to) stepOnce(false);
    return true;
  }

  function takeOut(seat) {
    const b = bodyOf(world, seat);
    if (b && !b.gone) Object.assign(b, { out: 2, done: true, gone: true });
  }

  // Where the authority says each ball is. A ball this machine has still
  // rolling there is left to roll: the fix is only for balls at rest.
  function applyFix(list) {
    for (const [seat, x, z, st, out] of list) {
      const b = bodyOf(world, seat);
      if (!b || b.gone || (!b.done && !out)) continue;
      Object.assign(b, {
        x,
        z,
        vx: 0,
        vz: 0,
        done: true,
        tunnel: null,
        ride: null,
        strokes: st,
        out,
      });
    }
  }

  return {
    world,
    // Play on to tick `to`; what happened on the way, for sounds.
    advanceTo(to, most = 24000) {
      for (let n = 0; world.k < to && n < most; n++) stepOnce(true);
      const out = events;
      events = [];
      return out;
    },
    // A putt by `seat`, to be struck at tick t. True if it was new.
    shot(seat, a, p, t) {
      if (!Number.isInteger(t) || t < 0) return false;
      // One putt a seat a tick: the tick it names, and the one it is
      // struck at.
      const has = (k) => (shots.get(k) || []).some((s) => s.seat === seat);
      if (has(t)) return false;
      // Too late even to roll back to: struck now, and the fix will mend it.
      if (t < world.k && !snaps.has(t)) t = world.k;
      if (has(t)) return false;
      (shots.get(t) || shots.set(t, []).get(t)).push({ seat, a, p });
      lastShot = Math.max(lastShot, t);
      if (t < world.k) replayFrom(t);
      return true;
    },
    // The authority's word on where the balls were at tick t.
    fix(t, list) {
      // Too old to roll back to: applied as the next tick begins, where a
      // later roll back will find it again.
      if (t < world.k && !snaps.has(t)) t = world.k;
      fixes.set(t, list);
      if (t < world.k) replayFrom(t);
    },
    // A ball whose player has left: out of everyone's way.
    remove(seat) {
      if (!left.has(seat)) left.set(seat, world.k);
      takeOut(seat);
    },
    // Every ball stopped, and no putt still to come?
    quiet: () => world.balls.every((b) => b.done) && lastShot < world.k,
    allOut: () => world.balls.every((b) => b.out),
    lastShot: () => lastShot,
    // The fix to send: where every ball is now.
    fixNow: () =>
      world.balls
        .filter((b) => !b.gone)
        .map((b) => [b.seat, b.x, b.z, b.strokes, b.out]),
  };
}
