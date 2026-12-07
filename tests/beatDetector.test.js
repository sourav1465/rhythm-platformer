import { describe, expect, it } from 'vitest';
import {
  analyzeAudioBuffer,
  AudioAnalysisError,
  adaptiveThreshold,
  computeWaveform,
  detectSections,
  downmixToMono,
  estimateBpm,
  foldBpm,
  median,
  medianAbsoluteDeviation,
  percentile,
  pickOnsets,
  resampleLinear,
  snapToGrid,
} from '../src/audio/beatDetector.js';
import { fftInPlace, hannWindow } from '../src/utils/fft.js';

const SAMPLE_RATE = 22050;

/** Build a fake AudioBuffer that walks like the real one. */
function makeBuffer(samples, sampleRate = SAMPLE_RATE) {
  return {
    sampleRate,
    length: samples.length,
    duration: samples.length / sampleRate,
    numberOfChannels: 1,
    getChannelData: () => samples,
  };
}

/** Kick drum: 60–90 Hz decaying sine + a short noise transient. */
function renderKick(samples, atSeconds, sampleRate = SAMPLE_RATE, gain = 0.9) {
  const start = Math.floor(atSeconds * sampleRate);
  const length = Math.floor(0.14 * sampleRate);
  for (let i = 0; i < length; i += 1) {
    const index = start + i;
    if (index >= samples.length) break;
    const t = i / sampleRate;
    const decay = Math.exp(-t * 26);
    const sweep = 92 - 32 * Math.min(1, t * 6);
    const tone = Math.sin(2 * Math.PI * sweep * t) * decay;
    const click = (Math.random() * 2 - 1) * Math.exp(-t * 220) * 0.35;
    samples[index] += (tone + click) * gain;
  }
}

/** Hi-hat: filtered noise burst. */
function renderHat(samples, atSeconds, sampleRate = SAMPLE_RATE, gain = 0.25) {
  const start = Math.floor(atSeconds * sampleRate);
  const length = Math.floor(0.05 * sampleRate);
  let previous = 0;
  for (let i = 0; i < length; i += 1) {
    const index = start + i;
    if (index >= samples.length) break;
    const t = i / sampleRate;
    const noise = Math.random() * 2 - 1;
    // Cheap high-pass so the hat lives in the treble band.
    const filtered = noise - previous;
    previous = noise;
    samples[index] += filtered * Math.exp(-t * 90) * gain;
  }
}

/** A click track at `bpm` with a kick on every beat and a hat on off-beats. */
function makeClickTrack({ bpm = 120, seconds = 12, sampleRate = SAMPLE_RATE } = {}) {
  const samples = new Float32Array(Math.floor(seconds * sampleRate));
  const period = 60 / bpm;
  for (let beat = 0; beat * period < seconds; beat += 1) {
    renderKick(samples, beat * period);
    renderHat(samples, beat * period + period / 2);
  }
  return samples;
}

describe('FFT', () => {
  it('finds the frequency of a pure sine', () => {
    const size = 1024;
    const sampleRate = 22050;
    const frequency = 430;
    const frame = new Float32Array(size);
    for (let i = 0; i < size; i += 1) {
      frame[i] = Math.sin((2 * Math.PI * frequency * i) / sampleRate);
    }
    const window = hannWindow(size);
    const re = Float32Array.from(frame, (value, index) => value * window[index]);
    const im = new Float32Array(size);
    fftInPlace(re, im);
    let peakBin = 0;
    let peakMagnitude = 0;
    for (let bin = 1; bin < size / 2; bin += 1) {
      const magnitude = Math.hypot(re[bin], im[bin]);
      if (magnitude > peakMagnitude) {
        peakMagnitude = magnitude;
        peakBin = bin;
      }
    }
    const peakFrequency = (peakBin * sampleRate) / size;
    expect(Math.abs(peakFrequency - frequency)).toBeLessThan(30);
  });

  it('rejects non power-of-two sizes', () => {
    expect(() => fftInPlace(new Float32Array(3), new Float32Array(3))).toThrow(/power of two/);
  });
});

