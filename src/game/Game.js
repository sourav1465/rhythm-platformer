/**
 * Game orchestration: song loading, the audio-driven clock, input and events.
 *
 * The renderer and the UI never integrate time themselves; they read
 * `game.time` (seconds of audio played) and react to `game.events`.
 */

import { GAME, DIFFICULTIES } from '../config/gameConfig.js';
import { AudioEngine } from '../audio/audioEngine.js';
import { ReactiveAudio } from '../audio/analyzer.js';
import { analyzeAudioBufferAsync } from '../audio/beatDetector.js';
import { loadDemoTrack, DEMO_INFO } from '../audio/demoTrack.js';
import { generateLevel } from './levelGenerator.js';
import { Player } from './player.js';
import { ScoreKeeper } from './scoring.js';
import { isFinished, sectionAt } from './world.js';
import { hashBuffer, shortId } from '../utils/hash.js';
import { clamp } from '../utils/math.js';

export const GAME_STATE = {
  IDLE: 'idle',
  READY: 'ready',
  PLAYING: 'playing',
  PAUSED: 'paused',
  DEAD: 'dead',
  FINISHED: 'finished',
};

export class Game {
  constructor({ config = GAME, onEvent = () => {} } = {}) {
    this.config = config;
    this.onEvent = onEvent;

    this.audio = new AudioEngine();
    this.reactive = new ReactiveAudio(this.audio);

    this.player = new Player(config);
    this.score = new ScoreKeeper(config);

    this.state = GAME_STATE.IDLE;
    this.time = 0;
    this.level = null;
    this.analysis = null;
    this.song = null;
    this.difficulty = 'normal';

    this.obstacleIndex = 0;
    this.milestones = new Set();
    this.currentSection = null;
    this.lastJumpAt = -Infinity;
    /** Gameplay events consumed by the renderer each frame. */
    this.events = [];
  }

  emit(type, detail = {}) {
    const event = { type, time: this.time, ...detail };
    this.events.push(event);
    this.onEvent(event);
  }

  drainEvents() {
    const events = this.events;
    this.events = [];
    return events;
  }

  get duration() {
    return this.song?.duration ?? 0;
  }

  /* ---------------------------------------------------------------- */
  /* Loading                                                          */
  /* ---------------------------------------------------------------- */

  /** Generate the built-in demo track and analyse it. */
  async loadDemo(onProgress = () => {}) {
    onProgress({ phase: 'render', value: 0.02, label: 'Loading the demo track…' });
    this.audio.ensureContext();

    // Rendering and analysing the demo takes a couple of seconds; do it once
    // and keep the result for replay and difficulty changes.
    if (!this._demoCache) {
      const buffer = await loadDemoTrack(this.audio.ctx);
      const analysis = await analyzeAudioBufferAsync(buffer, {
        onProgress: (value) =>
          onProgress({ phase: 'analyze', value: 0.1 + value * 0.85, label: 'Analysing the beat…' }),
      });
      this._demoCache = { buffer, analysis };
    }

    const { buffer, analysis } = this._demoCache;
    onProgress({ phase: 'analyze', value: 0.98, label: 'Building the level…' });

    return this.prepareSong({
      buffer,
      analysis,
      meta: {
        id: DEMO_INFO.id,
        name: DEMO_INFO.name,
        artist: DEMO_INFO.artist,
        isDemo: true,
      },
    });
  }

  /** Decode and analyse an uploaded file. */
  async loadFile(file, onProgress = () => {}) {
    onProgress({ phase: 'decode', value: 0.02, label: 'Decoding audio…' });
    const { buffer, arrayBuffer } = await this.audio.decodeFile(file);
    const hash = shortId(await hashBuffer(arrayBuffer));

    onProgress({ phase: 'analyze', value: 0.12, label: 'Listening for beats…' });
    const analysis = await analyzeAudioBufferAsync(buffer, {
      onProgress: (value) =>
        onProgress({ phase: 'analyze', value: 0.12 + value * 0.85, label: 'Listening for beats…' }),
    });

    return this.prepareSong({
      buffer,
      analysis,
      meta: {
        id: hash,
        name: file.name.replace(/\.[^.]+$/, ''),
        artist: `${(file.size / 1024 / 1024).toFixed(1)} MB · ${file.type || 'audio'}`,
        isDemo: false,
      },
    });
  }

  /**
   * Store a decoded + analysed song. Beats are always present; a silent or
   * beatless track gets a readable fallback pulse so the game still runs.
   */
  prepareSong({ buffer, analysis, meta }) {
    this.audio.setBuffer(buffer);

    let beats = analysis.beats;
    let fallbackBeats = false;
    if (!beats || beats.length < 4) {
      beats = buildFallbackBeats(buffer.duration);
      fallbackBeats = true;
    }

    this.analysis = { ...analysis, beats, fallbackBeats };
    this.song = {
      ...meta,
      duration: buffer.duration,
      bpm: analysis.bpm ?? 120,
      bpmConfidence: analysis.bpmConfidence ?? 0,
      waveform: analysis.waveform,
      sections: analysis.sections,
      noBeats: Boolean(analysis.noBeats),
      fallbackBeats,
    };

    this.state = GAME_STATE.READY;
    this.player.reset();
    this.score.reset();
    this.time = 0;
    this.obstacleIndex = 0;
    this.currentSection = null;
    this.milestones.clear();

    return this.song;
  }

  setDifficulty(difficulty) {
    if (DIFFICULTIES[difficulty]) this.difficulty = difficulty;
  }

  /* ---------------------------------------------------------------- */
  /* Playback                                                         */
  /* ---------------------------------------------------------------- */

