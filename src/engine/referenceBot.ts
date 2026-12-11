/**
 * The reference market maker: a "textbook" strategy that the player is graded
 * against (Phase 5), on the same seed.
 *
 *   center = fair value − skew × position   (lean against inventory)
 *   half   = k × stdDev, clamped to [0.5, maxWidth / 2]
 *   quote  = center ± half, rounded to 0.5 steps
 */
import {
  type RoundState,
  type Strategy,
  currentFairValue,
  currentStdDev,
  marketOf,
} from './round.ts';
import { type Quote, clamp } from './traders.ts';

export interface BotParams {
  /** Half-width in standard deviations of the remaining uncertainty. */
  readonly k: number;
  /** How far to shift the quote per unit of position. */
  readonly skew: number;
  readonly size: number;
}

/** Chosen by a sweep over k and skew (`npm run calibrate`): best on Medium and Hard. */
export const DEFAULT_BOT: BotParams = { k: 0.75, skew: 0.5, size: 1 };

export const roundHalf = (x: number): number => Math.round(x * 2) / 2;

export function botQuote(s: RoundState, p: BotParams = DEFAULT_BOT): Quote {
  const d = s.config.difficulty;
  const maxHalf = Math.floor(marketOf(s).maxWidth) / 2; // keeps bid and ask on 0.5 steps
  const half = clamp(roundHalf(p.k * currentStdDev(s)), 0.5, maxHalf);
  const center = roundHalf(currentFairValue(s) - p.skew * s.position);
  return { bid: center - half, ask: center + half, size: Math.min(p.size, d.positionLimit) };
}

export const referenceBot =
  (p: BotParams = DEFAULT_BOT): Strategy =>
  (s) =>
    botQuote(s, p);
