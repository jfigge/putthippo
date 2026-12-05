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

import { mulberry32, hash, mix } from "./rng.js";
import { TILE, STEP_H, WALL_R, BALL_R, WATER_SKIM } from "./constants.js";

// Which generator lays a course out. A day's course never changes, so a new
// kind of thing on the lane comes with a new generator, and daily.js says
// which days and weeks get it; everything the first one lays out, it lays
// out exactly as it always did (course.test.js pins it). The second adds the
// jump, the lighthouse, the pirate ship's flag, and water that varies in
// size and can be skimmed. The third lays out longer holes of more shapes,
// leans away from what its round has had, and adds the camber, the belt,
// the bowl and the volcano, the tunnel pipe and the roller coaster. The
// fourth adds the yawning hippo, the loop-the-loop and the banked corner.
export const GEN = 4;

// ── Structures and bridges ───────────────────────────────────────────────────
// A structure stands across a straight tile, rail to rail, so the only way
// on is through one of its doors. Each door is a few balls wide and leads to
// one exit: out of the back wall (onwards) or out of a drain pipe in the
// rail of an earlier tile (back you go). Which door goes where is the
// player's to find out. A bridge is a narrow plank deck across a gap between
// two platforms, with rope rails that keep nothing in: funnels at both ends
// steer the ball onto it, and a ball that rolls off the side has fallen
// (a stroke, and back where it was putted from). It may climb or drop a
// level on the way, or arch a little if it doesn't.
export const DOOR_W = 0.62; // about 6 in, three and a half balls
export const STRUCT_FRONT = -0.8; // the door wall, along the lane from the tile centre
export const STRUCT_BACK = 0.8;
export const FACE_R = 0.04; // the walls' collision thickness
export const BRIDGE = { half: 0.6, span: 1.3, hump: 0.3 };
const KINDS = {
  windmill: { doors: [[0], [-1.2, 0, 1.2]] },
  house: { doors: [[-0.9, 0.9]] },
  barn: { doors: [[-1.2, 0, 1.2]] },
  ship: { doors: [[0]] },
};
// A pirate ship: one hatch, up a gangplank, and five cannons — three on the
// far broadside (onwards) and two on the near one (back at you). Which one
// fires is decided by the tick the ball went in (physics.js), so it looks
// random and still replays the same on every machine.
export const PLANK = { len: 1.1, rise: 0.38 };
const CANNONS = [
  { side: 1, c: -1.2 },
  { side: 1, c: 0 },
  { side: 1, c: 1.2 },
  { side: -1, c: -1.3 },
  { side: -1, c: 1.3 },
];
// From the second generator the ship flies a flag, run up and down its mast
// over and over: the black flag (three times in five) and the hatch fires
// you onwards, the red and it fires you back. Which is flown each time is a
// hash of the hole's seed and the count of hoists, so it looks random and
// replays; what counts is the flag on the halyard as the ball goes in.
// Ticks: up, down, and a pause at the foot while the flag is changed.
// From the third generator it is changed about twice as often: each of
// these is `quick` of what it was, and it flies for 120 to 200 ticks, not
// 300 to 480 (a flag carries its own, so older ships keep theirs).
export const FLAG = { up: 100, down: 100, low: 50, quick: 0.5 };

// A windmill's sails: tapered, 0.36 wide at the hub end but 1.48 at the
// tips, so the gaps between the four there are only 55% of the way round
// (each sail 45% of a quarter of 2π × 2.1), and long enough to sweep the
// felt, so a ball can't roll under one. A sail shuts the middle door while
// it (and a ball's width) overlaps the door where a ball rolls, at the
// hub's height less a ball's: `down`, half that, in radians either side of
// straight down.
export const SAILS = (() => {
  const hub = 2.15,
    from = 0.3,
    to = 2.1,
    inner = 0.36;
  const outer = (0.45 * 2 * Math.PI * to) / 4;
  const rb = hub - BALL_R;
  const w = inner + ((outer - inner) * (rb - from)) / (to - from);
  return {
    hub,
    from,
    to,
    inner,
    outer,
    down: (DOOR_W / 2 + BALL_R + w / 2) / rb,
  };
})();

// The jump (second generator): a kicker ramp up to a lip, and a chasm
// across the lane from the lip to the tile's far edge. Over it is a corner
// or the cup's tile, so too hard and the ball flies the far rail and is out
// of bounds; too soft and it drops into the chasm. Its gap, kicker and lip
// vary from hole to hole.
export const JUMP = { gap: [1.3, 1.9], len: [0.8, 1.1], rise: [0.22, 0.4] };

// Rollers (second generator): a band of the felt, rail to rail, rolled into
// whole sine waves across the lane, so a putt goes up, down, up, down; one
// too soft settles in a trough, one too hard leaves the crests (physics.js).
// Each wave starts and ends on the flat, level with the felt around it.
// Their height is kept low enough that a putt struck just right rolls every
// wave without leaving a crest (the felt's drag over a wave against how
// fast a crest can be taken: v² × amp × (2π/λ)² / 2 < G).
export const ROLLERS = { len: 3.2, waves: [2, 3], amp: [0.08, 0.11] };
// A mogul field (second generator): a round patch of bumps, two sine waves
// crossed, fading to the flat at its edge as sand or water would end.
// Half as big again as a sand trap, so long as it fits between the rails.
const SAND_R = 1.1;
// Bumps about 0.85 across and up to 0.2 high: big enough to see and feel.
// From the third generator, twice as high (`high`): the first two keep
// theirs, so their putts roll as they did.
export const MOGULS = {
  size: 1.5,
  wave: [0.75, 0.96],
  amp: [0.12, 0.19],
  high: 2,
};

// ── The third generator's things ─────────────────────────────────────────────
// A cambered tile: the felt tilted rail to rail, so the ball curves downhill
// and comes to rest against the low rail. It eases in over `blend` from each
// end of the tile, so it meets the felt either side level. Below about
// ROLL / G (0.10) a ball can stop on the slope; steeper, it always runs down.
export const CAMBER = { blend: 1.2, tilt: [0.06, 0.11] };
// A conveyor belt: a square of moving felt in the middle of its tile, `size`
// of the lane's width each way, with a strip of still felt all round it,
// running on toward the cup or back toward the tee. It grips a ball that
// rolls onto it (physics.js): the ball's own speed along the belt, plus
// the belt's, is what it is carried at, `grip` of the way there each tick,
// straight along the belt and out of its end. So a belt toward the cup
// adds its speed to a putt; one toward the tee takes it away, and sends
// back any putt slower than itself. The strips beside it go round it.
export const BELT = { size: 0.8, speed: [3.2, 4.2], grip: 0.12, least: 0.6 };
// A bowl (a dish that gathers the ball to its middle) or a volcano (a cone
// that sheds it, with a crater at its top that swallows it): smooth waves of
// (1 + cos), flat and level with the felt at the edge, as moguls are.
export const BOWL = { r: [1.3, 1.7], depth: [0.22, 0.34], crater: 0.35 };
// A ball that rolls into a volcano's crater goes down it, and a second
// later the volcano erupts and throws it out again, `throw` from the
// middle, which way a hash of the hole and the tick says (physics.js): far
// enough to come down on the cone, never far enough to fly a rail.
export const ERUPT = { wait: 120, rise: 5, throw: 1.2 };
// A tunnel pipe: an open mouth against one rail in the first half of the
// hole, facing the tee, that takes a ball under the lane and gives it back
// out of a pipe in the rail of its last tile but one: a short cut, if you
// hit the mouth square.
export const PIPE = { at: -0.6, half: 0.26, len: 1.1, h: 0.5 };
// The roller coaster: a loop hole like the blimp's, but its station is in
// the corner's outside rail, not straight ahead: the track runs out to the
// side over the grass, through a loop-the-loop, and swings back in to the
// far side. It waits less and runs faster than the blimp.
export const COASTER = {
  wait: 170,
  stay: 90,
  speed: 4.5,
  low: 0.3,
  hump: [1.0, 1.4], // its two crests, either side of the loop
  bulge: [3.4, 4.4], // how far out to the side it swings
  loop: { r: 1.0, span: 0.3 }, // the loop-the-loop: its radius, and its share of the ride
};

// ── The fourth generator's things ────────────────────────────────────────────
// The yawning hippo: a structure with one door, its mouth, which leads on.
// It yawns on a timetable, in ticks: open for `open`, shut for `shut`, the
// jaw swinging over `swing` at each end of the yawn. Shut, the muzzle is a
// bumper on the door's line (`half` either side of its middle, `r` thick),
// so nothing reaches the door; open, the ball rolls in and is swallowed.
export const HIPPO = {
  open: [150, 230],
  shut: [170, 280],
  swing: 20,
  half: 0.2,
  r: 0.33,
};
// The loop-the-loop: a track that stands across a straight tile between
// two low walls, in at a mouth in the near wall (`mouth` along the lane
// from the tile's middle) to one side, up and over a loop of its own
// radius, and out of a mouth in the far wall to the other side (`aside`
// each). A ball stays on the track over the top only if it comes in fast
// enough (physics.js): slower, it runs part way up and rolls back out.
// Either way round: a ball coming back meets the far mouth the same.
export const LOOP = {
  r: [0.5, 0.7],
  mouth: -0.9,
  half: DOOR_W / 2,
  aside: 0.36,
  h: 0.5, // the walls' height: a ball in the air above them passes over
};
// The banked corner: a square corner tile whose felt rises toward its
// outside, as a racetrack's turn does, about the corner's inside. Level out
// to `r0` from there, then climbing ever more steeply (a parabola) to
// `steep` a tile's width out, and on at that into the far corner; eased in
// (smoothstep) over `blend` from the edges the lane comes in and goes out
// by, so it meets the felt either side level. The lean turns a firm putt
// round the corner; a ball that stops on it rolls down to the inside.
export const BANK = { r0: 1.1, steep: 0.5, blend: 1 };

