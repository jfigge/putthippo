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

// share.test.js — the card, and the challenge link that rebuilds a round.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  card,
  square,
  toPar,
  holeStrokes,
  encodeRound,
  decodeRound,
  challengeFrom,
  shareLink,
  shareIdFrom,
  seedCode,
  parseSeedCode,
  findSeedCode,
  inviteLink,
  inviteText,
  roomFromQuery,
} from "../share.js";
import { EMOJI, MAX_STROKES } from "../constants.js";

const shot = (f = "r", k = 10) => ({
  a: -1.571,
  p: 0.5,
  k,
  x: 1.23,
  z: -4.56,
  f,
});
const round = {
  day: 7,
  seed: null,
  name: "Jason",
  holes: [
    { par: 3, strokes: 1, shots: [shot("c")] },
    { par: 3, strokes: 2, shots: [shot(), shot("c", 400)] },
    { par: 3, strokes: 3, shots: [shot(), shot(), shot("c")] },
    { par: 2, strokes: 4, shots: [shot("w"), shot(), shot("c")] },
  ],
};

test("one square a hole, against par", () => {
  assert.equal(square(1, 3), EMOJI.ace);
  assert.equal(square(2, 3), EMOJI.under);
  assert.equal(square(3, 3), EMOJI.par);
  assert.equal(square(4, 3), EMOJI.bogey);
  assert.equal(square(6, 3), EMOJI.worse);
  assert.equal(toPar(30, 33), "−3");
  assert.equal(toPar(33, 33), "E");
  assert.equal(toPar(35, 33), "+2");
});

test("the card: title and total, squares, then the link", () => {
  const text = card(round, "https://example.test/putthippo/?s=k7m2x9qd");
  const lines = text.split("\n");
  assert.equal(lines[0], "⛳ Putt Hippo #7 — 10 (−1)");
  assert.equal(
    lines[1],
    [EMOJI.ace, EMOJI.under, EMOJI.par, EMOJI.worse].join(""),
  );
  assert.equal(lines[2], "https://example.test/putthippo/?s=k7m2x9qd");
  assert.equal(
    card(round).split("\n")[2],
    "https://hippoherd.com/putthippo/",
    "no challenge to give: the game's own address",
  );
});

test("a link is the page's address and an id, and reads back", () => {
  const link = shareLink("k7m2x9qd", "https://example.test/p/?debug#x");
  assert.equal(link, "https://example.test/p/?s=k7m2x9qd");
  assert.equal(shareIdFrom(new URL(link)), "k7m2x9qd");
  assert.equal(shareIdFrom({ search: "?day=3&s=k7m2x9qd" }), "k7m2x9qd");
  for (const search of ["", "?s=", "?s=short", "?s=K7M2X9QD", "?s=k7m2x9qdd"])
    assert.equal(shareIdFrom({ search }), null, search);
  assert.equal(shareIdFrom(undefined), null);
});

test("the text carries the round back exactly", () => {
  const back = decodeRound(encodeRound(round));
  assert.equal(back.day, 7);
  assert.equal(back.name, "Jason");
  assert.equal(back.holes.length, 4);
  assert.deepEqual(back.holes[1][1], shot("c", 400));
  assert.deepEqual(back.holes.map(holeStrokes), [1, 2, 3, 4]);
});

test("a Free play course travels as its seed", () => {
  const free = { ...round, day: null, seed: 0xf00dcafe, name: "Zoë 🦛" };
  const back = decodeRound(encodeRound(free));
  assert.equal(back.seed, 0xf00dcafe);
  assert.equal(back.name, "Zoë 🦛");
  assert.equal(seedCode(0xf00dcafe), "F00DCAFE");
  assert.equal(parseSeedCode(" f00dcafe "), 0xf00dcafe);
  assert.equal(parseSeedCode("not hex"), null);
});

test("a Free play round says which generator laid its course out", () => {
  const free = { ...round, day: null, seed: 0xf00dcafe };
  // Rounds shared before the second generator carry none: the first.
  assert.equal(decodeRound(encodeRound(free)).gen, 1);
  assert.equal(decodeRound(encodeRound({ ...free, gen: 1 })).gen, 1);
  assert.equal(decodeRound(encodeRound({ ...free, gen: 2 })).gen, 2);
  assert.equal(decodeRound(encodeRound({ ...free, gen: 3 })).gen, 3);
  // A day's or a week's is the day's or the week's own (daily.js).
  assert.equal(decodeRound(encodeRound({ ...round, gen: 2 })).gen, undefined);
});

test("a picked-up hole counts the most a hole can", () => {
  assert.equal(holeStrokes([shot(), shot(), shot()]), MAX_STROKES);
  assert.equal(holeStrokes([]), MAX_STROKES);
});

test("a mangled link is no challenge, not a crash", () => {
  for (const bad of [
    "",
    "!!!",
    "MXx",
    encodeRound(round).slice(0, 20),
    btoa("2|d1|x|1|"),
  ])
    assert.equal(decodeRound(bad), null);
  assert.equal(challengeFrom({ hash: "" }), null);
  assert.equal(challengeFrom({ hash: "#c" }), null, "cut short by Messages");
});

test("an older link, the whole round in its fragment, still opens", () => {
  // As 1.0.1 made it: 1|d7|Jason|1|-1571,500,10,123,-456,c
  const hash = "#c=MXxkN3xKYXNvbnwxfC0xNTcxLDUwMCwxMCwxMjMsLTQ1Nixj";
  const back = challengeFrom({ hash });
  assert.equal(back.day, 7);
  assert.equal(back.name, "Jason");
  assert.deepEqual(back.holes, [[shot("c")]]);
});

test("a weekly tour travels as its week", () => {
  const tour = { ...round, day: null, week: 3 };
  const back = decodeRound(encodeRound(tour));
  assert.equal(back.week, 3);
  assert.equal(back.day, null);
  assert.equal(back.seed, null);
  assert.match(card(tour), /^⛳ Putt Hippo · weekly tour #3 — /);
});

test("a course code pasted in is found in whatever came with it", () => {
  for (const text of [
    "983A70F0",
    " 983a70f0 \n",
    "`983A70F0`",
    "| Rollers | `983A70F0` | 1 |",
    "on course 983A70F0, against their ball.",
    "0x983A70F0",
  ])
    assert.equal(findSeedCode(text), 0x983a70f0, text);
  assert.equal(findSeedCode("F00D"), 0xf00d);
  for (const text of ["", "hello", "1234567890", "course 12345"])
    assert.equal(findSeedCode(text), null, text);
});

test("an invitation to a room: its code and a link that opens on it", () => {
  assert.equal(
    inviteLink("KQXM"),
    "https://hippoherd.com/putthippo/?room=KQXM",
  );
  assert.match(inviteText("KQXM"), /KQXM\n/);
  assert.ok(inviteText("KQXM").endsWith(inviteLink("KQXM")));
  assert.equal(roomFromQuery({ search: "?room=KQXM" }), "KQXM");
  assert.equal(roomFromQuery({ search: "?debug&room=kqxm" }), "KQXM");
  for (const search of ["", "?room=", "?room=KQX", "?room=KQXMZ", "?room=K1XM"])
    assert.equal(roomFromQuery({ search }), null, search);
});
