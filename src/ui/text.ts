/**
 * Words the page uses for each market and difficulty. Content only, no logic.
 */
import type { DifficultyId } from '../engine/difficulty.ts';
import type { MarketId } from '../engine/markets.ts';

/** Singular and plural name of one item, for lines like "1 more die is shown". */
export const ITEM_NOUN: Readonly<Record<MarketId, readonly [string, string]>> = {
  'dice-sum': ['die', 'dice'],
  'coin-heads': ['flip', 'flips'],
  sixes: ['roll', 'rolls'],
  'high-card': ['card', 'cards'],
  'dice-product': ['die', 'dice'],
};

export const itemNoun = (id: MarketId, n: number): string => {
  const [one, many] = ITEM_NOUN[id];
  return `${n} ${n === 1 ? one : many}`;
};

export const MARKET_ICON: Readonly<Record<MarketId, string>> = {
  'dice-sum': '⚃',
  'coin-heads': '◎',
  sixes: '⚅',
  'high-card': '♠',
  'dice-product': '×',
};

export const DIFFICULTY_BLURB: Readonly<Record<DifficultyId, string>> = {
  easy: 'Most traders trade at random. The informed ones are rough guessers.',
  medium: 'More informed traders, and they know more. A good default.',
  hard: 'Almost half the traders are informed and sharp, and your limit is tighter.',
};
