/**
 * The waveform ring behind the logo.
 *
 * A ring of radial bars driven by live spectrum data (or a synthetic pulse
 * before any audio exists). Drawn in 2D on its own canvas so it can sit on top
 * of the WebGL background without another shader pass.
 */

export class WaveformRing {
  constructor(canvas, { bars = 96, radius = 0.33 } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.bars = bars;
    this.radiusRatio = radius;
    this.smoothed = new Float32Array(bars);
    this.time = 0;
    this.resize();
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = this.canvas.getBoundingClientRect();
    const size = Math.max(160, Math.min(rect.width || 320, rect.height || 320));
    this.canvas.width = Math.floor(size * dpr);
    this.canvas.height = Math.floor(size * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.size = size;
  }

  /**
   * @param dt      seconds
   * @param audio   reactive values (bass, energy, spectrum) or null
   * @param accent  hex colour
   */
  draw(dt, audio, accent = '#4cf7ff') {
    const ctx = this.ctx;
    const size = this.size;
    const centre = size / 2;
    this.time += dt;

    ctx.clearRect(0, 0, size, size);
    const radius = size * this.radiusRatio;

    // Soft inner disc.
    const gradient = ctx.createRadialGradient(centre, centre, 0, centre, centre, radius * 1.4);
    gradient.addColorStop(0, 'rgba(76,247,255,0.10)');
    gradient.addColorStop(0.7, 'rgba(157,77,255,0.05)');
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(centre, centre, radius * 1.5, 0, Math.PI * 2);
    ctx.fill();

    // Bars.
    ctx.strokeStyle = accent;
    ctx.shadowColor = accent;
    ctx.shadowBlur = 12;
    ctx.lineWidth = Math.max(1.5, size / 260);
    ctx.lineCap = 'round';

    const spectrum = audio?.spectrum;
    const energy = audio?.energy ?? 0.25;
    const bass = audio?.bass ?? 0;

    for (let i = 0; i < this.bars; i += 1) {
      let target;
      if (spectrum && spectrum.length > 0) {
        // Log-spaced sampling sounds/looks better than linear bins.
        const t = i / this.bars;
        const bin = Math.floor(Math.pow(t, 2.1) * (spectrum.length * 0.55)) + 2;
        target = (spectrum[bin] ?? 0) / 255;
      } else {
        target =
          0.18 +
          0.16 * Math.sin(this.time * 2 + i * 0.35) +
          0.1 * Math.sin(this.time * 5.3 + i * 1.7);
      }
      this.smoothed[i] += (target - this.smoothed[i]) * Math.min(1, dt * 14);

      const angle = (i / this.bars) * Math.PI * 2 - Math.PI / 2;
      const length = size * 0.05 + this.smoothed[i] * size * 0.12 + bass * size * 0.02;
      const inner = radius;
      const outer = radius + length;

      ctx.beginPath();
      ctx.moveTo(centre + Math.cos(angle) * inner, centre + Math.sin(angle) * inner);
      ctx.lineTo(centre + Math.cos(angle) * outer, centre + Math.sin(angle) * outer);
      ctx.stroke();
    }

    // Ring itself, with a rotating highlight.
    ctx.shadowBlur = 18;
    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    ctx.arc(centre, centre, radius, 0, Math.PI * 2);
    ctx.stroke();

    const sweep = this.time * 0.9;
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    ctx.arc(centre, centre, radius + 6, sweep, sweep + 0.7);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;

    // Centre pulse.
    const pulse = 0.25 + energy * 0.5;
    const core = ctx.createRadialGradient(centre, centre, 0, centre, centre, radius * 0.55);
    core.addColorStop(0, `rgba(255,255,255,${pulse * 0.25})`);
    core.addColorStop(1, 'rgba(76,247,255,0)');
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(centre, centre, radius * 0.55, 0, Math.PI * 2);
    ctx.fill();
  }
}
