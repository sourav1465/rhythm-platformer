/**
 * Application shell: screen flow, input, the frame loop and the bridge between
 * game events and the renderer/HUD.
 *
 * Keeping this in one place means the individual modules stay dumb: `Game`
 * knows nothing about DOM, `Renderer3D` knows nothing about scoring.
 */

import { Game, GAME_STATE } from '../game/Game.js';
import { GAME, DIFFICULTIES } from '../config/gameConfig.js';
import { AUTO_QUALITY, QUALITY, QUALITY_ORDER, PALETTES, VISUAL } from '../config/visualConfig.js';
import { createRenderer } from '../render/createRenderer.js';
import { PaletteState } from '../render/palette.js';
import { Hud } from './hud.js';
import { Toaster } from './toast.js';
import { loadSettings, updateSettings, recordScore, getBestScore } from '../utils/storage.js';
import { generateLevel } from '../game/levelGenerator.js';
import {
  photosensitivityModal,
  resultsScreen,
  settingsModal,
  startScreen,
  analyzingScreen,
  levelSelectScreen,
  pauseScreen,
  titleScreen,
} from './screens.js';

export class App {
  constructor({ canvas, overlay, uiRoot, hudRoot, toastRoot }) {
    this.canvas = canvas;
    this.overlay = overlay;
    this.overlayCtx = overlay.getContext('2d');
    this.uiRoot = uiRoot;
    this.hudRoot = hudRoot;

    this.settings = loadSettings();
    this.toaster = new Toaster(toastRoot);

    this.game = new Game({
      config: GAME,
      onEvent: (event) => this.handleGameEvent(event),
    });

    this.renderer = createRenderer(canvas, {
      quality: this.settings.quality === 'auto' ? 'medium' : this.settings.quality,
      settings: this.settings,
    });
    this.renderer.applySettings(this.settings);
    this.renderer.palette = new PaletteState();

    this.hud = new Hud(hudRoot, { onPause: () => this.togglePause() });

    this.currentScreen = null;
    this.screenDisposer = null;
    this.canResume = false;
    this.pauseModalOpen = false;
    this.resultsShown = false;
    this.resultsTimer = 0;
    this.fireworks = [];
    this.fireworkTimer = 0;

    this.lastFrame = performance.now();
    this.fpsSamples = [];
    this.qualityCooldown = 0;
    this.frame = this.frame.bind(this);

    this.setupInput();
    this.applyVolume();
    this.applyReducedEffectsClass();
  }

  /* ---------------------------------------------------------------- */
  /* Boot                                                            */
  /* ---------------------------------------------------------------- */

  start() {
    this.showTitle();
    this.resize();
    window.addEventListener('resize', () => this.resize());
    requestAnimationFrame(this.frame);

    if (this.renderer.isFallback) {
      this.toaster.show('WebGL is unavailable — running the simplified Canvas 2D renderer.', {
        duration: 7000,
      });
    }

    if (!this.settings.photosensitivityAcknowledged) {
      this.showPhotosensitivityWarning();
    }
  }

  resize() {
    this.renderer.resize();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.overlay.width = Math.floor(window.innerWidth * dpr);
    this.overlay.height = Math.floor(window.innerHeight * dpr);
    this.overlayCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.overlayWidth = window.innerWidth;
    this.overlayHeight = window.innerHeight;
    this.currentScreen?.update?.();
  }

  applyVolume() {
    this.game.audio.setVolume(this.settings.volume ?? 0.85);
  }

  /** Mirror the reduced-effects setting onto the document so CSS can quieten
   *  animations that shaders cannot control. */
  applyReducedEffectsClass() {
    document.body.classList.toggle('reduced-effects', Boolean(this.settings.reducedEffects));
  }

  /* ---------------------------------------------------------------- */
  /* Screen routing                                                  */
  /* ---------------------------------------------------------------- */

  setScreen(screen, { keepHud = false } = {}) {
    this.currentScreen?.node?.dispatchEvent(new Event('screen:dispose'));
    this.screenDisposer?.();
    this.screenDisposer = null;

    this.uiRoot.replaceChildren(screen.node);
    this.currentScreen = screen;
    this.screenDisposer = screen.dispose ?? null;
    if (!keepHud) this.hud.hide();
  }

