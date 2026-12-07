/** Small numeric helpers shared by the audio, game and render layers. */

export const TAU = Math.PI * 2;

export const clamp = (value, min, max) => (value < min ? min : value > max ? max : value);

export const clamp01 = (value) => clamp(value, 0, 1);

export const lerp = (a, b, t) => a + (b - a) * t;

export const inverseLerp = (a, b, value) => (b === a ? 0 : clamp01((value - a) / (b - a)));

export const smoothstep = (t) => {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
};

/** Frame-rate independent exponential smoothing towards `target`. */
export const damp = (current, target, lambda, dt) => lerp(current, target, 1 - Math.exp(-lambda * dt));

/** Frame-rate independent attack/decay envelope follower. */
export const envelope = (current, target, dt, attack, decay) => {
  const rate = target > current ? attack : decay;
  // A rate of 0 means "instant"; otherwise the time constant is `rate` seconds.
  if (rate <= 0) return target;
  return current + (target - current) * (1 - Math.exp(-dt / rate));
};

export const easeOutCubic = (t) => 1 - Math.pow(1 - clamp01(t), 3);
export const easeInCubic = (t) => Math.pow(clamp01(t), 3);
export const easeOutBack = (t) => {
  const x = clamp01(t);
  const c = 1.70158;
  return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2);
};

/** Always-positive modulo, handy for wrapping scanlines and grid offsets. */
export const wrap = (value, period) => ((value % period) + period) % period;
