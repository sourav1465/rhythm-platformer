/**
 * All the screens, built as plain DOM.
 *
 * Each builder returns `{ node, update? }`: `update` exists on the screens that
 * change while they are open (the analysis progress bar, the results count-up).
 */

import { el, formatNumber, formatTime } from './dom.js';
import { DIFFICULTIES } from '../config/gameConfig.js';
import { QUALITY, QUALITY_ORDER } from '../config/visualConfig.js';
import { drawMountainRange } from './levelPreview.js';
import { WaveformRing } from './waveformRing.js';

function difficultyChips(current, onChange) {
  return el(
    'div',
    { class: 'chips', role: 'group', 'aria-label': 'Difficulty' },
    Object.values(DIFFICULTIES).map((difficulty) =>
      el(
        'button',
        {
          class: 'chip',
          type: 'button',
          'aria-pressed': String(difficulty.id === current),
          onclick: () => onChange(difficulty.id),
        },
        [
          difficulty.label,
          el('small', { text: `${Math.round(difficulty.beatDensity * 100)}% of beats` }),
        ],
      ),
    ),
  );
}

export function titleScreen({ onPlay, onSettings, onResume, canResume }) {
  const ringCanvas = el('canvas', {
    width: 460,
    height: 460,
    style: { width: 'min(64vw, 420px)', height: 'min(64vw, 420px)', position: 'absolute' },
    'aria-hidden': 'true',
  });

  const node = el('div', { class: 'screen', style: { justifyContent: 'center' } }, [
    el(
      'div',
      {
        style: {
          position: 'relative',
          display: 'grid',
          placeItems: 'center',
          width: 'min(64vw,420px)',
          height: 'min(64vw,420px)',
        },
      },
      [
        ringCanvas,
        el('div', { class: 'logo', style: { position: 'relative', zIndex: '1' } }, [
          el('span', { text: 'RHYTHM' }),
          el('span', { text: 'PLATFORMER' }),
        ]),
      ],
    ),
    el('p', {
      class: 'tagline',
      text: 'Any song becomes a neon obstacle course. Jump on the beat.',
    }),
    el('div', { class: 'row' }, [
      el(
        'button',
        { class: 'primary', type: 'button', onclick: onPlay },
        canResume ? 'Continue' : 'Play',
      ),
      canResume ? el('button', { type: 'button', onclick: onResume }, 'New song') : null,
      el('button', { class: 'ghost', type: 'button', onclick: onSettings }, 'Settings'),
    ]),
    el('p', {
      class: 'tagline',
      style: { fontSize: '11px', opacity: '0.7' },
      text: 'Space / click / tap to jump · Esc to pause',
    }),
  ]);

  const ring = new WaveformRing(ringCanvas);
  const start = performance.now();
  let raf = 0;

  const draw = (now) => {
    if (!node.isConnected) return;
    ring.draw((now - start) / 1000, null, '#4cf7ff');
    raf = requestAnimationFrame(draw);
  };
  raf = requestAnimationFrame(draw);

  return {
    node,
    dispose: () => cancelAnimationFrame(raf),
  };
}

