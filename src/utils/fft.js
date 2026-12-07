/**
 * Minimal radix-2 FFT.
 *
 * Beat detection needs a few thousand short FFTs and the browser's built-in
 * `AnalyserNode` only works on live audio, so we do the transform ourselves.
 * Keeping it here (and dependency-free) also makes it trivially testable.
 */

/** In-place iterative Cooley-Tukey FFT. `size` must be a power of two. */
export function fftInPlace(re, im) {
  const size = re.length;
  if (size !== im.length || (size & (size - 1)) !== 0) {
    throw new Error(`fftInPlace: size must be a power of two, got ${size}`);
  }

  // Bit-reversal permutation.
  for (let i = 1, j = 0; i < size; i += 1) {
    let bit = size >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }

  for (let length = 2; length <= size; length <<= 1) {
    const angle = (-2 * Math.PI) / length;
    const wRe = Math.cos(angle);
    const wIm = Math.sin(angle);
    const half = length >> 1;
    for (let start = 0; start < size; start += length) {
      let curRe = 1;
      let curIm = 0;
      for (let k = 0; k < half; k += 1) {
        const evenRe = re[start + k];
        const evenIm = im[start + k];
        const oddRe = re[start + k + half] * curRe - im[start + k + half] * curIm;
        const oddIm = re[start + k + half] * curIm + im[start + k + half] * curRe;
        re[start + k] = evenRe + oddRe;
        im[start + k] = evenIm + oddIm;
        re[start + k + half] = evenRe - oddRe;
        im[start + k + half] = evenIm - oddIm;

        const nextRe = curRe * wRe - curIm * wIm;
        curIm = curRe * wIm + curIm * wRe;
        curRe = nextRe;
      }
    }
  }

  return { re, im };
}

/** Hann window coefficients, reused across frames. */
export function hannWindow(size) {
  const window = new Float32Array(size);
  for (let i = 0; i < size; i += 1) {
    window[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (size - 1)));
  }
  return window;
}

/**
 * Magnitude spectrum of a real signal frame.
 * `out` is reused between calls to avoid garbage on long songs.
 */
export function magnitudeSpectrum(frame, window, out) {
  const size = frame.length;
  const re = new Float32Array(size);
  const im = new Float32Array(size);
  for (let i = 0; i < size; i += 1) {
    re[i] = frame[i] * (window ? window[i] : 1);
  }
  fftInPlace(re, im);
  const bins = size >> 1;
  const spectrum = out ?? new Float32Array(bins);
  for (let i = 0; i < bins; i += 1) {
    spectrum[i] = Math.hypot(re[i], im[i]) / size;
  }
  return spectrum;
}

/** FFT bin index → frequency in Hz. */
export function binToFrequency(bin, fftSize, sampleRate) {
  return (bin * sampleRate) / fftSize;
}

/** Frequency in Hz → the nearest FFT bin index. */
export function frequencyToBin(frequency, fftSize, sampleRate) {
  return Math.max(0, Math.round((frequency * fftSize) / sampleRate));
}
