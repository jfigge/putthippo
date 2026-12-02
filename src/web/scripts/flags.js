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

// flags.js — features chosen when the game is built, not settings a player
// changes. vite.config.mjs defines each from the environment (in CI, the
// repository's Actions variables); under Node, where nothing defines them,
// each is at its default.

// Quick chat in rooms: on unless the build had QUICK_CHAT=off.
export const QUICK_CHAT =
  typeof __QUICK_CHAT__ === "undefined" ? true : !!__QUICK_CHAT__;
