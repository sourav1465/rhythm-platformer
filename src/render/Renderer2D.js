/**
 * Canvas 2D fallback renderer.
 *
 * Used when WebGL is unavailable (old hardware, a blocklisted driver, a
 * headless environment). It draws the same world with the same palette, but
 * without shaders, bloom or post-processing. The game stays fully playable and
 * the HUD tells the player why it looks simpler.
 */

import { GAME } from '../config/gameConfig.js';
import { QUALITY, VISUAL, COMBO_COLORS } from '../config/visualConfig.js';
import { PaletteState } from './palette.js';
import { comboColorIndex } from './trail.js';
import { clamp01 } from '../utils/math.js';

const VIEW_HEIGHT = GAME.viewHeight;

export class Renderer2D {
  constructor(canvas, { quality = 'medium', settings = {} } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.settings = settings;
    this.qualityName = QUALITY[quality] ? quality : 'medium';
    this.palette = new PaletteState();
    this.level = null;
    this.time = 0;
    this.shake = 0;
    this.flash = 0;
    this.flashColor = '#ffffff';
    this.invert = 0;
    this.trailPoints = [];
    this.rings = [];
    this.isFallback = true;
    this.resize();
  }

  setQuality(name) {
    this.qualityName = QUALITY[name] ? name : 'medium';
  }

  applySettings(settings = {}) {
    this.settings = settings;
  }

  setLevel(level) {
    this.level = level;
    this.trailPoints = [];
    this.rings = [];
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = this.canvas.clientWidth || window.innerWidth;
    const height = this.canvas.clientHeight || window.innerHeight;
    this.canvas.width = Math.floor(width * dpr);
    this.canvas.height = Math.floor(height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.width = width;
    this.height = height;
    this.scale = height / VIEW_HEIGHT;
    this.viewWidth = width / this.scale;
  }

  worldToScreen(x, y, cameraX) {
    return {
      x: (x - cameraX) * this.scale + this.width * GAME.playerScreenX,
      y: this.height * (1 - GAME.groundScreenY) - y * this.scale,
    };
  }

  render(dt, ctx) {
    const { game, audio, mode = 'game', settings = this.settings } = ctx;
    this.time += dt;
    const values = audio ?? { bass: 0, beatPulse: 0 };
    const beat = values.beatPulse ?? 0;
    const bass = values.bass ?? 0;

    const section = game?.currentSection ?? (mode === 'title' ? 'intro' : 'verse');
    this.palette.setTarget(section);
    const palette = this.palette.update(dt);

    const cameraX = (game?.player?.x ?? 0) - this.viewWidth * (0.5 - GAME.playerScreenX);
    const shake = settings.shake === false || settings.reducedEffects ? 0 : this.shake;
    this.shake = Math.max(0, this.shake - dt * 60);

    const c = this.ctx;
    c.save();
    c.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);

    this.drawBackground(palette, beat, bass);
    this.drawGround(palette, cameraX, beat);
    this.drawObstacles(palette, cameraX, beat);
    this.drawPlayer(game, palette, cameraX, beat, bass);
    this.drawRings();
    c.restore();

    if (this.flash > 0 && settings.flashing !== false) {
      c.fillStyle = this.flashColor;
      c.globalAlpha = this.flash * 0.6;
      c.fillRect(0, 0, this.width, this.height);
      c.globalAlpha = 1;
    }
    if (this.invert > 0) {
      c.fillStyle = `rgba(255,255,255,${this.invert * 0.25})`;
      c.fillRect(0, 0, this.width, this.height);
    }
    this.flash = Math.max(0, this.flash - dt * 3);
    this.invert = Math.max(0, this.invert - dt * 2.4);
  }

