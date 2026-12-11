/**
 * Market definitions. A market is a hidden list of items (dice, coin flips, cards).
 * Some items are revealed during the round, and the settlement value is a function
 * of all of them.
 *
 * Each market gives the exact distribution of the settlement value given what has
 * been revealed. Fair value and standard deviation are that distribution's moments.
 */
import {
  type Distribution,
  mean,
  point,
  scale,
  shift,
  stdDevOf,
  sumOf,
  uniform,
} from './distribution.ts';
import type { Rng } from './rng.ts';

export type MarketId = 'dice-sum' | 'coin-heads' | 'sixes' | 'high-card' | 'dice-product';

export interface MarketDef {
  readonly id: MarketId;
  readonly name: string;
  /** One sentence for the market card. */
  readonly description: string;
  readonly itemCount: number;
  /**
   * Widest allowed quote (ask − bid). Sized to about 1.35 × the starting standard
   * deviation (at least 2), so wide-outcome markets can be quoted wide.
   */
  readonly maxWidth: number;
  /**
   * How many items are visible after each reveal step (cumulative). Its length is
   * the number of reveal steps. The rest are only revealed at settlement.
   */
  readonly revealSchedule: readonly number[];
  /** Draw the hidden items. */
  generate(rng: Rng): number[];
  /** Exact distribution of the settlement value given the revealed items. */
  distribution(revealed: readonly number[]): Distribution;
  /** Settlement value once every item is known. */
  settle(items: readonly number[]): number;
  /** Display text for one item, such as "4", "H" or "Q♥". */
  formatItem(item: number): string;
}

const DIE = [1, 2, 3, 4, 5, 6] as const;
const dieDist = uniform(DIE);
const rollDice = (rng: Rng, n: number): number[] =>
  Array.from({ length: n }, () => rng.int(1, 6));
const sum = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0);

function bernoulli(p: number): Distribution {
  return new Map([
    [0, 1 - p],
    [1, p],
  ]);
}

/** Sum of 3 dice, revealed one die at a time. */
export const diceSum: MarketDef = {
  id: 'dice-sum',
  name: 'Sum of 3 dice',
  description: 'Three dice are rolled. The market settles at their total.',
  itemCount: 3,
  maxWidth: 4,
  revealSchedule: [1, 2],
  generate: (rng) => rollDice(rng, 3),
  distribution: (revealed) => shift(sumOf(dieDist, 3 - revealed.length), sum(revealed)),
  settle: sum,
  formatItem: String,
};

/** Heads in 10 coin flips (items are 1 = heads, 0 = tails), revealed three at a time. */
export const coinHeads: MarketDef = {
  id: 'coin-heads',
  name: 'Heads in 10 flips',
  description: 'A fair coin is flipped 10 times. The market settles at the number of heads.',
  itemCount: 10,
  maxWidth: 2,
  revealSchedule: [3, 6, 9],
  generate: (rng) => Array.from({ length: 10 }, () => (rng.next() < 0.5 ? 1 : 0)),
  distribution: (revealed) => shift(sumOf(bernoulli(0.5), 10 - revealed.length), sum(revealed)),
  settle: sum,
  formatItem: (x) => (x === 1 ? 'H' : 'T'),
};

/** Number of sixes in 6 rolls, revealed two rolls at a time. */
export const sixes: MarketDef = {
  id: 'sixes',
  name: 'Sixes in 6 rolls',
  description: 'A die is rolled 6 times. The market settles at the number of sixes.',
  itemCount: 6,
  maxWidth: 2,
  revealSchedule: [2, 4],
  generate: (rng) => rollDice(rng, 6),
  distribution: (revealed) =>
    shift(
      sumOf(bernoulli(1 / 6), 6 - revealed.length),
      revealed.filter((d) => d === 6).length,
    ),
  settle: (items) => items.filter((d) => d === 6).length,
  formatItem: String,
};

