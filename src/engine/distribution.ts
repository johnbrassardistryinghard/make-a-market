/**
 * Small exact discrete distributions: value -> probability.
 * Markets describe "what could the final value still be?" with one of these,
 * and fair value / standard deviation are its moments.
 */

export type Distribution = ReadonlyMap<number, number>;

export function point(value: number): Distribution {
  return new Map([[value, 1]]);
}

export function uniform(values: readonly number[]): Distribution {
  const d = new Map<number, number>();
  for (const v of values) d.set(v, (d.get(v) ?? 0) + 1 / values.length);
  return d;
}

/** Distribution of X + Y for independent X and Y. */
export function convolve(a: Distribution, b: Distribution): Distribution {
  const out = new Map<number, number>();
  for (const [x, px] of a) {
    for (const [y, py] of b) out.set(x + y, (out.get(x + y) ?? 0) + px * py);
  }
  return out;
}

/** Sum of n independent copies of d (n = 0 gives the point 0). */
export function sumOf(d: Distribution, n: number): Distribution {
  let out = point(0);
  for (let i = 0; i < n; i++) out = convolve(out, d);
  return out;
}

export function shift(d: Distribution, by: number): Distribution {
  const out = new Map<number, number>();
  for (const [x, p] of d) out.set(x + by, p);
  return out;
}

export function scale(d: Distribution, by: number): Distribution {
  const out = new Map<number, number>();
  for (const [x, p] of d) out.set(x * by, (out.get(x * by) ?? 0) + p);
  return out;
}

export function mean(d: Distribution): number {
  let m = 0;
  for (const [x, p] of d) m += x * p;
  return m;
}

export function variance(d: Distribution): number {
  const m = mean(d);
  let v = 0;
  for (const [x, p] of d) v += p * (x - m) ** 2;
  return v;
}

export function stdDevOf(d: Distribution): number {
  return Math.sqrt(variance(d));
}

export function totalProbability(d: Distribution): number {
  let t = 0;
  for (const p of d.values()) t += p;
  return t;
}
