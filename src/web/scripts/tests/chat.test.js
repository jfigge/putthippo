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

// chat.test.js — quick chat says only what's on its list.

import { test } from "node:test";
import assert from "node:assert/strict";
import { QUICK_CHAT_MESSAGES, chatText } from "../chat.js";
import { QUICK_CHAT } from "../flags.js";

test("eight set messages, sent as their number", () => {
  assert.equal(QUICK_CHAT_MESSAGES.length, 8);
  assert.equal(chatText(0), "Nice shot!");
  assert.equal(chatText(7), "Good game");
  for (const bad of [-1, 8, 1.5, "0", null, undefined, "Nice shot!"])
    assert.equal(chatText(bad), null, String(bad));
});

test("quick chat is on unless the build turns it off", () => {
  assert.equal(QUICK_CHAT, true);
});