describe('signal helpers', () => {
  it('downmixes stereo by averaging', () => {
    const buffer = {
      numberOfChannels: 2,
      length: 4,
      getChannelData: (channel) =>
        channel === 0 ? Float32Array.from([1, 1, 0, 0]) : Float32Array.from([0, 1, 0, 1]),
      sampleRate: 22050,
      duration: 4 / 22050,
    };
    expect([...downmixToMono(buffer)]).toEqual([0.5, 1, 0, 0.5]);
  });

  it('resamples to half the length at half the rate', () => {
    const input = new Float32Array(1000).fill(0.5);
    const output = resampleLinear(input, 44100, 22050);
    expect(output.length).toBe(500);
    expect(output[10]).toBeCloseTo(0.5, 5);
  });

  it('computes median, MAD and percentiles', () => {
    expect(median([3, 1, 2, 9])).toBe(2.5);
    expect(medianAbsoluteDeviation([1, 2, 3, 4, 5])).toBe(1);
    expect(percentile([0, 1, 2, 3, 4], 0.95)).toBeCloseTo(4, 5);
  });

  it('builds a normalised waveform envelope', () => {
    const samples = new Float32Array(1000);
    samples[10] = 0.25;
    samples[500] = 1;
    const waveform = computeWaveform(samples, 10);
    expect(waveform.length).toBe(10);
    expect(Math.max(...waveform)).toBeCloseTo(1, 5);
    expect(waveform[0]).toBeGreaterThan(0);
  });
});

describe('adaptive threshold', () => {
  it('sits above a steady noise floor and below a real peak', () => {
    const values = Float32Array.from([
      0.1, 0.12, 0.09, 0.11, 0.13, 0.1, 0.12, 0.55, 0.1, 0.11, 0.09, 0.12,
    ]);
    const threshold = adaptiveThreshold(values, 9, 3);
    expect(threshold[0]).toBeGreaterThan(0.12);
    expect(threshold[7]).toBeLessThan(0.55);
  });

  it('never returns negative thresholds for silence', () => {
    const threshold = adaptiveThreshold(new Float32Array(20), 5, 3);
    expect([...threshold].every((value) => value >= 0)).toBe(true);
  });
});

describe('tempo estimation', () => {
  const onsetsAt = (bpm, count = 32, start = 0.4) => {
    const period = 60 / bpm;
    return Array.from({ length: count }, (_, i) => ({
      time: start + i * period,
      intensity: 0.8,
      band: 'low',
    }));
  };

  it('recovers a 120 BPM grid with high confidence', () => {
    const result = estimateBpm(onsetsAt(120));
    expect(result.bpm).toBeCloseTo(120, 0);
    expect(result.confidence).toBeGreaterThan(0.9);
  });

  it('recovers 96 and 140 BPM as well', () => {
    expect(estimateBpm(onsetsAt(96)).bpm).toBeCloseTo(96, 0);
    expect(estimateBpm(onsetsAt(140)).bpm).toBeCloseTo(140, 0);
  });

  it('folds tempos into the configured window', () => {
    expect(foldBpm(240)).toBeCloseTo(120, 5);
    expect(foldBpm(40)).toBeCloseTo(80, 5);
    expect(foldBpm(Number.NaN)).toBeNull();
  });

  it('returns no tempo for too few onsets', () => {
    expect(estimateBpm([]).bpm).toBeNull();
    expect(estimateBpm(onsetsAt(120, 2)).bpm).toBeNull();
  });

  it('snaps jittered onsets onto the grid and drops far outliers', () => {
    const onsets = [
      { time: 0.02, intensity: 0.5 },
      { time: 0.53, intensity: 0.6 },
      { time: 1.01, intensity: 0.7 },
      { time: 1.72, intensity: 0.3 }, // halfway between beats: dropped
      { time: 2.51, intensity: 0.9 },
    ];
    const snapped = snapToGrid(onsets, 120, 0, 0.16);
    expect(snapped.map((onset) => onset.time)).toEqual([0, 0.5, 1, 2.5]);
    expect(snapped.every((onset) => onset.snapped)).toBe(true);
  });

  it('merges onsets that snap to the same grid slot', () => {
    const snapped = snapToGrid(
      [
        { time: 0.49, intensity: 0.2 },
        { time: 0.52, intensity: 0.9 },
      ],
      120,
      0,
      0.16,
    );
    expect(snapped).toHaveLength(1);
    expect(snapped[0].intensity).toBe(0.9);
  });
});

