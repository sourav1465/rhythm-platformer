/** Numeric helpers shared by the audio, game and render layers. */

export const clamp = (value, min, max) => (value < min ? min : value > max ? max : value);

export const clamp01 = (value) => clamp(value, 0, 1);

/** Frame-rate independent attack/decay envelope follower. */
export const envelope = (current, target, dt, attack, decay) => {
  const rate = target > current ? attack : decay;
  // A rate of 0 means "instant"; otherwise the time constant is `rate` seconds.
  if (rate <= 0) return target;
  return current + (target - current) * (1 - Math.exp(-dt / rate));
};
