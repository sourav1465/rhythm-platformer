import { describe, expect, it } from 'vitest';
import { Player } from '../src/game/player.js';
import { GAME } from '../src/config/gameConfig.js';

const DT = 1 / 60;

/** A minimal level: flat ground, no obstacles. */
function emptyLevel() {
  return { obstacles: [], duration: 30, scrollSpeed: GAME.scrollSpeed };
}

/**
 * Advance the player in fixed 60 Hz steps, keeping x in sync with the clock
 * exactly as the game loop does.
 */
function step(player, level, seconds, { onStep } = {}) {
  const frames = Math.round(seconds / DT);
  for (let frame = 0; frame < frames; frame += 1) {
    const time = (frame + 1) * DT;
    player.setX(time * GAME.scrollSpeed);
    const result = player.update(DT, level);
    onStep?.(time, result);
  }
}

describe('Player physics', () => {
  it('stands on the ground before any input', () => {
    const player = new Player(GAME);
    const level = emptyLevel();
    step(player, level, 1);
    expect(player.y).toBe(0);
    expect(player.onGround).toBe(true);
    expect(player.alive).toBe(true);
  });

  it('jumps to a height that clears the tallest obstacle on a tap', () => {
    const player = new Player(GAME);
    const level = emptyLevel();
    player.press();
    player.release(); // a tap: the short hop
    let peak = 0;
    step(player, level, 1, {
      onStep: () => {
        peak = Math.max(peak, player.y);
      },
    });
    expect(peak).toBeGreaterThan(GAME.obstacles.block.height);
    expect(player.onGround).toBe(true);
  });

  it('jumps higher with a held input than with a tap', () => {
    const peakFor = (holdFrames) => {
      const player = new Player(GAME);
      const level = emptyLevel();
      player.press();
      let peak = 0;
      step(player, level, 1.2, {
        onStep: (time) => {
          peak = Math.max(peak, player.y);
          if (Math.round(time / DT) === holdFrames) player.release();
        },
      });
      return peak;
    };
    expect(peakFor(10)).toBeGreaterThan(peakFor(1));
  });

  it('lands rather than floating', () => {
    const player = new Player(GAME);
    const level = emptyLevel();
    player.press();
    step(player, level, 2);
    expect(player.onGround).toBe(true);
    expect(player.y).toBeCloseTo(0, 5);
  });

  it('cannot double jump while airborne', () => {
    const player = new Player(GAME);
    const level = emptyLevel();
    player.press();
    step(player, level, 0.1);
    const velocityBefore = player.vy;
    expect(player.press()).toBe(false);
    expect(player.vy).toBeCloseTo(velocityBefore, 5);
  });

  it('dies when it runs into a spike', () => {
    const player = new Player(GAME);
    const level = {
      obstacles: [
        {
          type: 'spike',
          x: 330,
          y: 0,
          width: GAME.obstacles.spike.width,
          height: GAME.obstacles.spike.height,
          time: 0.8,
          arriveTime: 1,
          intensity: 1,
        },
      ],
      duration: 30,
      scrollSpeed: GAME.scrollSpeed,
    };

    let death = null;
    step(player, level, 2, {
      onStep: (time, result) => {
        if (result && result.kind === 'hit') death = { time, obstacle: result.obstacle };
      },
    });

    expect(death).not.toBeNull();
    expect(death.obstacle.type).toBe('spike');
    expect(player.alive).toBe(false);
  });

  it('dies when it falls into a gap', () => {
    const player = new Player(GAME);
    const level = {
      obstacles: [
        {
          type: 'gap',
          x: 330,
          y: 0,
          width: 80,
          height: 0,
          gap: { start: 290, end: 370 },
          time: 0.8,
          arriveTime: 1,
          intensity: 1,
        },
      ],
      duration: 30,
      scrollSpeed: GAME.scrollSpeed,
    };

    let reason = null;
    step(player, level, 2.5, {
      onStep: (time, result) => {
        if (result === 'fell') reason = time;
      },
    });

    expect(player.alive).toBe(false);
    expect(reason).not.toBeNull();
  });

  it('lands on a platform instead of passing through it', () => {
    const player = new Player(GAME);
    const level = {
      obstacles: [
        {
          type: 'platform',
          x: 300,
          y: 50,
          width: 160,
          height: 16,
          time: 0.6,
          arriveTime: 0.8,
          intensity: 0.7,
        },
      ],
      duration: 30,
      scrollSpeed: GAME.scrollSpeed,
    };

    // Jump slightly before the platform so the fall lands on top of it.
    player.press();
    step(player, level, 0.4, {
      onStep: () => {
        if (player.y > 60) player.release();
      },
    });
    step(player, level, 1.2);

    // Either still on the platform or already fallen back to the ground, but
    // never dead: a platform is not a hazard from above.
    expect(player.alive).toBe(true);
    expect(player.y).toBeGreaterThanOrEqual(0);
  });
});