/** Product of 2 dice, with the first die revealed. */
export const diceProduct: MarketDef = {
  id: 'dice-product',
  name: 'Product of 2 dice',
  description: 'Two dice are rolled. The market settles at the first times the second.',
  itemCount: 2,
  maxWidth: 12,
  revealSchedule: [1],
  generate: (rng) => rollDice(rng, 2),
  distribution: (revealed) => {
    if (revealed.length >= 2) return point((revealed[0] ?? 0) * (revealed[1] ?? 0));
    if (revealed.length === 1) return scale(dieDist, revealed[0] ?? 0);
    const out = new Map<number, number>();
    for (const a of DIE) for (const b of DIE) out.set(a * b, (out.get(a * b) ?? 0) + 1 / 36);
    return out;
  },
  settle: (items) => (items[0] ?? 0) * (items[1] ?? 0),
  formatItem: String,
};

// Cards are 0..51. Rank = 2 + floor(card / 4), so 2..14 with Ace = 14. Suit = card % 4.
export const cardRank = (card: number): number => 2 + Math.floor(card / 4);
const RANK_NAMES: Record<number, string> = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
const SUITS = ['♠', '♥', '♦', '♣'] as const;

function choose(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return r;
}

/** Highest rank among 3 cards drawn without replacement, revealed one card at a time. */
export const highCard: MarketDef = {
  id: 'high-card',
  name: 'Highest of 3 cards',
  description:
    'Three cards are drawn from a 52-card deck without replacement. The market settles at the highest rank (J = 11, Q = 12, K = 13, A = 14).',
  itemCount: 3,
  maxWidth: 3.5,
  revealSchedule: [1, 2],
  generate: (rng) => {
    const deck = Array.from({ length: 52 }, (_, i) => i);
    for (let i = 0; i < 3; i++) {
      const j = rng.int(i, 51);
      [deck[i], deck[j]] = [deck[j] ?? 0, deck[i] ?? 0];
    }
    return deck.slice(0, 3);
  },
  distribution: (revealed) => {
    const known = revealed.map(cardRank);
    const knownMax = known.length > 0 ? Math.max(...known) : 0;
    const m = 3 - revealed.length; // cards still to draw
    if (m <= 0) return point(knownMax);
    // Remaining cards at or below each rank.
    const remainingAtOrBelow = (x: number): number =>
      4 * (x - 1) - known.filter((r) => r <= x).length;
    const n = 52 - revealed.length;
    // F(v) = P(final max <= v) = P(all m draws <= v) when v >= knownMax, else 0.
    const F = (v: number): number =>
      v < knownMax ? 0 : choose(remainingAtOrBelow(v), m) / choose(n, m);
    const out = new Map<number, number>();
    for (let v = 2; v <= 14; v++) {
      const p = F(v) - F(v - 1);
      if (p > 0) out.set(v, p);
    }
    return out;
  },
  settle: (items) => Math.max(...items.map(cardRank)),
  formatItem: (card) => {
    const r = cardRank(card);
    return `${RANK_NAMES[r] ?? String(r)}${SUITS[card % 4]}`;
  },
};

export const MARKETS: readonly MarketDef[] = [diceSum, coinHeads, sixes, highCard, diceProduct];

export function getMarket(id: MarketId): MarketDef {
  const m = MARKETS.find((x) => x.id === id);
  if (!m) throw new Error(`Unknown market: ${id}`);
  return m;
}

/** Number of reveal steps before settlement. */
export const revealSteps = (m: MarketDef): number => m.revealSchedule.length;

/** Items visible after `step` reveals (step 0 = nothing revealed yet). */
export function revealedAt(m: MarketDef, items: readonly number[], step: number): number[] {
  if (step <= 0) return [];
  const count = m.revealSchedule[Math.min(step, m.revealSchedule.length) - 1] ?? 0;
  return items.slice(0, count);
}

export function fairValue(m: MarketDef, revealed: readonly number[]): number {
  return mean(m.distribution(revealed));
}

export function stdDev(m: MarketDef, revealed: readonly number[]): number {
  return stdDevOf(m.distribution(revealed));
}
