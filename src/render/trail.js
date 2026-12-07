/**
 * The runner's light trail: a tapered ribbon built from a short position
 * history. It waves vertically with the bass and takes the colour of the
 * current combo tier.
 */

import * as THREE from 'three';
import { trailFrag, trailVert } from './shaders.js';

export class Trail {
  constructor({ segments = 44, width = 26 } = {}) {
    this.maxSegments = segments;
    this.width = width;
    this.history = [];
    this.tint = new THREE.Color('#4cf7ff');

    this.positions = new Float32Array(segments * 2 * 3);
    this.alphas = new Float32Array(segments * 2);
    this.tints = new Float32Array(segments * 2 * 3);

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geometry.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1));
    geometry.setAttribute('aTint', new THREE.BufferAttribute(this.tints, 3));

    const indices = [];
    for (let i = 0; i < segments - 1; i += 1) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    geometry.setIndex(indices);
    geometry.setDrawRange(0, 0);
    this.geometry = geometry;

    this.material = new THREE.ShaderMaterial({
      uniforms: { uBoost: { value: 0 } },
      vertexShader: trailVert,
      fragmentShader: trailFrag,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });

    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.frustumCulled = false;
  }

  setColor(color) {
    this.tint.set(color);
  }

  reset() {
    this.history = [];
    this.geometry.setDrawRange(0, 0);
  }

  /**
   * @param head  {x, y} of the runner's centre
   * @param bass  0..1, makes the ribbon undulate
   * @param boost 0..1, extra glow (combo / beat)
   */
  update(head, bass = 0, boost = 0, widthScale = 1) {
    this.history.unshift({ x: head.x, y: head.y });
    if (this.history.length > this.maxSegments) this.history.pop();

    const count = this.history.length;
    this.geometry.setDrawRange(0, Math.max(0, (count - 1) * 6));

    const tint = this.tint;
    const width = this.width * widthScale;

    for (let i = 0; i < this.maxSegments; i += 1) {
      const point = this.history[Math.min(i, count - 1)] ?? head;
      const t = i / Math.max(1, this.maxSegments - 1);
      const taper = Math.pow(1 - t, 1.4);
      const wave = Math.sin(i * 0.55 - performance.now() * 0.006) * bass * 9 * taper;
      const halfWidth = width * 0.5 * taper;

      const index = i * 6;
      this.positions[index] = point.x - 6 * taper;
      this.positions[index + 1] = point.y + wave + halfWidth;
      this.positions[index + 2] = -1;
      this.positions[index + 3] = point.x - 6 * taper;
      this.positions[index + 4] = point.y + wave - halfWidth;
      this.positions[index + 5] = -1;

      const alpha = Math.pow(1 - t, 1.7) * 0.9;
      this.alphas[i * 2] = alpha;
      this.alphas[i * 2 + 1] = alpha;

      this.tints[index] = tint.r;
      this.tints[index + 1] = tint.g;
      this.tints[index + 2] = tint.b;
      this.tints[index + 3] = tint.r;
      this.tints[index + 4] = tint.g;
      this.tints[index + 5] = tint.b;
    }

    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.aAlpha.needsUpdate = true;
    this.geometry.attributes.aTint.needsUpdate = true;
    this.material.uniforms.uBoost.value = boost;
  }
}

/** Convert a combo count into a trail colour index. */
export function comboColorIndex(combo, max = 4) {
  if (combo >= 50) return max;
  if (combo >= 30) return Math.min(max, 3);
  if (combo >= 15) return Math.min(max, 2);
  if (combo >= 5) return 1;
  return 0;
}
