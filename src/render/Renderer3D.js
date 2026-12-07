/**
 * WebGL renderer: one orthographic scene, a fullscreen procedural background,
 * instanced obstacles, a shader player, pooled particles and a neon post chain.
 *
 * The renderer is a *view*: it never advances gameplay. Every number it shows
 * is read from the game and the audio analyser, which keeps visuals and audio
 * locked together.
 */

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { GAME } from '../config/gameConfig.js';
import { COMBO_COLORS, QUALITY, VISUAL } from '../config/visualConfig.js';
import { PaletteState, sectionIndex } from './palette.js';
import { comboColorIndex } from './trail.js';
import { ParticleSystem } from './particles.js';
import { Trail } from './trail.js';
import {
  backgroundFrag,
  backgroundVert,
  fxFrag,
  fxVert,
  glowFrag,
  glowVert,
  groundFrag,
  groundVert,
  obstacleFrag,
  obstacleVert,
  playerFrag,
  playerVert,
  ringFrag,
  ringVert,
} from './shaders.js';

const VIEW_HEIGHT = GAME.viewHeight;

export class Renderer3D {
  constructor(canvas, { quality = 'medium', settings = {} } = {}) {
    this.canvas = canvas;
    this.qualityName = QUALITY[quality] ? quality : 'medium';
    this.settings = settings;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.setClearColor(0x07020f, 1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;

    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 3000);
    this.camera.position.set(0, VIEW_HEIGHT * 0.24, 1000);
    this.camera.lookAt(0, VIEW_HEIGHT * 0.24, 0);

    this.palette = new PaletteState();
    this.viewWidth = VIEW_HEIGHT;
    this.viewHeight = VIEW_HEIGHT;
    this.aspect = 1;

    this.time = 0;
    this.shake = 0;
    this.flash = 0;
    this.flashColor = new THREE.Color('#ffffff');
    this.invert = 0;
    this.deathTime = 0;
    this.surgeTime = 0;
    this.nearMissTime = 0;
    this.deathTime = 0;

    this.level = null;
    this.playerVisible = false;

    this.buildBackground();
    this.buildGround();
    this.buildPlayer();
    this.buildParticles();
    this.buildRings();
    this.buildComposer();

    this.resize();
  }

  /* ---------------------------------------------------------------- */
  /* Construction                                                     */
  /* ---------------------------------------------------------------- */