  drawBackground(palette, beat, bass) {
    const c = this.ctx;
    const horizon = this.height * (1 - GAME.groundScreenY);
    const gradient = c.createLinearGradient(0, 0, 0, horizon);
    gradient.addColorStop(0, '#05000f');
    gradient.addColorStop(0.65, palette.haze);
    gradient.addColorStop(1, palette.sky);
    c.fillStyle = gradient;
    c.fillRect(0, 0, this.width, horizon);

    // Sun.
    const sunX = this.width * 0.5;
    const sunY = horizon * 0.62;
    const radius = this.height * 0.16;
    const sun = c.createRadialGradient(sunX, sunY, radius * 0.2, sunX, sunY, radius);
    sun.addColorStop(0, palette.sun);
    sun.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = sun;
    c.beginPath();
    c.arc(sunX, sunY, radius, 0, Math.PI * 2);
    c.fill();

    // Skyline layers.
    for (let layer = 0; layer < 3; layer += 1) {
      const base = horizon * (1 - 0.02 * layer);
      const height = this.height * (0.05 + layer * 0.03);
      c.fillStyle = `rgba(10, 2, 30, ${0.55 + layer * 0.15})`;
      c.beginPath();
      c.moveTo(0, base);
      const step = 26 + layer * 12;
      for (let x = 0; x <= this.width + step; x += step) {
        const seed = Math.sin(Math.floor(x / step) * 12.9 + layer * 31.7) * 0.5 + 0.5;
        const top = base - height * (0.4 + seed) - bass * 10 * (layer + 1);
        c.lineTo(x, top);
        c.lineTo(x + step, top);
      }
      c.lineTo(this.width, base);
      c.closePath();
      c.fill();
    }

    // Horizon glow.
    const glow = c.createLinearGradient(0, horizon - 40, 0, horizon + 40);
    glow.addColorStop(0, 'rgba(0,0,0,0)');
    glow.addColorStop(0.5, palette.grid);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    c.globalAlpha = 0.25 + beat * 0.5;
    c.fillStyle = glow;
    c.fillRect(0, horizon - 40, this.width, 80);
    c.globalAlpha = 1;

    // Perspective grid below the horizon.
    c.strokeStyle = palette.grid;
    c.globalAlpha = 0.35;
    c.lineWidth = 1;
    const vanishingX = this.width * 0.5;
    for (let i = -14; i <= 14; i += 1) {
      c.beginPath();
      c.moveTo(vanishingX + i * 12, horizon);
      c.lineTo(vanishingX + i * this.width * 0.18, this.height);
      c.stroke();
    }
    for (let i = 1; i < 12; i += 1) {
      const t = i / 12;
      const y = horizon + Math.pow(t, 2.2) * (this.height - horizon);
      c.globalAlpha = 0.25 * (1 - t * 0.6);
      c.beginPath();
      c.moveTo(0, y);
      c.lineTo(this.width, y);
      c.stroke();
    }
    c.globalAlpha = 1;
  }

  drawGround(palette, cameraX, beat) {
    const c = this.ctx;
    const y = this.height * (1 - GAME.groundScreenY);
    c.fillStyle = '#05000f';
    c.fillRect(0, y, this.width, this.height - y);
    c.strokeStyle = palette.grid;
    c.lineWidth = 2 + beat * 2;
    c.globalAlpha = 0.9;
    c.beginPath();
    c.moveTo(0, y);
    c.lineTo(this.width, y);
    c.stroke();
    c.globalAlpha = 1;

    if (!this.level) return;
    // Gaps in the ground.
    for (const obstacle of this.level.obstacles) {
      if (obstacle.type !== 'gap') continue;
      const start = this.worldToScreen(obstacle.gap.start, 0, cameraX).x;
      const end = this.worldToScreen(obstacle.gap.end, 0, cameraX).x;
      if (end < -50 || start > this.width + 50) continue;
      const width = end - start;
      const gradient = c.createLinearGradient(0, y, 0, this.height);
      gradient.addColorStop(0, palette.accent);
      gradient.addColorStop(0.3, 'rgba(20,0,30,1)');
      gradient.addColorStop(1, '#000000');
      c.fillStyle = gradient;
      c.fillRect(start, y, width, this.height - y);
      c.strokeStyle = palette.accent;
      c.lineWidth = 2;
      c.strokeRect(start, y, width, this.height - y);
    }
  }

