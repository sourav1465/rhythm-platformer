#!/usr/bin/env node
/**
 * Generates the bundled demo track.
 *
 * The game needs something playable before a player has uploaded a file, and
 * synthesising it in the browser with an OfflineAudioContext turned out to cost
 * tens of seconds on weak hardware. Rendering it once, here, keeps the first
 * load instant — and the source stays in the repository, so the track is
 * reproducible and carries no third-party licence.
 *
 * Usage:
 *   node tools/generate-demo-track.mjs [--out public/demo-track.wav] [--mp3]
 *
 * `--mp3` also shells out to ffmpeg when it is installed and writes
 * `public/demo-track.mp3` next to the WAV; the game loads the MP3.
 */

import { writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const SR = 44100;
const BPM = 124;
const DURATION = 96;
const PEAK = 0.82;

const NB = {
  A1: 55.0,
  F2: 87.31,
  G2: 98.0,
  A2: 110.0,
  C3: 130.81,
  D3: 146.83,
  E3: 164.81,
  F3: 174.61,
  G3: 196.0,
  A3: 220.0,
  C4: 261.63,
  D4: 293.66,
  E4: 329.63,
  F4: 349.23,
  G4: 392.0,
  A4: 440.0,
  C5: 523.25,
  D5: 587.33,
  E5: 659.25,
  G5: 783.99,
};

/** Four bars, Am – F – C – G. */
const PROGRESSION = [
  { root: NB.A2, pad: [NB.A3, NB.C4, NB.E4], arp: [NB.A4, NB.C5, NB.E5] },
  { root: NB.F2, pad: [NB.F3, NB.A3, NB.C4], arp: [NB.F4, NB.A4, NB.C5] },
  { root: NB.C3, pad: [NB.C4, NB.E4, NB.G4], arp: [NB.C5, NB.E5, NB.G5] },
  { root: NB.G2, pad: [NB.G3, NB.G4, NB.D5], arp: [NB.G4, NB.C5, NB.D5] },
];

const TOTAL = Math.floor(SR * DURATION);
const left = new Float32Array(TOTAL);
const right = new Float32Array(TOTAL);
/** Arpeggio gets its own bus so it can be delayed without smearing the kick. */
const arpL = new Float32Array(TOTAL);
const arpR = new Float32Array(TOTAL);

const panGains = (pan) => [
  Math.cos((pan + 1) * Math.PI * 0.25),
  Math.sin((pan + 1) * Math.PI * 0.25),
];

/** Naive band-limited-ish saw using the first `harmonics` partials. */
function sawAt(phase, harmonics) {
  let value = 0;
  for (let h = 1; h <= harmonics; h += 1) {
    value += Math.sin(2 * Math.PI * phase * h) / h;
  }
  return value * 0.55;
}

function triangleAt(phase) {
  return 2 * Math.abs(2 * (phase - Math.floor(phase)) - 1) - 1;
}

/**
 * Add one synthesised note.
 * `wave` is 'saw' (partials), 'tri' (soft) or 'sine'.
 */
function addNote({
  at,
  duration,
  frequency,
  gain,
  wave = 'saw',
  attack = 0.005,
  release = 0.08,
  cutoff = 900,
  pan = 0,
  busL = left,
  busR = right,
  harmonics = 5,
}) {
  const start = Math.floor(at * SR);
  const length = Math.floor((duration + release) * SR);
  const [gl, gr] = panGains(pan);
  let phase = 0;
  let lpL = 0;
  let lpR = 0;
  const coefficient = 1 - Math.exp((-2 * Math.PI * cutoff) / SR);

  for (let i = 0; i < length; i += 1) {
    const index = start + i;
    if (index >= TOTAL) break;
    const t = i / SR;
    const attackEnv = attack > 0 ? Math.min(1, t / attack) : 1;
    const releaseEnv = t < duration ? 1 : Math.max(0, 1 - (t - duration) / release);
    const env = attackEnv * releaseEnv;
    if (env <= 0) continue;

    phase += frequency / SR;
    if (phase >= 1) phase -= 1;

    const raw =
      wave === 'tri'
        ? triangleAt(phase)
        : wave === 'sine'
          ? Math.sin(2 * Math.PI * phase)
          : sawAt(phase, harmonics);
    const amp = raw * env * gain;

    lpL += (amp - lpL) * coefficient;
    lpR += (amp - lpR) * coefficient;
    busL[index] += lpL * gl;
    busR[index] += lpR * gr;
  }
}

function addKick(at, gain = 1) {
  const start = Math.floor(at * SR);
  const length = Math.floor(0.3 * SR);
  let phase = 0;
  for (let i = 0; i < length; i += 1) {
    const index = start + i;
    if (index >= TOTAL) break;
    const t = i / SR;
    const frequency = 46 + 120 * Math.exp(-t * 32);
    phase += frequency / SR;
    const env = Math.exp(-t * 17);
    const click = Math.exp(-t * 320) * 0.5;
    const value =
      (Math.sin(2 * Math.PI * phase) * env + click * (Math.random() * 2 - 1)) * gain * 0.85;
    left[index] += value;
    right[index] += value;
  }
}

function addSnare(at, gain = 1) {
  const start = Math.floor(at * SR);
  const length = Math.floor(0.22 * SR);
  let previous = 0;
  let hp = 0;
  for (let i = 0; i < length; i += 1) {
    const index = start + i;
    if (index >= TOTAL) break;
    const t = i / SR;
    const noise = Math.random() * 2 - 1;
    const filtered = 0.82 * (hp + noise - previous);
    hp = filtered;
    previous = noise;
    const body = Math.sin(2 * Math.PI * 186 * t) * Math.exp(-t * 30) * 0.5;
    const value = (filtered * Math.exp(-t * 26) * 0.45 + body * 0.4) * gain * 0.7;
    left[index] += value * 0.96;
    right[index] += value;
  }
}

function addHat(at, gain = 1, open = false) {
  const start = Math.floor(at * SR);
  const decay = open ? 0.16 : 0.045;
  const length = Math.floor((decay + 0.01) * SR);
  let previous = 0;
  for (let i = 0; i < length; i += 1) {
    const index = start + i;
    if (index >= TOTAL) break;
    const t = i / SR;
    const noise = Math.random() * 2 - 1;
    const filtered = noise - previous;
    previous = noise;
    const value = filtered * Math.exp(-t / decay) * 0.09 * gain;
    left[index] += value * 0.9;
    right[index] += value;
  }
}

function addPad(at, duration, frequencies, gain) {
  for (const [index, frequency] of frequencies.entries()) {
    addNote({
      at,
      duration,
      frequency,
      gain,
      wave: 'saw',
      attack: 0.55,
      release: 0.7,
      cutoff: 900 + index * 120,
      pan: index === 1 ? 0.25 : -0.25,
      harmonics: 6,
    });
  }
}

function addArp(at, frequency, gain, pan) {
  addNote({
    at,
    duration: 0.12,
    frequency,
    gain,
    wave: 'tri',
    attack: 0.003,
    release: 0.18,
    cutoff: 4200,
    pan,
    busL: arpL,
    busR: arpR,
  });
}

const beat = 60 / BPM;
const bar = beat * 4;
const bars = Math.floor(DURATION / bar);

for (let index = 0; index < bars; index += 1) {
  const at = index * bar;
  const chord = PROGRESSION[index % PROGRESSION.length];
  const isIntro = index < 2;
  const isChorus = index >= 14 && index < 30;
  const isDrop = index >= 30 && index < 38;
  const isOutro = index >= 38;

  if (!isDrop)
    addPad(at, bar * 0.95, chord.pad, isIntro ? 0.11 : isOutro ? 0.09 : isChorus ? 0.18 : 0.15);

  if (isIntro) {
    if (index >= 1) {
      for (let step = 0; step < 8; step += 1) {
        addArp(
          at + step * (beat / 2),
          chord.arp[step % chord.arp.length] * 2,
          0.05,
          step % 2 ? 0.35 : -0.35,
        );
      }
    }
    continue;
  }

  const kicks = isDrop
    ? [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5]
    : isChorus
      ? [0, 1, 2, 3, 2.75]
      : [0, 1, 2, 3];
  for (const offset of kicks) addKick(at + offset * beat, isOutro ? 0.45 : isDrop ? 1.05 : 0.9);

  if (!isOutro) {
    for (const offset of [1, 3]) addSnare(at + offset * beat, isChorus || isDrop ? 0.95 : 0.75);
  }

  if (!isOutro || index < 44) {
    for (let step = 0; step < 8; step += 1) {
      addHat(at + step * (beat / 2), isDrop ? 1 : 0.7, step === 7);
    }
  }

  if (!isOutro || index < 44) {
    for (let step = 0; step < 8; step += 1) {
      const lift = step === 6 ? 2 : 1;
      addNote({
        at: at + step * (beat / 2),
        duration: beat * 0.38,
        frequency: chord.root * lift,
        gain: isDrop ? 0.3 : 0.24,
        wave: 'saw',
        attack: 0.004,
        release: 0.05,
        cutoff: 420,
        harmonics: 7,
      });
    }
  }

  if (isChorus || isDrop) {
    for (let step = 0; step < 16; step += 1) {
      const note = chord.arp[step % chord.arp.length] * (step % 8 >= 4 ? 2 : 1);
      addArp(at + step * (beat / 4), note, isChorus ? 0.085 : 0.075, step % 2 ? 0.4 : -0.4);
    }
  } else if (index % 4 === 0) {
    for (let step = 0; step < 3; step += 1) {
      addArp(at + step * beat, chord.arp[step], 0.06, step % 2 ? 0.3 : -0.3);
    }
  }
}

// Dotted-eighth echo for the arp: three decaying taps is enough to imply a
// delay line without a feedback loop.
const delaySamples = Math.floor((60 / BPM) * 0.75 * SR);
for (let tap = 0; tap < 3; tap += 1) {
  const offset = delaySamples * (tap + 1);
  const gain = 0.32 * Math.pow(0.55, tap);
  for (let i = 0; i + offset < TOTAL; i += 1) {
    left[i + offset] += arpL[i] * gain;
    right[i + offset] += arpR[i] * gain;
  }
}
for (let i = 0; i < TOTAL; i += 1) {
  left[i] += arpL[i];
  right[i] += arpR[i];
}

// Soft clip, normalise, and fade the tail so the level's final seconds are calm.
let peak = 1e-6;
for (let i = 0; i < TOTAL; i += 1) {
  left[i] = Math.tanh(left[i] * 1.15);
  right[i] = Math.tanh(right[i] * 1.15);
  peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
}
const scale = PEAK / peak;
const fade = Math.floor(2.5 * SR);
for (let i = 0; i < TOTAL; i += 1) {
  const envelope = Math.min(1, (TOTAL - i) / fade);
  left[i] = Math.max(-1, Math.min(1, left[i] * scale * envelope));
  right[i] = Math.max(-1, Math.min(1, right[i] * scale * envelope));
}

/* ---------------------------------------------------------------- */
/* WAV writer                                                        */
/* ---------------------------------------------------------------- */

function toWav(channels, sampleRate) {
  const frames = channels[0].length;
  const bytes = frames * channels.length * 2;
  const buffer = Buffer.alloc(44 + bytes);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + bytes, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(channels.length, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * channels.length * 2, 28);
  buffer.writeUInt16LE(channels.length * 2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(bytes, 40);
  let offset = 44;
  for (let i = 0; i < frames; i += 1) {
    for (const channel of channels) {
      buffer.writeInt16LE(Math.round(Math.max(-1, Math.min(1, channel[i])) * 32767), offset);
      offset += 2;
    }
  }
  return buffer;
}

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const wantsMp3 = process.argv.includes('--mp3');
const outIndex = process.argv.indexOf('--out');
const keepWav = outIndex > -1 || !wantsMp3;

// The WAV is only an intermediate for the MP3 build; keeping it out of public/
// stops Vite from copying a 17 MB file into every deploy.
const wavPath = keepWav
  ? resolve(root, outIndex > -1 ? process.argv[outIndex + 1] : 'public/demo-track.wav')
  : join(tmpdir(), 'rhythm-platformer-demo.wav');

const wav = toWav([left, right], SR);
writeFileSync(wavPath, wav);
console.log(`wrote ${wavPath} (${(wav.length / 1024 / 1024).toFixed(1)} MB)`);

if (wantsMp3) {
  const mp3Path = resolve(root, 'public/demo-track.mp3');
  execFileSync('ffmpeg', [
    '-y',
    '-loglevel',
    'error',
    '-i',
    wavPath,
    '-codec:a',
    'libmp3lame',
    '-b:a',
    '160k',
    mp3Path,
  ]);
  console.log(`wrote ${mp3Path}`);
}
