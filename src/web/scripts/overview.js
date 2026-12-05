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

// overview.js — the whole-course view: where to stand to see all of a hole.
//
// The box round everything a hole lays out (tile edges, the blimp's dock,
// the cup), and the camera that frames it on this screen: looking down at a
// fixed pitch from whichever side of the four lets the hole fill the most
// of it (a long hole on a portrait phone is seen end-on), preferring the
// side that puts the tee at the bottom. Pure maths, so it runs under Node.

import { PerspectiveCamera, Vector3 } from "three";
import { TILE, STEP_H } from "./constants.js";
import { trackAt } from "./course.js";

const PITCH = 1.0; // radians below the horizon, about 57°
const MARGIN = 0.9; // the box keeps within 90% of the screen

// {x0, x1, z0, z1, y0, y1, cx, cz, cy} round hole `h`.
export function holeBox(h) {
  let x0 = Infinity,
    x1 = -Infinity,
    z0 = Infinity,
    z1 = -Infinity,
    y0 = Infinity,
    y1 = -Infinity;
  const take = (x, z, y = 0) => {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    z0 = Math.min(z0, z);
    z1 = Math.max(z1, z);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  };
  for (const t of h.tiles) {
    const lo = Math.min(t.level, t.ramp?.to ?? t.level) * STEP_H;
    const hi = Math.max(t.level, t.ramp?.to ?? t.level) * STEP_H;
    take(t.cx - TILE / 2, t.cz - TILE / 2, lo);
    take(t.cx + TILE / 2, t.cz + TILE / 2, hi);
  }
  // A structure stands about two and a half units tall; the blimp's dock
  // is off the lane.
  if (h.structures?.length) y1 += 2.5;
  if (h.blimp) take(h.blimp.from.x, h.blimp.from.z, h.blimp.from.y);
  // A roller coaster's track humps up and bows out over its ravine.
  if (h.blimp?.kind === "coaster")
    for (let k = 0; k <= 10; k++) {
      const p = trackAt(h.blimp, k / 10);
      take(p.x, p.z, p.y + 0.5);
    }
  take(h.cup.x, h.cup.z);
  return {
    x0,
    x1,
    z0,
    z1,
    y0,
    y1,
    cx: (x0 + x1) / 2,
    cz: (z0 + z1) / 2,
    cy: (y0 + y1) / 2,
  };
}

// The camera for box `b` at field of view `fov` (degrees) and `aspect`:
// {pos: [x, y, z], look: [x, y, z], dist}.
export function overheadView(b, fov, aspect, tee = null) {
  const cam = new PerspectiveCamera(fov, aspect, 0.1, 1000);
  const corners = [];
  for (const x of [b.x0, b.x1])
    for (const y of [b.y0, b.y1])
      for (const z of [b.z0, b.z1]) corners.push(new Vector3(x, y, z));
  const look = new Vector3(b.cx, b.cy, b.cz);
  const v = new Vector3();
  const place = (yaw, d) => {
    // Standing back from the centre along −(cos yaw, sin yaw), up at PITCH.
    cam.position.set(
      b.cx - Math.cos(yaw) * Math.cos(PITCH) * d,
      b.cy + Math.sin(PITCH) * d,
      b.cz - Math.sin(yaw) * Math.cos(PITCH) * d,
    );
    cam.lookAt(look);
    cam.updateMatrixWorld();
  };
  const fits = (yaw, d) => {
    place(yaw, d);
    return corners.every((c) => {
      v.copy(c).project(cam);
      return Math.abs(v.x) <= MARGIN && Math.abs(v.y) <= MARGIN && v.z < 1;
    });
  };
  const options = [];
  for (let q = 0; q < 4; q++) {
    const yaw = -Math.PI / 2 + (q * Math.PI) / 2;
    let lo = 1,
      hi = 400;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (fits(yaw, mid)) hi = mid;
      else lo = mid;
    }
    // How well the view runs from the tee up the screen: 1 straight up.
    const up = tee
      ? ((b.cx - tee.x) * Math.cos(yaw) + (b.cz - tee.z) * Math.sin(yaw)) /
        (Math.hypot(b.cx - tee.x, b.cz - tee.z) || 1)
      : q === 0
        ? 1
        : 0;
    options.push({ yaw, dist: hi, up });
  }
  const best = Math.min(...options.map((o) => o.dist));
  // Among the sides that frame it nearly as closely, the tee at the bottom.
  const pick = options
    .filter((o) => o.dist <= best * 1.08)
    .sort((a, c) => c.up - a.up)[0];
  place(pick.yaw, pick.dist);
  return {
    pos: cam.position.toArray(),
    look: look.toArray(),
    dist: pick.dist,
    yaw: pick.yaw,
  };
}
