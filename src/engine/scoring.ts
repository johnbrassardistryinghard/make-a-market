/**
 * Cash, position and P&L.
 *
 * Every trade is recorded from the trader's side: a trader 'buy' hits your ask,
 * so you sell (position goes down, cash goes up).
 */
import type { TraderType } from './traders.ts';

export interface Trade {
  readonly tick: number;
  /** The trader's side. 'buy' = they bought from you at your ask. */
  readonly side: 'buy' | 'sell';
  readonly price: number;
  readonly size: number;
  readonly traderType: TraderType;
  readonly traderId: number;
  /** Fair value (from what had been revealed) when the trade happened. */
  readonly fairValueAtTime: number;
}

export interface Book {
  readonly cash: number;
  readonly position: number;
}

/** Your position change from a trade: the trader buys, so you go short. */
export const positionDelta = (t: Pick<Trade, 'side' | 'size'>): number =>
  t.side === 'buy' ? -t.size : t.size;

export function applyTrade(book: Book, t: Trade): Book {
  const d = positionDelta(t);
  return { cash: book.cash - d * t.price, position: book.position + d };
}

/** What the position would be worth if closed at the current fair value. */
export const markToMarket = (book: Book, fair: number): number => book.cash + book.position * fair;

/** Final P&L = cash + position × final value. */
export const settlePnl = (book: Book, settlement: number): number =>
  book.cash + book.position * settlement;

/** P&L of one trade once the value is known. */
export const tradePnl = (t: Trade, settlement: number): number =>
  positionDelta(t) * (settlement - t.price);

/** Edge per unit against fair value at the time: positive = you got a good price. */
export const tradeEdge = (t: Trade): number =>
  t.side === 'buy' ? t.price - t.fairValueAtTime : t.fairValueAtTime - t.price;

export interface RoundSummary {
  readonly settlement: number;
  readonly cash: number;
  readonly position: number;
  readonly pnl: number;
  /** P&L split by who you traded with. pnlNoise + pnlInformed = pnl. */
  readonly pnlNoise: number;
  readonly pnlInformed: number;
  readonly tradeCount: number;
  /** Size-weighted average edge per unit against fair value, or null with no trades. */
  readonly avgEdge: number | null;
  readonly maxAbsPosition: number;
  /** Average |position| held after each tick. */
  readonly meanAbsPosition: number;
  /** P&L − lambda × mean |position|, so big risky bets don't win by luck. */
  readonly riskAdjusted: number;
}

export function summarize(
  trades: readonly Trade[],
  positionsAfterEachTick: readonly number[],
  settlement: number,
  lambda: number,
): RoundSummary {
  let book: Book = { cash: 0, position: 0 };
  let pnlNoise = 0;
  let pnlInformed = 0;
  let edgeSum = 0;
  let units = 0;
  let maxAbs = 0;
  for (const t of trades) {
    book = applyTrade(book, t);
    maxAbs = Math.max(maxAbs, Math.abs(book.position));
    const p = tradePnl(t, settlement);
    if (t.traderType === 'noise') pnlNoise += p;
    else pnlInformed += p;
    edgeSum += tradeEdge(t) * t.size;
    units += t.size;
  }
  const meanAbs =
    positionsAfterEachTick.length === 0
      ? 0
      : positionsAfterEachTick.reduce((a, p) => a + Math.abs(p), 0) / positionsAfterEachTick.length;
  const pnl = settlePnl(book, settlement);
  return {
    settlement,
    cash: book.cash,
    position: book.position,
    pnl,
    pnlNoise,
    pnlInformed,
    tradeCount: trades.length,
    avgEdge: units === 0 ? null : edgeSum / units,
    maxAbsPosition: maxAbs,
    meanAbsPosition: meanAbs,
    riskAdjusted: pnl - lambda * meanAbs,
  };
}
