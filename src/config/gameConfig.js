/**
 * Gameplay tuning.
 *
 * World units are abstract "design pixels": the camera is orthographic and the
 * visible height is always `VIEW_HEIGHT` units, so the same numbers behave the
 * same on a phone and on an ultrawide monitor.
 *
 * Nothing in the game reads a bare number for physics — it comes from here.
 */

export const GAME = {
  /** Horizontal distance the world scrolls per second, in design units. */
  scrollSpeed: 330,

  /** Where the runner sits on screen, as a fraction of the view. */
  playerScreenX: 0.3,
  /** Height of the ground line, as a fraction of the view (from the bottom). */
  groundScreenY: 0.22,

  /** Visible world height; width follows the aspect ratio. */
  viewHeight: 900,

  player: {
    width: 40,
    height: 54,
    /** Upward speed applied on take-off (units / second). */
    jumpVelocity: 700,
    /** Base downward acceleration (units / second²). */
    gravity: 3400,
    /**
     * While the jump button is held and the runner is still rising, gravity is
     * multiplied by this so the same tap can produce anything from a hop to a
     * full jump.
     */
    holdGravityScale: 0.45,
    /** Longest time (seconds) the hold bonus applies. */
    maxHoldTime: 0.16,
    /** Terminal fall speed, keeps long drops predictable. */
    maxFallSpeed: 1900,
    /** Vertical stretch on take-off and squash on landing. */
    stretchOnJump: 0.8,
    squashOnLand: 1.25,
    /** How much of the upward velocity survives an early release. */
    cutMultiplier: 0.55,
    /** The lowest a cut jump may go, as a fraction of the full jump velocity. */
    cutFloor: 0.78,
  },

  obstacles: {
    /** Beat intensity above which a beat may become a spike. */
    spikeIntensity: 0.78,
    blockIntensity: 0.3,
    gapIntensity: 0.22,
    platformIntensity: 0.45,

    spike: { width: 44, height: 30 },
    block: { width: 52, height: 38 },
    /** Gaps are holes in the ground; height is only used for the abyss art. */
    gap: { minWidth: 70, maxWidth: 108 },
    /** Floating platforms the runner can land on. */
    platform: { width: 90, height: 16, minY: 46, maxY: 74 },
  },

  /** Timing windows (seconds) for judging a jump against its beat. */
  timing: {
    perfect: 0.085,
    good: 0.17,
    /** A jump further than this from any beat scores nothing. */
    ignore: 0.34,
  },

  scoring: {
    perfect: 300,
    good: 120,
    miss: 0,
    /** Score penalty applied when the runner dies. */
    deathPenalty: 0,
    /** Combo multiplier steps: [combo threshold, multiplier]. */
    comboSteps: [
      [0, 1],
      [5, 1.25],
      [10, 1.5],
      [20, 2],
      [35, 2.5],
      [50, 3],
    ],
    /** Finishing a song adds a bonus scaled by this. */
    completionBonusPerSecond: 5,
  },

  /** Score grades shown on the results screen. */
  grades: [
    { grade: 'S', minAccuracy: 0.95, color: '#ffd447' },
    { grade: 'A', minAccuracy: 0.85, color: '#4cf7ff' },
    { grade: 'B', minAccuracy: 0.7, color: '#b06bff' },
    { grade: 'C', minAccuracy: 0, color: '#ff5c8a' },
  ],

  /** Songs shorter than this cannot produce a playable level. */
  minSongDuration: 8,
};

/**
 * Difficulty only changes *level design*, never the physics: the same jump must
 * always clear the same obstacle, otherwise a player switching difficulty would
 * have to relearn the controls.
 *
 * `beatDensity`     — fraction of eligible beats that become obstacles.
 * `minSpacingScale` — multiplier on the physically required spacing.
 * `strongOnly`      — minimum intensity for a beat to be eligible.
 * `gapBias`         — how much more/less likely gaps are.
 */
export const DIFFICULTIES = {
  easy: {
    id: 'easy',
    label: 'Easy',
    description: 'Big gaps between obstacles, only the loudest beats.',
    beatDensity: 0.45,
    minSpacingScale: 1.45,
    strongOnly: 0.35,
    gapBias: 0.6,
  },
  normal: {
    id: 'normal',
    label: 'Normal',
    description: 'One jump per beat, mixed obstacles.',
    beatDensity: 0.7,
    minSpacingScale: 1.18,
    strongOnly: 0.12,
    gapBias: 1,
  },
  hard: {
    id: 'hard',
    label: 'Hard',
    description: 'Almost every beat is an obstacle, with tight gaps.',
    beatDensity: 0.92,
    minSpacingScale: 1.02,
    strongOnly: 0,
    gapBias: 1.35,
  },
};

/**
 * Physics-derived numbers, computed once from `GAME` so that the level
 * generator and the runner can never disagree about what is jumpable.
 */
export function deriveJumpProfile(config = GAME) {
  const { jumpVelocity, gravity, holdGravityScale, maxHoldTime, height } = config.player;
  // Worst case (full hold) airtime: base rise time plus the hold extension.
  const baseAirtime = (2 * jumpVelocity) / gravity;
  const holdAirtime = baseAirtime + maxHoldTime * (1 / holdGravityScale - 1);
  const baseHeight = (jumpVelocity * jumpVelocity) / (2 * gravity);
  const maxHeight = baseHeight + jumpVelocity * maxHoldTime * (1 / holdGravityScale - 1) * 0.5;

  return {
    airtime: baseAirtime,
    maxAirtime: holdAirtime,
    jumpHeight: baseHeight,
    maxJumpHeight: maxHeight,
    /** Horizontal distance covered by a full jump at the given scroll speed. */
    distance: baseAirtime * config.scrollSpeed,
    maxDistance: holdAirtime * config.scrollSpeed,
    /** Player standing height, handy for clearance checks. */
    playerHeight: height,
  };
}
