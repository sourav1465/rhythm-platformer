/**
 * Web Audio playback and the game clock.
 *
 * `audioContext.currentTime` is the single source of truth for gameplay: the
 * runner's position, the obstacles and the score are all derived from the
 * number of seconds of *audio* that have played, never from frame counts.
 * A dropped frame therefore changes nothing about where the player is.
 */

import { REALTIME } from '../config/audioConfig.js';

export class AudioEngine {
  constructor() {
    /** @type {AudioContext|null} */
    this.ctx = null;
    this.buffer = null;
    this.source = null;
    this.gain = null;
    this.analyser = null;
    this.frequencyData = null;
    this.timeData = null;

    /** Context time at which the current playback started. */
    this.startedAt = 0;
    /** Song position at that start (for restarts mid-song). */
    this.startOffset = 0;
    this.playing = false;
    this.pausedAt = 0;
    this.volume = 0.85;
  }

  /** Lazily create the context: browsers only allow it after a user gesture. */
  ensureContext() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return this.ctx;
    }
    const Ctor = globalThis.AudioContext ?? globalThis.webkitAudioContext;
    if (!Ctor) throw new Error('Web Audio API is not available in this browser.');
    this.ctx = new Ctor();

    this.gain = this.ctx.createGain();
    this.gain.gain.value = this.volume;

    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = REALTIME.fftSize;
    this.analyser.smoothingTimeConstant = REALTIME.smoothing;

    this.gain.connect(this.analyser);
    this.analyser.connect(this.ctx.destination);

    this.frequencyData = new Uint8Array(this.analyser.frequencyBinCount);
    this.timeData = new Uint8Array(this.analyser.fftSize);
    return this.ctx;
  }

  /** Decode a File/Blob into an AudioBuffer. Throws a friendly error. */
  async decodeFile(file) {
    if (!file) throw new Error('No file selected.');
    if (file.size > 120 * 1024 * 1024) {
      throw new Error('That file is larger than 120 MB — try a shorter track.');
    }
    const ctx = this.ensureContext();
    const arrayBuffer = await file.arrayBuffer();
    try {
      const buffer = await ctx.decodeAudioData(arrayBuffer);
      return { buffer, arrayBuffer };
    } catch {
      throw new Error(
        `Could not decode "${file.name}". Supported formats are MP3, WAV, OGG, FLAC, M4A and AAC — ` +
          'the browser decides which ones it can play.',
      );
    }
  }

  /** Decode an already-fetched ArrayBuffer (used for the demo track). */
  async decodeArrayBuffer(arrayBuffer) {
    const ctx = this.ensureContext();
    return ctx.decodeAudioData(arrayBuffer);
  }

  setBuffer(buffer) {
    this.stop();
    this.buffer = buffer;
    this.pausedAt = 0;
  }

  get duration() {
    return this.buffer?.duration ?? 0;
  }

  /** Song position in seconds, derived from the audio clock. */
  get currentTime() {
    if (!this.buffer) return 0;
    if (!this.playing) return Math.min(this.pausedAt, this.buffer.duration);
    const elapsed = this.ctx.currentTime - this.startedAt + this.startOffset;
    return Math.max(0, Math.min(elapsed, this.buffer.duration));
  }

  setVolume(value) {
    this.volume = Math.max(0, Math.min(1, value));
    if (this.gain) this.gain.gain.value = this.volume;
  }

  /** Start (or restart) playback from `offset` seconds. */
  play(offset = 0) {
    if (!this.buffer) return;
    this.ensureContext();
    this.stopSource();

    const source = this.ctx.createBufferSource();
    source.buffer = this.buffer;
    source.connect(this.gain);
    // A gained source must not loop: the song defines the level's length.
    source.start(0, Math.min(offset, this.buffer.duration));
    this.source = source;
    this.source.onended = () => {
      if (this.source === source) this.playing = false;
    };

    this.startedAt = this.ctx.currentTime;
    this.startOffset = offset;
    this.playing = true;
  }

  pause() {
    if (!this.playing) return;
    this.pausedAt = this.currentTime;
    this.stopSource();
    this.playing = false;
  }

  resume() {
    if (this.playing || !this.buffer) return;
    this.play(this.pausedAt);
  }

  togglePause() {
    if (this.playing) this.pause();
    else this.resume();
  }

  stop() {
    this.stopSource();
    this.playing = false;
    this.pausedAt = 0;
  }

  stopSource() {
    if (!this.source) return;
    try {
      this.source.onended = null;
      this.source.stop();
      this.source.disconnect();
    } catch {
      /* already stopped */
    }
    this.source = null;
  }

  /** Latest analyser frame. Returns null when nothing is playing. */
  readSpectrum() {
    if (!this.analyser) return null;
    this.analyser.getByteFrequencyData(this.frequencyData);
    this.analyser.getByteTimeDomainData(this.timeData);
    return { frequency: this.frequencyData, time: this.timeData };
  }
}