// The lighthouse (second generator): a square stone base with one door,
// on a harbour wall that closes the lane, and a striped tower. Whatever
// goes in the door is carried up to the lamp and let go the way the lamp
// was turned as it went in, to fall about as far off as the lighthouse is
// tall: over the wall, back down the lane, or off the course, as the beam
// said.
export const LIGHTHOUSE = {
  at: -0.5, // the tower's middle, along the lane from the tile centre
  base: 0.72, // half the base's width
  baseH: 0.8, // the base's height: a ball in the air above it clears it
  wallH: 1.15, // the harbour wall's
  top: 3.0, // the lamp's gallery, above the felt, where the ball is let go
  out: 0.7, // and how far from the middle
  land: 3.4, // how far from the middle a ball lets go lands
  climb: 150, // ticks up the stairs
};

// The blimp: a narrow ramp straight ahead at a corner, a dock beyond the
// rail, and a blimp that shuttles from there across a pond to the top of the
// lane's far side. Up the ramp while it's docked and you ride; while it's
// away a barrier sends you back down. Miss the ramp and the lane drops off a
// ledge the ball can't climb back up, and goes the long way round. Its
// timetable is in ticks, so a ride replays exactly.
export const BLIMP = {
  ramp: { len: 1.05, rise: 0.36 },
  wait: 240, // at the dock, ticks
  stay: 150, // at the far end
  speed: 2.6, // units a second, under way
  low: 0.42, // the gondola's floor at the far side, above the felt there
  high: 2.6, // halfway across
};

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

const isStraight = (t) => t.inDir && t.outDir && same(t.inDir, t.outDir);

// The seed of hole `index` of the round seeded `seed`.
export const holeSeed = (seed, index) => hash(`${seed >>> 0}:${index}`);

// A whole round: `holes` holes, each harder than the last. Tier 1 is the
// weekly tour: every hole laid out as if it were well into a round (longer,
// turnier, more in the way), building to the hardest by the last.
// `gen` is the generator (GEN above; daily.js picks it for a day or a week).
//
// From the third generator a round remembers what its holes have laid out
// (`memo`: the things on the lane, the structures, the lanes' shapes, the
// blimp and the coaster), and each hole leans away from what came before.
// So hole i of a third-generator round is only itself laid out after the
// holes before it: courseHole. The memo is never kept on a hole, so a
// course's JSON (and its pinned hash) is only the holes.
export function makeRound(seed, holes, tier = 0, gen = 1, upTo = holes) {
  const list = [];
  const memo = gen >= 3 ? roundMemo() : undefined;
  for (let i = 0; i < upTo; i++)
    list.push(makeHole(holeSeed(seed, i), i, holes, tier, gen, memo));
  return list;
}

// Hole i of the round seeded `seed`, alone.
export const courseHole = (seed, i, total = 9, tier = 0, gen = 1) =>
  gen >= 3
    ? makeRound(seed, total, tier, gen, i + 1)[i]
    : makeHole(holeSeed(seed, i), i, total, tier, gen);

const roundMemo = () => ({ used: {}, kinds: {}, styles: {}, loops: {} });
const bump = (o, k) => (o[k] = (o[k] || 0) + 1);

