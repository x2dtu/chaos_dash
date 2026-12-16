/** mulberry32: small seeded PRNG. State is a single uint32 stored in MatchState.rng. */
export function nextRandom(state: { rng: number }): number {
  let t = (state.rng = (state.rng + 0x6d2b79f5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function randInt(state: { rng: number }, n: number): number {
  return Math.floor(nextRandom(state) * n);
}

/** A d6. Scripted dice (tests) are used first. */
export function rollD6(state: { rng: number; script: number[] }): number {
  if (state.script.length) return state.script.shift()!;
  return randInt(state, 6) + 1;
}

export function shuffle<T>(state: { rng: number }, arr: T[]): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = randInt(state, i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
