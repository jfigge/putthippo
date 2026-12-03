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

// shares.test.js — a shared round's trip to the server and back.

import { test } from "node:test";
import assert from "node:assert/strict";
import { saveShare, readShare } from "../net/shares.js";
import { encodeRound } from "../share.js";

const base = "http://share.test";
const shots = [{ a: 1.5, p: 0.5, k: 10, x: 1.23, z: -4.56, f: "c" }];
const code = encodeRound({ day: 7, name: "Jason", holes: [{ shots }] });
const answer = (status, body) => async () => ({
  ok: status === 200,
  status,
  json: async () => body,
});
// A server that never answers, until it is given up on.
const silent = (_url, { signal }) =>
  new Promise((_, no) =>
    signal.addEventListener("abort", () => no(new Error("aborted"))),
  );

test("a round is left with the server, for an id", async () => {
  let sent;
  const fetch = async (url, opts) => {
    sent = [url, opts.method, JSON.parse(opts.body)];
    return { ok: true, status: 200, json: async () => ({ id: "k7m2x9qd" }) };
  };
  assert.equal(await saveShare(code, { fetch, base }), "k7m2x9qd");
  assert.deepEqual(sent, ["http://share.test/share", "POST", { c: code }]);
});

test("no id, and no throw, when it can't be left", async () => {
  const none = async (fetch, more) =>
    assert.equal(await saveShare(code, { fetch, base, ...more }), null);
  await none(answer(503, { error: "full" }));
  await none(answer(200, { id: "<script>" }));
  await none(async () => {
    throw new TypeError("offline");
  });
  await none(silent, { ms: 5 });
  await none(answer(200, { id: "k7m2x9qd" }), { base: null });
});

test("a round comes back, or is gone, or is worth another try", async () => {
  const read = (fetch, more) => readShare("k7m2x9qd", { fetch, base, ...more });
  const r = await read(answer(200, { c: code }));
  assert.equal(r.state, "ready");
  assert.equal(r.round.name, "Jason");
  assert.deepEqual(r.round.holes, [shots]);
  assert.equal((await read(answer(404))).state, "gone");
  assert.equal((await read(answer(200, { c: "junk" }))).state, "gone");
  assert.equal((await read(answer(500))).state, "error");
  assert.equal((await read(silent, { ms: 5 })).state, "error");
  assert.equal((await read(answer(404), { base: null })).state, "error");
});