export function makeHole(
  seed,
  index = 0,
  total = 9,
  tier = 0,
  gen = 1,
  memo = gen >= 3 ? roundMemo() : undefined,
) {
  const r = mulberry32(seed);
  // How far into the round, 0…1: the difficulty everything below scales by.
  const at = total > 1 ? index / (total - 1) : 0.5;
  const d = tier ? 0.35 + 0.65 * at : at;
  // Now and then a blimp hole: a loop round the blimp's pond (blimpLoop).
  // From the third generator a loop of its own size (ringLoop), round the
  // blimp's pond or under the roller coaster, at most one of each a round;
  // and every other hole a shape of its own (walk3).
  let loop, style;
  if (gen < 3) loop = d > 0.15 && r.chance(0.3) ? blimpLoop(r) : null;
  else {
    loop = pickLoop(r, d, total, memo);
    if (!loop)
      style = pickW(
        r,
        LANES.map((s) => [s, 0.45 ** (memo.styles[s] || 0)]),
      );
  }
  const path = loop
    ? loop.path
    : gen >= 3
      ? walk3(r, d, style, r.range(0.6, 1.5))
      : walk(r, d);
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

  if (loop) loopLevels(r, tiles, loop);

  // Ramps and bridges, on straight tiles between the tee and the cup, never
  // two running; one bridge a hole at most. (A blimp hole's levels are its
  // own, set just above.)
  let level = 0,
    bridged = false,
    jumped = false;
  for (let i = 0; i <= last && !loop; i++) {
    const t = tiles[i];
    t.level = level;
    const prev = tiles[i - 1];
    if (i === 0 || i === last || !straight(t) || prev.ramp || prev.bridge)
      continue;
    // A jump wants a corner (or the cup's tile) beyond its chasm, so there
    // is a far rail to fly. (The first generator draws nothing here.)
    const next = tiles[i + 1];
    if (
      gen >= 2 &&
      !jumped &&
      (i + 1 === last || !straight(next)) &&
      r.chance(0.06 + 0.08 * d)
    ) {
      jumped = true;
      const gap = r.range(JUMP.gap[0], JUMP.gap[1] + 0.5 * d);
      const len = Math.min(r.range(...JUMP.len), TILE - 0.8 - gap);
      t.feature = "jump";
      t.jump = {
        dir: t.inDir,
        lip: HALF - gap,
        len,
        rise: r.range(...JUMP.rise),
      };
      continue;
    }
    if (r.chance(0.22 + 0.25 * d)) {
      const up = level <= -1 || (level < 2 && r.chance(0.62));
      t.ramp = { from: level, to: level + (up ? 1 : -1), dir: t.inDir };
      level = t.ramp.to;
    } else if (!bridged && r.chance(0.16 + 0.08 * d)) {
      bridged = true;
      const rise = level <= -1 ? 1 : level >= 2 ? -1 : r.pick([0, 0, 1, -1]);
      t.feature = "bridge";
      t.bridge = { ...BRIDGE, dir: t.inDir, from: level, to: level + rise };
      level += rise;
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

  const blimp = loop ? makeBlimp(r, tiles, loop, gen) : null;

  // Obstacles. The tee and the cup's tile stay clear; spinners and gates
  // want a straight tile, so the ball meets them head on.
  const bumpers = [],
    spinners = [],
    gates = [],
    sands = [],
    waters = [],
    structures = [],
    pipes = [],
    loops = [];
  let moving = 0;

  // One thing on tile t. (Each draws exactly what it always has: the first
  // two generators' courses depend on it.)
  const lay = (f, t, at, cross, sp) => {
    t.feature = f;
    if (f === "bumpers") {
      const spots = [];
      for (const a of [-1.15, 0, 1.15])
        for (const s of [-1.1, 0, 1.1]) spots.push([a, s]);
      const n = r.int(1, sp ? 3 : 2);
      for (let k = 0; k < n; k++) {
        const [a, s] = spots.splice(r.int(0, spots.length - 1), 1)[0];
        const [x, z] = at(a, s);
        bumpers.push({ x, z, r: 0.22 });
      }
    } else if (f === "spinner") {
      moving++;
      const [x, z] = at(0, 0);
      const s = {
        x,
        z,
        half: 1.55,
        r: 0.07,
        w: r.range(1.0, 1.8) * (r.chance(0.5) ? 1 : -1),
        phase: r.range(0, Math.PI * 2),
      };
      // The second generator's blades are 60% to the whole of the first's.
      if (gen >= 2) s.half = 1.55 * r.range(0.6, 1);
      spinners.push(s);
      bumpers.push({ x, z, r: 0.16, hub: true });
    } else if (f === "gate") {
      moving++;
      const [x, z] = at(r.range(-0.4, 0.4), 0);
      const g = {
        x,
        z,
        axis: cross,
        half: 0.9,
        r: 0.12,
        amp: 0.72,
        w: r.range(1.2, 2.2),
        phase: r.range(0, Math.PI * 2),
      };
      // The second generator's gates are 70% to the whole of the first's.
      if (gen >= 2) g.half = 0.9 * r.range(0.7, 1);
      gates.push(g);
    } else if (f === "sand") {
      const [x, z] = at(r.range(-0.6, 0.6), r.range(-0.8, 0.8));
      sands.push({ x, z, r: SAND_R });
    } else if (f === "water" && gen >= 2) {
      // Smaller on the whole, and of all sizes, tucked against a rail, so
      // the way past is always wider than the water; and a firm putt skims
      // across it (physics.js).
      const wr = r.range(0.45, 0.6 + 0.3 * d);
      const side = (r.chance(0.5) ? 1 : -1) * (LANE_HALF - wr - 0.04);
      const [x, z] = at(r.range(-0.8, 0.8), side);
      waters.push({ x, z, r: wr, skim: WATER_SKIM });
    } else if (f === "water") {
      const side = (r.chance(0.5) ? 1 : -1) * (d > 0.6 ? 0.75 : 1.0);
      const [x, z] = at(r.range(-0.8, 0.8), side);
      waters.push({ x, z, r: 0.85 });
    }
  };
  const layRollers = (t, dir) => {
    t.feature = "rollers";
    const waves = r.int(...ROLLERS.waves);
    // Three shorter waves curve more sharply: lower, for the same window.
    const amp =
      r.range(ROLLERS.amp[0], ROLLERS.amp[1] + 0.02 * d) *
      (waves > 2 ? 0.7 : 1);
    t.rollers = { dir, len: ROLLERS.len, waves, amp };
  };
  const layMoguls = (t, at) => {
    t.feature = "moguls";
    const mr = Math.min(SAND_R * MOGULS.size, LANE_HALF - 0.05);
    // On its tile, clear of the rails.
    const room = LANE_HALF - mr - 0.05,
      way = Math.min(0.3, HALF - mr - 0.02);
    const [x, z] = at(r.range(-way, way), r.range(-room, room));
    t.moguls = {
      x,
      z,
      r: mr,
      wave: r.range(...MOGULS.wave),
      amp:
        r.range(MOGULS.amp[0], MOGULS.amp[1] + 0.03 * d) *
        (gen >= 3 ? MOGULS.high : 1),
    };
  };

  // The third generator's own (below): what this hole has laid out so far,
  // to lean away from it as the round's memo leans away from the round's.
  const held = {};
  const third = gen >= 3 && {
    gen,
    loops,
    held,
    lay,
    layRollers,
    layMoguls,
    tiles,
    last,
    loop,
    tier,
    d,
    memo,
    pipes,
    gates,
    waters,
    sands,
    bumpers,
    structures,
    moving: () => moving,
  };

  for (let i = 1; i < last; i++) {
    const t = tiles[i];
    if (t.ramp || t.bridge || t.feature || t.landing) continue;
    // Where a jump comes down stays clear.
    if (tiles[i - 1].jump) continue;
    const dir = t.inDir,
      cross = right(dir);
    const at = (along, side) => [
      t.cx + dir[0] * along + cross[0] * side,
      t.cz + dir[1] * along + cross[1] * side,
    ];
    const sp = straight(t);
    if (third) {
      layThird(r, third, i, at);
      continue;
    }
    if (
      sp &&
      !loop &&
      !structures.length &&
      r.chance(0.2 + 0.15 * d + (tier ? 0.1 : 0))
    ) {
      t.feature = "structure";
      structures.push(makeStructure(r, tiles, i, gen));
      continue;
    }
    // Now and then (rarer than the rest) rollers or a mogul field. (The
    // first generator draws nothing here.)
    if (gen >= 2 && r.chance(0.06)) {
      if (sp && r.chance(0.7)) layRollers(t, dir);
      else layMoguls(t, at);
      continue;
    }
    // The tour leaves fewer tiles bare, and leans to gates, sand and water.
    const roll = tier ? 0.2 + 0.8 * r.next() : r.next();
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
    lay(f, t, at, cross, sp);
  }

  const walls = railsOf(tiles);
  if (blimp) {
    // A gap in the corner's far rail for the ramp's mouth.
    const t = tiles[blimp.tile];
    const mx = t.cx + blimp.dir[0] * HALF,
      mz = t.cz + blimp.dir[1] * HALF;
    const k = walls.findIndex(
      (w) =>
        w.tile === blimp.tile &&
        Math.abs((w.ax + w.bx) / 2 - mx) < 1e-6 &&
        Math.abs((w.az + w.bz) / 2 - mz) < 1e-6,
    );
    const cr = right(blimp.dir);
    const P = (c) => [mx + cr[0] * c, mz + cr[1] * c];
    const h = blimp.ramp.half + 0.02;
    walls.splice(k, 1);
    for (const [c0, c1] of [
      [-HALF, blimp.c - h],
      [blimp.c + h, HALF],
    ]) {
      const [ax, az] = P(c0),
        [bx, bz] = P(c1);
      walls.push({ ax, az, bx, bz, r: WALL_R, tile: blimp.tile, mouth: true });
    }
  }
  tiles.forEach((t, i) => t.bridge && walls.push(...bridgeRails(t, i)));
  const faces = [
    ...structures.flatMap(structureFaces),
    ...pipes.flatMap(pipeFaces),
    ...loops.flatMap(loopFaces),
  ];
  const turns = tiles.filter(
    (t) => t.inDir && t.outDir && !same(t.inDir, t.outDir),
  ).length;
  // The third generator's belts, bowls, volcanoes and coaster count too;
  // and its holes being longer, a long one is thirteen tiles, not eleven.
  const hazards =
    spinners.length +
    gates.length +
    waters.length +
    structures.length +
    loops.length +
    tiles.filter((t) => t.rollers || t.moguls || t.belt || t.bowl).length +
    (blimp?.kind === "coaster" ? 1 : 0);
  const long = tiles.length >= (gen >= 3 ? 13 : 11);
  const par = Math.max(
    2,
    Math.min(5, 2 + (turns >= 2) + (turns >= 5) + (hazards >= 2) + long),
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
    structures,
    faces,
    blimp,
    lookup: new Map(tiles.map((t, i) => [key(t.gx, t.gz), i])),
  };
  // The second generator's flagstick is solid (physics.js), and is taken
  // out for a putt from the cup's own square.
  if (gen >= 2) hole.pin = true;
  if (gen >= 3) hole.pipes = pipes;
  if (gen >= 4) hole.loops = loops;
  hole.scenery = scenery(r, hole, gen);
  if (memo) {
    if (style) bump(memo.styles, style);
    if (loop) bump(memo.loops, loop.kind);
    for (const st of structures) bump(memo.kinds, st.kind);
  }
  return hole;
}

// ── The third generator ──────────────────────────────────────────────────────

// One of `entries` ([value, weight]), drawn by weight with one draw.
function pickW(r, entries) {
  const live = entries.filter(([, w]) => w > 0);
  let x = r.next() * live.reduce((a, [, w]) => a + w, 0);
  for (const [v, w] of live) if ((x -= w) < 0) return v;
  return live[live.length - 1][0];
}

// A third-generator lane has a shape of its own: meandering as before, long
// straights, switchbacks (U-turns one tile apart) or S-bends (a jog one
// tile across and straight on). A round leans away from shapes it has had.
const LANES = ["meander", "straights", "switchback", "sbend"];

// Longer than the first two's: 9–11 tiles on the first hole and 11–15 on
// the last. `turnK` makes one hole turnier than another of its place.
function walk3(r, d, style, turnK) {
  const lo = 9 + Math.round(d * 2),
    hi = 11 + Math.round(d * 4);
  const tw = (0.9 + d * 1.2) * turnK;
  const bends = style === "switchback" || style === "sbend";
  for (let attempt = 0; attempt < 200; attempt++) {
    const n = r.int(lo, hi);
    const path = [[0, 0]];
    const seen = new Set([key(0, 0)]);
    let dir = N,
      run = 1, // tiles since the last turn, counting the turn's own
      last = 0, // that turn: −1 left, 1 right
      leg = r.int(2, 4),
      mid = false, // between a switchback's or an S-bend's two turns
      next = r.chance(0.5) ? 1 : -1,
      ok = true;
    for (let i = 1; i < n && ok; i++) {
      const [x, z] = path[path.length - 1];
      // Weights for straight on, left and right.
      let w = [3, tw, tw];
      if (style === "straights") w = run < leg ? [8, 0.3, 0.3] : [0.3, 3, 3];
      else if (bends) {
        let turn = 0;
        if (mid) {
          // A U-turn turns the same way again after one tile across (any
          // sooner and the lane would run beside itself); a jog turns
          // straight back.
          if (style === "switchback" ? run >= 2 : run >= 1)
            turn = style === "switchback" ? last : -last;
        } else if (run >= leg) turn = next;
        w = turn ? (turn < 0 ? [0.4, 6, 0.1] : [0.4, 0.1, 6]) : [6, 0.3, 0.3];
      }
      const opts = [
        [[dir, 0], w[0]],
        [[left(dir), -1], w[1]],
        [[right(dir), 1], w[2]],
      ].filter(([[o]]) => free(x + o[0], z + o[1], x, z, seen));
      if (!opts.length) {
        ok = false;
        break;
      }
      const [o, turned] = pickW(r, opts);
      if (turned) {
        if (bends) {
          if (mid) {
            mid = false;
            leg = r.int(2, 4);
            // A switchback's next U-turn folds the other way, on across.
            next = style === "switchback" ? -turned : r.chance(0.5) ? 1 : -1;
          } else mid = true;
        } else if (style === "straights") leg = r.int(3, 5);
        last = turned;
        run = 1;
      } else run++;
      dir = o;
      path.push([x + o[0], z + o[1]]);
      seen.add(key(x + o[0], z + o[1]));
    }
    if (ok) return path;
  }
  return Array.from({ length: lo }, (_, i) => [0, -i]);
}

// A loop hole, now and then and never two of a kind in a round (in a tour of
// eighteen, two): round the blimp's pond, or under the roller coaster.
function pickLoop(r, d, total, memo) {
  if (d <= 0.15) return null;
  const roll = r.next();
  const kind = roll < 0.16 ? "blimp" : roll < 0.32 ? "coaster" : null;
  if (!kind || (memo.loops[kind] || 0) >= Math.ceil(total / 9)) return null;
  return ringLoop(r, kind);
}

// blimpLoop's shape (below) of any size: up `a` tiles to the corner (i),
// out `w` to the side, up g + 1, and back `w` to the far side (j), straight
// across g tiles (of pond, for the blimp) from i; then on to the cup, turning as it
// likes, 13 to 15 tiles in all.
function ringLoop(r, kind) {
  const a = r.int(3, 4);
  const g = kind === "coaster" ? r.int(2, 3) : r.int(1, 2);
  const w = g === 3 ? 2 : r.int(2, 3);
  const s = r.chance(0.5) ? 1 : -1;
  const path = [];
  for (let k = 0; k < a; k++) path.push([0, -k]);
  const top = -(a + g);
  for (let k = 1; k <= w; k++) path.push([s * k, -(a - 1)]);
  for (let k = 1; k <= g + 1; k++) path.push([s * w, -(a - 1) - k]);
  for (let k = w - 1; k >= 0; k--) path.push([s * k, top]);
  const j = path.length - 1;
  walkOn(r, path, Math.max(2, Math.min(5, r.int(13, 15) - path.length)));
  return { path, i: a - 1, j, climb: a + w, kind, s };
}

// `c` more tiles from the end of `path`: straight on (north, away from the
// loop) first, then as the walk likes, as far as it can go.
function walkOn(r, path, c) {
  const seen = new Set(path.map(([x, z]) => key(x, z)));
  let dir = N;
  for (let k = 0; k < c; k++) {
    const [x, z] = path[path.length - 1];
    const opts = (
      k === 0
        ? [[N, 1]]
        : [
            [dir, 3],
            [left(dir), 1],
            [right(dir), 1],
          ]
    ).filter(([o]) => free(x + o[0], z + o[1], x, z, seen));
    if (!opts.length) return;
    dir = pickW(r, opts);
    path.push([x + dir[0], z + dir[1]]);
    seen.add(key(x + dir[0], z + dir[1]));
  }
}

// What goes on tile i of a third-generator hole. A structure first, as
// before; then, unless the tile is left bare (less often than before),
// one thing drawn by weight, each weight shrinking with every time the
// round has had that thing (0.85 a time) and every time this hole has
// (0.4), so a round is a mix and a hole rarely repeats itself; and now and
// then a second thing on the same flat tile.
function layThird(r, o, i, at) {
  const { tiles, d, memo, held, tier } = o;
  const t = tiles[i],
    prev = tiles[i - 1];
  const dir = t.inDir,
    cross = right(dir);
  const sp = isStraight(t);
  // One tile in seven or so left clear before anything is drawn for it:
  // 15% fewer things on the lane than the third generator first laid out.
  if (r.chance(0.15)) return;
  // Never a structure just past a belt: it would hold a ball to its wall.
  if (
    sp &&
    !o.loop &&
    !o.structures.length &&
    !prev.belt &&
    r.chance(0.2 + 0.15 * d + (tier ? 0.1 : 0))
  ) {
    t.feature = "structure";
    o.structures.push(makeStructure(r, tiles, i, o.gen, memo));
    return;
  }
  if (r.chance(tier ? 0.12 - 0.06 * d : 0.24 - 0.14 * d)) return;
  const movingOk = sp && (d >= 0.3 || o.moving() === 0);
  // The tour leans to gates, sand and water.
  const lean = tier ? 1.5 : 1;
  const out =
    sp && !o.loop && !o.pipes.length ? outletFor(tiles, i, o.last) : -1;
  // Bowls dig down: not on the lowest level, whose felt is near the base.
  const deep = t.level >= 0;
  const things = [
    ["bumpers", 0.16, true],
    ["spinner", 0.1, movingOk],
    ["gate", 0.09 * lean, movingOk],
    ["sand", 0.09 * lean, true],
    ["water", 0.09 * lean, true],
    ["rollers", 0.03, sp],
    ["moguls", 0.03, true],
    ["camber", 0.07, sp],
    ["belt", 0.06, sp && d >= 0.2 && prev.feature !== "structure"],
    ["bowl", 0.03, deep],
    ["volcano", 0.03, deep],
    // Few tiles qualify (outletFor): weighed up to be as common as before.
    ["pipe", 0.15, out > 0],
    // The fourth generator's: one loop a hole, on a straight tile a putt
    // can reach at pace (not just past a belt or a building); and a banked
    // rail on a corner.
    [
      "loop",
      0.045,
      o.gen >= 4 &&
        sp &&
        d >= 0.2 &&
        !o.loops.length &&
        !prev.belt &&
        prev.feature !== "structure",
    ],
    ["bank", 0.18, o.gen >= 4 && !sp && !t.ledge],
  ];
  const f = pickW(
    r,
    things
      .filter(([, , ok]) => ok)
      .map(([f, w]) => [
        f,
        w * 0.85 ** (memo.used[f] || 0) * 0.4 ** (held[family(f)] || 0),
      ]),
  );
  bump(memo.used, f);
  bump(held, family(f));
  if (f === "rollers") o.layRollers(t, dir);
  else if (f === "moguls") o.layMoguls(t, at);
  else if (f === "camber") layCamber(r, t, d);
  else if (f === "belt") layBelt(r, t, d);
  else if (f === "bowl" || f === "volcano") layBowl(r, t, at, f, d);
  else if (f === "pipe") o.pipes.push(layPipe(r, tiles, i, out));
  else if (f === "loop") o.loops.push(layLoop(r, t, i));
  else if (f === "bank") {
    t.feature = "bank";
    t.bank = { ...BANK };
  } else o.lay(f, t, at, cross, sp);
  if ((f === "sand" || f === "gate") && r.chance(0.15 + 0.15 * d))
    pairUp(r, o, f, t, at);
}

// Bumpy felt of every kind counts as one thing in a hole, so a long hole
// isn't lumps from end to end.
const family = (f) =>
  f === "moguls" || f === "rollers" || f === "bowl" || f === "volcano"
    ? "lumps"
    : f;

// A second thing on a flat tile: bumper posts clear of the sand, or water
// beyond a gate (moved back to make room).
function pairUp(r, o, f, t, at) {
  if (f === "gate") {
    const g = o.gates[o.gates.length - 1];
    [g.x, g.z] = at(-0.9, 0);
    const wr = r.range(0.45, 0.55);
    const side = (r.chance(0.5) ? 1 : -1) * (LANE_HALF - wr - 0.04);
    const [x, z] = at(0.9, side);
    o.waters.push({ x, z, r: wr, skim: WATER_SKIM });
    bump(o.memo.used, "water");
    return;
  }
  // Where posts may stand: the bumpers' grid, off the sand or the belt.
  let spots = [];
  for (const a of [-1.15, 0, 1.15])
    for (const s of [-1.1, 0, 1.1]) spots.push([a, s]);
  const sd = o.sands[o.sands.length - 1];
  spots = spots.filter(([a, s]) => {
    const [x, z] = at(a, s);
    return Math.hypot(x - sd.x, z - sd.z) > SAND_R + 0.35;
  });
  if (!spots.length) return;
  const n = r.int(1, Math.min(2, spots.length));
  for (let k = 0; k < n; k++) {
    const [a, s] = spots.splice(r.int(0, spots.length - 1), 1)[0];
    const [x, z] = at(a, s);
    o.bumpers.push({ x, z, r: 0.22 });
  }
  bump(o.memo.used, "bumpers");
}

function layCamber(r, t, d) {
  t.feature = "camber";
  const [lo, hi] = CAMBER.tilt;
  t.camber = {
    dir: t.inDir,
    tilt: (r.chance(0.5) ? 1 : -1) * r.range(lo, hi + 0.04 * d),
    blend: CAMBER.blend,
  };
}

function layBelt(r, t, d) {
  t.feature = "belt";
  const s = BELT.size * LANE_HALF;
  const on = r.chance(0.6);
  // Across the lane (c) and along it (a), from the tile's middle.
  t.belt = {
    dir: on ? t.inDir : [-t.inDir[0], -t.inDir[1]],
    c0: -s,
    c1: s,
    a0: -s,
    a1: s,
    speed: r.range(BELT.speed[0], BELT.speed[1] + 0.5 * d),
  };
}

function layBowl(r, t, at, kind, d) {
  t.feature = kind;
  const br = r.range(BOWL.r[0], Math.min(BOWL.r[1], LANE_HALF - 0.05));
  // On its tile, clear of the rails.
  const room = LANE_HALF - br - 0.05,
    way = Math.min(0.3, HALF - br - 0.02);
  const [x, z] = at(r.range(-way, way), r.range(-room, room));
  t.bowl = {
    kind,
    x,
    z,
    r: br,
    depth: r.range(BOWL.depth[0], BOWL.depth[1] + 0.1 * d),
  };
}

// A loop-the-loop on tile i: its radius, and which side its near mouth is
// (−side) and its far one (+side).
function layLoop(r, t, i) {
  t.feature = "loop";
  return {
    tile: i,
    x: t.cx,
    z: t.cz,
    dir: t.inDir,
    cross: right(t.inDir),
    r: r.range(...LOOP.r),
    side: r.chance(0.5) ? 1 : -1,
  };
}

// A loop's two walls, rail to rail, each with its mouth: low, so a ball in
// the air passes over them.
function loopFaces(l) {
  const out = [];
  for (const s of [-1, 1]) {
    const a = -s * LOOP.mouth,
      c = s * l.side * LOOP.aside;
    for (const [c0, c1] of [
      [-HALF, c - LOOP.half],
      [c + LOOP.half, HALF],
    ])
      out.push({
        ax: l.x + l.dir[0] * a + l.cross[0] * c0,
        az: l.z + l.dir[1] * a + l.cross[1] * c0,
        bx: l.x + l.dir[0] * a + l.cross[0] * c1,
        bz: l.z + l.dir[1] * a + l.cross[1] * c1,
        r: FACE_R,
        tile: l.tile,
        h: LOOP.h,
      });
  }
  return out;
}

// Where a loop's track is at f (0 its near mouth … 1 its far one), from the
// loop's middle: along the lane (a), across it (c) and above the felt (y);
// and which way is up off the track there (na, ny), toward the loop's
// middle. Flat in from the mouth, once round the loop (easing across from
// one side to the other, so the way out clears the way in), and flat out.
export function loopTrack(l, f) {
  const M = -LOOP.mouth,
    R = l.r,
    round = 2 * Math.PI * R;
  const d = Math.max(0, Math.min(1, f)) * (2 * M + round);
  const side = l.side * LOOP.aside;
  if (d <= M) return { a: d - M, c: -side, y: 0, na: 0, ny: 1 };
  if (d >= M + round) return { a: d - M - round, c: side, y: 0, na: 0, ny: 1 };
  const th = (d - M) / R;
  // Across by a smooth step, so the rails leave and meet the straights
  // without a kink.
  const u = th / (2 * Math.PI);
  return {
    a: R * Math.sin(th),
    c: side * (2 * u * u * (3 - 2 * u) - 1),
    y: R * (1 - Math.cos(th)),
    na: -Math.sin(th),
    ny: Math.cos(th),
  };
}
// How far along its track (f) a ball that went in a loop is, `u` of the way
// through its time inside (0…1): right round, or up to `peak` and back.
// Only the picture: the ball is given back by physics.js (emerge).
export function loopRide(exit, u) {
  const f = exit.ok ? u : exit.peak * Math.sin(Math.PI * u);
  return exit.s > 0 ? f : 1 - f;
}

// A hippo's jaw at tick k: how wide it gapes, 0…1, and whether a ball can
// get in (more than half open).
export function jawAt(j, k) {
  const P = j.open + j.shut;
  let p = (k + j.phase) % P;
  if (p < 0) p += P;
  const gape =
    p < j.open ? Math.min(1, p / HIPPO.swing, (j.open - p) / HIPPO.swing) : 0;
  return { gape, open: gape > 0.5 };
}

// Where a pipe from tile i comes out: the first straight, clear tile 2 to 4
// on (not the cup's), or −1.
// A pipe's mouth is in the first half of its hole and its outlet on the
// last tile but one, so it is a long short cut, taken early or not at all.
function outletFor(tiles, i, last) {
  const j = last - 1;
  if (2 * i >= tiles.length || j < i + 2) return -1;
  const u = tiles[j];
  return isStraight(u) &&
    !u.feature &&
    !u.ramp &&
    !u.bridge &&
    !u.landing &&
    !tiles[j - 1].jump
    ? j
    : -1;
}

// A pipe on tile i to tile j. Its mouth (x, z) faces the tee against one
// rail; it comes out of the rail of tile j, on down the lane and across.
function layPipe(r, tiles, i, j) {
  const t = tiles[i],
    dir = t.inDir,
    cross = right(dir);
  t.feature = "pipe";
  const side = r.chance(0.5) ? 1 : -1;
  const c = side * (LANE_HALF - PIPE.half - 0.04);
  const u = tiles[j],
    fwd = u.inDir,
    ucr = right(fwd);
  u.feature = "outlet";
  const oside = r.chance(0.5) ? 1 : -1;
  const along = r.range(-0.6, 0.4);
  const off = LANE_HALF - BALL_R - 0.05;
  let dx = fwd[0] * 0.75 - ucr[0] * oside * 0.66,
    dz = fwd[1] * 0.75 - ucr[1] * oside * 0.66;
  const l = Math.hypot(dx, dz);
  dx /= l;
  dz /= l;
  return {
    tile: i,
    x: t.cx + dir[0] * PIPE.at + cross[0] * c,
    z: t.cz + dir[1] * PIPE.at + cross[1] * c,
    dir,
    cross,
    half: PIPE.half,
    len: PIPE.len,
    exit: {
      kind: "under",
      tileOut: j,
      x: u.cx + fwd[0] * along + ucr[0] * oside * off,
      z: u.cz + fwd[1] * along + ucr[1] * oside * off,
      dx,
      dz,
      side: oside,
      ticks: 40 + 15 * (j - i),
    },
  };
}

// A pipe's sides and closed end, as faces as tall as the pipe, so a ball in
// the air can pass over it. Its mouth is open.
function pipeFaces(p) {
  const P = (along, c) => [
    p.x + p.dir[0] * along + p.cross[0] * c,
    p.z + p.dir[1] * along + p.cross[1] * c,
  ];
  const w = (a0, c0, a1, c1) => {
    const [ax, az] = P(a0, c0),
      [bx, bz] = P(a1, c1);
    return { ax, az, bx, bz, r: FACE_R, tile: p.tile, h: PIPE.h };
  };
  return [
    w(0, -p.half, p.len, -p.half),
    w(0, p.half, p.len, p.half),
    w(p.len, -p.half, p.len, p.half),
  ];
}

// The coaster's way, without its loop, at s (0 the station … 1 the far
// side): out of the station to the side, round, and in to the far side, a
// cubic Bézier in plan; over two crests and down into the loop's dip.
function wayAt(b, s) {
  const [dx, dz] = b.dir,
    K = b.bulge,
    t = 1 - s;
  const w0 = t * t * t,
    w1 = 3 * t * t * s,
    w2 = 3 * t * s * s,
    w3 = s * s * s;
  const y0 = b.from.y,
    y1 = b.drop.y + COASTER.low;
  return {
    x:
      w0 * b.from.x +
      w1 * (b.from.x + dx * K) +
      w2 * (b.drop.x + dx * K) +
      w3 * b.drop.x,
    z:
      w0 * b.from.z +
      w1 * (b.from.z + dz * K) +
      w2 * (b.drop.z + dz * K) +
      w3 * b.drop.z,
    y:
      y0 +
      (y1 - y0) * s +
      b.hump * (0.6 * Math.sin(Math.PI * s) + 0.5 * Math.sin(3 * Math.PI * s)),
  };
}

// The coaster's track at f (0 the station … 1 the far side): its way, with
// the loop-the-loop in the middle (COASTER.loop.span of f), a circle stood
// up along the way, leaning a little aside so it clears its own way in.
export function trackAt(b, f) {
  const { r: R, span: w } = COASTER.loop;
  const f0 = (1 - w) / 2;
  if (f <= f0) return wayAt(b, f / (1 - w));
  if (f >= f0 + w) return wayAt(b, (f - w) / (1 - w));
  const p = wayAt(b, 0.5);
  const [ex, ez] = loopHeading(b);
  const th = (2 * Math.PI * (f - f0)) / w;
  const along = R * Math.sin(th),
    aside = 0.35 * Math.sin(th / 2);
  return {
    x: p.x + ex * along + ez * aside,
    y: p.y + R * (1 - Math.cos(th)),
    z: p.z + ez * along - ex * aside,
  };
}
// Which way (in plan, a unit vector) the way runs where the loop stands.
function loopHeading(b) {
  const a = wayAt(b, 0.49),
    c = wayAt(b, 0.51);
  const l = Math.hypot(c.x - a.x, c.z - a.z);
  return [(c.x - a.x) / l, (c.z - a.z) / l];
}

// How the car sits at f: forward along the track (t), across it, level
// (a), and up out of its floor (u), each a unit [x, y, z]. Upside down at
// the loop's top.
export function trackFrame(b, f) {
  const p = trackAt(b, Math.max(0, f - 0.004)),
    q = trackAt(b, Math.min(1, f + 0.004));
  let t = [q.x - p.x, q.y - p.y, q.z - p.z];
  const lt = Math.hypot(...t);
  t = t.map((v) => v / lt);
  // Across: level, square to the way in plan; in the loop, square to the
  // loop's heading throughout, so the car turns over at its top.
  const { span: w } = COASTER.loop,
    f0 = (1 - w) / 2;
  const h = Math.hypot(t[0], t[2]);
  const [hx, hz] = f > f0 && f < f0 + w ? loopHeading(b) : [t[0] / h, t[2] / h];
  const a = [hz, 0, -hx];
  const u = [
    t[1] * a[2] - t[2] * a[1],
    t[2] * a[0] - t[0] * a[2],
    t[0] * a[1] - t[1] * a[0],
  ];
  const lu = Math.hypot(...u);
  return { t, a, u: u.map((v) => v / lu) };
}

function trackLength(b) {
  let len = 0,
    p = trackAt(b, 0);
  for (let k = 1; k <= 200; k++) {
    const q = trackAt(b, k / 200);
    len += Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z);
    p = q;
  }
  return len;
}

// A non-crossing walk from the tee, which also never runs alongside itself,
// so every rail belongs to one tile. Longer, and turnier, later in a round:
// 7–9 tiles on the first hole and 9–13 on the last, about 20 to 40 ft of
// real mini golf.
function walk(r, d) {
  const lo = 7 + Math.round(d * 2),
    hi = 9 + Math.round(d * 4);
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
  return Array.from({ length: lo }, (_, i) => [0, -i]);
}

// A blimp hole. Up a straight leg to a corner, where the blimp's ramp sits
// straight ahead, a little off the middle. Miss it and the lane turns and
// drops off a ledge, loops the long way round the pond (climbing back up on
// the way) and arrives at the top of the far side, which is where the blimp
// sets you down; from there it winds down to the cup.
//
//          cup
//           |            j is the far side: the blimp's stop
//   . . . . j - + .      + corners, # the ramp back up
//   . . (pond)  # .      i is the blimp's corner; the ledge drops
//   . . . . i - + .      from i to the tile after it
//           |
//          tee
function blimpLoop(r) {
  const a = r.int(3, 4),
    c = r.int(2, 4 - (a - 3)),
    s = r.chance(0.5) ? 1 : -1;
  const path = [];
  for (let k = 0; k < a; k++) path.push([0, -k]);
  const top = -(a + 1);
  path.push(
    [s, -(a - 1)],
    [2 * s, -(a - 1)],
    [2 * s, -a],
    [2 * s, top],
    [s, top],
    [0, top],
  );
  for (let k = 1; k <= c; k++) path.push([0, top - k]);
  return { path, i: a - 1, j: a + 5, climb: a + 2 };
}

// Its levels: the leg up to the blimp high, the ledge down, the long way
// low until the ramp climbs back up, and down ramps after the blimp's stop.
function loopLevels(r, tiles, loop) {
  const last = tiles.length - 1;
  tiles.forEach((t, k) => (t.level = k <= loop.i ? 1 : 0));
  tiles[loop.i + 1].ledge = { from: 1, to: 0, dir: tiles[loop.i].outDir };
  const up = tiles[loop.climb];
  up.ramp = { from: 0, to: 1, dir: up.inDir };
  let level = 1;
  for (let k = loop.climb + 1; k <= last; k++) {
    const t = tiles[k];
    t.level = level;
    const straight = t.inDir && t.outDir && same(t.inDir, t.outDir);
    if (
      k > loop.j &&
      k < last &&
      straight &&
      !tiles[k - 1].ramp &&
      (level === 1 || r.chance(0.5))
    ) {
      t.ramp = { from: level, to: level - 1, dir: t.inDir };
      level--;
    }
  }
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

// A structure on tile i: its kind, its doors, and where each one leads. At
// least one door always leads onwards; the rest may send the ball back
// through a pipe set in the rail of an earlier tile.
// The blimp of a blimp hole: the ramp at the corner's far rail, the dock
// beyond it, and a stop on the far side at the top of the descent.
function makeBlimp(r, tiles, loop, gen = 1) {
  const { i, j } = loop;
  const t = tiles[i],
    u = tiles[j];
  // The blimp's ramp is straight ahead at the corner; the coaster's is in
  // the corner's outside rail, so its track runs out to the side.
  const d =
    gen >= 3 && loop.kind === "coaster"
      ? [-t.outDir[0], -t.outDir[1]]
      : t.inDir;
  t.feature = "blimp";
  u.landing = true;
  // Off the middle by a ball's width or more: a straight shot, but aimed.
  const c = (r.chance(0.5) ? 1 : -1) * r.range(0.45, 1.0);
  const ramp = { ...BLIMP.ramp, half: DOOR_W / 2 };
  t.plank = { ...ramp, dir: d, end: HALF - WALL_R, c };
  const cr = right(d);
  const dock = [t.cx + d[0] * (HALF + 0.75), t.cz + d[1] * (HALF + 0.75)];
  // Where the gondola waits: just beyond the ramp's mouth.
  const at = [dock[0] + cr[0] * c, dock[1] + cr[1] * c];
  const drop = [u.cx, u.cz];
  const dist = Math.hypot(drop[0] - at[0], drop[1] - at[1]);
  const fly = Math.round((dist / BLIMP.speed) * 120);
  const b = {
    tile: i,
    to: j,
    dir: d,
    c,
    ramp,
    from: { x: at[0], z: at[1], y: t.level * STEP_H + ramp.rise },
    drop: { x: drop[0], z: drop[1], y: u.level * STEP_H },
    // On the far side, a nudge down the way on.
    push: u.outDir,
    fly,
    period: BLIMP.wait + BLIMP.stay + 2 * fly,
    phase: r.int(0, BLIMP.wait + BLIMP.stay + 2 * fly - 1),
    // The ledge out of the corner, which a ball can't climb back up.
    flap: { tile: i, dir: t.outDir },
  };
  if (gen >= 3) {
    // The ramp's felt rises where the ramp is drawn, against the rail
    // (plankAt). The first two generators' rose in the middle of the tile,
    // and still do, so their putts replay as they were played.
    t.plank.exact = true;
    if (loop.kind === "coaster") {
      const C = COASTER;
      b.kind = "coaster";
      b.bulge = r.range(...C.bulge);
      b.hump = r.range(...C.hump);
      b.wait = C.wait;
      b.stay = C.stay;
      b.fly = Math.round((trackLength(b) / C.speed) * 120);
      b.period = C.wait + C.stay + 2 * b.fly;
      b.phase = r.int(0, b.period - 1);
    }
  }
  return b;
}

function makeStructure(r, tiles, i, gen = 1, memo) {
  const t = tiles[i];
  const dir = t.inDir,
    cross = right(dir);
  const kinds = ["windmill", "windmill", "house", "barn", "ship"];
  // The third generator leans away from the kinds the round has had.
  const kind =
    gen >= 3
      ? pickW(
          r,
          [...new Set(kinds), "lighthouse", ...(gen >= 4 ? ["hippo"] : [])].map(
            (k) => [
              k,
              (k === "windmill" ? 2 : k === "hippo" ? 1.5 : 1) *
                0.5 ** (memo.kinds[k] || 0),
            ],
          ),
        )
      : r.pick(gen >= 2 ? [...kinds, "lighthouse"] : kinds);
  if (kind === "lighthouse") {
    const L = LIGHTHOUSE;
    return {
      kind,
      tile: i,
      x: t.cx,
      z: t.cz,
      dir,
      cross,
      // The door wall is the base's front, not STRUCT_FRONT.
      front: L.at - L.base,
      tower: { x: t.cx + dir[0] * L.at, z: t.cz + dir[1] * L.at },
      lamp: {
        w: r.range(0.5, 0.8) * (r.chance(0.5) ? 1 : -1),
        phase: r.range(0, Math.PI * 2),
      },
      doors: [{ c: 0, exit: { kind: "lamp", ticks: L.climb } }],
    };
  }
  if (kind === "hippo") {
    const open = r.int(...HIPPO.open),
      shut = r.int(...HIPPO.shut);
    return {
      kind,
      tile: i,
      x: t.cx,
      z: t.cz,
      dir,
      cross,
      jaw: { open, shut, phase: r.int(0, open + shut - 1) },
      doors: [{ c: 0, exit: { kind: "onward", c: 0, ticks: r.int(60, 100) } }],
    };
  }
  if (kind === "ship") {
    t.plank = { ...PLANK, dir, end: STRUCT_FRONT, c: 0, half: DOOR_W / 2 };
    const exit = { kind: "cannons", cannons: CANNONS, ticks: r.int(70, 110) };
    if (gen >= 3) {
      const q = FLAG.quick;
      exit.flag = {
        fly: r.int(120, 200),
        phase: r.int(0, 9999),
        up: FLAG.up * q,
        down: FLAG.down * q,
        low: FLAG.low * q,
      };
    } else if (gen >= 2)
      exit.flag = { fly: r.int(300, 480), phase: r.int(0, 9999) };
    return {
      kind,
      tile: i,
      x: t.cx,
      z: t.cz,
      dir,
      cross,
      doors: [{ c: 0, exit }],
    };
  }
  const doors = r.pick(KINDS[kind].doors);
  const n = doors.length;
  // Onwards or back, door by door; never all back.
  const onward = doors.map(() => n === 1 || r.chance(0.55));
  if (!onward.some(Boolean)) onward[r.int(0, n - 1)] = true;
  // The back wall's exits are the same slots, shuffled, so a door is not
  // simply a hole straight through.
  const slots = [...doors];
  for (let k = slots.length - 1; k > 0; k--) {
    const j = r.int(0, k);
    [slots[k], slots[j]] = [slots[j], slots[k]];
  }
  let pipes = 0;
  const exits = doors.map((c, k) => {
    if (onward[k]) return { kind: "onward", c: slots[k], ticks: r.int(45, 85) };
    return {
      kind: "pipe",
      ...pipeOutlet(r, tiles, i, pipes++),
      ticks: r.int(90, 140),
    };
  });
  const st = {
    kind,
    tile: i,
    x: t.cx,
    z: t.cz,
    dir,
    cross,
    doors: doors.map((c, k) => ({ c, exit: exits[k] })),
  };
  if (kind === "windmill")
    st.blades = {
      w: r.range(0.7, 1.3) * (r.chance(0.5) ? 1 : -1),
      phase: r.range(0, Math.PI * 2),
    };
  return st;
}

// Where a back-you-go pipe comes out: in a side rail of the nearest earlier
// tile with nothing else on it (the tee's, failing that), pointing back down
// the lane and across it.
function pipeOutlet(r, tiles, i, nth) {
  let j = 0;
  for (let k = i - 1; k >= 0; k--) {
    const u = tiles[k];
    if (!u.feature && !u.bridge) {
      j = k;
      break;
    }
  }
  const u = tiles[j];
  const fwd = u.outDir,
    cr = right(fwd);
  const side = (nth % 2 ? -1 : 1) * (r.chance(0.5) ? 1 : -1);
  const along = j === 0 ? 0.6 : r.range(-0.8, 0.8);
  const off = LANE_HALF - BALL_R - 0.05;
  const back = u.inDir ? [-u.inDir[0], -u.inDir[1]] : [-fwd[0], -fwd[1]];
  let dx = back[0] * 0.75 - cr[0] * side * 0.66,
    dz = back[1] * 0.75 - cr[1] * side * 0.66;
  const l = Math.hypot(dx, dz);
  dx /= l;
  dz /= l;
  return {
    tileOut: j,
    x: u.cx + fwd[0] * along + cr[0] * side * off,
    z: u.cz + fwd[1] * along + cr[1] * side * off,
    dx,
    dz,
    side,
  };
}

// A structure's walls, as capsules: the door wall broken by its doors, and
// the back wall whole (the ball only ever comes out of it).
function structureFaces(st) {
  const P = (along, c) => [
    st.x + st.dir[0] * along + st.cross[0] * c,
    st.z + st.dir[1] * along + st.cross[1] * c,
  ];
  const seg = (along, c0, c1) => {
    const [ax, az] = P(along, c0),
      [bx, bz] = P(along, c1);
    return { ax, az, bx, bz, r: FACE_R };
  };
  if (st.kind === "lighthouse") return lighthouseFaces(st, P);
  const out = [];
  let c = -HALF;
  for (const d of [...st.doors].sort((a, b) => a.c - b.c)) {
    out.push(seg(STRUCT_FRONT, c, d.c - DOOR_W / 2));
    c = d.c + DOOR_W / 2;
  }
  out.push(seg(STRUCT_FRONT, c, HALF));
  out.push(seg(STRUCT_BACK, -HALF, HALF));
  return out;
}

// A lighthouse's: the base, its door in the front, and the harbour wall on
// from its back corners to the rails. Each says how high it stands (h,
// above its tile's felt) so a ball in the air can pass over it.
function lighthouseFaces(st, P) {
  const L = LIGHTHOUSE,
    B = L.base,
    f = L.at - B,
    b = L.at + B;
  const w = (a0, c0, a1, c1, h, r = FACE_R) => {
    const [ax, az] = P(a0, c0),
      [bx, bz] = P(a1, c1);
    return { ax, az, bx, bz, r, tile: st.tile, h };
  };
  const out = [
    w(f, -B, f, -DOOR_W / 2, L.baseH),
    w(f, DOOR_W / 2, f, B, L.baseH),
    w(b, -B, b, B, L.baseH),
  ];
  for (const s of [-1, 1]) {
    out.push(w(f, s * B, b, s * B, L.baseH));
    out.push(w(b, s * B, b, s * HALF, L.wallH, 0.08));
  }
  return out;
}

// A bridge tile's funnels: from each tile edge's rails in to the deck's
// ends. The deck itself has none: its ropes keep nothing in.
function bridgeRails(t, i) {
  const b = t.bridge,
    dir = t.inDir,
    cr = right(dir);
  const P = (along, c) => [
    t.cx + dir[0] * along + cr[0] * c,
    t.cz + dir[1] * along + cr[1] * c,
  ];
  const w = (a0, c0, a1, c1) => {
    const [ax, az] = P(a0, c0),
      [bx, bz] = P(a1, c1);
    return { ax, az, bx, bz, r: WALL_R, tile: i, deck: true };
  };
  const inner = b.half + WALL_R;
  const out = [];
  for (const s of [-1, 1]) {
    out.push(w(-HALF + 0.35, s * HALF, -b.span, s * inner));
    out.push(w(b.span, s * inner, HALF - 0.35, s * HALF));
  }
  return out;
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
      if (
        t.jump &&
        !same(d, t.jump.dir) &&
        !same(d, [-t.jump.dir[0], -t.jump.dir[1]])
      ) {
        // Beside a jump the rails stop at the lip: over the chasm there is
        // nothing to keep a ball in. One piece along the flat, one beside
        // the kicker, so each sits square on the felt it guards.
        const k = s[0] * t.jump.dir[0] + s[1] * t.jump.dir[1];
        const foot = t.jump.lip - t.jump.len;
        for (const [a0, a1] of [
          [-HALF, foot],
          [foot, t.jump.lip],
        ])
          walls.push({
            ax: mx + s[0] * a0 * k,
            az: mz + s[1] * a0 * k,
            bx: mx + s[0] * a1 * k,
            bz: mz + s[1] * a1 * k,
            r: WALL_R,
            tile: i,
            edge: true,
          });
        continue;
      }
      if (
        t.camber &&
        !same(d, t.camber.dir) &&
        !same(d, [-t.camber.dir[0], -t.camber.dir[1]])
      ) {
        // Beside a camber the rail follows the felt: level where the tilt
        // is whole, sloping where it eases in, in three pieces end to end.
        const k = s[0] * t.camber.dir[0] + s[1] * t.camber.dir[1];
        const e = HALF - t.camber.blend;
        for (const [a0, a1] of [
          [-HALF, -e],
          [-e, e],
          [e, HALF],
        ])
          walls.push({
            ax: mx + s[0] * a0 * k,
            az: mz + s[1] * a0 * k,
            bx: mx + s[0] * a1 * k,
            bz: mz + s[1] * a1 * k,
            r: WALL_R,
            tile: i,
            bank: true,
          });
        continue;
      }
      if (t.bank) {
        // Round a banked corner the rails climb with the felt, in four
        // pieces each, since it rises on a curve.
        for (let a = -HALF; a < HALF; a += HALF / 2)
          walls.push({
            ax: mx + s[0] * a,
            az: mz + s[1] * a,
            bx: mx + s[0] * (a + HALF / 2),
            bz: mz + s[1] * (a + HALF / 2),
            r: WALL_R,
            tile: i,
            bank: true,
          });
        continue;
      }
      if (
        t.bridge &&
        !same(d, t.bridge.dir) &&
        !same(d, [-t.bridge.dir[0], -t.bridge.dir[1]])
      ) {
        // Beside a bridge the rails stop at the gap: one piece on each
        // platform. s runs along the lane here, one way or the other.
        const k = s[0] * t.bridge.dir[0] + s[1] * t.bridge.dir[1];
        for (const [a0, a1] of [
          [-HALF, -t.bridge.span],
          [t.bridge.span, HALF],
        ])
          walls.push({
            ax: mx + s[0] * a0 * k,
            az: mz + s[1] * a0 * k,
            bx: mx + s[0] * a1 * k,
            bz: mz + s[1] * a1 * k,
            r: WALL_R,
            tile: i,
            part: true,
          });
        continue;
      }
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
function scenery(r, hole, gen = 1) {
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
  // More of it round a longer hole; and none just behind the tee, where the
  // camera stands for the first putt.
  const most = 20 + hole.tiles.length * 2;
  for (let k = 0; k < most * 3 && out.length < most; k++) {
    const x = r.range(minX - pad, maxX + pad),
      z = r.range(minZ - pad, maxZ + pad);
    const near =
      Math.hypot(x - hole.tee.x, z - hole.tee.z) < TILE * 2.2 ||
      hole.tiles.some(
        (t) =>
          Math.abs(t.cx - x) < TILE * 1.05 && Math.abs(t.cz - z) < TILE * 1.05,
      );
    if (near) continue;
    // Nothing standing in the blimp's pond or under the coaster's track
    // (from the third generator: the first two's courses keep their
    // scenery).
    if (gen >= 3 && hole.blimp && underWay(hole.blimp, x, z)) continue;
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

// Is (x, z) under a coaster's track, or within the pond under a blimp's
// way across (scene.js draws it 2.2 to 2.4 either side of the way)?
function underWay(b, x, z) {
  if (b.kind === "coaster") {
    // Under the track, anywhere along it.
    for (let k = 0; k <= 40; k++) {
      const p = trackAt(b, k / 40);
      if (Math.hypot(p.x - x, p.z - z) < 2.2) return true;
    }
    return false;
  }
  const ex = b.drop.x - b.from.x,
    ez = b.drop.z - b.from.z;
  const l2 = ex * ex + ez * ez;
  const u = Math.max(
    0,
    Math.min(1, ((x - b.from.x) * ex + (z - b.from.z) * ez) / l2),
  );
  return Math.hypot(b.from.x + ex * u - x, b.from.z + ez * u - z) < 3.2;
}

// ── Lookups physics.js and scene.js share ────────────────────────────────────

// The tile under (x, z), or null off the lane.
export function tileAt(hole, x, z) {
  const i = hole.lookup.get(key(Math.round(x / TILE), Math.round(z / TILE)));
  return i === undefined ? null : hole.tiles[i];
}

// The felt's height at (x, z) on tile t: flat, up a ramp, or over a
// bridge's arch. scene.js uses it for a point on a tile's own edge, where
// tileAt could pick the neighbour.
export function feltOf(t, x, z) {
  if (t.jump) {
    // Flat, then up the kicker to the lip. (Beyond the lip is the chasm,
    // gapAt; the flat's height stands in for it.)
    const j = t.jump;
    const a = (x - t.cx) * j.dir[0] + (z - t.cz) * j.dir[1];
    const u = (a - (j.lip - j.len)) / j.len;
    return (
      t.level * STEP_H + (u > 0 && a <= j.lip ? Math.min(1, u) * j.rise : 0)
    );
  }
  if (t.ramp) {
    const [dx, dz] = t.ramp.dir;
    const k = Math.max(
      0,
      Math.min(1, ((x - t.cx) * dx + (z - t.cz) * dz) / TILE + 0.5),
    );
    return (t.ramp.from + (t.ramp.to - t.ramp.from) * k) * STEP_H;
  }
  if (t.plank) {
    const u = plankAt(t, x, z);
    return t.level * STEP_H + (u === null ? 0 : u * t.plank.rise);
  }
  if (t.bridge) {
    const b = t.bridge;
    const a = (x - t.cx) * b.dir[0] + (z - t.cz) * b.dir[1];
    if (a <= -b.span) return b.from * STEP_H;
    if (a >= b.span) return b.to * STEP_H;
    const u = (a + b.span) / (2 * b.span);
    const arch =
      b.from === b.to ? (b.hump * (1 - Math.cos(2 * Math.PI * u))) / 2 : 0;
    return (b.from + (b.to - b.from) * u) * STEP_H + arch;
  }
  if (t.rollers) return t.level * STEP_H + rollersAt(t, x, z)[0];
  if (t.moguls) return t.level * STEP_H + mogulsAt(t.moguls, x, z)[0];
  if (t.camber) return t.level * STEP_H + camberAt(t, x, z)[0];
  if (t.bowl) return t.level * STEP_H + bowlAt(t.bowl, x, z)[0];
  if (t.bank) return t.level * STEP_H + bankAt(t, x, z)[0];
  return t.level * STEP_H;
}

// A camber's height above the level at (x, z), and its rise along x and z
// per unit: the tilt across the lane, eased in (smoothstep) over `blend`
// from each end of the tile.
function camberAt(t, x, z) {
  const cb = t.camber,
    [dx, dz] = cb.dir;
  const rx = x - t.cx,
    rz = z - t.cz;
  const a = rx * dx + rz * dz,
    c = -rx * dz + rz * dx;
  const u = Math.max(0, Math.min(1, (HALF - Math.abs(a)) / cb.blend));
  const e = u * u * (3 - 2 * u);
  const de =
    u > 0 && u < 1 ? ((-6 * u * (1 - u)) / cb.blend) * Math.sign(a) : 0;
  const ha = cb.tilt * c * de,
    hc = cb.tilt * e;
  return [cb.tilt * c * e, ha * dx - hc * dz, ha * dz + hc * dx];
}

// A banked corner's height above the level at (x, z), and its rise along x
// and z per unit (course.js BANK). s and w are how far in from the edge the
// lane comes in by and from the one it goes out by; the corner's inside is
// where both are 0. Square roots and sums only, so every engine agrees.
function bankAt(t, x, z) {
  const b = t.bank,
    [ix, iz] = t.inDir,
    [ox, oz] = t.outDir;
  const px = x - (t.cx + (ox - ix) * HALF),
    pz = z - (t.cz + (oz - iz) * HALF);
  const s = Math.max(0, px * ix + pz * iz),
    w = Math.max(0, -(px * ox + pz * oz));
  const rho = Math.sqrt(s * s + w * w);
  if (rho <= b.r0) return [0, 0, 0];
  const k = b.steep / (2 * (TILE - b.r0));
  const up =
    rho < TILE
      ? k * (rho - b.r0) * (rho - b.r0)
      : k * (TILE - b.r0) * (TILE - b.r0) + b.steep * (rho - TILE);
  const dup = rho < TILE ? 2 * k * (rho - b.r0) : b.steep;
  const ease = (v) => {
    const u = Math.min(1, v / b.blend);
    return [u * u * (3 - 2 * u), u < 1 ? (6 * u * (1 - u)) / b.blend : 0];
  };
  const [es, des] = ease(s),
    [ew, dew] = ease(w);
  const hs = (dup * s * es * ew) / rho + up * des * ew,
    hw = (dup * w * es * ew) / rho + up * es * dew;
  return [up * es * ew, hs * ix - hw * ox, hs * iz - hw * oz];
}

// A bowl's or volcano's height above the level at (x, z), and its rise
// along x and z per unit. A bowl is a (1 + cos) dish; a volcano that dish
// turned up, less a crater of the same shape at its top.
function bowlAt(b, x, z) {
  const dx = x - b.x,
    dz = z - b.z;
  const rho = Math.hypot(dx, dz);
  if (rho >= b.r) return [0, 0, 0];
  const k = Math.PI / b.r;
  let h = (b.depth * (1 + Math.cos(k * rho))) / 2,
    dh = (-b.depth * k * Math.sin(k * rho)) / 2;
  if (b.kind === "bowl") {
    h = -h;
    dh = -dh;
  } else {
    const rc = b.r * BOWL.crater,
      kc = Math.PI / rc;
    if (rho < rc) {
      h -= (0.6 * b.depth * (1 + Math.cos(kc * rho))) / 2;
      dh += (0.6 * b.depth * kc * Math.sin(kc * rho)) / 2;
    }
  }
  const g = rho > 1e-9 ? dh / rho : 0;
  return [h, g * dx, g * dz];
}

// The belt under (x, z), or null.
export function beltAt(hole, x, z) {
  const t = tileAt(hole, x, z);
  if (!t || !t.belt) return null;
  const b = t.belt,
    [dx, dz] = t.inDir;
  const c = -(x - t.cx) * dz + (z - t.cz) * dx,
    a = (x - t.cx) * dx + (z - t.cz) * dz;
  if (c < b.c0 || c > b.c1 || a < b.a0 || a > b.a1) return null;
  return b;
}

// Rollers' height above the flat at (x, z), and its rise along the lane per
// unit: whole waves of (1 − cos), so each meets the flat level and flat.
function rollersAt(t, x, z) {
  const ro = t.rollers;
  const a = (x - t.cx) * ro.dir[0] + (z - t.cz) * ro.dir[1];
  const u = (a + ro.len / 2) / ro.len;
  if (u <= 0 || u >= 1) return [0, 0];
  const k = (2 * Math.PI * ro.waves) / ro.len;
  const th = 2 * Math.PI * ro.waves * u;
  return [(ro.amp * (1 - Math.cos(th))) / 2, ((ro.amp * k) / 2) * Math.sin(th)];
}

// A mogul field's height above the flat at (x, z), and its rise along x
// and z per unit: bumps of two crossed waves, one on the middle, under a
// (1 + cos) dome that is flat, and level with the felt, at the edge.
function mogulsAt(m, x, z) {
  const dx = x - m.x,
    dz = z - m.z;
  const rho = Math.hypot(dx, dz);
  if (rho >= m.r) return [0, 0, 0];
  const k = (2 * Math.PI) / m.wave;
  const cx = Math.cos(k * dx),
    cz = Math.cos(k * dz);
  const P = ((1 + cx) * (1 + cz)) / 4;
  const W = (1 + Math.cos((Math.PI * rho) / m.r)) / 2;
  const dW =
    rho > 1e-9
      ? ((-Math.PI / (2 * m.r)) * Math.sin((Math.PI * rho) / m.r)) / rho
      : 0;
  const Px = (-k * Math.sin(k * dx) * (1 + cz)) / 4,
    Pz = (-k * Math.sin(k * dz) * (1 + cx)) / 4;
  return [
    m.amp * W * P,
    m.amp * (dW * dx * P + W * Px),
    m.amp * (dW * dz * P + W * Pz),
  ];
}

// The felt's height at (x, z).
export function heightAt(hole, x, z) {
  const t = tileAt(hole, x, z);
  return t ? feltOf(t, x, z) : 0;
}

// Which way, and how steeply, the felt falls at (x, z): [ax, az] is the
// downhill acceleration per unit of gravity (zero on the flat).
export function slopeAt(hole, x, z) {
  const t = tileAt(hole, x, z);
  if (!t) return [0, 0];
  if (t.jump) {
    const j = t.jump;
    const a = (x - t.cx) * j.dir[0] + (z - t.cz) * j.dir[1];
    if (a <= j.lip - j.len || a > j.lip) return [0, 0];
    const k = j.rise / j.len;
    return [-j.dir[0] * k, -j.dir[1] * k];
  }
  if (t.ramp) {
    const rise = (t.ramp.to - t.ramp.from) * (STEP_H / TILE);
    return [-t.ramp.dir[0] * rise, -t.ramp.dir[1] * rise];
  }
  if (t.plank) {
    if (plankAt(t, x, z) === null) return [0, 0];
    const k = t.plank.rise / t.plank.len;
    return [-t.plank.dir[0] * k, -t.plank.dir[1] * k];
  }
  if (t.bridge) {
    const b = t.bridge;
    const a = (x - t.cx) * b.dir[0] + (z - t.cz) * b.dir[1];
    if (Math.abs(a) >= b.span) return [0, 0];
    const u = (a + b.span) / (2 * b.span);
    let dh = ((b.to - b.from) * STEP_H) / (2 * b.span);
    if (b.from === b.to)
      dh = ((b.hump * Math.PI) / (2 * b.span)) * Math.sin(2 * Math.PI * u);
    return [-b.dir[0] * dh, -b.dir[1] * dh];
  }
  if (t.rollers) {
    const dh = rollersAt(t, x, z)[1];
    return [-t.rollers.dir[0] * dh, -t.rollers.dir[1] * dh];
  }
  if (t.moguls) {
    const [, gx, gz] = mogulsAt(t.moguls, x, z);
    return [-gx, -gz];
  }
  if (t.camber) {
    const [, gx, gz] = camberAt(t, x, z);
    return [-gx, -gz];
  }
  if (t.bowl) {
    const [, gx, gz] = bowlAt(t.bowl, x, z);
    return [-gx, -gz];
  }
  if (t.bank) {
    const [, gx, gz] = bankAt(t, x, z);
    return [-gx, -gz];
  }
  return [0, 0];
}

// Is tile t's felt bumpy (rollers, moguls, a bowl or a volcano), where a
// fast ball can leave the crests and land on a slope, and a slow one comes
// to rest only at the bottom of a dip?
export const bumpy = (t) => !!(t && (t.rollers || t.moguls || t.bowl));

// How far up a gangplank or the blimp's ramp (x, z) is, 0 at its foot … 1 at the hatch,
// or null off it.
function plankAt(t, x, z) {
  const p = t.plank;
  const rx = x - t.cx,
    rz = z - t.cz;
  const a = rx * p.dir[0] + rz * p.dir[1];
  const c = rx * -p.dir[1] + rz * p.dir[0];
  // Where it is (third generator's blimps and coasters). The first two
  // generators' blimp ramps rise where the ship's gangplank would, in the
  // middle of the tile: their putts were played on that felt, so it stays.
  if (p.exact) {
    if (Math.abs(c - p.c) > p.half || a < p.end - p.len || a > p.end)
      return null;
    return (a - (p.end - p.len)) / p.len;
  }
  if (Math.abs(c) > DOOR_W / 2 || a < STRUCT_FRONT - p.len || a > STRUCT_FRONT)
    return null;
  return (a - (STRUCT_FRONT - p.len)) / p.len;
}

// Is (x, z) over a jump's chasm, past its lip?
export function gapAt(hole, x, z) {
  const t = tileAt(hole, x, z);
  if (!t || !t.jump) return false;
  const j = t.jump;
  return (x - t.cx) * j.dir[0] + (z - t.cz) * j.dir[1] > j.lip;
}

// Has a ball at (x, z) rolled off a bridge's deck?
export function offBridge(hole, x, z) {
  const t = tileAt(hole, x, z);
  if (!t || !t.bridge) return false;
  const b = t.bridge;
  const rx = x - t.cx,
    rz = z - t.cz;
  const a = rx * b.dir[0] + rz * b.dir[1];
  const c = rx * -b.dir[1] + rz * b.dir[0];
  return Math.abs(a) < b.span && Math.abs(c) > b.half;
}

// Where the blimp is in its timetable at tick k: "dock" (waiting at the
// ramp), "out" (flying to the far side), "stay" or "back"; how far through
// that stretch (0…1); and where its gondola floor is.
// A roller coaster (b.kind) keeps its own timetable and runs its track.
export function blimpAt(b, k) {
  const W = b.wait ?? BLIMP.wait,
    S = b.stay ?? BLIMP.stay,
    F = b.fly;
  let p = (b.phase + k) % b.period;
  if (p < 0) p += b.period;
  let leg, u;
  if (p < W) ((leg = "dock"), (u = p / W));
  else if (p < W + F) ((leg = "out"), (u = (p - W) / F));
  else if (p < W + F + S) ((leg = "stay"), (u = (p - W - F) / S));
  else ((leg = "back"), (u = (p - W - F - S) / F));
  const f =
    leg === "dock"
      ? 0
      : leg === "stay"
        ? 1
        : leg === "out"
          ? ease(u)
          : 1 - ease(u);
  if (b.kind === "coaster")
    return {
      leg,
      u,
      ...trackAt(b, f),
      f,
      up: trackFrame(b, f).u,
      toFar: leg === "dock" ? W - p + F : 0,
    };
  const y0 = b.from.y,
    y1 = b.drop.y + BLIMP.low;
  const lift =
    leg === "out" || leg === "back" ? Math.sin(Math.PI * f) * BLIMP.high : 0;
  return {
    leg,
    u,
    x: b.from.x + (b.drop.x - b.from.x) * f,
    z: b.from.z + (b.drop.z - b.from.z) * f,
    y: y0 + (y1 - y0) * f + lift,
    f,
    // Ticks until it next reaches the far side, from a moment at the dock.
    toFar: leg === "dock" ? W - p + F : 0,
  };
}
const ease = (u) => u * u * (3 - 2 * u);

// A windmill's sails at tick k, and whether one is down across its middle
// door: four sails, so one is down for a while (SAILS.down either side of
// straight down) in every quarter turn.
export function sailAngle(bl, k, dt) {
  return bl.phase + bl.w * k * dt;
}
export function sailDown(bl, k, dt) {
  const q = Math.PI / 2;
  let a = sailAngle(bl, k, dt) % q;
  if (a < 0) a += q;
  return a < SAILS.down || a > q - SAILS.down;
}

// A pirate ship's flag at tick k: whether it's the black one (onwards) or
// the red (back at you), and how far up the mast it is, 0…1.
export function flagAt(f, seed, k) {
  const up = f.up ?? FLAG.up,
    down = f.down ?? FLAG.down,
    low = f.low ?? FLAG.low;
  const P = up + f.fly + down + low;
  const t = k + f.phase;
  const n = Math.floor(t / P);
  let p = t - n * P;
  let h = 0;
  if (p < up) h = p / up;
  else if ((p -= up) < f.fly) h = 1;
  else if ((p -= f.fly) < down) h = 1 - p / down;
  return { jolly: mix(seed ^ 0x5eaf1a6, n) % 5 < 3, h };
}

// Which way a lighthouse's lamp points at tick k, as an angle in the
// ground plane (x = cos, z = sin): the way a ball let go then flies.
export function lampAngle(l, k, dt) {
  return l.phase + l.w * k * dt;
}

// Where a moving obstacle is at tick `k` of the hole's clock.
export function spinnerAngle(s, k, dt) {
  return s.phase + s.w * k * dt;
}
export function gateOffset(g, k, dt) {
  return g.amp * Math.sin(g.phase + g.w * k * dt);
}
