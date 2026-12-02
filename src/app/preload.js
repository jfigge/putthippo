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

// preload.js — the one bridge between the sandboxed game page and Electron.
//
// It tells the page it is running in the desktop shell (web/scripts/
// platform.js reads it), and carries the auto-updater (app/updater.js) both
// ways. New capabilities go here as narrow, named functions — never a raw
// ipcRenderer. A sandboxed preload may require only Electron's own modules.

"use strict";

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("putthippo", {
  platform: "electron",
  os: process.platform,
  arch: process.arch,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
  },
  // A Mac App Store build: the page leaves out what the store forbids or
  // does for it (the sponsor link, the update controls).
  store: process.mas === true,
  // web/scripts/updates.js is the one user. A callback through the bridge,
  // not a re-dispatched DOM event: the bridge copies the payload into the
  // page's world, which a CustomEvent's detail cannot be relied on to cross.
  // The menu's About Putt Hippo (web/scripts/about.js opens the card).
  onAbout: (fn) => {
    ipcRenderer.on("menu:about", () => fn());
  },
  updater: {
    check: (manual) => ipcRenderer.invoke("updater:check", manual === true),
    install: () => ipcRenderer.invoke("updater:install"),
    onEvent: (fn) => {
      ipcRenderer.on("updater", (_e, ev) => fn(ev));
    },
  },
});