describe('onset picking', () => {
  it('finds one onset per kick and not one per frame', () => {
    const samples = makeClickTrack({ bpm: 120, seconds: 10 });
    const frames = [];
    // Cheap envelope: the test only exercises peak picking, so build frames
    // straight from the audio amplitude around each 23 ms hop.
    const hop = 512;
    for (let i = 0; i + hop < samples.length; i += hop) {
      let energy = 0;
      let low = 0;
      for (let j = 0; j < hop; j += 1) {
        energy += samples[i + j] * samples[i + j];
        low += samples[i + j] * samples[i + j];
      }
      frames.push({
        time: (i + hop / 2) / SAMPLE_RATE,
        flux: Math.sqrt(energy),
        low: Math.sqrt(low),
        lowNorm: 0,
        fluxNorm: 0,
        energy,
        band: 'low',
      });
    }
    const fluxReference = Math.max(...frames.map((frame) => frame.flux)) || 1;
    const lowReference = Math.max(...frames.map((frame) => frame.low)) || 1;
    for (const frame of frames) {
      frame.fluxNorm = frame.flux / fluxReference;
      frame.lowNorm = frame.low / lowReference;
    }
    const onsets = pickOnsets(frames);
    // 10 s of 120 BPM = 20 kicks, plus a few hats: never hundreds.
    expect(onsets.length).toBeGreaterThanOrEqual(10);
    expect(onsets.length).toBeLessThanOrEqual(60);
    for (let i = 1; i < onsets.length; i += 1) {
      expect(onsets[i].time - onsets[i - 1].time).toBeGreaterThanOrEqual(0.08);
    }
  });
});

describe('analyzeAudioBuffer', () => {
  it('produces a beat grid close to the click track tempo', () => {
    const samples = makeClickTrack({ bpm: 120, seconds: 16 });
    const result = analyzeAudioBuffer(makeBuffer(samples));

    expect(result.noBeats).toBe(false);
    expect(result.duration).toBeCloseTo(16, 1);
    expect(result.bpm).toBeGreaterThan(115);
    expect(result.bpm).toBeLessThan(125);
    expect(result.beats.length).toBeGreaterThanOrEqual(20);

    // Every detected beat should sit on the 120 BPM grid (0.5 s spacing).
    for (const beat of result.beats) {
      const offset = Math.abs(beat.time / 0.5 - Math.round(beat.time / 0.5));
      expect(offset).toBeLessThan(0.12);
      expect(beat.intensity).toBeGreaterThan(0);
      expect(beat.intensity).toBeLessThanOrEqual(1);
    }

    expect(result.waveform.length).toBeGreaterThan(100);
  });

  it('throws a friendly error for a song that is too short', () => {
    const samples = new Float32Array(SAMPLE_RATE * 3);
    expect(() => analyzeAudioBuffer(makeBuffer(samples))).toThrow(AudioAnalysisError);
    expect(() => analyzeAudioBuffer(makeBuffer(samples))).toThrow(/8 seconds/);
  });

  it('flags a silent file instead of inventing beats', () => {
    const samples = new Float32Array(SAMPLE_RATE * 12);
    const result = analyzeAudioBuffer(makeBuffer(samples));
    expect(result.noBeats).toBe(true);
    expect(result.beats).toEqual([]);
    expect(result.sections).toHaveLength(1);
  });
});

describe('section detection', () => {
  it('marks a loud second half as a chorus or drop', () => {
    const seconds = 30;
    const samples = new Float32Array(SAMPLE_RATE * seconds);
    for (let i = 0; i < samples.length; i += 1) {
      const t = i / SAMPLE_RATE;
      const amplitude = t < 14 ? 0.05 : 0.5;
      samples[i] = Math.sin(2 * Math.PI * 110 * t) * amplitude;
    }
    const sections = detectSections(samples, SAMPLE_RATE);
    expect(sections.length).toBeGreaterThanOrEqual(2);
    const loud = sections[sections.length - 1];
    expect(['chorus', 'drop']).toContain(loud.type);
    // Sections are contiguous and cover the song.
    expect(sections[0].start).toBe(0);
    for (let i = 1; i < sections.length; i += 1) {
      expect(sections[i].start).toBeCloseTo(sections[i - 1].end, 5);
    }
  });
});