  clearScreen() {
    this.currentScreen?.node?.dispatchEvent(new Event('screen:dispose'));
    this.screenDisposer?.();
    this.screenDisposer = null;
    this.uiRoot.replaceChildren();
    this.currentScreen = null;
  }

  showTitle() {
    this.game.stop();
    this.game.state = GAME_STATE.IDLE;
    this.canResume = Boolean(this.game.song) && this.game.state !== GAME_STATE.PLAYING;
    this.renderer.setLevel(null);
    this.clearScreen();

    const hasSong = Boolean(this.game.song);
    this.setScreen(
      titleScreen({
        canResume: hasSong,
        onPlay: () => (hasSong ? this.showLevelSelect() : this.showStart()),
        onResume: () => this.showStart(),
        onSettings: () => this.openSettings(),
      }),
    );
  }

  showStart() {
    this.setScreen(
      startScreen({
        difficulty: this.settings.difficulty,
        onDifficulty: (difficulty) => {
          this.settings = updateSettings({ difficulty });
          this.showStart();
        },
        onFile: (file) => this.loadSongFile(file),
        onDemo: () => this.loadDemo(),
        onSettings: () => this.openSettings(),
        onBack: () => this.showTitle(),
      }),
    );
  }

  async loadSongFile(file) {
    const screen = analyzingScreen({ label: 'Decoding audio…' });
    this.setScreen(screen);

    try {
      await this.game.loadFile(file, ({ label, value }) => screen.update({ label, value }));
      this.afterSongLoaded();
    } catch (error) {
      this.toaster.show(error?.message ?? 'That file could not be analysed.', { duration: 6000 });
      this.showStart();
    }
  }

  async loadDemo(onDone = null) {
    const screen = analyzingScreen({ label: 'Synthesising the demo track…' });
    this.setScreen(screen);
    try {
      await this.game.loadDemo(({ label, value }) => screen.update({ label, value }));
      // Small pause so the bar reads 100% before the level appears.
      await new Promise((resolve) => setTimeout(resolve, 220));
      this.afterSongLoaded();
      onDone?.();
    } catch (error) {
      this.toaster.show(error?.message ?? 'The demo track could not be loaded.', {
        duration: 6000,
      });
      this.showStart();
    }
  }

  afterSongLoaded() {
    this.game.setDifficulty(this.settings.difficulty);
    this.showLevelSelect();
  }

  previewLevel(difficulty = this.settings.difficulty) {
    return generateLevel(this.game.analysis, {
      difficulty,
      seed: `${this.game.song.id}:${difficulty}`,
      config: GAME,
    });
  }

  showLevelSelect() {
    if (!this.game.song) return this.showStart();

    const difficulty = this.settings.difficulty;
    const song = this.game.song;
    const level = this.previewLevel(difficulty);
    song.difficultyLabel = DIFFICULTIES[difficulty]?.label ?? '';
    const best = getBestScore(song.id, difficulty);

    const screen = levelSelectScreen({
      song,
      level,
      best,
      difficulty,
      onPlay: () => this.startRun(difficulty),
      onDifficulty: (next) => {
        this.settings = updateSettings({ difficulty: next });
        this.showLevelSelect();
      },
      onBack: () => this.showTitle(),
      onUpload: () => this.showStart(),
    });
    this.setScreen(screen);
  }

  startRun(difficulty = this.settings.difficulty) {
    clearTimeout(this.resultsTimer);
    const level = this.game.start(difficulty);
    if (!level) return;

    this.renderer.setLevel(level);
    this.applyVolume();
    this.resultsShown = false;
    this.clearScreen();
    this.hud.show({ ...this.game.song, difficultyLabel: DIFFICULTIES[difficulty]?.label }, level);
    this.hud.setDifficultyLabel(DIFFICULTIES[difficulty]?.label ?? difficulty);
    this.hudRoot.hidden = false;
    this.overlayCtx.clearRect(0, 0, this.overlayWidth, this.overlayHeight);
    this.fireworks = [];
  }

  togglePause() {
    if (this.game.state === GAME_STATE.PLAYING) {
      this.game.pause();
      this.showPause();
    } else if (this.game.state === GAME_STATE.PAUSED) {
      this.resumeFromPause();
    }
  }

