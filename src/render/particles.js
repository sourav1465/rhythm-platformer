/**
 * Pooled GPU particles.
 *
 * One Points object, one buffer geometry, a fixed capacity. Spawning never
 * allocates: particles are recycled from a ring buffer, so a death explosion
 * cannot cause a garbage-collection hitch in the middle of a run.
 */

import * as THREE from 'three';
import { particleFrag, particleVert } from './shaders.js';
import { hexToRgb } from './palette.js';

const GRAVITY = -900;

export class ParticleSystem {
  constructor({ capacity = 1400 } = {}) {
    this.capacity = capacity;
    this.cursor = 0;
    this.active = 0;

    this.positions = new Float32Array(capacity * 3);
    this.colors = new Float32Array(capacity * 3);
    this.sizes = new Float32Array(capacity);
    this.lives = new Float32Array(capacity);

    // CPU-side state (not uploaded).
    this.velocity = new Float32Array(capacity * 2);
    this.maxLife = new Float32Array(capacity);
    this.drag = new Float32Array(capacity);
    this.gravityScale = new Float32Array(capacity);

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(this.colors, 3));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1));
    geometry.setAttribute('aLife', new THREE.BufferAttribute(this.lives, 1));
    geometry.setDrawRange(0, capacity);

    this.material = new THREE.ShaderMaterial({
      uniforms: { uPixelRatio: { value: 1 } },
      vertexShader: particleVert,
      fragmentShader: particleFrag,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.points = new THREE.Points(geometry, this.material);
    this.points.frustumCulled = false;
    this.geometry = geometry;
  }

  setPixelRatio(ratio) {
    this.material.uniforms.uPixelRatio.value = ratio;
  }

  /** Shrink the usable pool when the quality tier drops. */
  setCapacity(capacity) {
    this.capacity = Math.min(capacity, this.positions.length / 3);
    this.geometry.setDrawRange(0, this.capacity);
  }

  spawn(options) {
    const {
      x,
      y,
      count = 12,
      color = '#ffffff',
      speed = 200,
      spread = Math.PI * 2,
      angle = 0,
      size = 9,
      life = 0.7,
      gravity = 1,
      drag = 1.8,
      jitter = 0.4,
    } = options;

    const [r, g, b] = typeof color === 'string' ? hexToRgb(color) : color;

    for (let i = 0; i < count; i += 1) {
      const index = this.cursor;
      this.cursor = (this.cursor + 1) % this.capacity;

      const theta = angle + (Math.random() - 0.5) * spread;
      const velocity = speed * (0.35 + Math.random() * 0.9);

      this.positions[index * 3] = x + (Math.random() - 0.5) * jitter * 20;
      this.positions[index * 3 + 1] = y + (Math.random() - 0.5) * jitter * 20;
      this.positions[index * 3 + 2] = 0.5 + Math.random() * 0.5;

      this.velocity[index * 2] = Math.cos(theta) * velocity;
      this.velocity[index * 2 + 1] = Math.sin(theta) * velocity;

      this.colors[index * 3] = r;
      this.colors[index * 3 + 1] = g;
      this.colors[index * 3 + 2] = b;

      this.sizes[index] = size * (0.6 + Math.random() * 0.8);
      this.maxLife[index] = life * (0.6 + Math.random() * 0.8);
      this.lives[index] = 1;
      this.drag[index] = drag;
      this.gravityScale[index] = gravity;
    }

    this.active = Math.min(this.capacity, this.active + count);
  }

  /** Rising embers for gap abysses. */
  emitGapEmbers(x, width, color, rate) {
    if (Math.random() > rate) return;
    this.spawn({
      x: x + (Math.random() - 0.5) * width,
      y: -20 - Math.random() * 120,
      count: 1,
      color,
      speed: 90,
      angle: Math.PI / 2,
      spread: 0.5,
      size: 7,
      life: 1.4,
      gravity: -0.15,
      drag: 0.6,
      jitter: 0.2,
    });
  }

  update(dt) {
    const positions = this.positions;
    const velocity = this.velocity;
    const lives = this.lives;

    for (let i = 0; i < this.capacity; i += 1) {
      if (lives[i] <= 0) continue;

      const decay = 1 / Math.max(0.001, this.maxLife[i]);
      lives[i] = Math.max(0, lives[i] - dt * decay);

      const drag = Math.max(0, 1 - this.drag[i] * dt);
      velocity[i * 2] *= drag;
      velocity[i * 2 + 1] = velocity[i * 2 + 1] * drag + GRAVITY * this.gravityScale[i] * dt;

      positions[i * 3] += velocity[i * 2] * dt;
      positions[i * 3 + 1] += velocity[i * 2 + 1] * dt;
    }

    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.aLife.needsUpdate = true;
    this.geometry.attributes.aColor.needsUpdate = true;
    this.geometry.attributes.aSize.needsUpdate = true;
  }

  reset() {
    this.lives.fill(0);
    this.geometry.attributes.aLife.needsUpdate = true;
    this.active = 0;
  }

  get mesh() {
    return this.points;
  }
}
