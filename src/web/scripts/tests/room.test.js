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

// room.test.js — the client side of a room, against a fake socket.

import { test } from "node:test";
import assert from "node:assert/strict";
import { joinRoom } from "../net/room.js";

function fakeSocket() {
  const made = [];
  class WS {
    constructor(url) {
      this.url = url;
      this.readyState = 1;
      this.sent = [];
      made.push(this);
    }
    send(t) {
      this.sent.push(JSON.parse(t));
    }
    close() {
      this.onclose?.();
    }
    get(m) {
      this.onmessage({ data: JSON.stringify(m) });
    }
  }
  return { WS, made };
}

test("making a room, then friends arriving: the first in organises", () => {
  const { WS, made } = fakeSocket();
  const events = [];
  const c = joinRoom({ url: "wss://x", onEvent: (e) => events.push(e), WS });
  const ws = made[0];
  assert.equal(ws.url, "wss://x/host");
  ws.get({ t: "room", code: "KQZF", seat: 0, peers: [] });
  ws.get({ t: "peer", seat: 1 });
  ws.get({ t: "peer", seat: 2 });
  assert.ok(c.isOrganiser());
  ws.get({ t: "left", seat: 0 });
  assert.equal(c.organiser(), 1, "the next longest in takes over");
  assert.deepEqual(
    events.map((e) => e.type),
    ["room", "peer", "peer", "left"],
  );
});

test("joining: the server's arrival order decides, not the seat number", () => {
  const { WS, made } = fakeSocket();
  const c = joinRoom({ url: "wss://x", code: "KQZF", onEvent: () => {}, WS });
  assert.equal(made[0].url, "wss://x/join/KQZF");
  made[0].get({ t: "room", code: "KQZF", seat: 0, peers: [3, 1] });
  assert.equal(c.organiser(), 3);
  assert.ok(!c.isOrganiser());
});

test("game messages go in the relay's envelope, to everyone or to one", () => {
  const { WS, made } = fakeSocket();
  const got = [];
  const c = joinRoom({
    url: "wss://x",
    onEvent: (e) => e.type === "msg" && got.push(e),
    WS,
  });
  c.send({ k: "shot", h: 0 });
  c.send({ k: "hi" }, 2);
  assert.deepEqual(made[0].sent, [
    { t: "g", m: { k: "shot", h: 0 } },
    { t: "g", m: { k: "hi" }, to: [2] },
  ]);
  made[0].get({ t: "g", from: 2, m: { k: "rest" } });
  assert.deepEqual(got, [{ type: "msg", from: 2, m: { k: "rest" } }]);
});

test("a lost connection is reported; one we closed is not", () => {
  const { WS, made } = fakeSocket();
  const events = [];
  const a = joinRoom({
    url: "wss://x",
    onEvent: (e) => events.push(e.type),
    WS,
  });
  made[0].close();
  assert.deepEqual(events, ["closed"]);
  const b = joinRoom({
    url: "wss://x",
    onEvent: (e) => events.push(e.type),
    WS,
  });
  b.close();
  assert.deepEqual(events, ["closed"]);
  assert.ok(a && b);
});
