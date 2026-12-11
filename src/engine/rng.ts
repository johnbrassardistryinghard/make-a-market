/**
 * Seeded random numbers. The same seed always gives the same game.
 *
 * The engine never calls Math.random: every random draw comes from an Rng made here.
 */

export interface Rng {
  /** Uniform in [0, 1). */
  next(): number;
  /** Uniform integer in [lo, hi], inclusive. */
  int(lo: number, hi: number): number;
  /** Standard normal draw (mean 0, sd 1), via Box–Muller. */
  normal(): number;
}

/** mulberry32: a small, fast 32-bit generator that is good enough for games. */
export function createRng(seed: number): Rng {
  let a = seed >>> 0;
  const next = (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int(lo, hi) {
      return lo + Math.floor(next() * (hi - lo + 1));
    },
    normal() {
      const u1 = 1 - next(); // (0, 1], so log is finite
      const u2 = next();
      return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    },
  };
}

/** MurmurHash3 finalizer: spreads the bits of a 32-bit integer. */
function fmix32(h: number): number {
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/**
 * Combine integers into one well-mixed seed. Used to give each part of a round
 * (the hidden outcome, trader #t) its own independent stream, so a player's
 * choices never change what the dice or the traders do.
 */
export function hashSeed(...parts: number[]): number {
  let h = 0x9e3779b9;
  for (const p of parts) {
    h = fmix32((Math.imul(h ^ fmix32(p >>> 0), 0x01000193) + 0x9e3779b9) >>> 0);
  }
  return h;
}

/** FNV-1a string hash, for seeds such as the daily-challenge date "2026-12-12". */
export function seedFromString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return fmix32(h >>> 0);
}
