/**
 * Computer traders.
 *
 * Noise traders trade at random, so you earn the spread from them.
 * Informed traders only trade when your price is wrong, so you lose to them
 * (adverse selection).
 */
import type { Rng } from './rng.ts';

export type TraderType = 'noise' | 'informed';
/** What the trader does, from the trader's side: 'buy' hits your ask, 'sell' hits your bid. */
export type TraderAction = 'buy' | 'sell' | 'pass';

export interface Quote {
  readonly bid: number;
  readonly ask: number;
  readonly size: number;
}

export const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

/** Tighter quotes attract more noise trades. */
export function noiseTradeProbability(width: number, maxWidth: number): number {
  return clamp(1 - width / maxWidth, 0.1, 0.9);
}

/** Which kind of trader arrives this tick. */
export function arrive(rng: Rng, pNoise: number): TraderType {
  return rng.next() < pNoise ? 'noise' : 'informed';
}

export function noiseTrader(rng: Rng, quote: Quote, maxWidth: number): TraderAction {
  // Always draw both numbers so the stream doesn't depend on the quote.
  const u = rng.next();
  const coin = rng.next();
  if (u >= noiseTradeProbability(quote.ask - quote.bid, maxWidth)) return 'pass';
  return coin < 0.5 ? 'buy' : 'sell';
}

export function informedTrader(
  rng: Rng,
  quote: Quote,
  trueValue: number,
  sigma: number,
  edge: number,
): TraderAction {
  const estimate = trueValue + sigma * rng.normal();
  if (estimate > quote.ask + edge) return 'buy';
  if (estimate < quote.bid - edge) return 'sell';
  return 'pass';
}
