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

// audio.js — every sound, made live by Web Audio: no audio files, as in the
// rest of the herd's games. The context starts on the first tap or key,
// which is when browsers allow it.

let ctx = null,
  master = null,
  muted = false;

export function initAudio() {
  if (ctx) return;
  const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.6;
  master.connect(ctx.destination);
}

export function setMuted(m) {
  muted = m;
  if (master) master.gain.value = m ? 0 : 0.6;
}
export const isMuted = () => muted;

function tone(
  freq,
  dur,
  { type = "sine", vol = 0.4, slide = 0, delay = 0 } = {},
) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator(),
    g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide)
    o.frequency.exponentialRampToValueAtTime(
      Math.max(30, freq * slide),
      t + dur,
    );
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function noise(
  dur,
  { vol = 0.3, freq = 1200, q = 1, sweep = 1, delay = 0 } = {},
) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
  const len = Math.ceil(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const f = ctx.createBiquadFilter();
  f.type = "bandpass";
  f.Q.value = q;
  f.frequency.setValueAtTime(freq, t);
  if (sweep !== 1)
    f.frequency.exponentialRampToValueAtTime(freq * sweep, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(f).connect(g).connect(master);
  src.start(t);
}

export const sfx = {
  putt: (power) => {
    tone(1100, 0.06, { type: "triangle", vol: 0.25 + power * 0.25 });
    noise(0.05, { vol: 0.2 + power * 0.2, freq: 2600, q: 2 });
  },
  wall: () => tone(220, 0.08, { type: "square", vol: 0.12, slide: 0.7 }),
  bumper: () => tone(520, 0.22, { type: "sine", vol: 0.3, slide: 1.9 }),
  spinner: () => noise(0.09, { vol: 0.25, freq: 700, q: 3 }),
  cup: () => {
    tone(330, 0.07, { type: "triangle", vol: 0.35 });
    tone(250, 0.08, { type: "triangle", vol: 0.3, delay: 0.08 });
    tone(190, 0.12, { type: "triangle", vol: 0.25, delay: 0.17 });
  },
  water: () => noise(0.5, { vol: 0.35, freq: 1800, q: 0.7, sweep: 0.25 }),
  cheer: (notes = [523, 659, 784, 1047]) =>
    notes.forEach((f, i) =>
      tone(f, 0.18, { type: "square", vol: 0.1, delay: 0.3 + i * 0.1 }),
    ),
  tick: () => tone(1500, 0.03, { type: "square", vol: 0.06 }),
};