export function startScreen({ difficulty, onDifficulty, onFile, onDemo, onSettings, onBack }) {
  const fileInput = el('input', {
    type: 'file',
    accept: 'audio/*,.mp3,.wav,.ogg,.flac,.m4a,.aac',
    style: { display: 'none' },
    onchange: (event) => {
      const file = event.target.files?.[0];
      if (file) onFile(file);
      event.target.value = '';
    },
  });

  const dropzone = el(
    'div',
    {
      class: 'dropzone',
      role: 'button',
      tabindex: '0',
      onclick: () => fileInput.click(),
      onkeydown: (event) => {
        if (event.key === 'Enter' || event.key === ' ') fileInput.click();
      },
      ondragover: (event) => {
        event.preventDefault();
        dropzone.classList.add('dragging');
      },
      ondragleave: () => dropzone.classList.remove('dragging'),
      ondrop: (event) => {
        event.preventDefault();
        dropzone.classList.remove('dragging');
        const file = event.dataTransfer?.files?.[0];
        if (file) onFile(file);
      },
    },
    [
      el('strong', { text: 'Drop an audio file' }),
      el('span', { text: 'or click to browse' }),
      el('small', { text: 'MP3 · WAV · OGG · FLAC · M4A — decoded locally, never uploaded' }),
    ],
  );

  const node = el('div', { class: 'screen' }, [
    el('h2', { class: 'screen-title', text: 'Choose your track' }),
    el('div', { class: 'panel stack' }, [
      dropzone,
      fileInput,
      el('div', { class: 'row', style: { justifyContent: 'space-between' } }, [
        el('div', { class: 'hud-label', text: 'DIFFICULTY' }),
        difficultyChips(difficulty, onDifficulty),
      ]),
      el('div', { class: 'row' }, [
        el('button', { type: 'button', onclick: onDemo }, 'Play the demo track'),
        el('button', { class: 'ghost', type: 'button', onclick: onSettings }, 'Settings'),
      ]),
      el('p', {
        class: 'small-print',
        text: `Songs shorter than 8 seconds cannot be analysed. Difficulty: ${DIFFICULTIES[difficulty]?.description ?? ''}`,
      }),
    ]),
    el('button', { class: 'ghost', type: 'button', onclick: onBack }, '← Back'),
  ]);

  return { node };
}

export function analyzingScreen({ label }) {
  const status = el('div', { class: 'small-print', text: label ?? 'Analysing…' });
  const bar = el('i');
  const percent = el('div', { class: 'hud-label', text: '0%' });

  const node = el('div', { class: 'screen' }, [
    el('div', { class: 'spinner' }),
    el('h2', { class: 'screen-title', text: 'Reading the rhythm' }),
    el('div', { class: 'panel stack', style: { textAlign: 'center' } }, [
      status,
      el('div', { class: 'analysis-bar' }, [bar]),
      percent,
    ]),
  ]);

  return {
    node,
    update({ label: nextLabel, value }) {
      if (nextLabel) status.textContent = nextLabel;
      const pct = Math.max(0, Math.min(1, value ?? 0));
      bar.style.width = `${Math.round(pct * 100)}%`;
      percent.textContent = `${Math.round(pct * 100)}%`;
    },
  };
}

export function levelSelectScreen({
  song,
  level,
  best,
  difficulty,
  onPlay,
  onDifficulty,
  onBack,
  onUpload,
}) {
  const canvas = el('canvas', { class: 'mountains', 'aria-label': 'Song waveform and obstacles' });

  const drawPreview = () =>
    drawMountainRange(canvas, song, level, { accent: '#4cf7ff', accent2: '#ff2e88' });

  const beats = song.noBeats
    ? 'no beats found — fallback pulse'
    : `${level.beats.length} beats detected`;
  const bpm = song.bpm ? `${Math.round(song.bpm)} BPM` : 'unknown BPM';
  const confidence = song.bpmConfidence
    ? ` (${Math.round(song.bpmConfidence * 100)}% confident)`
    : '';

  const bestLine = best
    ? `Best: ${formatNumber(best.score)} · ${best.grade} · ${Math.round(best.accuracy * 100)}% accuracy`
    : 'No score yet — set the first one.';

  const node = el('div', { class: 'screen' }, [
    el('h2', { class: 'screen-title', text: 'Level ready' }),
    el('div', { class: 'panel stack' }, [
      el('div', { class: 'track' }, [
        el('div', {}, [
          el('div', { class: 'track-name', text: song.name }),
          el('div', {
            class: 'track-meta',
            text: `${bpm}${confidence} · ${formatTime(song.duration)} · ${beats} · ${level.obstacles.length} obstacles`,
          }),
        ]),
        el('div', { class: 'track-actions' }, [
          el('button', { class: 'ghost', type: 'button', onclick: onUpload }, 'Change'),
        ]),
      ]),
      canvas,
      el('div', { class: 'row', style: { justifyContent: 'space-between', width: '100%' } }, [
        el('div', { class: 'hud-label', text: 'DIFFICULTY' }),
        difficultyChips(difficulty, onDifficulty),
      ]),
      el('div', { class: 'row', style: { justifyContent: 'space-between', width: '100%' } }, [
        el('span', { class: 'small-print', text: bestLine }),
        el('button', { class: 'primary', type: 'button', onclick: onPlay }, 'Run it ▶'),
      ]),
      song.fallbackBeats
        ? el('p', {
            class: 'error-text',
            text: 'We could not find a clear beat in this track, so the level uses a steady 120 BPM pulse. It still plays, it just will not match the music as tightly.',
          })
        : null,
    ]),
    el('button', { class: 'ghost', type: 'button', onclick: onBack }, '← Back'),
  ]);

  // Canvas needs a layout pass before it knows its size.
  requestAnimationFrame(drawPreview);
  return { node, update: drawPreview };
}

