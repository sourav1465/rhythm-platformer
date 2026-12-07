/**
 * Judgement and scoring.
 *
 * Timing is judged the way rhythm games do it: a jump is compared with the
 * *musical* beat it was meant for, not with the frame the obstacle touched the
 * player. Windows live in the config so they can be tuned without touching the
 * rules.
 */

import { GAME } from '../config/gameConfig.js';

export const JUDGEMENT = {
  PERFECT: 'perfect',
  GOOD: 'good',
  MISS: 'miss',
};

export function gradeForOffset(offset, config = GAME) {
  const distance = Math.abs(offset);
  if (distance <= config.timing.perfect) return JUDGEMENT.PERFECT;
  if (distance <= config.timing.good) return JUDGEMENT.GOOD;
  return JUDGEMENT.MISS;
}

export function multiplierForCombo(combo, config = GAME) {
  let multiplier = config.scoring.comboSteps[0][1];
  for (const [threshold, value] of config.scoring.comboSteps) {
    if (combo >= threshold) multiplier = value;
  }
  return multiplier;
}

export class ScoreKeeper {
  constructor(config = GAME) {
    this.config = config;
    this.reset();
  }

  reset() {
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.perfect = 0;
    this.good = 0;
    this.miss = 0;
    this.judged = 0;
    this.freeJumps = 0;
    /** Set when the player died, for the results screen. */
    this.died = false;
    this.finished = false;
  }

  get multiplier() {
    return multiplierForCombo(this.combo, this.config);
  }

  get accuracy() {
    // No judged notes yet is not a perfect run: report zero.
    if (this.judged === 0) return 0;
    return (this.perfect + this.good * 0.6) / this.judged;
  }

  get totalJudged() {
    return this.perfect + this.good + this.miss;
  }

  /**
   * Attach the current jump to the closest unjudged obstacle.
   * Returns that obstacle, or null when the jump hit nothing (a "free" jump).
   */
  noteJump(time, level) {
    let best = null;
    let bestDistance = Infinity;

    for (const obstacle of level.obstacles) {
      if (obstacle.judged) continue;
      const distance = Math.abs(time - obstacle.time);
      if (distance <= this.config.timing.ignore && distance < bestDistance) {
        best = obstacle;
        bestDistance = distance;
      }
    }

    if (!best) {
      this.freeJumps += 1;
      return null;
    }

    best.judged = true;
    best.timingOffset = time - best.time;
    return best;
  }

  /**
   * Score an obstacle the runner has just passed.
   * `offset` is the jump time minus the beat time (seconds).
   */
  judge(offset, alreadyJudged = true) {
    const grade = alreadyJudged ? gradeForOffset(offset ?? Infinity, this.config) : JUDGEMENT.MISS;

    this.judged += 1;

    if (grade === JUDGEMENT.MISS) {
      this.miss += 1;
      this.combo = 0;
      return { grade, points: 0, combo: 0, multiplier: 1 };
    }

    if (grade === JUDGEMENT.PERFECT) this.perfect += 1;
    else this.good += 1;

    this.combo += 1;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    const multiplier = this.multiplier;
    const base =
      grade === JUDGEMENT.PERFECT ? this.config.scoring.perfect : this.config.scoring.good;
    const points = Math.round(base * multiplier);
    this.score += points;

    return { grade, points, combo: this.combo, multiplier };
  }

  /** Called when the song ends without a death. */
  complete(duration) {
    this.finished = true;
    const bonus = Math.round(duration * this.config.scoring.completionBonusPerSecond);
    this.score += bonus;
    return bonus;
  }

  /** Preserve the score at death, minus any penalty. */
  registerDeath() {
    this.died = true;
    this.score = Math.max(0, this.score - this.config.scoring.deathPenalty);
    return this.score;
  }

  /** S/A/B/C from accuracy, with a small score requirement for S. */
  getGrade() {
    for (const entry of this.config.grades) {
      if (this.accuracy >= entry.minAccuracy) return entry;
    }
    return this.config.grades[this.config.grades.length - 1];
  }

  snapshot() {
    const grade = this.getGrade();
    return {
      score: this.score,
      accuracy: this.accuracy,
      combo: this.combo,
      maxCombo: this.maxCombo,
      perfect: this.perfect,
      good: this.good,
      miss: this.miss,
      judged: this.judged,
      grade: grade.grade,
      gradeColor: grade.color,
      died: this.died,
      finished: this.finished,
    };
  }
}
