/** Palette blending between song sections, plus small colour helpers. */

import { PALETTES, SECTION_ORDER } from '../config/visualConfig.js';
import { clamp01 } from '../utils/math.js';

/** Map a section type to a palette id, with sensible fallbacks. */
export function paletteForSection(type) {
  if (type && PALETTES[type]) return PALETTES[type];
  return PALETTES.verse;
}

/** Parse '#rrggbb' into [r, g, b] in 0..1. */
export function hexToRgb(hex) {
  const value = hex.replace('#', '');
  const int = parseInt(value.length === 3 ? value.replace(/./g, (c) => c + c) : value, 16);
  return [((int >> 16) & 255) / 255, ((int >> 8) & 255) / 255, (int & 255) / 255];
}

export function rgbToHex([r, g, b]) {
  const toHex = (value) =>
    Math.round(clamp01(value) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function mixColors(a, b, t) {
  const ca = hexToRgb(a);
  const cb = hexToRgb(b);
  const mix = ca.map((value, index) => value + (cb[index] - value) * clamp01(t));
  return rgbToHex(mix);
}

/**
 * Smooth palette state. Renderer holds one of these and blends towards the
 * palette of the current section, so a section change is a cross-fade rather
 * than a hard cut.
 */
export class PaletteState {
  constructor() {
    this.current = { ...PALETTES.intro };
    this.target = { ...PALETTES.intro };
  }

  setTarget(type) {
    this.target = paletteForSection(type);
  }

  update(dt, speed = 1.6) {
    const t = Math.min(1, dt * speed);
    for (const key of ['sky', 'horizon', 'sun', 'grid', 'accent', 'accent2', 'haze']) {
      this.current[key] = mixColors(this.current[key], this.target[key], t);
    }
    this.current.name = this.target.name;
    return this.current;
  }
}

/** Order index of a section, used for shader variation. */
export function sectionIndex(type) {
  const index = SECTION_ORDER.indexOf(type);
  return index < 0 ? 1 : index;
}
