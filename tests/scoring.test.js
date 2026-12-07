import { describe, expect, it } from 'vitest';
import { ScoreKeeper, gradeForOffset, multiplierForCombo, JUDGEMENT } from '../src/game/scoring.js';
import { GAME } from '../src/config/gameConfig.js';

/** Obstacles whose cue times are one second apart. */
function levelWithCues(...cues) {
  return {
    obstacles: cues.map((time, index) => ({
      id: index,
      type: 'spike',
      time,
      arriveTime: time + 0.2,
      intensity: 0.8,
    })),
  };
}

describe('timing windows', () => {
  it('grades offsets inside the perfect window as perfect', () => {
    expect(gradeForOffset(0)).toBe(JUDGEMENT.PERFECT);
    expect(gradeForOffset(GAME.timing.perfect)).toBe(JUDGEMENT.PERFECT);
    expect(gradeForOffset(-GAME.timing.perfect)).toBe(JUDGEMENT.PERFECT);
  });

  it('grades offsets just outside perfect as good', () => {
    expect(gradeForOffset(GAME.timing.perfect + 0.01)).toBe(JUDGEMENT.GOOD);
    expect(gradeForOffset(-(GAME.timing.good - 0.001))).toBe(JUDGEMENT.GOOD);
  });

  it('grades anything outside the good window as a miss', () => {
    expect(gradeForOffset(GAME.timing.good + 0.01)).toBe(JUDGEMENT.MISS);
    expect(gradeForOffset(Infinity)).toBe(JUDGEMENT.MISS);
  });
});

describe('combo multiplier', () => {
  it('steps up with the combo', () => {
    expect(multiplierForCombo(0)).toBe(1);
    expect(multiplierForCombo(5)).toBeGreaterThan(multiplierForCombo(4));
    expect(multiplierForCombo(50)).toBeGreaterThan(multiplierForCombo(30));
  });

  it('never decreases as the combo grows', () => {
    let previous = 0;
    for (let combo = 0; combo <= 60; combo += 1) {
      const multiplier = multiplierForCombo(combo);
      expect(multiplier).toBeGreaterThanOrEqual(previous);
      previous = multiplier;
    }
  });
});

describe('ScoreKeeper', () => {
  it('attaches a jump to the nearest unjudged obstacle', () => {
    const score = new ScoreKeeper(GAME);
    const level = levelWithCues(2, 3, 4);
    const target = score.noteJump(3.02, level);
    expect(target.time).toBe(3);
    expect(target.judged).toBe(true);
  });

  it('does not judge the same obstacle twice', () => {
    const score = new ScoreKeeper(GAME);
    const level = levelWithCues(2);
    expect(score.noteJump(2.01, level).time).toBe(2);
    expect(score.noteJump(2.03, level)).toBeNull();
  });

  it('ignores jumps with no obstacle nearby', () => {
    const score = new ScoreKeeper(GAME);
    const level = levelWithCues(2);
    expect(score.noteJump(5, level)).toBeNull();
    expect(score.freeJumps).toBe(1);
  });

  it('scores a perfect with the combo multiplier and raises accuracy', () => {
    const score = new ScoreKeeper(GAME);
    const result = score.judge(0.01);
    expect(result.grade).toBe(JUDGEMENT.PERFECT);
    expect(result.points).toBe(GAME.scoring.perfect);
    expect(score.combo).toBe(1);
    expect(score.accuracy).toBe(1);
  });

  it('weights a good lower than a perfect', () => {
    const score = new ScoreKeeper(GAME);
    const good = score.judge(GAME.timing.good - 0.01);
    expect(good.grade).toBe(JUDGEMENT.GOOD);
    expect(good.points).toBeLessThan(GAME.scoring.perfect);
    expect(score.accuracy).toBeCloseTo(0.6, 5);
  });

  it('resets the combo on a miss', () => {
    const score = new ScoreKeeper(GAME);
    score.judge(0);
    score.judge(0);
    expect(score.combo).toBe(2);
    score.judge(GAME.timing.good + 0.05);
    expect(score.combo).toBe(0);
    expect(score.miss).toBe(1);
  });

  it('reports zero accuracy before anything is judged', () => {
    const score = new ScoreKeeper(GAME);
    expect(score.accuracy).toBe(0);
    expect(score.getGrade().grade).toBe('C');
  });

  it('tracks the maximum combo across resets', () => {
    const score = new ScoreKeeper(GAME);
    for (let i = 0; i < 6; i += 1) score.judge(0);
    score.judge(1);
    for (let i = 0; i < 3; i += 1) score.judge(0);
    expect(score.maxCombo).toBe(6);
    expect(score.combo).toBe(3);
  });

  it('applies the completion bonus once the song ends', () => {
    const score = new ScoreKeeper(GAME);
    score.judge(0);
    const before = score.score;
    const bonus = score.complete(120);
    expect(bonus).toBeGreaterThan(0);
    expect(score.score).toBe(before + bonus);
    expect(score.finished).toBe(true);
  });

  it('produces a stable snapshot for the results screen', () => {
    const score = new ScoreKeeper(GAME);
    score.judge(0);
    score.judge(GAME.timing.good - 0.01);
    const snapshot = score.snapshot();
    expect(snapshot).toMatchObject({
      perfect: 1,
      good: 1,
      miss: 0,
      judged: 2,
      grade: 'B',
      died: false,
    });
    expect(snapshot.accuracy).toBeCloseTo(0.8, 5);
  });
});
