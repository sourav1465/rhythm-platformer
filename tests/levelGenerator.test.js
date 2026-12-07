import { describe, expect, it } from 'vitest';
import {
  computeFairness,
  generateLevel,
  LevelGenerationError,
  OBSTACLE_TYPES,
  validateLevel,
} from '../src/game/levelGenerator.js';
import { GAME, DIFFICULTIES, deriveJumpProfile } from '../src/config/gameConfig.js';

/** A believable 2-minute, 120 BPM analysis at varying intensities. */
function makeAnalysis({ bpm = 120, duration = 60, intensity = 0.7 } = {}) {
  const period = 60 / bpm;
  const beats = [];
  for (let time = 0.5; time < duration - 0.5; time += period) {
    // Alternate strong kicks and weaker off-beats, as a real song would.
    const strong = Math.round(time / period) % 2 === 0;
    beats.push({
      time: Number(time.toFixed(3)),
      intensity: strong ? intensity : Math.max(0.15, intensity - 0.35),
      band: 'low',
    });
  }
  return {
    duration,
    bpm,
    bpmConfidence: 0.9,
    beats,
    sections: [
      { start: 0, end: duration / 2, type: 'verse', energy: 1 },
      { start: duration / 2, end: duration, type: 'chorus', energy: 1.3 },
    ],
    waveform: new Float32Array(64),
    noBeats: false,
  };
}

describe('jump profile', () => {
  it('derives a sane airtime and jump height from physics', () => {
    const profile = deriveJumpProfile(GAME);
    expect(profile.airtime).toBeGreaterThan(0.3);
    expect(profile.airtime).toBeLessThan(0.8);
    expect(profile.jumpHeight).toBeGreaterThan(GAME.obstacles.block.height);
    expect(profile.maxJumpHeight).toBeGreaterThan(profile.jumpHeight);
  });

  it('scales distance with scroll speed', () => {
    const slow = deriveJumpProfile({ ...GAME, scrollSpeed: 200 });
    const fast = deriveJumpProfile({ ...GAME, scrollSpeed: 400 });
    expect(fast.distance).toBeCloseTo(slow.distance * 2, 5);
  });
});

