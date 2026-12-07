/**
 * localStorage persistence, per song + difficulty.
 *
 * Every access is wrapped: private browsing modes and full quotas throw on
 * write, and a rhythm game must keep working when saving fails.
 */

const SCORES_KEY = 'rhythm-platformer:scores:v1';
const SETTINGS_KEY = 'rhythm-platformer:settings:v1';

const safeRead = (key, fallback) => {
  try {
    const raw = globalThis.localStorage?.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
};

const safeWrite = (key, value) => {
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
};

/** All saved runs, keyed by `songId:difficulty`. */
export function loadScores() {
  return safeRead(SCORES_KEY, {});
}

/**
 * Persist a finished run when it beats the stored one.
 * Returns `{ best, isBest }` where `best` is the resulting record.
 */
export function recordScore(songId, difficulty, run) {
  const scores = loadScores();
  const key = `${songId}:${difficulty}`;
  const current = scores[key];
  const isBest = !current || run.score > current.score;

  if (isBest) {
    scores[key] = {
      score: run.score,
      accuracy: run.accuracy,
      grade: run.grade,
      combo: run.maxCombo,
      date: new Date().toISOString(),
    };
    safeWrite(SCORES_KEY, scores);
  }

  return { best: isBest ? scores[key] : current, isBest };
}

export function getBestScore(songId, difficulty) {
  return loadScores()[`${songId}:${difficulty}`] ?? null;
}

const DEFAULT_SETTINGS = {
  difficulty: 'normal',
  quality: 'auto',
  shake: true,
  flashing: true,
  chromatic: true,
  grain: true,
  reducedEffects: false,
  volume: 0.85,
  photosensitivityAcknowledged: false,
};

export function loadSettings() {
  return { ...DEFAULT_SETTINGS, ...safeRead(SETTINGS_KEY, {}) };
}

export function saveSettings(settings) {
  return safeWrite(SETTINGS_KEY, settings);
}

export function updateSettings(patch) {
  const next = { ...loadSettings(), ...patch };
  saveSettings(next);
  return next;
}