  buildBackground() {
    this.bgUniforms = {
      uTime: { value: 0 },
      uResolution: { value: new THREE.Vector2(1, 1) },
      uBass: { value: 0 },
      uMid: { value: 0 },
      uTreble: { value: 0 },
      uBeat: { value: 0 },
      uScroll: { value: 0 },
      uSection: { value: 1 },
      uReduced: { value: 0 },
      uBassWarp: { value: VISUAL.background.bassWarp },
      uBeatFlash: { value: VISUAL.background.beatFlash },
      uSunHeight: { value: VISUAL.background.sunHeight },
      uGridDensity: { value: VISUAL.background.gridDensity },
      uNoiseScale: { value: VISUAL.background.noiseScale },
      uBobAmount: { value: VISUAL.parallax.bobAmount },
      uSky: { value: new THREE.Color('#050016') },
      uHorizon: { value: new THREE.Color('#1b4dff') },
      uSun: { value: new THREE.Color('#6a1fff') },
      uGrid: { value: new THREE.Color('#37e6ff') },
      uAccent: { value: new THREE.Color('#37e6ff') },
      uAccent2: { value: new THREE.Color('#9d4dff') },
      uHaze: { value: new THREE.Color('#140a3a') },
    };

    this.background = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.ShaderMaterial({
        uniforms: this.bgUniforms,
        vertexShader: backgroundVert,
        fragmentShader: backgroundFrag,
        depthWrite: false,
        depthTest: false,
      }),
    );
    this.background.position.z = -800;
    this.background.renderOrder = -100;
    this.background.frustumCulled = false;
    this.scene.add(this.background);
  }

  buildGround() {
    this.groundUniforms = {
      uTime: { value: 0 },
      uBass: { value: 0 },
      uBeat: { value: 0 },
      uGrid: { value: new THREE.Color('#37e6ff') },
      uAccent: { value: new THREE.Color('#9d4dff') },
      uSky: { value: new THREE.Color('#050016') },
      uGaps: { value: [new THREE.Vector4(0, 0, 0, 0), new THREE.Vector4(0, 0, 0, 0), new THREE.Vector4(0, 0, 0, 0), new THREE.Vector4(0, 0, 0, 0)] },
      uGapCount: { value: 0 },
    };

    const geometry = new THREE.PlaneGeometry(1, 1);
    this.ground = new THREE.Mesh(
      geometry,
      new THREE.ShaderMaterial({
        uniforms: this.groundUniforms,
        vertexShader: groundVert,
        fragmentShader: groundFrag,
        depthWrite: false,
      }),
    );
    this.ground.renderOrder = -10;
    this.ground.frustumCulled = false;
    this.scene.add(this.ground);
  }

  buildPlayer() {
    this.playerUniforms = {
      uColor: { value: new THREE.Color('#4cf7ff') },
      uAccent: { value: new THREE.Color('#ff2e88') },
      uTime: { value: 0 },
      uBeat: { value: 0 },
      uInvulnerable: { value: 0 },
    };

    const geometry = new THREE.OctahedronGeometry(1, 0);
    this.playerMesh = new THREE.Mesh(
      geometry,
      new THREE.ShaderMaterial({
        uniforms: this.playerUniforms,
        vertexShader: playerVert,
        fragmentShader: playerFrag,
      }),
    );
    this.playerMesh.visible = false;
    this.scene.add(this.playerMesh);

    // A soft additive halo behind the player, always facing the camera.
    this.glowUniforms = {
      uColor: { value: new THREE.Color('#4cf7ff') },
      uOpacity: { value: 0.1 },
      uBeat: { value: 0 },
    };
    this.playerGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.ShaderMaterial({
        uniforms: this.glowUniforms,
        vertexShader: glowVert,
        fragmentShader: glowFrag,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.playerGlow.visible = false;
    this.scene.add(this.playerGlow);

    // A slightly larger, nearly black copy of the runner sits just behind it:
    // it separates the bright body from bright backgrounds without a texture.
    this.playerBacking = new THREE.Mesh(
      geometry.clone(),
      new THREE.MeshBasicMaterial({ color: 0x05000f, transparent: true, opacity: 0.55 }),
    );
    this.playerBacking.visible = false;
    this.playerBacking.position.z = -0.2;
    this.scene.add(this.playerBacking);

    this.trail = new Trail({
      segments: QUALITY[this.qualityName].trail,
      width: VISUAL.player.trailWidth,
    });
    this.scene.add(this.trail.mesh);
  }

  buildParticles() {
    this.particles = new ParticleSystem({ capacity: VISUAL.particles.max });
    this.scene.add(this.particles.mesh);
  }

  buildRings() {
    this.rings = [];
    for (let i = 0; i < 8; i += 1) {
      const uniforms = {
        uColor: { value: new THREE.Color('#4cf7ff') },
        uProgress: { value: 1 },
      };
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(1, 1),
        new THREE.ShaderMaterial({
          uniforms,
          vertexShader: ringVert,
          fragmentShader: ringFrag,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      mesh.visible = false;
      mesh.userData = { uniforms, life: 0, maxScale: 1, x: 0, y: 0 };
      this.scene.add(mesh);
      this.rings.push(mesh);
    }
    this.ringCursor = 0;
  }

  buildComposer() {
    const tier = QUALITY[this.qualityName];
    if (this.composer) this.composer.dispose?.();

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));

    if (tier.bloom) {
      this.bloom = new UnrealBloomPass(
        new THREE.Vector2(this.width || 1, this.height || 1),
        VISUAL.post.bloomStrength,
        VISUAL.post.bloomRadius,
        VISUAL.post.bloomThreshold,
      );
      this.composer.addPass(this.bloom);
    } else {
      this.bloom = null;
    }

    this.composer.addPass(new OutputPass());

    this.fxUniforms = {
      tDiffuse: { value: null },
      uResolution: { value: new THREE.Vector2(1, 1) },
      uTime: { value: 0 },
      uAberration: { value: 0 },
      uScanline: { value: VISUAL.post.scanlineStrength },
      uGrain: { value: VISUAL.post.grainStrength },
      uVignette: { value: VISUAL.post.vignetteStrength },
      uFlash: { value: 0 },
      uFlashColor: { value: new THREE.Color('#ffffff') },
      uInvert: { value: 0 },
    };

    this.fxPass = new ShaderPass({
      uniforms: this.fxUniforms,
      vertexShader: fxVert,
      fragmentShader: fxFrag,
    });
    this.composer.addPass(this.fxPass);

    this.applySettings(this.settings);
  }

  /* ---------------------------------------------------------------- */
  /* Settings and quality                                             */
  /* ---------------------------------------------------------------- */

  applySettings(settings = {}) {
    this.settings = settings;
    if (!this.fxUniforms) return;

    const reduced = Boolean(settings.reducedEffects);
    this.fxUniforms.uScanline.value = reduced
      ? VISUAL.post.scanlineStrength * 0.3
      : VISUAL.post.scanlineStrength;
    this.fxUniforms.uGrain.value =
      settings.grain === false || reduced ? 0 : VISUAL.post.grainStrength;
    this.fxUniforms.uVignette.value = VISUAL.post.vignetteStrength;
    this.bgUniforms.uReduced.value = reduced ? 1 : 0;
  }

  setQuality(name) {
    const tier = QUALITY[name] ? name : 'medium';
    if (tier === this.qualityName) return;
    this.qualityName = tier;
    this.buildComposer();
    this.trail.maxSegments = QUALITY[tier].trail;
    this.particles.setCapacity(QUALITY[tier].particles);
    this.resize();
  }

  setLevel(level) {
    this.clearObstacles();
    this.level = level;
    if (level) this.buildObstacles(level);
    this.trail.reset();
    this.particles.reset();
    this.playerVisible = false;
    this.playerMesh.visible = false;
    this.playerGlow.visible = false;
  }

  clearObstacles() {
    if (!this.obstacleGroups) return;
    for (const group of this.obstacleGroups) {
      this.scene.remove(group.mesh);
      group.mesh.geometry?.dispose();
      group.mesh.material?.dispose();
      group.mesh.dispose?.();
    }
    this.obstacleGroups = [];
  }

  /**
   * One InstancedMesh per obstacle type. All transforms are static; the shader
   * derives its pulse and proximity from per-instance attributes and the
   * player's world x, so a frame costs one uniform update instead of hundreds
   * of matrix writes.
   */
  buildObstacles(level) {
    const byType = { spike: [], block: [], gap: [], platform: [] };
    for (const obstacle of level.obstacles) byType[obstacle.type]?.push(obstacle);

    const colorForType = {
      spike: '#ff2e88',
      block: '#9d4dff',
      platform: '#37e6ff',
      gap: '#ff0055',
    };

    const definitions = {
      spike: { geometry: new THREE.ConeGeometry(0.5, 1, 4), depth: 0.9 },
      block: { geometry: new THREE.BoxGeometry(1, 1, 1), depth: 0.9 },
      platform: { geometry: new THREE.BoxGeometry(1, 1, 1), depth: 0.7 },
      gap: { geometry: new THREE.BoxGeometry(1, 1, 1), depth: 0.2 },
    };

    this.obstacleGroups = [];
    const matrix = new THREE.Matrix4();
    const position = new THREE.Vector3();
    const scale = new THREE.Vector3();
    const quaternion = new THREE.Quaternion();

    for (const [type, obstacles] of Object.entries(byType)) {
      if (obstacles.length === 0) continue;

      const { geometry, depth } = definitions[type];
      const material = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uBeat: { value: 0 },
          uAccent: { value: new THREE.Color('#ffffff') },
          uPlayerX: { value: 0 },
        },
        vertexShader: obstacleVert,
        fragmentShader: obstacleFrag,
      });

      const mesh = new THREE.InstancedMesh(geometry, material, obstacles.length);
      mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
      mesh.frustumCulled = false;
      mesh.renderOrder = 1;

      const intensities = new Float32Array(obstacles.length);
      const worldX = new Float32Array(obstacles.length);
      const color = new THREE.Color();

      obstacles.forEach((obstacle, index) => {
        if (type === 'gap') {
          // Gaps are not drawn as blocks; a thin slab marks the abyss mouth.
          position.set(obstacle.x, -18, 0);
          scale.set(obstacle.width, 12, depth * 20);
        } else if (type === 'platform') {
          position.set(obstacle.x, obstacle.y - obstacle.height / 2, 0);
          scale.set(obstacle.width, obstacle.height, depth * 20);
        } else {
          position.set(obstacle.x, obstacle.y + obstacle.height / 2, 0);
          scale.set(obstacle.width, obstacle.height, depth * (type === 'spike' ? 22 : 20));
        }
        matrix.compose(position, quaternion, scale);
        mesh.setMatrixAt(index, matrix);

        color.set(colorForType[type]);
        mesh.setColorAt(index, color);

        intensities[index] = obstacle.intensity;
        worldX[index] = obstacle.x;
      });

      geometry.setAttribute('aIntensity', new THREE.InstancedBufferAttribute(intensities, 1));
      geometry.setAttribute('aWorldX', new THREE.InstancedBufferAttribute(worldX, 1));

      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

      this.scene.add(mesh);
      this.obstacleGroups.push({ type, mesh, material, obstacles });
    }
  }

  /* ---------------------------------------------------------------- */
  /* Resize                                                           */
  /* ---------------------------------------------------------------- */

  resize() {
    const width = this.canvas.clientWidth || window.innerWidth;
    const height = this.canvas.clientHeight || window.innerHeight;
    const tier = QUALITY[this.qualityName];
    const dpr = Math.min(window.devicePixelRatio || 1, tier.dprCap);

    this.width = width;
    this.height = height;
    this.aspect = width / Math.max(1, height);
    this.viewHeight = VIEW_HEIGHT;
    this.viewWidth = VIEW_HEIGHT * this.aspect;

    this.renderer.setPixelRatio(tier.pixelRatio ? Math.min(dpr, tier.pixelRatio) : dpr);
    this.renderer.setSize(width, height, false);
    this.composer?.setPixelRatio(Math.min(dpr, tier.pixelRatio || dpr));
    this.composer?.setSize(width, height);

    this.camera.left = -this.viewWidth / 2;
    this.camera.right = this.viewWidth / 2;
    this.camera.top = this.viewHeight / 2;
    this.camera.bottom = -this.viewHeight / 2;
    this.camera.updateProjectionMatrix();

    this.bgUniforms.uResolution.value.set(width * dpr, height * dpr);
    this.fxUniforms?.uResolution.value.set(width * dpr, height * dpr);
    this.particles.setPixelRatio(dpr);

    this.background.scale.set(this.viewWidth * 1.25, this.viewHeight * 1.25, 1);

    this.ground.scale.set(this.viewWidth * 3, 420, 1);
    this.ground.position.y = -210;

    this.playerGlow.scale.set(150, 150, 1);
  }

  /* ---------------------------------------------------------------- */
  /* Frame                                                            */
  /* ---------------------------------------------------------------- */

  /**
   * @param {number} dt seconds since last frame
   * @param {object} ctx { game, audio, settings, mode }
   */
  render(dt, ctx) {
    const { game, audio, mode = 'game' } = ctx;
    const settings = ctx.settings ?? this.settings;
    this.settings = settings;

    this.time += dt;
    const values = audio ?? { bass: 0, mid: 0, treble: 0, energy: 0, beatPulse: 0, kick: false };
    const beat = values.beatPulse ?? 0;
    const bass = values.bass ?? 0;

    const section = game?.currentSection ?? (mode === 'title' ? 'intro' : 'verse');
    this.palette.setTarget(section);
    const palette = this.palette.update(dt);

    const scrollX = (game?.time ?? 0) * (game?.level?.scrollSpeed ?? GAME.scrollSpeed);

    // Camera: follow the runner, plus shake and zoom punch.
    const targetX = (game?.player?.x ?? 0) + this.viewWidth * (0.5 - GAME.playerScreenX);
    const targetY = this.viewHeight * GAME.groundScreenY + (game?.player?.y ?? 0) * 0.05;
    const reduced = Boolean(settings.reducedEffects);
    const shakeAmount = reduced || settings.shake === false ? 0 : this.shake;
    this.shake = Math.max(0, this.shake - dt * 60);

    const shakeX = (Math.random() - 0.5) * shakeAmount;
    const shakeY = (Math.random() - 0.5) * shakeAmount;
    this.camera.position.x = targetX + shakeX;
    this.camera.position.y = targetY + shakeY;
    this.camera.position.z = 1000;

    const punch = reduced
      ? 0
      : beat * VISUAL.post.zoomPunch +
        this.surgeTime * VISUAL.post.dropZoom +
        this.nearMissTime * 0.018;
    this.camera.zoom = 1 + punch;
    this.camera.updateProjectionMatrix();

    // Background and ground uniforms.
    this.background.position.set(this.camera.position.x, this.camera.position.y, -800);
    this.ground.position.x = this.camera.position.x;

    const bg = this.bgUniforms;
    bg.uTime.value = this.time;
    bg.uBass.value = bass;
    bg.uMid.value = values.mid ?? 0;
    bg.uTreble.value = values.treble ?? 0;
    bg.uBeat.value = beat;
    bg.uScroll.value = scrollX * 0.001;
    bg.uSection.value = sectionIndex(section);
    bg.uSky.value.set(palette.sky);
    bg.uHorizon.value.set(palette.horizon);
    bg.uSun.value.set(palette.sun);
    bg.uGrid.value.set(palette.grid);
    bg.uAccent.value.set(palette.accent);
    bg.uAccent2.value.set(palette.accent2);
    bg.uHaze.value.set(palette.haze);

    const ground = this.groundUniforms;
    this.updateGapUniforms(game, scrollX);
    ground.uTime.value = this.time;
    ground.uBass.value = bass;
    ground.uBeat.value = beat;
    ground.uGrid.value.set(palette.grid);
    ground.uAccent.value.set(palette.accent2);
    ground.uSky.value.set(palette.sky);

    const player = game?.player;
    const playing =
      Boolean(player) && ['playing', 'paused', 'dead', 'finished'].includes(game?.state);
    const alive = Boolean(player?.alive);

    this.playerUniforms.uTime.value = this.time;
    this.playerUniforms.uBeat.value = beat;
    this.playerUniforms.uColor.value.set(palette.accent);

    this.playerMesh.visible = playing && alive;
    this.playerGlow.visible = playing && alive;

    if (playing && alive) {
      const comboIndex = comboColorIndex(game.score?.combo ?? 0);
      const comboColor = COMBO_COLORS[comboIndex];
      this.trail.setColor(comboColor);
      this.playerUniforms.uColor.value.set(comboColor);

      const squash = player.squash;
      const stretch = 1 / Math.max(0.35, squash);
      const width = GAME.player.width * 0.5 * stretch;
      const height = GAME.player.height * 0.5 * squash;
      const centreY = player.y + GAME.player.height * 0.5;

      this.playerMesh.position.set(player.x, centreY, 0);
      this.playerMesh.scale.set(width, height, width);
      this.playerMesh.rotation.z = Math.sin(this.time * 6) * 0.05 + (player.onGround ? 0 : -0.1);
      this.playerBacking.visible = true;
      this.playerBacking.position.set(player.x, centreY, -0.2);
      this.playerBacking.scale.set(width * 1.45, height * 1.35, width * 1.45);
      this.playerBacking.rotation.z = this.playerMesh.rotation.z;

      this.playerGlow.position.set(player.x, centreY, -1);
      this.glowUniforms.uColor.value.set(comboColor);
      this.glowUniforms.uOpacity.value = 0.1 + beat * 0.06 + bass * 0.04;
      this.glowUniforms.uBeat.value = beat;

      this.trail.mesh.visible = true;
      this.trail.update(
        { x: player.x - 10, y: centreY },
        bass,
        Math.min(1, (game.score?.combo ?? 0) / 30) + beat * 0.3,
        1 + (game.score?.combo ?? 0) * 0.006,
      );
    } else {
      this.trail.mesh.visible = false;
      this.playerBacking.visible = false;
    }

    // Obstacles: one uniform update per group.
    if (this.obstacleGroups) {
      for (const group of this.obstacleGroups) {
        group.material.uniforms.uTime.value = this.time;
        group.material.uniforms.uBeat.value = beat;
        group.material.uniforms.uPlayerX.value = player?.x ?? 0;
        group.material.uniforms.uAccent.value.set(palette.accent);
      }
    }

    // Gap embers.
    if (game?.level && mode === 'game' && game.state === 'playing') {
      for (const obstacle of game.level.obstacles) {
        if (obstacle.type !== 'gap') continue;
        const distance = obstacle.x - (player?.x ?? 0);
        if (distance < -200 || distance > this.viewWidth * 1.2) continue;
        this.particles.emitGapEmbers(obstacle.x, obstacle.width, palette.accent2, 0.35);
      }
    }

    this.particles.update(this.deathTime > 0 ? dt * 0.35 : dt);
    this.updateRings(dt);

    // Post-processing uniforms.
    const chromaticOn =
      !reduced && settings.chromatic !== false && QUALITY[this.qualityName].chromatic;
    this.flash = Math.max(0, this.flash - dt * 3.2);
    this.invert = Math.max(0, this.invert - dt * 2.6);
    this.nearMissTime = Math.max(0, this.nearMissTime - dt * 6);
    this.deathTime = Math.max(0, this.deathTime - dt);
    this.surgeTime = Math.max(0, this.surgeTime - dt * 1.4);

    const fx = this.fxUniforms;
    fx.uTime.value = this.time;
    fx.uAberration.value = chromaticOn
      ? VISUAL.post.chromaticBase + beat * VISUAL.post.chromaticBeat + this.invert * 0.01
      : 0;
    fx.uFlash.value = settings.flashing === false || reduced ? 0 : this.flash;
    fx.uFlashColor.value.copy(this.flashColor);
    fx.uInvert.value = reduced ? 0 : this.invert;

    if (this.bloom) {
      this.bloom.strength = VISUAL.post.bloomStrength * (0.85 + beat * 0.4);
    }

    this.composer.render(dt);
  }

  /** Feed the ground shader the gaps that are currently on screen (max 4). */
  updateGapUniforms(game, scrollX) {
    const uniform = this.groundUniforms;
    if (!uniform) return;
    let count = 0;
    if (game?.level) {
      const from = scrollX - this.viewWidth;
      const to = scrollX + this.viewWidth * 2;
      for (const obstacle of game.level.obstacles) {
        if (obstacle.type !== 'gap') continue;
        if (obstacle.gap.end < from || obstacle.gap.start > to) continue;
        uniform.uGaps.value[count].set(obstacle.gap.start, obstacle.gap.end, 0, 0);
        count += 1;
        if (count === 4) break;
      }
    }
    uniform.uGapCount.value = count;
  }

  updateRings(dt) {
    for (const ring of this.rings) {
      const data = ring.userData;
      if (data.life <= 0) continue;
      data.life -= dt;
      const progress = 1 - Math.max(0, data.life) / data.maxLife;
      data.uniforms.uProgress.value = progress;
      const scale = data.size * (0.4 + progress * 1.6);
      ring.scale.set(scale, scale, 1);
      ring.position.set(data.x, data.y, 2);
      if (data.life <= 0) ring.visible = false;
    }
  }

  /* ---------------------------------------------------------------- */
  /* Effects API (called from the game's event handling)              */
  /* ---------------------------------------------------------------- */

  spawnRing(x, y, color = '#4cf7ff', size = 160, life = 0.5) {
    const ring = this.rings[this.ringCursor];
    this.ringCursor = (this.ringCursor + 1) % this.rings.length;
    const data = ring.userData;
    data.uniforms.uColor.value.set(color);
    data.uniforms.uProgress.value = 0;
    data.life = life;
    data.maxLife = life;
    data.size = size;
    data.x = x;
    data.y = y;
    ring.visible = true;
    ring.position.set(x, y, 2);
  }

  /** Emit a generic particle burst in world units. */
  burst(x, y, options = {}) {
    this.particles.spawn({ x, y, ...options });
  }

  /** The runner coming apart on a fatal hit, in slow motion. */
  shatter(x, y, colors = ['#ff2e88', '#4cf7ff', '#ffffff']) {
    this.deathTime = 1.2;
    const perColor = Math.round(VISUAL.particles.deathBurst / colors.length);
    colors.forEach((color, index) => {
      this.particles.spawn({
        x,
        y,
        count: perColor,
        color,
        speed: 520 + index * 80,
        life: 1.1,
        size: 13,
        gravity: 1.1,
        drag: 0.8,
        jitter: 1.2,
      });
    });
    this.spawnRing(x, y, colors[0], 240, 0.8);
    this.spawnRing(x, y, colors[1], 160, 0.55);
  }

  /** A near miss: a short, sharp camera punch without touching the clock. */
  nearMiss(color = '#4cf7ff') {
    this.addShake(4);
    this.flashScreen(color, 0.08);
    this.nearMissTime = 1;
  }

  addShake(amount) {
    this.shake = Math.min(VISUAL.post.shakeMax, this.shake + amount);
  }

  flashScreen(color = '#ffffff', amount = 0.18) {
    this.flashColor.set(color);
    this.flash = amount;
  }

  triggerDrop() {
    this.invert = 0.5;
    this.surgeTime = 1;
  }
}
