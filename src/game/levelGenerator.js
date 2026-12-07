/**
 * Level generation.
 *
 * A level is a pure function of the song analysis plus a difficulty and a seed.
 * The same three inputs always produce the same obstacles — that is the whole
 * contract, and it is covered by tests.
 *
 * Coordinate system
 *   x   = seconds * scrollSpeed  (world units, origin at the first frame)
 *   y   = 0 is the ground, +y is up
 *
 * Timing convention
 *   `beat.time`   is when the player should *press jump* (the musical beat,
 *                 and the moment the obstacle pulses).
 *   `obstacle.x`  is where the obstacle sits, reached half a jump later,
 *                 when the runner is at the apex of that jump.
 *   A jump therefore has to be initiated exactly on the beat to clear anything,
 *   which is what makes the game feel like it is played *with* the music.
 */

import { DIFFICULTIES, GAME, deriveJumpProfile } from '../config/gameConfig.js';
import { createRng, hashSeed } from '../utils/rng.js';
import { clamp, clamp01 } from '../utils/math.js';

export const OBSTACLE_TYPES = ['spike', 'block', 'gap', 'platform'];

export class LevelGenerationError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'LevelGenerationError';
    this.code = code;
  }
}

/**
 * Everything the generator and the runner need to agree on, derived from
 * physics. Exported so the game can display "minimum spacing" in a debug HUD.
 */
export function computeFairness(config = GAME, difficultyId = 'normal') {
  const difficulty = DIFFICULTIES[difficultyId] ?? DIFFICULTIES.normal;
  const profile = deriveJumpProfile(config);
  const apex = profile.airtime / 2;

  const jumpDistance = profile.distance * 0.92; // small safety margin
  // 2% on top of the raw airtime so a perfectly-timed jump still has room.
  const minSpacingSeconds = profile.airtime * difficulty.minSpacingScale * 1.02;

  return {
    airtime: profile.airtime,
    maxAirtime: profile.maxAirtime,
    apex,
    jumpHeight: profile.jumpHeight,
    maxJumpHeight: profile.maxJumpHeight,
    jumpDistance,
    /** Seconds the runner needs between two obstacles to land and jump again. */
    minSpacingSeconds,
    minSpacingUnits: minSpacingSeconds * config.scrollSpeed,
    /** A gap wider than this cannot be cleared even with a perfect jump. */
    maxGapWidth: Math.min(config.obstacles.gap.maxWidth, jumpDistance * 0.72),
    minGapWidth: config.obstacles.gap.minWidth,
    /** Highest platform the runner can land on. */
    maxPlatformTop: Math.min(config.obstacles.platform.maxY, profile.jumpHeight - 4),
    /** Seconds of peace at the start so the player can find the beat. */
    leadIn: 2.2,
    /** No new obstacles this close to the end. */
    tail: 1.6,
  };
}

/** Pick an obstacle type from the beat's intensity, with a little RNG. */
export function chooseObstacleType(intensity, rng, difficulty, fairness) {
  const cfg = GAME.obstacles;
  const canGap = fairness.maxGapWidth >= fairness.minGapWidth;

  // Strong beats are spikes; the rest is a weighted lottery.
  if (intensity >= cfg.spikeIntensity) return 'spike';

  const weights = {
    block: intensity >= cfg.blockIntensity ? 1.2 : 0.4,
    gap: canGap && intensity >= cfg.gapIntensity ? 0.7 * difficulty.gapBias : 0,
    platform: intensity >= cfg.platformIntensity ? 0.75 : 0.15,
  };

  return rng.weighted(Object.keys(weights), Object.values(weights));
}

