/**
 * Collision helpers.
 *
 * The world is deliberately simple: a flat ground line, holes in it, and
 * rectangular obstacles / ledges. Everything is expressed in world units so
 * the renderer and the physics agree without a conversion step.
 */

import { GAME } from '../config/gameConfig.js';

const EPSILON = 1e-6;

/** True when the ground exists at world x (i.e. x is not inside a gap). */
export function groundExistsAt(level, x) {
  for (const obstacle of level.obstacles) {
    if (obstacle.type !== 'gap') continue;
    if (x > obstacle.gap.start && x < obstacle.gap.end) return false;
  }
  return true;
}

/**
 * Height the runner can stand on at `x`, given where its feet currently are.
 * Returns `-Infinity` over a gap.
 *
 * A platform only supports the runner when it arrives from above; running
 * into its side is a collision instead.
 */
export function supportHeightAt(level, x, feetY, config = GAME) {
  // `config` exists so callers can inject custom physics in tests.
  const halfWidth = config.player.width / 2;
  let height = groundExistsAt(level, x) ? 0 : -Infinity;

  for (const obstacle of level.obstacles) {
    if (obstacle.type !== 'platform') continue;
    const left = obstacle.x - obstacle.width / 2;
    const right = obstacle.x + obstacle.width / 2;
    // A little grace on both edges keeps landings from feeling pixel-perfect.
    if (x < left - halfWidth * 0.5 || x > right + halfWidth * 0.5) continue;
    if (feetY >= obstacle.y - 10) height = Math.max(height, obstacle.y);
  }

  return height;
}

/** Axis-aligned box overlap with a small forgiving inset. */
function overlaps(a, b, inset = 0) {
  return (
    a.x + a.w / 2 > b.x - b.w / 2 + inset &&
    a.x - a.w / 2 < b.x + b.w / 2 - inset &&
    a.y + a.h > b.y + inset &&
    a.y < b.y + b.h - inset
  );
}

/**
 * The obstacle the player's body is currently inside, if any.
 * `box` is { x, y, w, h } with x = centre, y = bottom.
 */
export function solidCollision(level, box) {
  for (const obstacle of level.obstacles) {
    // Gaps are holes, and platforms are one-way ledges: neither can kill you
    // from the side, only the ground-level obstacles can.
    if (obstacle.type === 'gap' || obstacle.type === 'platform') continue;

    const obstacleBox = {
      x: obstacle.x,
      y: obstacle.y,
      w: obstacle.width,
      h: obstacle.height,
    };

    const inset = obstacle.type === 'spike' ? 6 : 3;
    if (overlaps(box, obstacleBox, inset)) return obstacle;
  }
  return null;
}

/** Nearest obstacle ahead of `time`, used for HUD previews. */
export function nextObstacle(level, time) {
  for (const obstacle of level.obstacles) {
    if (obstacle.arriveTime >= time) return obstacle;
  }
  return null;
}

/** Which musical section is playing at `time`. */
export function sectionAt(level, time) {
  const sections = level.sections ?? [];
  for (const section of sections) {
    if (time >= section.start && time < section.end) return section;
  }
  return sections[sections.length - 1] ?? null;
}

/** Songs are finite; when the clock passes the duration the run is complete. */
export function isFinished(level, time) {
  return time >= level.duration - EPSILON;
}
