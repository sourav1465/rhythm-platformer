/**
 * Offline beat / onset analysis.
 *
 * Input: a decoded `AudioBuffer` (or anything shaped like one).
 * Output: a flat, serialisable description the level generator can consume:
 *
 *   {
 *     duration, sampleRate, bpm, bpmConfidence,
 *     beats: [{ time, intensity, band }],      // sorted, seconds
 *     sections: [{ start, end, type, energy }], // type: intro|verse|chorus|drop|outro
 *     waveform: Float32Array,                   // peak envelope for the UI
 *     noBeats: boolean,
 *   }
 *
 * The module is deliberately free of Web Audio API calls so it can run in
 * Node under Vitest: `decodeAudioData` happens in `audioEngine.js`, this file
 * only ever sees numbers.
 */

import { OFFLINE } from '../config/audioConfig.js';
import { fftInPlace, hannWindow, frequencyToBin } from '../utils/fft.js';
import { clamp, clamp01 } from '../utils/math.js';

export class AudioAnalysisError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'AudioAnalysisError';
    this.code = code;
  }
}

/* ------------------------------------------------------------------ */
/* Signal helpers                                                      */
/* ------------------------------------------------------------------ */

/** Average all channels into one Float32Array. */
export function downmixToMono(audioBuffer) {
  const channels = audioBuffer.numberOfChannels ?? 1;
  const length = audioBuffer.length;
  if (channels === 1) {
    return Float32Array.from(audioBuffer.getChannelData(0));
  }
  const mono = new Float32Array(length);
  for (let c = 0; c < channels; c += 1) {
    const data = audioBuffer.getChannelData(c);
    for (let i = 0; i < length; i += 1) mono[i] += data[i];
  }
  const scale = 1 / channels;
  for (let i = 0; i < length; i += 1) mono[i] *= scale;
  return mono;
}

/**
 * Linear resampling to `targetRate`. Beat detection does not need 44.1 kHz —
 * halving the rate halves the analysis time and still resolves a 20 Hz kick.
 */
export function resampleLinear(samples, sourceRate, targetRate) {
  if (sourceRate === targetRate) return samples;
  const ratio = targetRate / sourceRate;
  const length = Math.max(1, Math.floor(samples.length * ratio));
  const out = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    const position = i / ratio;
    const index = Math.floor(position);
    const frac = position - index;
    const a = samples[index] ?? 0;
    const b = samples[index + 1] ?? a;
    out[i] = a + (b - a) * frac;
  }
  return out;
}