  drawObstacles(palette, cameraX, beat) {
    if (!this.level) return;
    const c = this.ctx;
    for (const obstacle of this.level.obstacles) {
      const screen = this.worldToScreen(obstacle.x, 0, cameraX);
      if (screen.x < -150 || screen.x > this.width + 150) continue;
      const proximity = clamp01(
        1 - (obstacle.x - (cameraX + this.viewWidth * GAME.playerScreenX)) / 520,
      );
      const pop = proximity > 0.75 ? (proximity - 0.75) * 0.4 : 0;

      if (obstacle.type === 'spike') {
        const w = obstacle.width * this.scale * (1 + pop);
        const h = obstacle.height * this.scale * (1 + pop);
        c.fillStyle = 'rgba(255,46,136,0.25)';
        c.strokeStyle = '#ff2e88';
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(screen.x - w / 2, screen.y);
        c.lineTo(screen.x, screen.y - h);
        c.lineTo(screen.x + w / 2, screen.y);
        c.closePath();
        c.fill();
        c.stroke();
      } else if (obstacle.type === 'block') {
        const w = obstacle.width * this.scale * (1 + pop);
        const h = obstacle.height * this.scale * (1 + pop);
        c.fillStyle = 'rgba(157,77,255,0.22)';
        c.strokeStyle = '#9d4dff';
        c.lineWidth = 2;
        c.fillRect(screen.x - w / 2, screen.y - h, w, h);
        c.strokeRect(screen.x - w / 2, screen.y - h, w, h);
      } else if (obstacle.type === 'platform') {
        const w = obstacle.width * this.scale * (1 + pop);
        const h = obstacle.height * this.scale;
        const y = screen.y - obstacle.y * this.scale;
        c.fillStyle = 'rgba(55,230,255,0.16)';
        c.strokeStyle = '#37e6ff';
        c.lineWidth = 2;
        c.fillRect(screen.x - w / 2, y, w, h);
        c.strokeRect(screen.x - w / 2, y, w, h);
      }

      // Beat pulse halo.
      if (beat > 0.2 && proximity > 0.5) {
        c.globalAlpha = beat * 0.35;
        c.fillStyle = palette.accent;
        c.beginPath();
        c.arc(screen.x, screen.y - 12, 26 * proximity, 0, Math.PI * 2);
        c.fill();
        c.globalAlpha = 1;
      }
    }
  }

  drawPlayer(game, palette, cameraX, beat, bass) {
    const player = game?.player;
    if (!player || !player.alive) {
      this.trailPoints = [];
      return;
    }
    const c = this.ctx;
    const centre = this.worldToScreen(player.x, player.y + GAME.player.height * 0.5, cameraX);
    const comboIndex = comboColorIndex(game.score?.combo ?? 0);
    const color = COMBO_COLORS[comboIndex];

    this.trailPoints.unshift({ x: centre.x, y: centre.y });
    if (this.trailPoints.length > 18) this.trailPoints.pop();

    // Trail.
    for (let i = this.trailPoints.length - 1; i >= 0; i -= 1) {
      const point = this.trailPoints[i];
      const alpha = (1 - i / this.trailPoints.length) * 0.5;
      c.globalAlpha = alpha;
      c.fillStyle = color;
      c.beginPath();
      c.arc(
        point.x,
        point.y + Math.sin(i * 0.6 + this.time * 4) * bass * 8,
        9 * (1 - i / 24),
        0,
        Math.PI * 2,
      );
      c.fill();
    }
    c.globalAlpha = 1;

    // Body.
    const width = GAME.player.width * this.scale;
    const height = GAME.player.height * this.scale * player.squash;
    c.fillStyle = 'rgba(10,0,25,0.8)';
    c.strokeStyle = color;
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(centre.x, centre.y - height / 2);
    c.lineTo(centre.x + width / 2, centre.y);
    c.lineTo(centre.x, centre.y + height / 2);
    c.lineTo(centre.x - width / 2, centre.y);
    c.closePath();
    c.fill();
    c.stroke();
  }

  drawRings() {
    const c = this.ctx;
    for (const ring of this.rings) {
      ring.life -= 1 / 60;
      if (ring.life <= 0) continue;
      const progress = 1 - ring.life / ring.maxLife;
      c.globalAlpha = (1 - progress) * 0.8;
      c.strokeStyle = ring.color;
      c.lineWidth = 3;
      c.beginPath();
      c.arc(ring.x, ring.y, ring.size * progress, 0, Math.PI * 2);
      c.stroke();
      c.globalAlpha = 1;
    }
    this.rings = this.rings.filter((ring) => ring.life > 0);
  }

  /** Particles are not simulated in the fallback renderer; effects stay 2D. */
  burst() {}

  shatter(x, y, colors = ['#ff2e88', '#4cf7ff']) {
    this.spawnRing(x, y, colors[0], 240, 0.8);
    this.addShake(8);
  }

  nearMiss() {
    this.addShake(3);
  }

  spawnRing(x, y, color = '#4cf7ff', size = 120, life = 0.5) {
    const screen = {
      x: this.width * GAME.playerScreenX,
      y: this.height * (1 - GAME.groundScreenY),
    };
    this.rings.push({
      x: screen.x,
      y: screen.y - y * this.scale,
      color,
      size: size * this.scale * 2,
      life,
      maxLife: life,
    });
  }

  addShake(amount) {
    this.shake = Math.min(VISUAL.post.shakeMax, this.shake + amount);
  }

  flashScreen(color = '#ffffff', amount = 0.2) {
    this.flashColor = color;
    this.flash = amount;
  }

  triggerDrop() {
    this.invert = 0.5;
  }

  dispose() {}
}