/** Build one obstacle record for a beat. */
function makeObstacle(type, beat, index, fairness, config, rng) {
  const cfg = config.obstacles;
  const apex = fairness.apex;
  const arriveTime = beat.time + apex;

  const base = {
    id: index,
    type,
    /** Musical time — when to jump, and when the obstacle flashes. */
    time: beat.time,
    /** When the runner reaches it. */
    arriveTime,
    intensity: beat.intensity,
    band: beat.band ?? 'low',
  };

  switch (type) {
    case 'gap': {
      const maxWidth = Math.max(fairness.minGapWidth, fairness.maxGapWidth);
      // Wider gaps only on stronger beats.
      const span = maxWidth - fairness.minGapWidth;
      const width = fairness.minGapWidth + span * (0.35 + 0.65 * clamp01(beat.intensity));
      const centered = arriveTime;
      return {
        ...base,
        width,
        height: 0,
        x: centered * config.scrollSpeed - width / 2,
        y: 0,
        /** Ground disappears between these world x values. */
        gap: {
          start: centered * config.scrollSpeed - width / 2,
          end: centered * config.scrollSpeed + width / 2,
        },
      };
    }
    case 'platform': {
      const width = cfg.platform.width;
      const top = rng.range(cfg.platform.minY, fairness.maxPlatformTop);
      return {
        ...base,
        width,
        height: cfg.platform.height,
        x: arriveTime * config.scrollSpeed,
        y: top,
      };
    }
    case 'block': {
      const height = cfg.block.height * (0.85 + 0.3 * beat.intensity);
      return {
        ...base,
        width: cfg.block.width,
        height,
        x: arriveTime * config.scrollSpeed,
        y: 0,
      };
    }
    case 'spike':
    default: {
      const height = cfg.spike.height * (0.85 + 0.3 * beat.intensity);
      return {
        ...base,
        width: cfg.spike.width,
        height,
        x: arriveTime * config.scrollSpeed,
        y: 0,
      };
    }
  }
}

/**
 * Turn a beat list into a level.
 *
 * @param analysis  output of `analyzeAudioBuffer` (needs `beats`, `sections`,
 *                  `duration`, `bpm`).
 * @param options   { difficulty, seed, config }
 */
export function generateLevel(analysis, options = {}) {
  const difficultyId = options.difficulty ?? 'normal';
  const difficulty = DIFFICULTIES[difficultyId] ?? DIFFICULTIES.normal;
  const config = options.config ?? GAME;
  const fairness = computeFairness(config, difficultyId);

  const beats = Array.isArray(analysis?.beats) ? analysis.beats : [];
  const duration = analysis?.duration ?? 0;
  if (!(duration > 0)) {
    throw new LevelGenerationError('empty-song', 'This song has no audio to build a level from.');
  }

  const seed = options.seed ?? deriveSeed(analysis, difficultyId);
  const rng = createRng(seed);

  const obstacles = [];
  let lastCue = -Infinity;
  let lastEnd = -Infinity;

  for (const beat of beats) {
    if (beat.time < fairness.leadIn) continue;
    if (beat.time > duration - fairness.tail) continue;
    if (beat.intensity < difficulty.strongOnly) continue;

    // Fairness: the runner needs a full jump plus landing time after the
    // previous obstacle before the next one can arrive.
    const earliestCue = Math.max(lastCue + fairness.minSpacingSeconds, lastEnd + fairness.airtime * 0.45);
    if (beat.time < earliestCue) continue;

    if (!rng.chance(difficulty.beatDensity)) continue;

    const type = chooseObstacleType(beat.intensity, rng, difficulty, fairness);
    const obstacle = makeObstacle(type, beat, obstacles.length, fairness, config, rng);

    // A gap needs extra room after it: the runner lands exactly at its far edge.
    if (type === 'gap') {
      const gapEndTime = obstacle.gap.end / config.scrollSpeed;
      lastEnd = gapEndTime;
      lastCue = obstacle.time;
    } else {
      lastEnd = obstacle.x / config.scrollSpeed + 0.02;
      lastCue = obstacle.time;
    }

    obstacles.push(obstacle);
  }

  // Guarantee a readable ending: never end on a jump.
  while (obstacles.length > 0 && obstacles[obstacles.length - 1].time > duration - fairness.tail) {
    obstacles.pop();
  }

  return {
    version: 1,
    seed: typeof seed === 'number' ? seed : hashSeed(String(seed)),
    difficulty: difficulty.id,
    scrollSpeed: config.scrollSpeed,
    duration,
    bpm: analysis.bpm ?? null,
    sections: analysis.sections ?? [],
    obstacles,
    fairness,
    /** Beat cues only, handy for the HUD and the level-select preview. */
    beats,
  };
}

