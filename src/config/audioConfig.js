/**
 * Audio analysis tuning.
 *
 * Two very different jobs live here:
 *  - the *offline* analysis that turns a decoded song into a level, and
 *  - the *realtime* analyser that feeds the visuals every frame.
 */

export const OFFLINE = {
  /** Songs shorter than this cannot produce a playable level. */
  minDuration: 8,
  /** FFT window size (samples). 2048 @ 44.1 kHz ≈ 46 ms, a good beat window. */
  fftSize: 2048,
  /** Hop between windows. Smaller = finer timing resolution, slower analysis. */
  hopSize: 512,
  /** Analysis sample-rate cap; 22.05 kHz is plenty for onsets and 4× faster. */
  targetSampleRate: 22050,

  /** Band edges (Hz) used to weight spectral flux. */
  bands: {
    low: [30, 150],
    mid: [150, 2000],
    high: [2000, 9000],
  },

  flux: {
    /** Extra weight given to the low band, where kicks live. */
    lowWeight: 1.6,
    midWeight: 1,
    highWeight: 0.7,
  },

  onset: {
    /** Frames of history for the adaptive threshold. */
    medianWindow: 24,
    /** Threshold = median + k · MAD. */
    thresholdMultiplier: 3.1,
    /** Absolute floor so silence cannot produce onsets from noise. */
    minFlux: 0.012,
    /** Minimum seconds between two onsets. */
    minInterval: 0.085,
    /** Low-band energy spike threshold (relative to its local average). */
    kickRatio: 1.55,
  },

  bpm: {
    min: 60,
    max: 200,
    /** Onsets must cover at least this share of the grid to trust the BPM. */
    minConfidence: 0.55,
    /** Tolerance (fraction of a beat) when snapping onsets to the grid. */
    snapTolerance: 0.16,
  },

  sections: {
    /** Resolution (seconds) of the loudness timeline used for section labels. */
    resolution: 1,
    /** A section must last at least this long to be reported. */
    minDuration: 8,
    /**
     * Loudness above the song average that marks a drop: the section must be
     * 1.25× the average, and a chorus 1.05×.
     */
    dropThreshold: 0.55,
  },
};

export const REALTIME = {
  /** AnalyserNode FFT size — 2048 gives ~86 ms of smoothing at 44.1 kHz. */
  fftSize: 2048,
  /** Built-in analyser smoothing; we layer envelope followers on top. */
  smoothing: 0.72,

  /** Attack / decay time constants (seconds) per reactive channel. */
  envelopes: {
    bass: { attack: 0.02, decay: 0.16 },
    mid: { attack: 0.03, decay: 0.2 },
    treble: { attack: 0.02, decay: 0.12 },
    energy: { attack: 0.05, decay: 0.32 },
    beatPulse: { attack: 0.005, decay: 0.18 },
  },

  /** A kick fires when the bass envelope jumps past its smoothed average. */
  kick: {
    /** Ratio over the running average that counts as a kick. */
    ratio: 1.35,
    /** Minimum seconds between two detected kicks (realtime). */
    minInterval: 0.11,
  },
};
