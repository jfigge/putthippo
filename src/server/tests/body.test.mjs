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

// body.test.mjs — a POST's text, and where reading it stops.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readBody } from "../body.js";

const post = (body, headers = {}) =>
  new Request("http://server.test/share", { method: "POST", body, headers });

test("a body that fits is read whole", async () => {
  assert.equal(await readBody(post('{"st":31}'), 1024), '{"st":31}');
  assert.equal(await readBody(post("é".repeat(10)), 10), "é".repeat(10));
  assert.equal(await readBody(post(null), 10), "");
});

test("one too long is turned away", async () => {
  assert.equal(await readBody(post("x".repeat(11)), 10), null);
});

test("one that says it is too long is never read", async () => {
  let read = 0;
  const request = {
    headers: new Headers({ "content-length": "100000000" }),
    get body() {
      read++;
      return null;
    },
  };
  assert.equal(await readBody(request, 1024), null);
  assert.equal(read, 0);
});

test("one that lies about its length is dropped part way", async () => {
  let pulled = 0;
  const body = new ReadableStream({
    pull(c) {
      pulled++;
      c.enqueue(new Uint8Array(1024));
    },
  });
  const request = { headers: new Headers(), body };
  assert.equal(await readBody(request, 1024), null);
  assert.ok(pulled < 10, `${pulled} chunks read`);
});