  start(difficulty = this.difficulty) {
    if (!this.song) return null;
    this.setDifficulty(difficulty);

    this.level = generateLevel(this.analysis, {
      difficulty: this.difficulty,
      seed: `${this.song.id}:${this.difficulty}`,
      config: this.config,
    });

    this.player.reset();
    this.score.reset();
    this.obstacleIndex = 0;
    this.time = 0;
    this.currentSection = null;
    this.milestones.clear();
    this.lastJumpAt = -Infinity;

    this.audio.play(0);
    this.state = GAME_STATE.PLAYING;
    this.emit('start', { difficulty: this.difficulty, level: this.level });
    return this.level;
  }

  restart() {
    this.start(this.difficulty);
  }

  pause() {
    if (this.state !== GAME_STATE.PLAYING) return;
    this.audio.pause();
    this.state = GAME_STATE.PAUSED;
    this.emit('pause');
  }

  resume() {
    if (this.state !== GAME_STATE.PAUSED) return;
    this.audio.resume();
    this.state = GAME_STATE.PLAYING;
    this.emit('resume');
  }

  togglePause() {
    if (this.state === GAME_STATE.PLAYING) this.pause();
    else if (this.state === GAME_STATE.PAUSED) this.resume();
  }

  stop() {
    this.audio.stop();
    this.state = GAME_STATE.IDLE;
  }

  /* ---------------------------------------------------------------- */
  /* Input                                                            */
  /* ---------------------------------------------------------------- */

  jump() {
    if (this.state !== GAME_STATE.PLAYING) return;
    if (this.player.press()) {
      this.time = this.audio.currentTime;
      this.lastJumpAt = this.time;
      const obstacle = this.score.noteJump(this.time, this.level);
      this.emit('jump', { obstacle });
    }
  }

  releaseJump() {
    this.player.release();
  }

  /* ---------------------------------------------------------------- */
  /* Frame                                                            */
  /* ---------------------------------------------------------------- */

  update(dt) {
    this.audioValues = this.reactive.update(dt);

    if (this.state !== GAME_STATE.PLAYING) return;

    this.time = this.audio.currentTime;
    this.player.setX(this.time * this.config.scrollSpeed);

    const result = this.player.update(dt, this.level);

    if (result === 'fell') this.handleDeath('fell');
    else if (result && typeof result === 'object' && result.kind === 'hit') {
      this.handleDeath('hit', result.obstacle);
    } else if (result === 'land') {
      this.emit('land', { y: this.player.y });
    }

    if (this.state !== GAME_STATE.PLAYING) return;

    this.checkPasses();
    this.checkSection();

    if (isFinished(this.level, this.time)) this.finish();
  }

  /** Score obstacles the runner has moved past this frame. */
  checkPasses() {
    const obstacles = this.level.obstacles;
    while (
      this.obstacleIndex < obstacles.length &&
      obstacles[this.obstacleIndex].arriveTime <= this.time
    ) {
      const obstacle = obstacles[this.obstacleIndex];
      this.obstacleIndex += 1;

      const offset = obstacle.judged ? obstacle.timingOffset : undefined;
      const judged = this.score.judge(offset, Boolean(obstacle.judged));

      // A near miss is a clear that only just worked: readable slow-mo moment.
      const clearance = this.player.y - (obstacle.y + obstacle.height);
      const nearMiss =
        judged.grade !== 'miss' && obstacle.type !== 'gap' && clearance >= 0 && clearance < 14;

      this.emit('judge', { obstacle, ...judged, nearMiss });

      if (judged.combo > 0) this.checkMilestone();
    }
  }

  checkMilestone() {
    for (const threshold of [10, 25, 50, 100]) {
      if (this.score.combo >= threshold && !this.milestones.has(threshold)) {
        this.milestones.add(threshold);
        this.emit('milestone', { combo: threshold });
      }
    }
  }

  checkSection() {
    const section = sectionAt(this.level, this.time);
    const id = section?.type ?? null;
    if (id && id !== this.currentSection) {
      this.currentSection = id;
      this.emit('section', { section });
    }
  }

  handleDeath(reason, obstacle = null) {
    if (this.state !== GAME_STATE.PLAYING) return;
    this.audio.pause();
    this.state = GAME_STATE.DEAD;
    this.score.registerDeath();
    this.player.die();
    this.emit('death', {
      reason,
      obstacle,
      x: this.player.x,
      y: this.player.y,
    });
  }

  finish() {
    if (this.state !== GAME_STATE.PLAYING) return;
    const bonus = this.score.complete(this.level.duration);
    this.audio.stop();
    this.state = GAME_STATE.FINISHED;
    this.emit('finish', { bonus, results: this.results() });
  }

  /* ---------------------------------------------------------------- */
  /* Read-only views                                                 */
  /* ---------------------------------------------------------------- */

  /** Combined snapshot for the HUD and results screen. */
  results() {
    return {
      ...this.score.snapshot(),
      song: this.song,
      difficulty: this.difficulty,
      duration: this.duration,
      progress: clamp(this.time / Math.max(0.001, this.duration), 0, 1),
    };
  }

  get progress() {
    return clamp(this.time / Math.max(0.001, this.duration), 0, 1);
  }
}

/** A steady 120 BPM pulse for songs the detector could not read. */
function buildFallbackBeats(duration) {
  const beats = [];
  const period = 0.5;
  for (let time = 2.2, index = 0; time < duration - 2; time += period, index += 1) {
    beats.push({
      time: Number(time.toFixed(3)),
      intensity: index % 2 === 0 ? 0.72 : 0.42,
      band: 'low',
    });
  }
  return beats;
}
