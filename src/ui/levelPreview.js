/**
 * The level-select visual: the song's waveform drawn as a neon mountain range,
 * with the generated obstacles as markers and the song sections as coloured
 * bands underneath.
 */

import { OBSTACLE_COLORS } from './colors.js';

const TYPE_COLORS = OBSTACLE_COLORS;

/**
 * @param canvas  the canvas to draw into
 * @param song    { waveform, duration, sections }
 * @param level   generated level (may be null)
 * @param options { accent, accent2, progress, time }
 */
export function drawMountainRange(canvas, song, level, options = {}) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const rect = canvas.getBoundingClientRect();
  const width = Math.max(320, rect.width || 640);
  const height = Math.max(100, rect.height || 160);
  canvas.width = Math.floor(width * dpr);
  canvas.height = Math.floor(height * dpr);

  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const accent = options.accent ?? '#4cf7ff';
  const accent2 = options.accent2 ?? '#ff2e88';
  const waveform = song?.waveform ?? new Float32Array(0);
  const midY = height * 0.58;

  // Section bands.
  const sections = song?.sections ?? [];
  const sectionColors = {
    intro: 'rgba(60,40,120,0.18)',
    verse: 'rgba(30,90,180,0.16)',
    chorus: 'rgba(200,40,160,0.16)',
    drop: 'rgba(255,40,90,0.22)',
    outro: 'rgba(40,160,180,0.14)',
  };
  for (const section of sections) {
    const from = (section.start / Math.max(0.001, song.duration)) * width;
    const to = (section.end / Math.max(0.001, song.duration)) * width;
    ctx.fillStyle = sectionColors[section.type] ?? 'rgba(255,255,255,0.04)';
    ctx.fillRect(from, 0, to - from, height);
  }

  // Baseline.
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, midY);
  ctx.lineTo(width, midY);
  ctx.stroke();

  if (waveform.length === 0) {
    ctx.fillStyle = 'rgba(160,139,196,0.6)';
    ctx.font = '12px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('No waveform available', width / 2, midY - 10);
    return;
  }

  // Mountains: peak envelope drawn upwards, mirror below for depth.
  const gradient = ctx.createLinearGradient(0, midY - height * 0.42, 0, height);
  gradient.addColorStop(0, accent);
  gradient.addColorStop(0.55, 'rgba(76,247,255,0.18)');
  gradient.addColorStop(1, 'rgba(10,0,25,0)');

  ctx.beginPath();
  ctx.moveTo(0, midY);
  const step = width / waveform.length;
  for (let i = 0; i < waveform.length; i += 1) {
    const value = waveform[i];
    ctx.lineTo(i * step, midY - value * height * 0.42);
  }
  ctx.lineTo(width, midY);
  ctx.closePath();
  ctx.fillStyle = gradient;
  ctx.fill();

  ctx.strokeStyle = accent;
  ctx.lineWidth = 1.5;
  ctx.shadowColor = accent;
  ctx.shadowBlur = 10;
  ctx.beginPath();
  for (let i = 0; i < waveform.length; i += 1) {
    const y = midY - waveform[i] * height * 0.42;
    if (i === 0) ctx.moveTo(0, y);
    else ctx.lineTo(i * step, y);
  }
  ctx.stroke();
  ctx.shadowBlur = 0;

  // Obstacle markers: a short tick above the ridge, coloured by type.
  if (level) {
    for (const obstacle of level.obstacles) {
      const x = (obstacle.time / Math.max(0.001, level.duration)) * width;
      const y = midY - Math.min(1, obstacle.intensity) * height * 0.42;
      ctx.strokeStyle = TYPE_COLORS[obstacle.type] ?? accent2;
      ctx.globalAlpha = 0.55 + obstacle.intensity * 0.4;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x, y - 5);
      ctx.lineTo(x, y - 5 - (6 + obstacle.intensity * 10));
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // Playhead.
  if (typeof options.progress === 'number' && options.progress > 0) {
    const x = Math.min(width, Math.max(0, options.progress * width));
    const playhead = ctx.createLinearGradient(x - 40, 0, x + 6, 0);
    playhead.addColorStop(0, 'rgba(255,255,255,0)');
    playhead.addColorStop(1, 'rgba(255,255,255,0.65)');
    ctx.fillStyle = playhead;
    ctx.fillRect(x - 40, 0, 46, height);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x, 0, 2, height);
  }
}
