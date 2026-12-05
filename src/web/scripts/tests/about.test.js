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

// about.test.js — the About card in each shell: what the (i) shows, that the
// desktop menu opens it, and where the sponsor and privacy links are offered.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { bindAbout } from "../about.js";

// The card alone, in a page made to look like a shell.
const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
function shellPage(platform, bridge) {
  const pw = new JSDOM(html, { url: "http://localhost/" }).window;
  pw.document.documentElement.dataset.platform = platform;
  if (bridge) pw.putthippo = bridge;
  return { pw, about: bindAbout({ w: pw }) };
}

test("the desktop app names its runtime, and its menu opens the card", () => {
  let menu = null;
  const { pw } = shellPage("electron", {
    platform: "electron",
    os: "darwin",
    arch: "arm64",
    versions: { electron: "45.5.0", chrome: "142.0" },
    onAbout: (fn) => (menu = fn),
  });
  const text = pw.document.getElementById("aboutBuild").textContent;
  assert.match(text, /Electron\s*45\.5\.0/);
  assert.match(text, /Chromium\s*142\.0/);
  assert.match(text, /Platform\s*darwin arm64/);
  menu();
  assert.ok(!pw.document.getElementById("about").classList.contains("hidden"));
});

test("the sponsor link is offered everywhere but iOS and the Mac App Store", () => {
  const donate = (pw) =>
    !pw.document.getElementById("aboutDonate").classList.contains("hidden");
  assert.ok(donate(shellPage("web").pw));
  assert.ok(donate(shellPage("electron", { versions: {} }).pw));
  assert.ok(
    donate(shellPage("electron", { versions: {}, store: false }).pw),
    "the DMG",
  );
  assert.ok(
    !donate(shellPage("electron", { versions: {}, store: true }).pw),
    "the store build",
  );
  const ios = shellPage("ios").pw;
  assert.ok(!donate(ios));
  assert.match(
    ios.document.getElementById("aboutBuild").textContent,
    /iPhone app/,
  );
  assert.match(
    ios.document.querySelector(".aboutSupport a").getAttribute("href"),
    /^mailto:hippoherd@gmail\.com$/,
    "the support address stays",
  );
});

test("the privacy link is offered everywhere, iOS included", () => {
  for (const [shell, bridge] of [
    ["web"],
    ["electron", { versions: {} }],
    ["ios"],
  ]) {
    const a = shellPage(shell, bridge).pw.document.getElementById(
      "aboutPrivacy",
    );
    assert.ok(!a.classList.contains("hidden"), shell);
    // Absolute, so every shell hands it to the system browser (Electron's
    // window-open handler, Capacitor's external navigation) rather than
    // leaving the game for it.
    assert.equal(
      a.getAttribute("href"),
      "https://hippoherd.com/putthippo/privacy.html",
    );
    assert.equal(a.getAttribute("target"), "_blank");
  }
});

test("the page it names ships in the build, under that name", () => {
  const page = readFileSync(
    new URL("../../public/privacy.html", import.meta.url),
    "utf8",
  );
  assert.match(page, /<h1>Privacy<\/h1>/);
  assert.match(page, /hippoherd@gmail\.com/);
});

test("the game hears the card close, however it was closed", () => {
  const pw = new JSDOM(html, { url: "http://localhost/" }).window;
  let opened = 0,
    closed = 0;
  const about = bindAbout({
    w: pw,
    beforeOpen: () => opened++,
    afterClose: () => closed++,
  });
  const card = pw.document.getElementById("about");
  const key = () =>
    pw.dispatchEvent(new pw.KeyboardEvent("keydown", { key: "Escape" }));
  about.open();
  pw.document.getElementById("aboutClose").click();
  about.open();
  key();
  about.open();
  card.click(); // the backdrop
  assert.deepEqual([opened, closed], [3, 3]);
  assert.ok(card.classList.contains("hidden"));
  key(); // not open: nothing to hear
  assert.equal(closed, 3);
});
