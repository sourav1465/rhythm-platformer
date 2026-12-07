/**
 * Visual tuning: palettes, post-processing defaults and quality tiers.
 * Every colour is a hex string so CSS overlays and shaders can share them.
 */

export const PALETTES = {
  intro: {
    name: 'intro',
    sky: '#0a0118',
    horizon: '#7b2ff7',
    sun: '#ff2e88',
    grid: '#4cf7ff',
    accent: '#ff2e88',
    accent2: '#4cf7ff',
    haze: '#2a0a4a',
  },
  verse: {
    name: 'verse',
    sky: '#050016',
    horizon: '#1b4dff',
    sun: '#6a1fff',
    grid: '#37e6ff',
    accent: '#37e6ff',
    accent2: '#9d4dff',
    haze: '#140a3a',
  },
  chorus: {
    name: 'chorus',
    sky: '#12001f',
    horizon: '#ff2fd0',
    sun: '#ff7a18',
    grid: '#ffe14d',
    accent: '#ff2fd0',
    accent2: '#ffe14d',
    haze: '#3a0640',
  },
  drop: {
    name: 'drop',
    sky: '#1a0028',
    horizon: '#ff0055',
    sun: '#ffd447',
    grid: '#ffffff',
    accent: '#ff0055',
    accent2: '#4cf7ff',
    haze: '#4a0033',
  },
  outro: {
    name: 'outro',
    sky: '#02000d',
    horizon: '#00d0ff',
    sun: '#7b2ff7',
    grid: '#00d0ff',
    accent: '#00d0ff',
    accent2: '#ff2e88',
    haze: '#0b0030',
  },
};

export const SECTION_ORDER = ['intro', 'verse', 'chorus', 'drop', 'outro'];

/** Colours of the combo trail, from first combo to maxed-out rainbow. */
export const COMBO_COLORS = ['#4cf7ff', '#7b6bff', '#c35bff', '#ff4fd8', '#ffd447'];

export const VISUAL = {
  background: {
    /** How strongly bass pushes the grid forward and warps it. */
    bassWarp: 1.1,
    bassSpeed: 0.9,
    beatFlash: 0.55,
    sunHeight: 0.58,
    gridDensity: 1,
    noiseScale: 2.4,
  },

  parallax: {
    /** Layer speeds as a fraction of the world scroll (parallax factors). */
    layers: [
      { factor: 0.08, height: 0.34, color: '#2a0b52', bob: 0.45, seed: 11 },
      { factor: 0.17, height: 0.26, color: '#3d0f72', bob: 0.7, seed: 23 },
      { factor: 0.3, height: 0.18, color: '#52128f', bob: 1, seed: 37 },
    ],
    /** World units the skyline bobs for a full-scale bass hit. */
    bobAmount: 14,
  },

  post: {
    bloomStrength: 1.15,
    bloomRadius: 0.65,
    bloomThreshold: 0.62,
    chromaticBase: 0.0012,
    chromaticBeat: 0.008,
    scanlineStrength: 0.22,
    grainStrength: 0.055,
    vignetteStrength: 0.55,
    /** Camera shake in world units per kick. */
    shakeAmount: 7,
    shakeMax: 22,
    /** Camera zoom-punch (fraction) per kick. */
    zoomPunch: 0.006,
    /** Extra zoom during drops. */
    dropZoom: 0.03,
    /** Time-slow factor on a near miss. */
    nearMissSlow: 0.45,
    nearMissDuration: 0.12,
  },

  player: {
    trailSegments: 44,
    trailSpacing: 0.012,
    trailWidth: 26,
    squashJump: 0.72,
    squashLand: 1.28,
    glow: 2.6,
  },

  particles: {
    /** Absolute cap; the pool is allocated once at startup. */
    max: 1400,
    jumpBurst: 26,
    landBurst: 18,
    perfectBurst: 34,
    deathBurst: 220,
    gapRise: 40,
  },
};

/**
 * Quality tiers are ordered: `low` < `medium` < `ultra`.
 * The auto scaler steps down one tier when the frame rate stays low.
 */
export const QUALITY = {
  low: {
    id: 'low',
    label: 'Low',
    pixelRatio: 1,
    bloom: false,
    bloomResolution: 0.5,
    chromatic: false,
    grain: false,
    trail: 18,
    particles: 320,
    skylineLayers: 2,
    backgroundLayers: 2,
    dprCap: 1,
  },
  medium: {
    id: 'medium',
    label: 'Medium',
    pixelRatio: 1.25,
    bloom: true,
    bloomResolution: 0.5,
    chromatic: true,
    grain: true,
    trail: 32,
    particles: 800,
    skylineLayers: 3,
    backgroundLayers: 3,
    dprCap: 1.5,
  },
  ultra: {
    id: 'ultra',
    label: 'Ultra',
    pixelRatio: 2,
    bloom: true,
    bloomResolution: 1,
    chromatic: true,
    grain: true,
    trail: 44,
    particles: 1400,
    skylineLayers: 3,
    backgroundLayers: 3,
    dprCap: 2,
  },
};

export const QUALITY_ORDER = ['low', 'medium', 'ultra'];

/** Frames per second threshold under which the auto scaler steps a tier down. */
export const AUTO_QUALITY = {
  sampleSeconds: 4,
  downgradeFps: 45,
  upgradeFps: 58,
  /** Never upgrade automatically; a player can pick a higher tier by hand. */
  allowUpgrade: false,
};