  showPause() {
    this.pauseModalOpen = true;
    this.setScreen(
      pauseScreen({
        onResume: () => this.resumeFromPause(),
        onRestart: () => {
          this.pauseModalOpen = false;
          this.startRun(this.game.difficulty);
        },
        onSettings: () => this.openSettings({ fromPause: true }),
        onQuit: () => {
          this.pauseModalOpen = false;
          this.game.stop();
          this.showTitle();
        },
      }),
      { keepHud: true },
    );
  }

  resumeFromPause() {
    if (this.pauseModalOpen) {
      this.pauseModalOpen = false;
      this.game.resume();
      this.clearScreen();
      this.hudRoot.hidden = false;
    } else if (this.game.state === GAME_STATE.PAUSED) {
      this.game.resume();
      this.clearScreen();
    }
  }

  showResults(results, { best, isBest }) {
    if (this.resultsShown) return;
    this.resultsShown = true;
    this.hud.hide();
    this.overlayCtx.clearRect(0, 0, this.overlayWidth, this.overlayHeight);

    if (results.grade === 'S') this.startFireworks();

    this.setScreen(
      resultsScreen({
        results: { ...results, difficulty: this.game.difficulty },
        best,
        isBest,
        onReplay: () => this.startRun(this.game.difficulty),
        onRetry: () => {
          const order = Object.keys(DIFFICULTIES);
          const next = order[(order.indexOf(this.game.difficulty) + 1) % order.length];
          this.settings = updateSettings({ difficulty: next });
          this.game.setDifficulty(next);
          this.showLevelSelect();
        },
        onSongSelect: () => this.showStart(),
        onSettings: () => this.openSettings(),
      }),
    );
  }

  /** Persist a completed run and show the results screen. */
  recordAndShow(results, delay) {
    // A run that never scored a note is not a personal best.
    const { best, isBest } =
      results.judged > 0
        ? recordScore(this.game.song.id, this.game.difficulty, results)
        : { best: getBestScore(this.game.song.id, this.game.difficulty), isBest: false };
    this.resultsTimer = window.setTimeout(() => this.showResults(results, { best, isBest }), delay);
  }

  handleFinish() {
    this.overlayCtx.clearRect(0, 0, this.overlayWidth, this.overlayHeight);
    this.recordAndShow(this.game.results(), 650);
  }

  handleDeath() {
    this.game.audio.pause();
    this.recordAndShow(this.game.results(), 1400);
  }

  /* ---------------------------------------------------------------- */
  /* Settings                                                        */
  /* ---------------------------------------------------------------- */

  openSettings({ fromPause = false } = {}) {
    const modal = settingsModal({
      settings: this.settings,
      onChange: (patch) => {
        this.settings = updateSettings(patch);
        this.applyVolume();
        if (patch.quality !== undefined) {
          const quality = patch.quality === 'auto' ? this.autoQualityTier() : patch.quality;
          this.renderer.setQuality(quality);
        }
        this.renderer.applySettings(this.settings);
        this.applyReducedEffectsClass();
      },
      onClose: () => {
        modal.node.remove();
        if (fromPause) this.showPause();
      },
    });
    this.uiRoot.append(modal.node);
  }

  showPhotosensitivityWarning() {
    const modal = photosensitivityModal({
      onAccept: () => {
        this.settings = updateSettings({ photosensitivityAcknowledged: true });
        modal.node.remove();
      },
      onReduced: () => {
        this.settings = updateSettings({
          photosensitivityAcknowledged: true,
          reducedEffects: true,
          shake: false,
          flashing: false,
          chromatic: false,
        });
        this.renderer.applySettings(this.settings);
        this.applyReducedEffectsClass();
        modal.node.remove();
        this.toaster.show('Reduced effects enabled — change it any time in Settings.');
      },
    });
    this.uiRoot.append(modal.node);
  }

  autoQualityTier() {
    // Pick a tier from the device, then let the frame loop step it down.
    const memory = navigator.deviceMemory ?? 8;
    if (memory <= 4) return 'low';
    if (window.devicePixelRatio > 1.5) return 'medium';
    return 'medium';
  }

  /* ---------------------------------------------------------------- */
  /* Input                                                           */
  /* ---------------------------------------------------------------- */

  isTypingTarget(target) {
    return (
      target instanceof HTMLElement &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'SELECT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'BUTTON')
    );
  }