/** Stable fallback seed when the caller does not supply one. */
function deriveSeed(analysis, difficultyId) {
  const first = analysis.beats?.[0]?.time ?? 0;
  const last = analysis.beats?.[analysis.beats.length - 1]?.time ?? 0;
  return hashSeed(
    `${difficultyId}:${analysis.bpm ?? 'x'}:${analysis.beats?.length ?? 0}:${first}:${last}`,
  );
}

/**
 * Check a generated level against the physical limits.
 * Returns a (usually empty) list of human-readable problems.
 *
 * Used by the tests, and by `?debug` in the app to catch regressions in the
 * generator while tuning.
 */
export function validateLevel(level, config = GAME) {
  const problems = [];
  const fairness = level.fairness ?? computeFairness(config, level.difficulty);

  for (let i = 0; i < level.obstacles.length; i += 1) {
    const obstacle = level.obstacles[i];
    const previous = level.obstacles[i - 1];

    if (!OBSTACLE_TYPES.includes(obstacle.type)) {
      problems.push(`obstacle ${i}: unknown type ${obstacle.type}`);
    }

    // x must correspond to the arrival time.
    const expectedX = obstacle.arriveTime * level.scrollSpeed;
    if (Math.abs(obstacle.x - expectedX) > 1e-6 && obstacle.type !== 'gap') {
      problems.push(`obstacle ${i}: x does not match arrival time`);
    }

    if (previous) {
      const spacing = obstacle.time - previous.time;
      if (spacing < fairness.minSpacingSeconds - 1e-6) {
        problems.push(
          `obstacle ${i}: only ${spacing.toFixed(3)}s after the previous one ` +
            `(needs ${fairness.minSpacingSeconds.toFixed(3)}s)`,
        );
      }
      if (previous.type === 'gap') {
        const gapEndTime = previous.gap.end / level.scrollSpeed;
        if (obstacle.time < gapEndTime) {
          problems.push(`obstacle ${i}: starts inside the previous gap`);
        }
      }
    }

    if (obstacle.type === 'gap') {
      const width = obstacle.gap.end - obstacle.gap.start;
      if (width < fairness.minGapWidth - 1e-6) problems.push(`obstacle ${i}: gap too narrow`);
      if (width > fairness.maxGapWidth + 1e-6) problems.push(`obstacle ${i}: gap too wide`);
      if (obstacle.x < 0) problems.push(`obstacle ${i}: gap before the song starts`);
    }

    if (obstacle.type === 'platform') {
      if (obstacle.y > fairness.maxPlatformTop + 1e-6) {
        problems.push(`obstacle ${i}: platform too high to reach`);
      }
    }

    // Jump height must clear the obstacle body.
    const needed = obstacle.y + obstacle.height;
    if (needed > fairness.maxJumpHeight + 1e-6 && obstacle.type !== 'gap') {
      problems.push(`obstacle ${i}: ${obstacle.type} needs ${needed.toFixed(1)}u of jump height`);
    }
  }

  const leadInLimit = fairness.leadIn - 1e-6;
  if (level.obstacles.some((obstacle) => obstacle.time < leadInLimit)) {
    problems.push('level has an obstacle inside the lead-in');
  }

  const tailLimit = level.duration - fairness.tail + 1e-6;
  if (level.obstacles.some((obstacle) => obstacle.time > tailLimit)) {
    problems.push('level has an obstacle inside the outro');
  }

  return problems;
}

/** Ground height at a point: 0 everywhere except inside gaps. */
export function groundExistsAt(level, x) {
  for (const obstacle of level.obstacles) {
    if (obstacle.type !== 'gap') continue;
    if (x > obstacle.gap.start && x < obstacle.gap.end) return false;
  }
  return true;
}

/** How far through the song (0..1) the runner is. */
export function progressAt(level, time) {
  return clamp01(time / Math.max(1e-6, level.duration));
}

/** Small helper used by the UI to place obstacle markers on the waveform. */
export function obstacleMarkerPositions(level) {
  return level.obstacles.map((obstacle) => ({
    type: obstacle.type,
    x: clamp01(obstacle.time / Math.max(1e-6, level.duration)),
    intensity: clamp(obstacle.intensity, 0, 1),
  }));
}
