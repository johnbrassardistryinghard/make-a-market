/**
 * Difficulty settings. Every knob that changes how hard the game is lives here as data.
 *
 * Informed traders' noise (sigma) and required edge are in units of the market's
 * starting standard deviation, so "Medium" means the same thing on a tight market
 * (sixes, sd ≈ 0.9) and a wide one (product of 2 dice, sd ≈ 8.9). The quote width
 * limit belongs to each market (MarketDef.maxWidth).
 *
 * The values were checked with `npm run calibrate`: the reference bot wins on Easy
 * and Medium in every market (guarded in tests/round.test.ts).
 */

export type DifficultyId = 'easy' | 'medium' | 'hard';

export interface Difficulty {
  readonly id: DifficultyId;
  readonly name: string;
  /** Chance that an arriving trader is a noise trader (otherwise informed). */
  readonly pNoise: number;
  /** Informed traders see the true value + normal(0, sigma × market sd). Smaller = smarter. */
  readonly sigma: number;
  /** Informed traders only trade when their estimate beats your price by edge × market sd. */
  readonly edge: number;
  /** Trader arrivals between reveals. */
  readonly ticksPerReveal: number;
  /** Largest absolute position you may hold. */
  readonly positionLimit: number;
  /** Risk penalty in the score: P&L − lambda × mean |position|. */
  readonly lambda: number;
}

export const DIFFICULTIES: Readonly<Record<DifficultyId, Difficulty>> = {
  easy: {
    id: 'easy',
    name: 'Easy',
    pNoise: 0.8,
    sigma: 0.7,
    edge: 0.35,
    ticksPerReveal: 3,
    positionLimit: 5,
    lambda: 0.25,
  },
  medium: {
    id: 'medium',
    name: 'Medium',
    pNoise: 0.7,
    sigma: 0.5,
    edge: 0.2,
    ticksPerReveal: 3,
    positionLimit: 5,
    lambda: 0.25,
  },
  hard: {
    id: 'hard',
    name: 'Hard',
    pNoise: 0.55,
    sigma: 0.3,
    edge: 0.1,
    ticksPerReveal: 4,
    positionLimit: 3,
    lambda: 0.25,
  },
};
