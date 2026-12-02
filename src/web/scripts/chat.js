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

// chat.js — quick chat: a room's players can say one of a few set things,
// and nothing else. No typed text means nothing to moderate. A message
// travels as its number in this list, never as text, so the list can be
// changed freely: keep it to eight, and add at the end rather than
// reordering, so players on two builds still read each other right.

export const QUICK_CHAT_MESSAGES = [
  "Nice shot!",
  "Oops!",
  "So close!",
  "Lucky!",
  "Watch this",
  "Get out of my way!",
  "Well played",
  "Good game",
];

// The text of message i, or null for anything that isn't one.
export const chatText = (i) =>
  Number.isInteger(i) && i >= 0 && i < QUICK_CHAT_MESSAGES.length
    ? QUICK_CHAT_MESSAGES[i]
    : null;

// How long a message shows, and the least time between two from one player.
export const CHAT_SHOW_MS = 2600;
export const CHAT_GAP_MS = 1500;
