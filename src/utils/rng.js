/**
 * Deterministic pseudo-random numbers.
 *
 * The whole point of a seeded RNG here is reproducibility: the same song file
 * plus the same difficulty must always produce the same level, on any machine.
 * `Math.random()` would make that impossible, so it is never used in level
 * generation.
 */

/** Turn any string into a 32-bit unsigned integer seed (FNV-1a). */
export function hashSeed(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Mulberry32: tiny, fast and good enough for content generation.
 * Returns a function producing floats in [0, 1).
 */
export function mulberry32(seed) {
  let state = seed >>> 0;
  return function random() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A small convenience wrapper so generators read like prose. */
export function createRng(seed) {
  const random = mulberry32(typeof seed === 'string' ? hashSeed(seed) : seed);

  return {
    next: random,
    /** Float in [min, max). */
    range: (min, max) => min + random() * (max - min),
    /** Integer in [min, max]. */
    int: (min, max) => Math.floor(min + random() * (max - min + 1)),
    chance: (probability) => random() < probability,
    pick: (items) => items[Math.floor(random() * items.length)],
    /** Weighted pick: `weights[i]` belongs to `items[i]`. */
    weighted: (items, weights) => {
      const total = weights.reduce((sum, w) => sum + w, 0);
      let roll = random() * total;
      for (let i = 0; i < items.length; i += 1) {
        roll -= weights[i];
        if (roll <= 0) return items[i];
      }
      return items[items.length - 1];
    },
  };
}

/**
 * Fisher-Yates shuffle on a copy, so callers never mutate their input.
 */
export function shuffled(items, rng) {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng.next() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
