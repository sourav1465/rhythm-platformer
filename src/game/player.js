/**
 * The runner.
 *
 * Horizontal position is *not* integrated here: the game sets `x` from the
 * audio clock (`time * scrollSpeed`). Only the vertical axis is physics, which
 * is what makes the jump timing line up with the music even after a frame
 * hitch.
 */

import { GAME } from '../config/gameConfig.js';
import { clamp } from '../utils/math.js';
import { solidCollision, supportHeightAt } from './world.js';

const PLAYER_STATE = {
  RUNNING: 'running',
  AIRBORNE: 'airborne',
  DEAD: 'dead',
};

export class Player {
  constructor(config = GAME) {
    this.config = config;
    this.reset();
  }

  reset() {
    this.x = 0;
    this.y = 0;
    this.vy = 0;
    this.previousY = 0;
    this.onGround = true;
    this.jumping = false;
    this.holding = false;
    this.holdTime = 0;
    this.state = PLAYER_STATE.RUNNING;
    this.squash = 1;
    this.alive = true;
    /** Set on the frame a jump starts, read by the renderer. */
    this.justJumped = false;
    this.justLanded = false;
    this.coyote = 0;
  }

  get height() {
    return this.config.player.height;
  }

  get width() {
    return this.config.player.width;
  }

  /** Collision box in world units. */
  get box() {
    return { x: this.x, y: this.y, w: this.width, h: this.height };
  }

  /** Called on key/pointer down. Returns true when a jump actually started. */
  press() {
    if (!this.alive) return false;
    if (this.onGround || this.coyote > 0) {
      this.vy = this.config.player.jumpVelocity;
      this.onGround = false;
      this.jumping = true;
      this.holding = true;
      this.holdTime = 0;
      this.coyote = 0;
      this.squash = this.config.player.stretchOnJump;
      this.justJumped = true;
      return true;
    }
    // Buffered hold: pressing mid-air arms the hold for the next jump.
    this.holding = true;
    return false;
  }

  release() {
    this.holding = false;
    if (this.jumping && this.vy > 0) {
      // Cut the hop short — but never below the height every obstacle needs,
      // otherwise a quick tap would be an unfair death.
      const { cutMultiplier, cutFloor, jumpVelocity } = this.config.player;
      this.vy = Math.max(this.vy * cutMultiplier, jumpVelocity * cutFloor);
      this.jumping = false;
    }
  }

  update(dt, level) {
    this.justJumped = false;
    this.justLanded = false;
    if (!this.alive) return null;

    const cfg = this.config.player;
    let event = null;

    this.previousY = this.y;
    this.coyote = Math.max(0, this.coyote - dt);

    if (!this.onGround) {
      let gravity = cfg.gravity;
      if (this.holding && this.jumping && this.holdTime < cfg.maxHoldTime && this.vy > 0) {
        gravity *= cfg.holdGravityScale;
        this.holdTime += dt;
      }
      this.vy -= gravity * dt;
      this.vy = Math.max(this.vy, -cfg.maxFallSpeed);
      this.y += this.vy * dt;
    }

    // Spin the squash back towards 1 (the renderer adds its own motion).
    this.squash += (1 - this.squash) * Math.min(1, dt * 12);

    const support = supportHeightAt(level, this.x, this.y, this.config);

    if (this.vy <= 0 && support !== -Infinity) {
      const crossing = this.previousY >= support - 1 && this.y <= support + 1;
      if (crossing) {
        const wasAirborne = !this.onGround;
        this.y = support;
        this.vy = 0;
        this.onGround = true;
        this.jumping = false;
        this.state = PLAYER_STATE.RUNNING;
        if (wasAirborne) {
          this.squash = this.config.player.squashOnLand;
          this.justLanded = true;
          event = 'land';
        }
      }
    }

    if (support === -Infinity && this.onGround) {
      // Walked off the edge of a hole: start falling, with a little coyote time.
      this.onGround = false;
      this.coyote = cfg.coyoteTime ?? 0;
      event = 'edge';
    }

    if (!this.onGround) this.state = PLAYER_STATE.AIRBORNE;

    // Death: fell into a gap, or ran into something solid.
    if (this.y < -this.height * 6) {
      this.die();
      return 'fell';
    }

    const hit = solidCollision(level, this.box);
    if (hit) {
      this.die();
      return { kind: 'hit', obstacle: hit };
    }

    return event;
  }

  die() {
    this.alive = false;
    this.state = PLAYER_STATE.DEAD;
    this.onGround = false;
  }

  /** Keep x in sync with the audio clock without teleporting the physics. */
  setX(x) {
    this.x = x;
  }

  /** Visual height above the ground, clamped for the camera. */
  get visualY() {
    return clamp(this.y, -300, 600);
  }
}