export function pauseScreen({ onResume, onRestart, onQuit, onSettings }) {
  return {
    node: el('div', { class: 'screen', style: { background: 'rgba(3,0,12,0.72)' } }, [
      el('h2', { class: 'screen-title', text: 'Paused' }),
      el('div', { class: 'row' }, [
        el('button', { class: 'primary', type: 'button', onclick: onResume }, 'Resume'),
        el('button', { type: 'button', onclick: onRestart }, 'Restart'),
        el('button', { type: 'button', onclick: onSettings }, 'Settings'),
        el('button', { class: 'ghost', type: 'button', onclick: onQuit }, 'Quit to menu'),
      ]),
      el('p', { class: 'small-print', text: 'Esc resumes · R restarts from the top of the song' }),
    ]),
  };
}

export function resultsScreen({
  results,
  best,
  isBest,
  onReplay,
  onSongSelect,
  onRetry,
  onSettings,
}) {
  const scoreNode = el('div', { class: 'big-score', text: '0' });
  const gradeNode = el('div', { class: 'grade', text: results.grade });
  gradeNode.style.color = results.gradeColor;
  gradeNode.style.textShadow = `0 0 40px ${results.gradeColor}, 0 0 90px ${results.gradeColor}`;

  const died = results.died && !results.finished;
  const title = died ? 'Run ended' : 'Song cleared';

  const node = el('div', { class: 'screen', style: { background: 'rgba(3,0,12,0.74)' } }, [
    el('div', { class: 'hud-label', text: title.toUpperCase() }),
    gradeNode,
    scoreNode,
    isBest ? el('div', { class: 'badge', text: 'New personal best' }) : null,
    el('div', { class: 'panel stack', style: { width: 'min(620px, 94vw)' } }, [
      el('div', { class: 'stat-grid' }, [
        stat('Accuracy', `${Math.round(results.accuracy * 100)}%`),
        stat('Max combo', String(results.maxCombo)),
        stat('Perfect', String(results.perfect)),
        stat('Good', String(results.good)),
        stat('Miss', String(results.miss)),
      ]),
      el('div', { class: 'row', style: { justifyContent: 'space-between' } }, [
        el('span', {
          class: 'small-print',
          text: best ? `Best on ${results.difficulty}: ${formatNumber(best.score)}` : '',
        }),
        el('span', {
          class: 'small-print',
          text: `${results.song?.name ?? ''} · ${formatTime(results.duration)}`,
        }),
      ]),
      el('div', { class: 'row' }, [
        el(
          'button',
          { class: 'primary', type: 'button', onclick: onReplay },
          died ? 'Try again' : 'Play again',
        ),
        el('button', { type: 'button', onclick: onRetry }, `Change difficulty`),
        el('button', { type: 'button', onclick: onSongSelect }, 'New song'),
        el('button', { class: 'ghost', type: 'button', onclick: onSettings }, 'Settings'),
      ]),
    ]),
  ]);

  // Animated count-up, 1.1 s. Respects reduced motion.
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (reduced) {
    scoreNode.textContent = formatNumber(results.score);
  } else {
    const start = performance.now();
    let raf = 0;
    const tick = (now) => {
      const t = Math.min(1, (now - start) / 1100);
      const eased = 1 - Math.pow(1 - t, 3);
      scoreNode.textContent = formatNumber(results.score * eased);
      if (t < 1 && node.isConnected) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    node.addEventListener('screen:dispose', () => cancelAnimationFrame(raf), { once: true });
  }

  return { node };
}

function stat(label, value) {
  return el('div', { class: 'stat' }, [el('b', { text: value }), el('span', { text: label })]);
}

export function settingsModal({ settings, onChange, onClose }) {
  const controls = [];

  const toggle = (key, label, hint) => {
    const button = el('button', {
      class: 'toggle',
      type: 'button',
      'aria-pressed': String(Boolean(settings[key])),
      'aria-label': label,
      onclick: () => {
        const next = !settings[key];
        button.setAttribute('aria-pressed', String(next));
        onChange({ [key]: next });
      },
    });
    controls.push(button);
    return el('div', { class: 'setting' }, [
      el('div', {}, [el('label', { text: label }), hint ? el('small', { text: hint }) : null]),
      button,
    ]);
  };

  const qualitySelect = el(
    'select',
    {
      onchange: (event) => onChange({ quality: event.target.value }),
      'aria-label': 'Quality',
    },
    [
      el('option', { value: 'auto', text: 'Auto' }),
      ...QUALITY_ORDER.map((id) =>
        el('option', { value: id, text: QUALITY[id].label, selected: settings.quality === id }),
      ),
    ],
  );
  qualitySelect.value = settings.quality ?? 'auto';

  const volume = el('input', {
    type: 'range',
    min: '0',
    max: '1',
    step: '0.05',
    value: String(settings.volume ?? 0.85),
    'aria-label': 'Volume',
    oninput: (event) => onChange({ volume: Number(event.target.value) }),
  });

  const node = el('div', { class: 'modal-backdrop' }, [
    el(
      'div',
      { class: 'panel stack', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Settings' },
      [
        el('h2', { class: 'screen-title', text: 'Settings' }),
        el('div', { class: 'settings-grid' }, [
          el('div', { class: 'setting' }, [
            el('div', {}, [
              el('label', { text: 'Quality' }),
              el('small', { text: 'Auto drops a tier if the frame rate falls' }),
            ]),
            qualitySelect,
          ]),
          el('div', { class: 'setting' }, [
            el('div', {}, [
              el('label', { text: 'Volume' }),
              el('small', { text: 'Music during a run' }),
            ]),
            volume,
          ]),
          toggle('reducedEffects', 'Reduced effects', 'Disables flashing, strobing and shake'),
          toggle('shake', 'Screen shake', 'Small camera kick on every beat'),
          toggle('flashing', 'Flashing effects', 'Kick flashes and drop inversions'),
          toggle('chromatic', 'Chromatic aberration', 'RGB split that spikes on beats'),
          toggle('grain', 'Film grain', 'Subtle noise over the scene'),
        ]),
        el('div', { class: 'row' }, [
          el('button', { class: 'primary', type: 'button', onclick: onClose }, 'Done'),
        ]),
        el('p', {
          class: 'small-print',
          text: 'This game contains flashing lights and rapid motion. Reduced effects is on by default for anyone who needs it.',
        }),
      ],
    ),
  ]);

  return { node };
}

export function photosensitivityModal({ onAccept, onReduced }) {
  const node = el('div', { class: 'modal-backdrop' }, [
    el(
      'div',
      {
        class: 'panel stack',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': 'Photosensitivity warning',
      },
      [
        el('div', { class: 'warning-icon', text: '⚠' }),
        el('h2', { class: 'screen-title', text: 'Before you play' }),
        el('p', {
          class: 'small-print',
          text:
            'Rhythm Platformer is built around flashing lights, strong colour changes and camera motion synced to the music. ' +
            'A small number of people can experience seizures from flashing patterns — stop playing and seek medical advice if you feel dizzy, ' +
            'nauseous or disoriented.',
        }),
        el('p', {
          class: 'small-print',
          text: 'You can turn down the intensity at any time in Settings.',
        }),
        el('div', { class: 'row' }, [
          el(
            'button',
            { class: 'primary', type: 'button', onclick: onAccept },
            'I understand, play',
          ),
          el('button', { type: 'button', onclick: onReduced }, 'Play with reduced effects'),
        ]),
      ],
    ),
  ]);
  return { node };
}