/** Median of a numeric array (sorts a copy). */
export function median(values) {
  if (values.length === 0) return 0;
  const sorted = Float32Array.from(values).sort();
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Median absolute deviation — a robust stand-in for standard deviation. */
export function medianAbsoluteDeviation(values, centre = median(values)) {
  if (values.length === 0) return 0;
  const deviations = values.map((value) => Math.abs(value - centre));
  return median(deviations);
}

/** Frequency ranges (in bins) for the configured bands, clamped to Nyquist. */
function bandBins(sampleRate, fftSize, bands) {
  const nyquist = sampleRate / 2;
  return Object.entries(bands).map(([name, [low, high]]) => ({
    name,
    from: frequencyToBin(low, fftSize, sampleRate),
    to: Math.max(1, frequencyToBin(Math.min(high, nyquist), fftSize, sampleRate)),
  }));
}

/* ------------------------------------------------------------------ */
/* STFT → onset envelope                                               */
/* ------------------------------------------------------------------ */

/**
 * Slide an FFT over the signal and collect, per frame:
 *  - `time` in seconds,
 *  - `flux`  spectral flux (positive magnitude change, low-band weighted),
 *  - `low`   low-band energy (kicks),
 *  - `energy` total broadband energy,
 *  - `band`  the band with the largest flux contribution.
 */
export function computeOnsetEnvelope(samples, sampleRate, config = OFFLINE, options = {}) {
  const fftSize = config.fftSize;
  const hop = config.hopSize;
  const frameCount = Math.max(1, Math.floor((samples.length - fftSize) / hop) + 1);
  const totalBins = fftSize >> 1;
  const window = hannWindow(fftSize);
  const bands = bandBins(sampleRate, fftSize, config.bands);

  const re = new Float32Array(fftSize);
  const im = new Float32Array(fftSize);
  const previous = new Float32Array(totalBins);
  const current = new Float32Array(totalBins);
  const bandFlux = { low: 0, mid: 0, high: 0 };

  const frames = [];
  const yieldEvery = options.yieldEvery ?? 0;
  let lastYield = 0;

  for (let frame = 0; frame < frameCount; frame += 1) {
    const start = frame * hop;
    for (let i = 0; i < fftSize; i += 1) {
      re[i] = (samples[start + i] ?? 0) * window[i];
      im[i] = 0;
    }
    fftInPlace(re, im);

    for (let bin = 0; bin < totalBins; bin += 1) {
      current[bin] = Math.hypot(re[bin], im[bin]) / fftSize;
    }

    // Per-band positive spectral difference, plus a broadband flux.
    bandFlux.low = 0;
    bandFlux.mid = 0;
    bandFlux.high = 0;
    let flux = 0;
    let energy = 0;

    for (let bin = 1; bin < totalBins; bin += 1) {
      const delta = current[bin] - previous[bin];
      if (delta > 0) flux += delta;
      energy += current[bin] * current[bin];
      previous[bin] = current[bin];
    }

    // Second pass is cheaper than checking every band inside the loop above.
    for (const band of bands) {
      let sum = 0;
      for (let bin = band.from; bin < band.to; bin += 1) {
        sum += current[bin];
      }
      bandFlux[band.name] = sum / Math.max(1, band.to - band.from);
    }

    const low = bandFlux.low;
    const mid = bandFlux.mid;
    const high = bandFlux.high;
    const loudest = low >= mid && low >= high ? 'low' : mid >= high ? 'mid' : 'high';

    frames.push({
      index: frame,
      time: (start + fftSize / 2) / sampleRate,
      flux:
        flux / totalBins +
        low * config.flux.lowWeight +
        mid * config.flux.midWeight * 0.35 +
        high * config.flux.highWeight * 0.12,
      low,
      energy: Math.sqrt(energy / totalBins),
      band: loudest,
    });

    if (yieldEvery && frame - lastYield >= yieldEvery) {
      lastYield = frame;
      options.onChunk?.(frame / frameCount);
    }
  }

  // Normalise the low band against its 95th percentile so thresholds behave
  // the same for a quiet acoustic track and a loud club mix.
  const lows = frames.map((frame) => frame.low);
  const fluxValues = frames.map((frame) => frame.flux);
  const lowReference = percentile(lows, 0.95) || 1;
  const fluxReference = percentile(fluxValues, 0.95) || 1;
  for (const frame of frames) {
    frame.lowNorm = clamp01(frame.low / lowReference);
    frame.fluxNorm = clamp01(frame.flux / fluxReference);
  }

  return frames;
}

/** Value below which `ratio` of the samples fall (0..1). */
export function percentile(values, ratio) {
  if (values.length === 0) return 0;
  const sorted = Float32Array.from(values).sort();
  const index = clamp(Math.floor(sorted.length * ratio), 0, sorted.length - 1);
  return sorted[index];
}

/** Rolling average over `radius` frames, used for the kick test. */
export function rollingAverage(values, radius) {
  const out = new Float32Array(values.length);
  let sum = 0;
  const window = [];
  for (let i = 0; i < values.length; i += 1) {
    window.push(values[i]);
    sum += values[i];
    if (window.length > radius * 2 + 1) sum -= window.shift();
    out[i] = sum / window.length;
  }
  return out;
}

/**
 * Adaptive threshold per frame: local median + k · MAD over a sliding window.
 * Exported because it is the kind of thing that silently breaks on silence.
 */
export function adaptiveThreshold(values, windowFrames, multiplier, minValue = 0) {
  const out = new Float32Array(values.length);
  const half = Math.max(1, Math.floor(windowFrames / 2));
  for (let i = 0; i < values.length; i += 1) {
    const from = Math.max(0, i - half);
    const to = Math.min(values.length, i + half + 1);
    const slice = Array.from(values).slice(from, to);
    const centre = median(slice);
    const spread = medianAbsoluteDeviation(slice, centre);
    out[i] = Math.max(minValue, centre + multiplier * spread);
  }
  return out;
}

/**
 * Pick onset frames from the envelope.
 * A frame qualifies when it is a local maximum above the adaptive threshold,
 * or when the low band spikes hard enough to be a kick.
 */
export function pickOnsets(frames, config = OFFLINE) {
  const flux = frames.map((frame) => frame.flux);
  const threshold = adaptiveThreshold(
    flux,
    config.onset.medianWindow,
    config.onset.thresholdMultiplier,
    config.onset.minFlux,
  );
  const lowAverage = rollingAverage(
    frames.map((frame) => frame.low),
    Math.round(0.35 / frameHopSeconds(frames)),
  );

  const minGapFrames = Math.max(
    1,
    Math.round(config.onset.minInterval / Math.max(1e-6, frameHopSeconds(frames))),
  );

  const onsets = [];
  let lastIndex = -Infinity;

  for (let i = 0; i < frames.length; i += 1) {
    const frame = frames[i];
    const isPeak =
      flux[i] > threshold[i] && flux[i] >= (flux[i - 1] ?? 0) && flux[i] >= (flux[i + 1] ?? 0);
    const isKick = frame.low > lowAverage[i] * config.onset.kickRatio && frame.lowNorm > 0.2;

    if (!isPeak && !isKick) continue;
    if (i - lastIndex < minGapFrames) {
      // Keep whichever candidate is stronger, so a kick and its flux sibling
      // do not both survive.
      const previous = onsets[onsets.length - 1];
      if (previous && frame.fluxNorm > previous.raw) {
        onsets.pop();
        onsets.push(makeOnset(frame, isKick));
        lastIndex = i;
      }
      continue;
    }

    onsets.push(makeOnset(frame, isKick));
    lastIndex = i;
  }

  // Normalise intensities across the whole song: without this every kick
  // saturates at 1 and the level generator can only ever pick spikes.
  const reference = percentile(
    onsets.map((onset) => onset.raw),
    0.95,
  );
  const scale = reference > 0 ? reference : 1;

  return onsets.map(({ raw, ...onset }) => ({
    ...onset,
    intensity: Math.round(clamp01(Math.pow(raw / scale, 0.85)) * 1000) / 1000,
  }));
}

function makeOnset(frame, isKick) {
  return {
    time: frame.time,
    intensity: 0,
    band: frame.band,
    raw: frame.fluxNorm * 0.72 + frame.lowNorm * 0.62 + (isKick ? 0.12 : 0),
  };
}

/** Seconds per frame, estimated from the first two frames. */
function frameHopSeconds(frames) {
  if (frames.length < 2) return 0.0116;
  return frames[1].time - frames[0].time || 0.0116;
}

/* ------------------------------------------------------------------ */
/* Tempo                                                               */
/* ------------------------------------------------------------------ */

/** Fold a tempo into the configured window by doubling / halving. */
export function foldBpm(bpm, min = OFFLINE.bpm.min, max = OFFLINE.bpm.max) {
  let value = bpm;
  if (!Number.isFinite(value) || value <= 0) return null;
  while (value < min) value *= 2;
  while (value > max) value /= 2;
  return value;
}

/**
 * Score how well `onsets` line up with a beat grid of `period` seconds at
 * `phase`, weighting each onset by its intensity. Returns 0..1.
 */
export function gridScore(onsets, period, phase, tolerance) {
  let total = 0;
  let score = 0;
  for (const onset of onsets) {
    const weight = 0.25 + onset.intensity;
    total += weight;
    const wrapped = (((onset.time - phase + period / 2) % period) + period) % period;
    const distance = Math.abs(wrapped - period / 2);
    if (distance <= tolerance) score += weight * (1 - distance / tolerance);
  }
  return total > 0 ? score / total : 0;
}

/** Best grid origin for a given period, searched in `steps` increments. */
function bestPhase(onsets, period, tolerance, steps = 48) {
  let best = { phase: 0, score: -Infinity };
  for (let step = 0; step < steps; step += 1) {
    const phase = (step / steps) * period;
    const score = gridScore(onsets, period, phase, tolerance);
    if (score > best.score) best = { phase, score };
  }
  return best;
}

/**
 * Estimate tempo by scanning candidate BPMs and scoring how many onsets line
 * up with a comb of that period.
 *
 * An interval histogram is simpler, but it splits badly when the performer
 * drifts by a few milliseconds per beat; scoring the whole grid is robust to
 * that and hands back a confidence value for free.
 */
export function estimateBpm(onsets, config = OFFLINE.bpm) {
  if (onsets.length < 4) return { bpm: null, confidence: 0, phase: 0 };

  let best = { bpm: null, score: 0, phase: 0 };
  const step = 0.5;
  for (let bpm = config.min; bpm <= config.max; bpm += step) {
    const period = 60 / bpm;
    const tolerance = period * config.snapTolerance;
    const { phase, score } = bestPhase(onsets, period, tolerance);
    // Slightly favour slower tempos: 120 and 180 both fit a 120 BPM track
    // when every other onset is weak, but 120 is the better explanation.
    const weighted = score * (1 - ((bpm - config.min) / (config.max - config.min)) * 0.05);
    if (weighted > best.score) best = { bpm, score: weighted, phase };
  }

  if (!best.bpm) return { bpm: null, confidence: 0, phase: 0 };

  // Refine around the winning BPM at a finer resolution.
  let refined = { bpm: best.bpm, score: best.score };
  for (let bpm = best.bpm - 1; bpm <= best.bpm + 1; bpm += 0.05) {
    if (bpm < config.min || bpm > config.max) continue;
    const period = 60 / bpm;
    const tolerance = period * config.snapTolerance;
    const { score } = bestPhase(onsets, period, tolerance, 24);
    if (score > refined.score) refined = { bpm, score };
  }

  const period = 60 / refined.bpm;
  const tolerance = period * config.snapTolerance;
  const { phase } = bestPhase(onsets, period, tolerance);

  return {
    bpm: refined.bpm,
    confidence: gridScore(onsets, period, phase, tolerance),
    phase,
    period,
  };
}

/** Snap onsets onto the beat grid when the tempo estimate is trustworthy. */
export function snapToGrid(onsets, bpm, phase, tolerance = 0.16) {
  if (!bpm) return onsets;
  const period = 60 / bpm;
  const toleranceSeconds = period * tolerance;
  const snapped = new Map();

  for (const onset of onsets) {
    const index = Math.round((onset.time - phase) / period);
    const gridTime = phase + index * period;
    if (Math.abs(onset.time - gridTime) > toleranceSeconds) continue;
    const time = Math.max(0, gridTime);
    const existing = snapped.get(time);
    if (!existing || onset.intensity > existing.intensity) {
      snapped.set(time, { ...onset, time, gridIndex: index, snapped: true });
    }
  }

  return [...snapped.values()].sort((a, b) => a.time - b.time);
}

/* ------------------------------------------------------------------ */
/* Sections                                                            */
/* ------------------------------------------------------------------ */

/** RMS energy per second, used for section detection and the progress UI. */
export function energyTimeline(samples, sampleRate, stepSeconds = 1) {
  const step = Math.max(1, Math.floor(sampleRate * stepSeconds));
  const out = [];
  for (let i = 0; i + step <= samples.length; i += step) {
    let sum = 0;
    for (let j = i; j < i + step; j += 1) sum += samples[j] * samples[j];
    out.push({ time: i / sampleRate, energy: Math.sqrt(sum / step) });
  }
  return out;
}

/**
 * Classify the song into intro / verse / chorus / drop / outro sections.
 *
 * Heuristic, not musicology: loudness relative to the median decides
 * verse vs chorus, a sudden jump decides "drop", quiet edges become
 * intro/outro. It is intentionally simple so the results stay stable and
 * explainable.
 */
export function detectSections(samples, sampleRate, config = OFFLINE.sections) {
  const timeline = energyTimeline(samples, sampleRate, config.resolution);
  if (timeline.length === 0) return [];

  const energies = timeline.map((point) => point.energy);
  // Mean loudness is the reference: a track with a long quiet intro should not
  // make its own chorus look average.
  const reference = energies.reduce((sum, value) => sum + value, 0) / energies.length || 1e-6;

  const raw = timeline.map((point, index) => {
    const relative = point.energy / reference;

    // Loudness tiers, relative to the average of the whole song. Simple and
    // predictable beats a clever classifier here: a "drop" is the loudest
    // sustained material, a "chorus" the next tier down.
    let type = 'verse';
    if (relative > config.dropThreshold + 0.7) type = 'drop';
    else if (relative > 1.05) type = 'chorus';

    if (index <= 2 && relative < 0.7) type = 'intro';
    if (index >= timeline.length - 3 && relative < 0.72) type = 'outro';
    return { time: point.time, type, energy: relative };
  });

  // Merge consecutive identical types.
  const merged = [];
  for (const point of raw) {
    const last = merged[merged.length - 1];
    if (last && last.type === point.type) {
      last.end = point.time + 1;
      last.energy = (last.energy + point.energy) / 2;
    } else {
      merged.push({
        start: point.time,
        end: point.time + 1,
        type: point.type,
        energy: point.energy,
      });
    }
  }

  // Absorb sections shorter than `minDuration` into their predecessor.
  const smoothed = [];
  for (const section of merged) {
    const duration = section.end - section.start;
    const isLateIntro = section.type === 'intro' && smoothed.length > 0;
    if (smoothed.length > 0 && (duration < config.minDuration || isLateIntro)) {
      smoothed[smoothed.length - 1].end = section.end;
      continue;
    }
    smoothed.push({ ...section });
  }
  if (smoothed.length === 1 && smoothed[0].type !== 'verse') {
    // A single flat section is just a verse — keeps palettes sensible.
    smoothed[0].type = 'verse';
  }

  return smoothed;
}

/* ------------------------------------------------------------------ */
/* Waveform peaks for the UI                                           */
/* ------------------------------------------------------------------ */

/** Peak envelope, `buckets` wide, for the neon mountain-range display. */
export function computeWaveform(samples, buckets = 512) {
  const out = new Float32Array(buckets);
  const perBucket = Math.max(1, Math.floor(samples.length / buckets));
  let peak = 1e-6;
  for (let b = 0; b < buckets; b += 1) {
    const start = b * perBucket;
    let max = 0;
    for (let i = start; i < start + perBucket && i < samples.length; i += 1) {
      const value = Math.abs(samples[i]);
      if (value > max) max = value;
    }
    out[b] = max;
    if (max > peak) peak = max;
  }
  for (let b = 0; b < buckets; b += 1) out[b] /= peak;
  return out;
}

/* ------------------------------------------------------------------ */
/* Public entry point                                                  */
/* ------------------------------------------------------------------ */

/**
 * Analyse a decoded song. Synchronous; `analyzeAudioBufferAsync` wraps this
 * for the UI with progress reporting.
 */
export function analyzeAudioBuffer(audioBuffer, options = {}) {
  const config = {
    ...OFFLINE,
    ...options,
    bands: OFFLINE.bands,
    flux: OFFLINE.flux,
    onset: OFFLINE.onset,
    bpm: OFFLINE.bpm,
    sections: OFFLINE.sections,
  };
  const duration = audioBuffer.duration ?? audioBuffer.length / audioBuffer.sampleRate;

  const minDuration = options.minDuration ?? config.minDuration;
  if (!Number.isFinite(duration) || duration < minDuration) {
    throw new AudioAnalysisError(
      'too-short',
      `This song is ${duration?.toFixed?.(1) ?? 0}s long — at least ${minDuration} seconds are needed to build a level.`,
    );
  }

  const mono = downmixToMono(audioBuffer);
  const sampleRate = Math.min(audioBuffer.sampleRate, config.targetSampleRate);
  const samples = resampleLinear(mono, audioBuffer.sampleRate, sampleRate);

  const frames = computeOnsetEnvelope(samples, sampleRate, config, options);
  const rawOnsets = pickOnsets(frames, config);

  if (rawOnsets.length < 4) {
    return {
      duration,
      sampleRate,
      bpm: null,
      bpmConfidence: 0,
      beats: [],
      sections: [{ start: 0, end: duration, type: 'verse', energy: 1 }],
      waveform: computeWaveform(samples, options.waveformBuckets ?? 480),
      noBeats: true,
    };
  }

  const tempo = estimateBpm(rawOnsets, config.bpm);
  const confident = tempo.bpm !== null && tempo.confidence >= config.bpm.minConfidence;
  const beats = confident
    ? snapToGrid(rawOnsets, tempo.bpm, tempo.phase, config.bpm.snapTolerance)
    : rawOnsets;

  // A snap can occasionally halve the onset count; fall back to the raw list
  // rather than shipping a level with almost no obstacles.
  const finalBeats = beats.length >= Math.min(6, rawOnsets.length * 0.4) ? beats : rawOnsets;

  return {
    duration,
    sampleRate,
    bpm: tempo.bpm,
    bpmConfidence: tempo.confidence,
    beats: finalBeats.map(({ time, intensity, band }) => ({
      time: Math.round(time * 1000) / 1000,
      intensity: Math.round(clamp01(intensity) * 1000) / 1000,
      band,
    })),
    sections: detectSections(samples, sampleRate, config.sections),
    waveform: computeWaveform(samples, options.waveformBuckets ?? 480),
    noBeats: false,
  };
}

/**
 * Async wrapper: yields to the event loop between chunks so the loading bar
 * can animate, and reports 0..1 progress.
 */
export async function analyzeAudioBufferAsync(audioBuffer, options = {}) {
  const { onProgress } = options;
  const yieldEvery = options.yieldEvery ?? 24;

  const report = (value) => onProgress?.(clamp01(value));
  report(0.05);

  // The heavy loop is inside computeOnsetEnvelope; chunk callbacks let the UI
  // breathe while it runs.
  const chunkOptions = {
    ...options,
    yieldEvery,
    onChunk: (ratio) => {
      report(0.2 + ratio * 0.6);
    },
  };

  // Give the browser one frame to paint the progress screen before blocking.
  await new Promise((resolve) => setTimeout(resolve, 0));

  const result = analyzeAudioBuffer(audioBuffer, chunkOptions);
  report(0.9);
  await new Promise((resolve) => setTimeout(resolve, 0));
  report(1);
  return result;
}
