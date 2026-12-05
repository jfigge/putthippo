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

// overview.test.js — the whole-course view frames the whole hole, on a
// landscape screen and a portrait phone alike.

import { test } from "node:test";
import assert from "node:assert/strict";
import { PerspectiveCamera, Vector3 } from "three";
import { holeBox, overheadView } from "../overview.js";
import { makeRound } from "../course.js";
import { daySeed } from "../daily.js";

function onScreen(h, ov, aspect) {
  const cam = new PerspectiveCamera(52, aspect, 0.1, 1000);
  cam.position.fromArray(ov.pos);
  cam.lookAt(new Vector3().fromArray(ov.look));
  cam.updateMatrixWorld();
  const v = new Vector3();
  const pts = h.tiles.flatMap((t) =>
    [-2, 2].flatMap((dx) => [-2, 2].map((dz) => [t.cx + dx, t.cz + dz])),
  );
  pts.push([h.cup.x, h.cup.z], [h.tee.x, h.tee.z]);
  return pts.every(([x, z]) => {
    v.set(x, 0, z).project(cam);
    return Math.abs(v.x) <= 0.95 && Math.abs(v.y) <= 0.95;
  });
}

test("every tile of the longest holes is on screen, either way up", () => {
  for (const [gen, from, to] of [
    [1, 1, 6],
    [3, 7, 20],
  ])
    for (let day = from; day <= to; day++)
      for (const h of makeRound(daySeed(day), 9, 0, gen))
        for (const aspect of [16 / 9, 9 / 19.5]) {
          const ov = overheadView(holeBox(h), 52, aspect, h.tee);
          assert.ok(onScreen(h, ov, aspect), `day ${day} ${h.name} ${aspect}`);
        }
});

test("a long hole on a portrait phone is seen end-on", () => {
  const h = makeRound(daySeed(1), 9).find((h) => {
    const b = holeBox(h);
    return b.z1 - b.z0 > 2 * (b.x1 - b.x0);
  });
  assert.ok(h, "a long, narrow hole");
  const tall = overheadView(holeBox(h), 52, 9 / 19.5, h.tee);
  const wide = overheadView(holeBox(h), 52, 16 / 9, h.tee);
  // Up the screen is along the hole's length on the phone...
  assert.ok(Math.abs(Math.sin(tall.yaw)) > 0.9);
  // ...and across it on a wide screen.
  assert.ok(Math.abs(Math.cos(wide.yaw)) > 0.9);
});
