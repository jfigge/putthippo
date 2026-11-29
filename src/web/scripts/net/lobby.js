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

// lobby.js — the Multi-player screen: make or join a room, see who's in, and
// (the organiser) pick the course and start.
//
// Messages between players, inside the room's `g` envelope:
//
//   {k:"hi", v, name}                 who I am; sent on arrival and to each
//                                     newcomer
//   {k:"setup", course, holes}        the organiser's choice, as it changes
//   {k:"start", seed, day, holes}     the organiser starts a round
//   {k:"shot", h, a, p, t, x, z}      a putt struck on hole h at tick t from
//                                     (x, z) — game.js
//   {k:"rest", h, x, z, f, s, done}   where it stopped, strokes so far, and
//                                     whether the hole is finished — game.js
//
// A newer or older build (a different `v`) is told so and kept out of the
// round rather than let in to misbehave.

import { joinRoom, PROTO } from "./room.js";
import { serverUrl, serverHint } from "./config.js";
import { freshSeed } from "../rng.js";
import { PLAYER_COLORS } from "../constants.js";

export function makeLobby({
  doc,
  store,
  today,
  onStart,
  onGame,
  onLeft,
  onClosed,
}) {
  const $ = (id) => doc.getElementById(id);
  const screen = $("online");
  let conn = null;
  const players = new Map(); // seat → {name, v, color}
  const setup = { course: "daily", holes: 9 };
  let playing = false;

  const say = (text, bad = false) => {
    $("onMsg").textContent = text;
    $("onMsg").classList.toggle("bad", bad);
  };
  const show = (part) => {
    for (const id of ["onMenu", "onEnter", "onRoom"])
      $(id).classList.toggle("hidden", id !== part);
  };
  const myName = () => (store.s.name || "").trim() || "Putter";
  const colorOf = (seat) => PLAYER_COLORS[seat % PLAYER_COLORS.length];

  function open() {
    screen.classList.remove("hidden");
    $("onName").value = store.s.name || "";
    if (conn) {
      show("onRoom");
      render();
      return;
    }
    show("onMenu");
    $("onLink").textContent = "";
    say(
      serverUrl()
        ? ""
        : "This build has no match server, so multi-player is off.",
      !serverUrl(),
    );
    $("onHost").disabled = $("onJoin").disabled = !serverUrl();
  }

  function saveName() {
    store.s.name = $("onName").value.trim().slice(0, 12);
    store.save();
  }

  function connect(code) {
    saveName();
    say(code ? "Joining…" : "Making a room…");
    conn = joinRoom({ url: serverUrl(), code, onEvent });
  }

  function onEvent(e) {
    if (e.type === "room") {
      players.clear();
      players.set(e.seat, {
        name: myName(),
        v: PROTO,
        color: colorOf(e.seat),
        me: true,
      });
      show("onRoom");
      say("");
      $("onCodeShow").textContent = e.code;
      $("onLink").textContent = e.peers.length
        ? ""
        : "Give your friends this code.";
      conn.send({ k: "hi", v: PROTO, name: myName() });
      render();
    } else if (e.type === "peer") {
      conn.send({ k: "hi", v: PROTO, name: myName() }, e.seat);
      if (conn.isOrganiser()) conn.send({ k: "setup", ...setup }, e.seat);
    } else if (e.type === "left") {
      players.delete(e.seat);
      render();
      onLeft(e.seat);
    } else if (e.type === "msg") {
      const m = e.m || {};
      if (m.k === "hi") {
        players.set(e.from, {
          name: String(m.name || "Putter").slice(0, 12),
          v: m.v,
          color: colorOf(e.from),
        });
        if (m.v !== PROTO)
          say(
            "A player has a different version of Putt Hippo; they'll need to update.",
            true,
          );
        render();
      } else if (m.k === "setup" && e.from === conn.organiser()) {
        setup.course = m.course === "free" ? "free" : "daily";
        setup.holes = m.holes === 18 ? 18 : 9;
        render();
      } else if (m.k === "start" && e.from === conn.organiser()) {
        begin(m);
      } else onGame(e.from, m);
    } else if (e.type === "error") {
      say(e.text + serverHint(), true);
      drop();
      show(conn ? "onRoom" : "onMenu");
    } else if (e.type === "closed") {
      const was = playing;
      drop();
      onClosed(was);
      say("The connection to the room was lost.", true);
      show("onMenu");
    }
  }

  function render() {
    if (!conn) return;
    const boss = conn.isOrganiser();
    for (const b of $("onCourse").children)
      b.classList.toggle("on", b.dataset.course === setup.course);
    for (const b of $("onHoles").children) {
      b.classList.toggle(
        "on",
        Number(b.dataset.holes) ===
          (setup.course === "daily" ? 9 : setup.holes),
      );
      b.disabled = setup.course === "daily";
    }
    $("onCourse").classList.toggle("locked", !boss);
    $("onHoles").classList.toggle("locked", !boss || setup.course === "daily");
    const list = $("onPlayers");
    list.textContent = "";
    for (const seat of conn.room.order) {
      const p = players.get(seat);
      if (!p) continue;
      const li = doc.createElement("li");
      if (p.me) li.className = "mine";
      li.innerHTML = `<span class="rk"></span><span class="nm"><i></i></span><em></em><b></b>`;
      li.querySelector(".nm i").style.background =
        "#" + p.color.toString(16).padStart(6, "0");
      li.querySelector(".nm").append(p.name);
      li.querySelector("em").textContent =
        seat === conn.organiser() ? "organiser" : "";
      list.append(li);
    }
    const n = conn.room.order.length;
    $("onWho").textContent = boss
      ? n > 1
        ? `${n} players. Start when everyone's in.`
        : "Waiting for friends… or start alone."
      : `Waiting for ${players.get(conn.organiser())?.name || "the organiser"} to start.`;
    $("onStart").classList.toggle("hidden", !boss);
  }

  function pick(course, holes) {
    if (!conn?.isOrganiser()) return;
    if (course) setup.course = course;
    if (holes) setup.holes = holes;
    conn.send({ k: "setup", ...setup });
    render();
  }

  // The organiser starts a round, on Today's course or a new one.
  function start() {
    if (!conn?.isOrganiser()) return;
    const m =
      setup.course === "daily"
        ? { k: "start", day: today, seed: null, holes: 9 }
        : { k: "start", day: null, seed: freshSeed(), holes: setup.holes };
    conn.send(m);
    begin(m);
  }

  function begin(m) {
    playing = true;
    screen.classList.add("hidden");
    onStart({
      day: Number.isInteger(m.day) ? m.day : null,
      seed: Number.isInteger(m.seed) ? m.seed >>> 0 : null,
      holes: m.holes === 18 ? 18 : 9,
    });
  }

  function drop() {
    conn?.close();
    conn = null;
    playing = false;
    players.clear();
  }

  $("onHost").addEventListener("click", () => connect(null));
  $("onJoin").addEventListener("click", () => {
    saveName();
    show("onEnter");
    say("");
    $("onCode").value = "";
    $("onCode").focus();
  });
  const go = () => {
    const code = $("onCode").value.trim().toUpperCase();
    if (code.length !== 4) return say("A room code is four letters.", true);
    connect(code);
  };
  $("onGo").addEventListener("click", go);
  $("onCode").addEventListener("keydown", (e) => e.key === "Enter" && go());
  $("onName").addEventListener("change", saveName);
  $("onStart").addEventListener("click", start);
  for (const b of $("onCourse").children)
    b.addEventListener("click", () => pick(b.dataset.course));
  for (const b of $("onHoles").children)
    b.addEventListener("click", () => pick(null, Number(b.dataset.holes)));

  return {
    open,
    start,
    leave: () => drop(),
    close: () => screen.classList.add("hidden"),
    send: (m) => conn?.send(m),
    get on() {
      return !!conn && playing;
    },
    get conn() {
      return conn;
    },
    players,
    seat: () => conn?.room.seat,
    order: () => conn?.room.order || [],
    isOrganiser: () => !!conn?.isOrganiser(),
    organiserName: () =>
      players.get(conn?.organiser())?.name || "the organiser",
    backToRoom() {
      playing = false;
      open();
    },
  };
}
