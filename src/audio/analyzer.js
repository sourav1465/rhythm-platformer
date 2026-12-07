/**
 * Turns the raw analyser frame into the handful of numbers the visuals use:
 * bass, mid, treble, overall energy and a beat pulse.
 *
 * Raw FFT magnitudes are spiky and jittery. Everything here is pushed through
 * an attack/decay envelope so motion is punchy on the way up and smooth on the
 * way down — the difference between "reactive" and "flashing randomly".
 */

import { REALTIME } from '../config/audioConfig.js';
import { clamp01, envelope } from '../utils/math.js';

export class ReactiveAudio {
  constructor(engine, config = REALTIME) {
    this.engine = engine;
    this.config = config;

    this.values = {
      bass: 0,
      mid: 0,
      treble: 0,
      energy: 0,
      beatPulse: 0,
      bassRaw: 0,
      spectrum: null,
      /** True on the frame a kick was detected. */
      kick: false,
      /** True on a big energy jump (used for drop effects). */
      surge: false,
    };

    this.previous = { bass: 0, mid: 0, treble: 0, energy: 0 };
    this.smoothBass = 0;
    this.lastKickAt = -Infinity;
    this.time = 0;
    this.energyAverage = 0;
    this.surgeCooldown = 0;
  }

  reset() {
    const v = this.values;
    v.bass = v.mid = v.treble = v.energy = v.beatPulse = v.bassRaw = 0;
    v.kick = false;
    v.surge = false;
    this.smoothBass = 0;
    this.energyAverage = 0;
    this.surgeCooldown = 0;
  }

  /** Average magnitude of the bins between two frequencies. */
  bandAverage(frequencyData, sampleRate, fftSize, lowHz, highHz) {
    const binCount = frequencyData.length;
    const perBin = sampleRate / fftSize;
    const from = Math.max(1, Math.floor(lowHz / perBin));
    const to = Math.min(binCount - 1, Math.ceil(highHz / perBin));
    if (to <= from) return 0;
    let sum = 0;
    for (let i = from; i <= to; i += 1) sum += frequencyData[i];
    return sum / (to - from + 1) / 255;
  }

  /**
   * @param dt seconds since the previous frame
   */
  update(dt) {
    this.time += dt;
    const values = this.values;
    values.kick = false;
    values.surge = false;

    const frame = this.engine.readSpectrum();
    if (!frame || !this.engine.ctx) {
      // Nothing playing: let the envelopes fall back to zero instead of
      // freezing the last frame on screen.
      this.decayToZero(dt);
      return values;
    }

    const { frequency, time } = frame;
    const sampleRate = this.engine.ctx.sampleRate;
    const fftSize = this.engine.analyser.fftSize;

    const bass = this.bandAverage(frequency, sampleRate, fftSize, 20, 150);
    const mid = this.bandAverage(frequency, sampleRate, fftSize, 150, 2000);
    const treble = this.bandAverage(frequency, sampleRate, fftSize, 2000, 10000);

    // RMS loudness from the time domain is more stable than summing bins.
    let rms = 0;
    for (let i = 0; i < time.length; i += 4) {
      const value = (time[i] - 128) / 128;
      rms += value * value;
    }
    const energy = Math.sqrt(rms / (time.length / 4));

    values.bassRaw = bass;
    values.bass = envelope(
      values.bass,
      bass,
      dt,
      this.config.envelopes.bass.attack,
      this.config.envelopes.bass.decay,
    );
    values.mid = envelope(
      values.mid,
      mid,
      dt,
      this.config.envelopes.mid.attack,
      this.config.envelopes.mid.decay,
    );
    values.treble = envelope(
      values.treble,
      treble,
      dt,
      this.config.envelopes.treble.attack,
      this.config.envelopes.treble.decay,
    );
    values.energy = envelope(
      values.energy,
      energy,
      dt,
      this.config.envelopes.energy.attack,
      this.config.envelopes.energy.decay,
    );

    // Kick: the bass envelope rising clearly above its own recent average.
    this.smoothBass += (bass - this.smoothBass) * Math.min(1, dt * 6);
    const sinceKick = this.time - this.lastKickAt;
    if (
      bass > this.smoothBass * this.config.kick.ratio &&
      sinceKick > this.config.kick.minInterval
    ) {
      values.kick = true;
      values.beatPulse = 1;
      this.lastKickAt = this.time;
    }

    values.beatPulse = Math.max(
      0,
      values.beatPulse -
        dt / Math.max(1e-3, this.config.envelopes.beatPulse.decay) +
        (values.kick ? 1 : 0),
    );
    values.beatPulse = clamp01(values.beatPulse);

    // Surge: a sudden loudness jump, the cue for drop effects.
    this.energyAverage += (energy - this.energyAverage) * Math.min(1, dt * 0.6);
    this.surgeCooldown = Math.max(0, this.surgeCooldown - dt);
    if (energy > this.energyAverage * 1.6 && energy > 0.22 && this.surgeCooldown === 0) {
      values.surge = true;
      this.surgeCooldown = 2.5;
    }

    values.spectrum = frequency;
    return values;
  }

  decayToZero(dt) {
    const v = this.values;
    v.bass = envelope(v.bass, 0, dt, 0, 0.25);
    v.mid = envelope(v.mid, 0, dt, 0, 0.25);
    v.treble = envelope(v.treble, 0, dt, 0, 0.25);
    v.energy = envelope(v.energy, 0, dt, 0, 0.3);
    v.beatPulse = Math.max(0, v.beatPulse - dt * 4);
    v.bassRaw = 0;
    v.spectrum = null;
  }
}