describe('generateLevel', () => {
  it('is deterministic for the same song, difficulty and seed', () => {
    const analysis = makeAnalysis();
    const a = generateLevel(analysis, { difficulty: 'normal', seed: 'abc' });
    const b = generateLevel(analysis, { difficulty: 'normal', seed: 'abc' });
    expect(b.obstacles).toEqual(a.obstacles);
    expect(b.seed).toBe(a.seed);
  });

  it('produces a different level for a different seed', () => {
    const analysis = makeAnalysis();
    const a = generateLevel(analysis, { difficulty: 'normal', seed: 'one' });
    const b = generateLevel(analysis, { difficulty: 'normal', seed: 'two' });
    expect(JSON.stringify(a.obstacles)).not.toBe(JSON.stringify(b.obstacles));
  });

  it('gives every difficulty a fair level', () => {
    const analysis = makeAnalysis();
    for (const difficulty of Object.keys(DIFFICULTIES)) {
      for (const seed of ['a', 'b', 'c', 'd']) {
        const level = generateLevel(analysis, { difficulty, seed });
        expect(validateLevel(level)).toEqual([]);
      }
    }
  });

  it('makes Hard denser than Normal, and Normal denser than Easy', () => {
    const analysis = makeAnalysis();
    const counts = Object.keys(DIFFICULTIES).map(
      (difficulty) => generateLevel(analysis, { difficulty, seed: 'density' }).obstacles.length,
    );
    const [easy, normal, hard] = counts;
    expect(normal).toBeGreaterThan(easy);
    expect(hard).toBeGreaterThanOrEqual(normal);
  });

  it('keeps obstacles physically spaced', () => {
    const analysis = makeAnalysis({ bpm: 150, duration: 90 });
    const level = generateLevel(analysis, { difficulty: 'hard', seed: 'tight' });
    const fairness = computeFairness(GAME, 'hard');
    for (let i = 1; i < level.obstacles.length; i += 1) {
      const gap = level.obstacles[i].time - level.obstacles[i - 1].time;
      expect(gap).toBeGreaterThanOrEqual(fairness.minSpacingSeconds - 1e-6);
    }
  });

  it('never places obstacles in the lead-in or the outro', () => {
    const analysis = makeAnalysis({ duration: 45 });
    for (const difficulty of Object.keys(DIFFICULTIES)) {
      const level = generateLevel(analysis, { difficulty, seed: 'edges' });
      const fairness = level.fairness;
      for (const obstacle of level.obstacles) {
        expect(obstacle.time).toBeGreaterThanOrEqual(fairness.leadIn);
        expect(obstacle.time).toBeLessThanOrEqual(level.duration - fairness.tail);
      }
    }
  });

  it('places obstacles half a jump after their beat', () => {
    const analysis = makeAnalysis();
    const level = generateLevel(analysis, { difficulty: 'normal', seed: 'apex' });
    const apex = deriveJumpProfile(GAME).airtime / 2;
    for (const obstacle of level.obstacles) {
      expect(obstacle.arriveTime).toBeCloseTo(obstacle.time + apex, 5);
      if (obstacle.type !== 'gap') {
        expect(obstacle.x).toBeCloseTo(obstacle.arriveTime * level.scrollSpeed, 5);
      }
    }
  });

  it('clamps gaps to a jumpable width', () => {
    const analysis = makeAnalysis({ intensity: 0.4, bpm: 100, duration: 90 });
    const level = generateLevel(analysis, { difficulty: 'normal', seed: 'gaps' });
    const gaps = level.obstacles.filter((obstacle) => obstacle.type === 'gap');
    expect(gaps.length).toBeGreaterThan(0);
    for (const gap of gaps) {
      const width = gap.gap.end - gap.gap.start;
      expect(width).toBeLessThanOrEqual(level.fairness.maxGapWidth + 1e-6);
      expect(width).toBeGreaterThanOrEqual(level.fairness.minGapWidth - 1e-6);
    }
  });

  it('keeps platform tops reachable', () => {
    const analysis = makeAnalysis();
    const level = generateLevel(analysis, { difficulty: 'normal', seed: 'platforms' });
    for (const platform of level.obstacles.filter((o) => o.type === 'platform')) {
      expect(platform.y).toBeLessThanOrEqual(level.fairness.maxPlatformTop + 1e-6);
    }
  });

  it('uses only known obstacle types', () => {
    const analysis = makeAnalysis({ duration: 120 });
    const level = generateLevel(analysis, { difficulty: 'hard', seed: 'types' });
    for (const obstacle of level.obstacles) expect(OBSTACLE_TYPES).toContain(obstacle.type);
  });

  it('returns an empty but valid level when no beats were detected', () => {
    const level = generateLevel({ ...makeAnalysis(), beats: [], bpm: null }, { seed: 'none' });
    expect(level.obstacles).toEqual([]);
    expect(validateLevel(level)).toEqual([]);
  });

  it('rejects a song without a duration', () => {
    expect(() => generateLevel({ beats: [] })).toThrow(LevelGenerationError);
  });

  it('stays fair when the world scrolls faster', () => {
    const config = { ...GAME, scrollSpeed: 460 };
    const analysis = makeAnalysis({ bpm: 140, duration: 70 });
    const level = generateLevel(analysis, { difficulty: 'hard', seed: 'fast', config });
    expect(validateLevel(level, config)).toEqual([]);
    // Faster scroll means fewer obstacles fit in the same song.
    const standard = generateLevel(analysis, { difficulty: 'hard', seed: 'fast' });
    expect(level.obstacles.length).toBeLessThanOrEqual(standard.obstacles.length);
  });
});

describe('validateLevel', () => {
  it('catches obstacles that are too close together', () => {
    const analysis = makeAnalysis();
    const level = generateLevel(analysis, { difficulty: 'normal', seed: 'broken' });
    // Copy the first obstacle right on top of the second one.
    const broken = { ...level, obstacles: level.obstacles.slice(0, 2).map((o) => ({ ...o })) };
    broken.obstacles[1] = { ...broken.obstacles[0], time: broken.obstacles[0].time + 0.05 };
    expect(validateLevel(broken).length).toBeGreaterThan(0);
  });

  it('catches gaps that are too wide', () => {
    const analysis = makeAnalysis();
    const level = generateLevel(analysis, { difficulty: 'normal', seed: 'wide' });
    const gap = level.obstacles.find((obstacle) => obstacle.type === 'gap');
    const patched = {
      ...level,
      obstacles: [
        {
          ...gap,
          gap: { start: gap.gap.start, end: gap.gap.start + 900 },
        },
      ],
    };
    expect(validateLevel(patched).join(' ')).toMatch(/gap too wide/);
  });
});