  setupInput() {
    window.addEventListener(
      'keydown',
      (event) => {
        const typing = this.isTypingTarget(event.target);

        if (event.code === 'Escape') {
          event.preventDefault();
          this.togglePause();
          return;
        }

        if (event.code === 'KeyR' && !typing) {
          if (
            this.game.state === GAME_STATE.PLAYING ||
            this.game.state === GAME_STATE.PAUSED ||
            this.game.state === GAME_STATE.DEAD
          ) {
            this.pauseModalOpen = false;
            this.resultsShown = false;
            clearTimeout(this.resultsTimer);
            this.startRun(this.game.difficulty);
          }
          return;
        }

        if (typing) return;

        if (event.code === 'Space' || event.code === 'ArrowUp' || event.code === 'KeyW') {
          event.preventDefault();
          if (event.repeat) return;
          if (this.game.state === GAME_STATE.PLAYING) this.game.jump();
          else if (this.game.state === GAME_STATE.PAUSED) this.resumeFromPause();
        }
      },
      { passive: false },
    );

    window.addEventListener('keyup', (event) => {
      if (event.code === 'Space' || event.code === 'ArrowUp' || event.code === 'KeyW') {
        this.game.releaseJump();
      }
    });

    const press = (event) => {
      if (this.isTypingTarget(event.target)) return;
      if (this.game.state === GAME_STATE.PLAYING) {
        if (event.type === 'pointerdown' || event.type === 'touchstart') event.preventDefault();
        this.game.jump();
      }
    };
    const release = () => this.game.releaseJump();

    this.canvas.addEventListener('pointerdown', press, { passive: false });
    this.canvas.addEventListener('pointerup', release);
    this.canvas.addEventListener('pointercancel', release);
    this.canvas.addEventListener('touchstart', press, { passive: false });
    this.canvas.addEventListener('touchend', release);

    window.addEventListener('blur', () => {
      if (this.game.state === GAME_STATE.PLAYING) this.togglePause();
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.game.state === GAME_STATE.PLAYING) this.togglePause();
    });
  }

  /* ---------------------------------------------------------------- */
  /* Game events                                                     */
  /* ---------------------------------------------------------------- */

  handleGameEvent(event) {
    const renderer = this.renderer;
    const palette = PALETTES[this.game.currentSection] ?? PALETTES.verse;

    const player = this.game.player;

    switch (event.type) {
      case 'jump': {
        renderer.spawnRing(player.x, player.y + 10, palette.grid, 90, 0.4);
        renderer.burst(player.x, player.y + 6, {
          count: VISUAL.particles.jumpBurst,
          color: palette.grid,
          speed: 160,
          angle: -Math.PI / 2,
          spread: Math.PI,
          life: 0.45,
          size: 7,
        });
        break;
      }
      case 'land': {
        renderer.spawnRing(player.x, player.y + 4, palette.accent, 70, 0.32);
        renderer.burst(player.x, player.y + 4, {
          count: VISUAL.particles.landBurst,
          color: palette.accent,
          speed: 210,
          angle: 0,
          spread: Math.PI,
          life: 0.5,
          size: 6,
          gravity: 1.4,
        });
        break;
      }
      case 'judge': {
        this.hud.showJudgement(event.grade, event.combo);
        if (event.grade === 'perfect') {
          renderer.burst(player.x + 20, player.y + 30, {
            count: VISUAL.particles.perfectBurst,
            color: '#ffd447',
            speed: 260,
            life: 0.7,
            size: 9,
          });
          renderer.spawnRing(player.x, player.y + 22, '#ffd447', 120, 0.45);
          renderer.flashScreen('#ffffff', 0.07);
          renderer.addShake(VISUAL.post.shakeAmount);
        } else if (event.grade === 'miss') {
          renderer.flashScreen('#ff2e88', 0.06);
          renderer.addShake(1);
        }
        if (event.nearMiss) renderer.nearMiss(palette.accent);
        break;
      }
      case 'milestone': {
        renderer.flashScreen('#ffd447', 0.12);
        renderer.addShake(VISUAL.post.shakeAmount * 1.4);
        renderer.spawnRing(player.x, player.y + 26, '#ffd447', 190, 0.6);
        break;
      }
      case 'section': {
        if (event.section?.type === 'drop') renderer.triggerDrop();
        break;
      }
      case 'death': {
        renderer.shatter(player.x, player.y + GAME.player.height * 0.5, [
          palette.accent,
          palette.accent2,
          '#ffffff',
        ]);
        renderer.addShake(VISUAL.post.shakeMax);
        renderer.flashScreen('#ff2e88', 0.22);
        this.handleDeath();
        break;
      }
      case 'finish': {
        this.handleFinish();
        break;
      }
      default:
        break;
    }
  }

  /* ---------------------------------------------------------------- */
  /* Frame                                                           */
  /* ---------------------------------------------------------------- */

  frame(now) {
    const rawDt = Math.min(0.05, Math.max(0.0001, (now - this.lastFrame) / 1000));
    this.lastFrame = now;

    // When the game is paused or dead, keep rendering but freeze the clock.
    const dt = this.game.state === GAME_STATE.PAUSED ? 0 : rawDt;

    this.game.update(dt);
    const mode = this.game.state === GAME_STATE.IDLE ? 'title' : 'game';
    this.game.audioValues = this.game.audioValues ?? {};

    this.renderer.render(dt, {
      game: this.game,
      audio: this.game.audioValues,
      settings: this.settings,
      mode,
    });

    if (this.game.state === GAME_STATE.PLAYING) {
      this.hud.update(this.game, rawDt);
    }

    this.updateFireworks(rawDt);
    this.updateAutoQuality(rawDt);

    requestAnimationFrame(this.frame);
  }

  updateAutoQuality(dt) {
    // The 2D fallback has no quality tiers to trade against; measuring it would
    // only produce a misleading "quality dropped" message.
    if (this.settings.quality !== 'auto' || this.renderer.isFallback) return;
    this.fpsSamples.push(dt);
    if (this.fpsSamples.length > 120) this.fpsSamples.shift();
    this.qualityCooldown = Math.max(0, this.qualityCooldown - dt);

    const total = this.fpsSamples.reduce((sum, value) => sum + value, 0);
    if (total < AUTO_QUALITY.sampleSeconds || this.qualityCooldown > 0) return;

    const fps = this.fpsSamples.length / total;
    const order = QUALITY_ORDER;
    const current = order.indexOf(this.renderer.qualityName);

    if (fps < AUTO_QUALITY.downgradeFps && current > 0) {
      const next = order[current - 1];
      this.renderer.setQuality(next);
      this.toaster.show(
        `Frame rate dropped to ${Math.round(fps)} FPS — quality set to ${QUALITY[next].label}.`,
      );
      this.fpsSamples = [];
      this.qualityCooldown = 6;
    }
  }

  /* ---------------------------------------------------------------- */
  /* S-rank fireworks                                                */
  /* ---------------------------------------------------------------- */

  startFireworks() {
    this.fireworks = [];
    this.fireworkTimer = 0;
  }

  updateFireworks(dt) {
    const ctx = this.overlayCtx;
    if (!this.currentScreen || this.game.state !== GAME_STATE.FINISHED) {
      if (this.fireworks.length === 0) return;
    }

    this.fireworkTimer -= dt;
    if (this.fireworkTimer <= 0 && this.game.state === GAME_STATE.FINISHED) {
      this.fireworkTimer = 0.45 + Math.random() * 0.5;
      const x = this.overlayWidth * (0.2 + Math.random() * 0.6);
      const y = this.overlayHeight * (0.15 + Math.random() * 0.35);
      const hue = Math.floor(Math.random() * 360);
      for (let i = 0; i < 46; i += 1) {
        const angle = (i / 46) * Math.PI * 2 + Math.random() * 0.2;
        const speed = 90 + Math.random() * 190;
        this.fireworks.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: 1,
          color: `hsl(${hue + Math.random() * 40}, 100%, ${60 + Math.random() * 20}%)`,
        });
      }
    }

    if (this.fireworks.length === 0) return;

    ctx.clearRect(0, 0, this.overlayWidth, this.overlayHeight);
    ctx.globalCompositeOperation = 'lighter';
    for (const particle of this.fireworks) {
      particle.life -= dt * 0.8;
      if (particle.life <= 0) continue;
      particle.vy += 220 * dt;
      particle.vx *= 0.99;
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      ctx.globalAlpha = Math.max(0, particle.life);
      ctx.fillStyle = particle.color;
      ctx.beginPath();
      ctx.arc(particle.x, particle.y, 2.2 * particle.life + 1, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    this.fireworks = this.fireworks.filter((particle) => particle.life > 0);

    if (this.fireworks.length === 0) {
      ctx.clearRect(0, 0, this.overlayWidth, this.overlayHeight);
    }
  }
}
