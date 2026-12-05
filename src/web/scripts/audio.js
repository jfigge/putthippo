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
// which is when browsers allow it; and every tap or key after asks it to
// run again, since it can stop: one made outside a tap (a room guest's, as
// the round starts on the organiser's word) starts suspended, and iOS
// interrupts one for a call or while the app is in the background.

let ctx = null,
  master = null,
  muted = false;

export function initAudio() {
  if (!ctx) {
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.6;
    master.connect(ctx.destination);
  }
  if (ctx.state !== "running") ctx.resume?.()?.catch?.(() => {});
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
  // One ball off another: a hard little click.
  ball: () => {
    tone(1800, 0.03, { type: "triangle", vol: 0.3 });
    noise(0.03, { vol: 0.18, freq: 3200, q: 3 });
  },
  bumper: () => tone(520, 0.22, { type: "sine", vol: 0.3, slide: 1.9 }),
  // Off the flagstick: a thin metal ting.
  pin: () => {
    tone(1850, 0.18, { type: "sine", vol: 0.14, slide: 0.98 });
    tone(2770, 0.1, { type: "sine", vol: 0.06, slide: 0.98 });
  },
  spinner: () => noise(0.09, { vol: 0.25, freq: 700, q: 3 }),
  cup: () => {
    tone(330, 0.07, { type: "triangle", vol: 0.35 });
    tone(250, 0.08, { type: "triangle", vol: 0.3, delay: 0.08 });
    tone(190, 0.12, { type: "triangle", vol: 0.25, delay: 0.17 });
  },
  // Into the water: a plop, not a splash. A drop's bubble rings up in pitch
  // as it closes, so a sine swept quickly upward, a smaller bubble after it,
  // and only a breath of noise for the water.
  water: () => {
    tone(240, 0.13, { type: "sine", vol: 0.5, slide: 3.4 });
    tone(520, 0.08, { type: "sine", vol: 0.16, slide: 2.4, delay: 0.12 });
    noise(0.07, { vol: 0.05, freq: 700, q: 1.2, sweep: 0.6 });
  },
  cheer: (notes = [523, 659, 784, 1047]) =>
    notes.forEach((f, i) =>
      tone(f, 0.18, { type: "square", vol: 0.1, delay: 0.3 + i * 0.1 }),
    ),
  tick: () => tone(1500, 0.03, { type: "square", vol: 0.06 }),
  // Into a doorway: a hollow thunk, then a rumble down the chute.
  in: () => {
    tone(180, 0.12, { type: "triangle", vol: 0.3, slide: 0.6 });
    noise(0.45, { vol: 0.12, freq: 300, q: 1.5, sweep: 0.6, delay: 0.05 });
  },
  out: () => tone(420, 0.1, { type: "triangle", vol: 0.25, slide: 1.4 }),
  pipe: () => {
    noise(0.25, { vol: 0.2, freq: 900, q: 2, sweep: 1.8 });
    tone(300, 0.25, { type: "square", vol: 0.08, slide: 0.5, delay: 0.05 });
  },
  cannon: () => {
    noise(0.6, { vol: 0.5, freq: 160, q: 0.8, sweep: 0.5 });
    tone(90, 0.4, { type: "sine", vol: 0.45, slide: 0.5 });
  },
  aboard: () => {
    tone(880, 0.25, { type: "sine", vol: 0.25 });
    tone(1175, 0.35, { type: "sine", vol: 0.2, delay: 0.12 });
  },
  drop: () => tone(520, 0.18, { type: "triangle", vol: 0.25, slide: 0.6 }),
  flap: () => tone(240, 0.08, { type: "square", vol: 0.1 }),
  sail: () => tone(260, 0.06, { type: "square", vol: 0.1 }),
  // Off a jump's lip: a rising whoosh.
  jump: () => noise(0.3, { vol: 0.16, freq: 600, q: 1.2, sweep: 2.2 }),
  // Coming down on the felt: a soft thud.
  land: () => tone(150, 0.09, { type: "triangle", vol: 0.28, slide: 0.6 }),
  // Off a roller's crest: barely a breath, as it may happen at every one.
  hop: () => noise(0.1, { vol: 0.05, freq: 900, q: 1, sweep: 1.6 }),
  // Skimming onto water: a quick, bright splash.
  skim: () => noise(0.16, { vol: 0.22, freq: 2600, q: 1.2, sweep: 0.5 }),
  // Out of the lighthouse's lamp: a bell and a whoosh.
  lamp: () => {
    tone(988, 0.4, { type: "sine", vol: 0.2 });
    noise(0.4, { vol: 0.12, freq: 900, q: 1, sweep: 1.8, delay: 0.05 });
  },
  // Onto a conveyor belt: a low mechanical whirr.
  belt: () => {
    tone(110, 0.22, { type: "sawtooth", vol: 0.06, slide: 1.2 });
    noise(0.2, { vol: 0.05, freq: 400, q: 2 });
  },
  // A volcano erupting: a deep rumble and a burst.
  erupt: () => {
    noise(0.7, { vol: 0.45, freq: 140, q: 0.7, sweep: 0.6 });
    tone(70, 0.5, { type: "sine", vol: 0.4, slide: 0.6 });
    noise(0.3, { vol: 0.2, freq: 1200, q: 1, sweep: 1.5, delay: 0.05 });
  },
  // Off a hippo's shut muzzle: a soft, low bonk.
  hippo: () => tone(140, 0.16, { type: "sine", vol: 0.4, slide: 0.7 }),
  // Down a hippo's throat: a gulp, falling then rising.
  gulp: () => {
    tone(260, 0.1, { type: "sine", vol: 0.35, slide: 0.5 });
    tone(150, 0.14, { type: "sine", vol: 0.35, slide: 2.4, delay: 0.1 });
  },
  // Into a loop-the-loop: a rising whirr round the track; out of it, a
  // bright ting; back out of the mouth it went in by, a falling one.
  loop: () => noise(0.5, { vol: 0.14, freq: 500, q: 2, sweep: 3 }),
  looped: () => tone(880, 0.14, { type: "triangle", vol: 0.22, slide: 1.3 }),
  rollback: () => tone(330, 0.2, { type: "triangle", vol: 0.2, slide: 0.6 }),
  // Out of a tunnel pipe: a hollow gulp, rising.
  spout: () => {
    tone(200, 0.16, { type: "sine", vol: 0.3, slide: 2.2 });
    noise(0.18, { vol: 0.1, freq: 700, q: 1.5, sweep: 1.6 });
  },
  fell: () => {
    tone(700, 0.35, { type: "sine", vol: 0.25, slide: 0.3 });
    noise(0.12, { vol: 0.2, freq: 500, q: 1, delay: 0.35 });
  },
};
