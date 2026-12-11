import { describe, expect, it } from 'vitest';
import {
  type Trade,
  applyTrade,
  markToMarket,
  summarize,
  tradeEdge,
  tradePnl,
} from '../src/engine/scoring.ts';

// Hand-computed three-trade round, settling at 14:
//   t1 noise trader SELLS 2 at our bid 9 (fair 10.5) → we buy 2:  cash −18, pos +2, edge 1.5/unit
//   t2 informed trader BUYS 1 at our ask 12 (fair 11) → we sell 1: cash  −6, pos +1, edge 1
//   t3 noise trader BUYS 1 at our ask 13 (fair 12)    → we sell 1: cash  +7, pos  0, edge 1
// Final P&L = 7 + 0 × 14 = 7.
// Per trade: t1 = +2 × (14 − 9) = 10, t2 = −1 × (14 − 12) = −2, t3 = −1 × (14 − 13) = −1.
// Noise = 10 − 1 = 9, informed = −2. Avg edge = (1.5 × 2 + 1 + 1) / 4 = 1.25.
const trades: Trade[] = [
  { tick: 1, side: 'sell', price: 9, size: 2, traderType: 'noise', traderId: 1, fairValueAtTime: 10.5 },
  { tick: 2, side: 'buy', price: 12, size: 1, traderType: 'informed', traderId: 2, fairValueAtTime: 11 },
  { tick: 3, side: 'buy', price: 13, size: 1, traderType: 'noise', traderId: 3, fairValueAtTime: 12 },
];

describe('scoring (hand-computed fixture)', () => {
  it('tracks cash and position trade by trade', () => {
    const b1 = applyTrade({ cash: 0, position: 0 }, trades[0]!);
    expect(b1).toEqual({ cash: -18, position: 2 });
    expect(markToMarket(b1, 10.5)).toBe(3);
    const b2 = applyTrade(b1, trades[1]!);
    expect(b2).toEqual({ cash: -6, position: 1 });
    expect(applyTrade(b2, trades[2]!)).toEqual({ cash: 7, position: 0 });
  });

  it('prices each trade against settlement and fair value', () => {
    expect(trades.map((t) => tradePnl(t, 14))).toEqual([10, -2, -1]);
    expect(trades.map(tradeEdge)).toEqual([1.5, 1, 1]);
  });

  it('summarizes P&L, attribution, edge and risk', () => {
    const s = summarize(trades, [2, 1, 0, 0], 14, 0.25);
    expect(s.pnl).toBe(7);
    expect(s.cash).toBe(7);
    expect(s.position).toBe(0);
    expect(s.pnlNoise).toBe(9);
    expect(s.pnlInformed).toBe(-2);
    expect(s.tradeCount).toBe(3);
    expect(s.avgEdge).toBeCloseTo(1.25, 12);
    expect(s.maxAbsPosition).toBe(2);
    expect(s.meanAbsPosition).toBeCloseTo(0.75, 12);
    expect(s.riskAdjusted).toBeCloseTo(7 - 0.25 * 0.75, 12);
  });

  it('handles a round with no trades', () => {
    const s = summarize([], [0, 0, 0], 10, 0.25);
    expect(s.pnl).toBe(0);
    expect(s.avgEdge).toBeNull();
    expect(s.riskAdjusted).toBe(0);
  });
});
