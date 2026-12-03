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

// shares.test.mjs — shared rounds' rules, on node:sqlite in place of the
// Durable Object's database (the same SQLite dialect).

import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import {
  makeShares,
  makeShareId,
  parseShare,
  KEEP_MS,
  MAX_CODE,
} from "../shares.js";
import { encodeRound, isShareId } from "../../web/scripts/share.js";

const fresh = (opts) => {
  const db = new DatabaseSync(":memory:");
  return makeShares((sql, ...binds) => db.prepare(sql).all(...binds), opts);
};
const NOW = Date.UTC(2026, 11, 3, 12);
const tour = (holes, putts, k = 43200) =>
  encodeRound({
    week: 1,
    name: "🦛🦛🦛🦛🦛🦛",
    holes: Array.from({ length: holes }, () => ({
      shots: Array.from({ length: putts }, () => ({
        a: -3.141,
        p: 0.999,
        k,
        x: -12.34,
        z: -32.34,
        f: "r",
      })),
    })),
  });

test("three days", () => assert.equal(KEEP_MS, 259200000));

test("ids are the kind a link carries", () => {
  const ids = new Set(Array.from({ length: 200 }, () => makeShareId()));
  assert.equal(ids.size, 200);
  for (const id of ids) assert.ok(isShareId(id), id);
  assert.equal(makeShareId([0, 31, 32, 63, 255, 1, 2, 3]), "0z0zz123");
});

test("a round is kept as the game sent it, the longest included", () => {
  for (const code of [tour(9, 3), tour(18, 8), tour(18, 8, 99999999)]) {
    const r = parseShare({ c: code });
    assert.equal(r.code, code);
    const s = fresh();
    assert.equal(s.read(s.save(r.code, NOW), NOW), code);
  }
});

test("anything but a round is refused", () => {
  for (const body of [null, 7, "x", {}, { c: 7 }, { c: "" }, { c: "aGVsbG8" }])
    assert.equal(parseShare(body).status, 400);
  assert.equal(parseShare({ c: "A".repeat(MAX_CODE + 1) }).status, 413);
});

test("what rides along with a round is not kept", () => {
  const text = "1|d7|" + "n".repeat(500) + "|1|1,2,3,4,5,c,extra words";
  const { code } = parseShare({ c: btoa(text).replace(/=+$/, "") });
  assert.equal(atob(code), "1|d7|nnnnnnnnnnnn|1|1,2,3,4,5,c");
});

test("gone at three days, swept or not", () => {
  const s = fresh();
  const id = s.save("one", NOW);
  assert.equal(s.read(id, NOW + KEEP_MS - 1), "one");
  assert.equal(s.read(id, NOW + KEEP_MS), null);
  assert.equal(s.read("00000000", NOW), null);
});

test("the sweep deletes what is over and says when to come back", () => {
  const s = fresh();
  const a = s.save("one", NOW),
    b = s.save("two", NOW + 1000);
  assert.equal(s.sweep(NOW + KEEP_MS), NOW + 1000 + KEEP_MS);
  // Read as of the start, so only the sweep can have taken it.
  assert.equal(s.read(a, NOW), null);
  assert.equal(s.read(b, NOW), "two");
  assert.equal(s.sweep(NOW + 1000 + KEEP_MS), null);
});

test("full is full, until the oldest expire", () => {
  const s = fresh({ max: 2 });
  assert.ok(s.save("one", NOW));
  assert.ok(s.save("two", NOW));
  assert.equal(s.save("three", NOW), null);
  assert.ok(s.save("four", NOW + KEEP_MS));
});

test("an id in use is never given to another round", () => {
  const ids = ["aaaaaaaa", "aaaaaaaa", "bbbbbbbb"];
  const s = fresh({ makeId: () => ids.shift() });
  assert.equal(s.save("one", NOW), "aaaaaaaa");
  assert.equal(s.save("two", NOW), "bbbbbbbb");
  assert.equal(s.read("aaaaaaaa", NOW), "one");
});
