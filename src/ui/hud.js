/** In-game HUD: score, combo, judgement popups, accuracy and progress. */

import { el, formatNumber } from './dom.js';
import { COMBO_COLORS } from '../config/visualConfig.js';
import { JUDGEMENT_COLORS } from './colors.js';

export class Hud {
  constructor(container, { onPause }) {
    this.container = container;
    this.onPause = onPause;

    this.songTitle = el('div', { class: 'hud-song-title' });
    this.songMeta = el('div', { class: 'hud-song-meta' });
    this.scoreValue = el('div', { class: 'hud-score', text: '0' });
    this.comboValue = el('div', { class: 'combo-value', text: '0' });
    this.comboBlock = el('div', { class: 'hud-combo' }, [
      this.comboValue,
      el('div', { class: 'combo-label', text: 'COMBO' }),
    ]);
    this.judgement = el('div', { class: 'hud-judgement' });
    this.progressFill = el('i');
    this.sectionTicks = el('div', { class: 'hud-progress-sections' });
    this.accuracy = el('div', { class: 'hud-accuracy', text: '100%' });
    this.pauseButton = el(
      'button',
      {
        class: 'hud-pause',
        type: 'button',
        'aria-label': 'Pause',
        onclick: () => this.onPause?.(),
      },
      '❚❚',
    );
    this.hint = el('div', { class: 'hud-hint', text: 'SPACE / TAP TO JUMP' });

    this.root = el('div', { class: 'hud' }, [
      el('div', { class: 'hud-top' }, [
        el('div', { class: 'hud-song' }, [this.songTitle, this.songMeta]),
        el('div', { class: 'hud-block' }, [
          el('div', { class: 'hud-label', text: 'SCORE' }),
          this.scoreValue,
        ]),
      ]),
      this.comboBlock,
      this.judgement,
      el('div', { class: 'hud-bottom' }, [
        this.pauseButton,
        el('div', { class: 'hud-progress' }, [this.progressFill, this.sectionTicks]),
        this.accuracy,
      ]),
      this.hint,
    ]);

    container.replaceChildren(this.root);
    this.lastScore = -1;
    this.hintTimer = 6;
    this.comboTimer = 0;
  }

  show(song, level) {
    this.container.hidden = false;
    this.songTitle.textContent = song?.name ?? 'Unknown';
    const bpm = song?.bpm ? `${Math.round(song.bpm)} BPM` : 'no tempo';
    this.songMeta.textContent = `${bpm} · ${song?.difficultyLabel ?? ''}`.trim();

    // Section ticks are static for the whole run.
    this.sectionTicks.replaceChildren();
    for (const section of level?.sections ?? []) {
      if (!section.start) continue;
      const tick = el('span');
      tick.style.left = `${(section.start / Math.max(0.001, level.duration)) * 100}%`;
      this.sectionTicks.append(tick);
    }

    this.lastScore = -1;
    this.hintTimer = 6;
    this.hint.style.opacity = '1';
    this.container.hidden = false;
  }

  hide() {
    this.container.hidden = true;
  }

  setDifficultyLabel(label) {
    this.songMeta.textContent = `${this.songMeta.textContent.split(' · ')[0]} · ${label}`;
  }

  update(game, dt) {
    if (this.container.hidden) return;

    const snapshot = game.score;
    if (snapshot.score !== this.lastScore) {
      this.scoreValue.textContent = formatNumber(snapshot.score);
      this.lastScore = snapshot.score;
    }

    this.accuracy.textContent = `${Math.round(snapshot.accuracy * 100)}%`;
    const progress = Math.min(100, game.progress * 100);
    this.progressFill.style.width = `${progress}%`;

    this.comboTimer = Math.max(0, this.comboTimer - dt);
    if (snapshot.combo >= 3) {
      this.comboBlock.classList.add('visible');
      this.comboValue.textContent = String(snapshot.combo);
      const tier = Math.min(COMBO_COLORS.length - 1, Math.floor(snapshot.combo / 10));
      this.comboValue.style.color = COMBO_COLORS[tier];
      this.comboValue.style.textShadow = `0 0 18px ${COMBO_COLORS[tier]}, 0 0 46px ${COMBO_COLORS[tier]}`;
    } else if (this.comboTimer <= 0) {
      this.comboBlock.classList.remove('visible');
    }

    if (this.hintTimer > 0) {
      this.hintTimer -= dt;
      if (this.hintTimer <= 0) this.hint.style.opacity = '0';
    }
  }

  showJudgement(grade, combo = 0) {
    const node = this.judgement;
    node.textContent = grade.toUpperCase();
    node.style.color = JUDGEMENT_COLORS[grade] ?? '#ffffff';
    node.style.textShadow = `0 0 22px ${JUDGEMENT_COLORS[grade] ?? '#ffffff'}`;
    node.classList.remove('pop');
    // Force reflow so the animation restarts on repeated judgements.
    void node.offsetWidth;
    node.classList.add('pop');
    if (grade === 'miss' && combo === 0) this.comboBlock.classList.remove('visible');
  }
}
