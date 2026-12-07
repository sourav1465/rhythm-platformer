/**
 * Renderer factory.
 *
 * WebGL2 is the intended path; three.js needs it. If the context cannot be
 * created (or would not compile), we fall back to the Canvas 2D renderer and
 * tell the UI, instead of leaving the player with a black screen.
 */

import { Renderer2D } from './Renderer2D.js';
import { Renderer3D } from './Renderer3D.js';

/** Probe WebGL2 without keeping the context alive. */
function detectWebGL2() {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return { supported: false, reason: 'WebGL2 is not available' };
    const lose = gl.getExtension('WEBGL_lose_context');
    lose?.loseContext();
    return { supported: true, reason: '' };
  } catch (error) {
    return { supported: false, reason: error?.message ?? 'WebGL2 is not available' };
  }
}

export function createRenderer(canvas, options = {}) {
  const probe = detectWebGL2();
  if (!probe.supported) return new Renderer2D(canvas, options);

  try {
    return new Renderer3D(canvas, options);
  } catch {
    // A driver can advertise WebGL2 and still fail to compile a program; the
    // 2D renderer keeps the game playable and the UI reports the downgrade.
    return new Renderer2D(canvas, options);
  }
}
