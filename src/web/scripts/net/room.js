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

// room.js — a seat in a room on the match server.
//
// Duel Hippo meshes its players over WebRTC because a dogfight sends forty
// updates a second. A round of mini golf sends a handful of messages a
// minute — a putt as it is struck, and where it stopped — so Putt Hippo
// sends everything through the room's relay (server/room.js, its `g`
// envelope) and needs no peer connections at all. Every machine rolls every
// ball, in lockstep, from each putt's angle, power and tick (lockstep.js).
//
// The organiser is whoever has been in the room longest, as in Duel Hippo:
// the server lists peers in arrival order. In a round the organiser is the
// authority: its clock is the room's, and where it says the balls stopped
// is where they are (lockstep.js).

// 3: the second generator (course.js GEN), whose balls fly and skim.
// 4: the third, with belts, pipes and the roller coaster.
// 5: the fourth, with the hippo, the loop and the banked corner.
export const PROTO = 5;

export function joinRoom({
  url,
  code = null,
  onEvent,
  WS = globalThis.WebSocket,
}) {
  const ws = new WS(
    code ? `${url}/join/${encodeURIComponent(code)}` : `${url}/host`,
  );
  const room = { code: null, seat: null, order: [], open: false };
  let closedByUs = false;

  ws.onmessage = (e) => {
    let m;
    try {
      m = JSON.parse(e.data);
    } catch {
      return;
    }
    if (m.t === "room") {
      room.code = m.code;
      room.seat = m.seat;
      room.order = [...m.peers, m.seat];
      room.open = true;
      onEvent({ type: "room", code: m.code, seat: m.seat, peers: m.peers });
    } else if (m.t === "peer") {
      if (!room.order.includes(m.seat)) room.order.push(m.seat);
      onEvent({ type: "peer", seat: m.seat });
    } else if (m.t === "left") {
      room.order = room.order.filter((s) => s !== m.seat);
      onEvent({ type: "left", seat: m.seat });
    } else if (m.t === "g") onEvent({ type: "msg", from: m.from, m: m.m });
    else if (m.t === "error") onEvent({ type: "error", text: m.text });
  };
  ws.onclose = () => {
    room.open = false;
    if (!closedByUs) onEvent({ type: "closed" });
  };
  ws.onerror = () => {
    if (!room.open && !closedByUs)
      onEvent({ type: "error", text: "Couldn't reach the server." });
  };

  return {
    room,
    // The organiser: the longest in the room.
    organiser: () => room.order[0],
    isOrganiser: () => room.order[0] === room.seat,
    send(m, to) {
      if (ws.readyState !== 1) return;
      ws.send(
        JSON.stringify({
          t: "g",
          m,
          ...(to !== undefined && { to: [].concat(to) }),
        }),
      );
    },
    close() {
      closedByUs = true;
      try {
        ws.close();
      } catch {
        // Already closed.
      }
    },
  };
}
