import { describe, expect, it } from 'vitest';
import { DIFFICULTIES, type Difficulty } from '../src/engine/difficulty.ts';
import { MARKETS, type MarketId, getMarket, revealSteps } from '../src/engine/markets.ts';
import { referenceBot, roundHalf } from '../src/engine/referenceBot.ts';
import { createRng, hashSeed } from '../src/engine/rng.ts';
import {
  type RoundState,
  type Strategy,
  createRound,
  currentFairValue,
  limitsOf,
  playRound,
  reduce,
  validateQuote,
  visibleItems,
} from '../src/engine/round.ts';
import { tradePnl } from '../src/engine/scoring.ts';

const medium = DIFFICULTIES.medium;
const config = (marketId: MarketId, seed: number, difficulty: Difficulty = medium) => ({
  marketId,
  difficulty,
  seed,
});

/** Random valid quotes near fair value, with random sizes, to stress the rules. */
const randomStrategy =
  (seed: number): Strategy =>
  (s) => {
    const rng = createRng(hashSeed(seed, 99, s.tick));
    const { maxWidth, positionLimit } = limitsOf(s);
    const width = 0.5 * rng.int(1, Math.floor(maxWidth * 2));
    const bid = roundHalf(currentFairValue(s) + (rng.next() - 0.5) * 4 - width / 2);
    return { bid, ask: bid + width, size: rng.int(1, positionLimit) };
  };

describe('round rules', () => {
  it('starts in trading with nothing revealed', () => {
    const s = createRound(config('dice-sum', 1));
    expect(s.phase).toBe('trading');
    expect(s.tick).toBe(0);
    expect(visibleItems(s)).toEqual([]);
    expect(s.totalTicks).toBe(medium.ticksPerReveal * (revealSteps(getMarket('dice-sum')) + 1));
  });

  it('refuses to tick before a quote is entered', () => {
    const s = reduce(createRound(config('dice-sum', 1)), { type: 'next' });
    expect(s.error).toMatch(/quote/i);
    expect(s.tick).toBe(0);
  });

  it('rejects invalid quotes and accepts valid ones', () => {
    const limits = { maxWidth: 4, positionLimit: 5 };
    expect(validateQuote({ bid: 9, ask: 12, size: 1 }, limits)).toEqual([]);
    expect(validateQuote({ bid: 9.5, ask: 13.5, size: 5 }, limits)).toEqual([]);
    expect(validateQuote({ bid: 12, ask: 12, size: 1 }, limits)).toHaveLength(1);
    expect(validateQuote({ bid: 13, ask: 12, size: 1 }, limits)).toHaveLength(1);
    expect(validateQuote({ bid: 8, ask: 12.5, size: 1 }, limits)).toHaveLength(1);
    expect(validateQuote({ bid: 9.25, ask: 12, size: 1 }, limits)).toHaveLength(1);
    expect(validateQuote({ bid: 9, ask: 12, size: 0 }, limits)).toHaveLength(1);
    expect(validateQuote({ bid: 9, ask: 12, size: 6 }, limits)).toHaveLength(1);
    expect(validateQuote({ bid: 9, ask: 12, size: 1.5 }, limits)).toHaveLength(1);
    expect(validateQuote({ bid: Number.NaN, ask: 12, size: 1 }, limits).length).toBeGreaterThan(0);

    const s = reduce(createRound(config('dice-sum', 1)), {
      type: 'quote',
      quote: { bid: 8, ask: 13, size: 1 },
    });
    expect(s.error).toMatch(/wide/);
    expect(s.quote).toBeNull();
  });

  it('reveals after every ticksPerReveal ticks, then settles', () => {
    let s = createRound(config('dice-sum', 7));
    s = reduce(s, { type: 'quote', quote: { bid: 9, ask: 12, size: 1 } });
    const reveals: number[] = [];
    while (s.phase === 'trading') {
      s = reduce(s, { type: 'next' });
      reveals.push(visibleItems(s).length);
    }
    // 3 ticks before each reveal: 0,0,1 | 1,1,2 | 2,2,(settled: all 3)
    expect(reveals).toEqual([0, 0, 1, 1, 1, 2, 2, 2, 3]);
    expect(s.summary?.settlement).toBe(s.items.reduce((a, b) => a + b, 0));
    expect(reduce(s, { type: 'next' }).error).toMatch(/over/);
  });
});

describe('round invariants (property tests)', () => {
  const cells = Object.values(DIFFICULTIES).flatMap((d) => MARKETS.map((m) => [d, m] as const));

  it.each(cells.map(([d, m]) => [d.name, m.name, d, m] as const))(
    '%s / %s: P&L identity, attribution and limits hold on every seed',
    (_d, _m, d, m) => {
      for (let seed = 1; seed <= 150; seed++) {
        const s = playRound(config(m.id, seed, d), randomStrategy(seed));
        const sum = s.summary!;
        expect(sum.pnl).toBeCloseTo(s.cash + s.position * sum.settlement, 9);
        const byTrade = s.trades.reduce((a, t) => a + tradePnl(t, sum.settlement), 0);
        expect(byTrade).toBeCloseTo(sum.pnl, 9);
        expect(sum.pnlNoise + sum.pnlInformed).toBeCloseTo(sum.pnl, 9);
        expect(s.ticks).toHaveLength(s.totalTicks);
        for (const t of s.ticks) {
          expect(Math.abs(t.positionAfter)).toBeLessThanOrEqual(d.positionLimit);
          if (t.blocked) expect(t.trade).toBeNull();
          if (t.action === 'pass') expect(t.trade).toBeNull();
        }
        expect(s.trades).toHaveLength(s.ticks.filter((t) => t.trade).length);
      }
    },
  );

  it('the same seed and strategy replay exactly', () => {
    const a = playRound(config('high-card', 42), randomStrategy(1));
    const b = playRound(config('high-card', 42), randomStrategy(1));
    expect(b).toEqual(a);
  });

  it("the player's quotes never change the outcome or who arrives", () => {
    const a = playRound(config('coin-heads', 5), randomStrategy(1));
    const b = playRound(config('coin-heads', 5), referenceBot());
    expect(b.items).toEqual(a.items);
    expect(b.ticks.map((t) => t.traderType)).toEqual(a.ticks.map((t) => t.traderType));
  });
});

describe('the economics', () => {
  const fairPlusMinusOne: Strategy = (s: RoundState) => {
    const f = currentFairValue(s); // always a multiple of 0.5 for dice sums
    return { bid: f - 1, ask: f + 1, size: 1 };
  };
  const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;
  const se = (xs: number[]): number => {
    const m = mean(xs);
    return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1) / xs.length);
  };

  it('quoting fair ± 1 against noise traders only earns money on average', () => {
    const noiseOnly: Difficulty = { ...medium, pNoise: 1, positionLimit: 100 };
    const pnls: number[] = [];
    for (let seed = 1; seed <= 10_000; seed++) {
      const s = playRound(config('dice-sum', seed, noiseOnly), fairPlusMinusOne);
      for (const t of s.trades) expect(t.traderType === 'noise').toBe(true);
      // Every fill is exactly 1 better than fair value at the time.
      if (s.summary!.avgEdge !== null) expect(s.summary!.avgEdge).toBeCloseTo(1, 12);
      pnls.push(s.summary!.pnl);
    }
    expect(mean(pnls)).toBeGreaterThan(3 * se(pnls));
  });

  it('the same quotes against informed traders only lose money (adverse selection)', () => {
    const informedOnly: Difficulty = { ...medium, pNoise: 0, positionLimit: 100 };
    const pnls: number[] = [];
    for (let seed = 1; seed <= 5_000; seed++) {
      pnls.push(playRound(config('dice-sum', seed, informedOnly), fairPlusMinusOne).summary!.pnl);
    }
    expect(mean(pnls)).toBeLessThan(-3 * se(pnls));
  });

  // Calibration guard: if a difficulty change makes Easy or Medium unwinnable for a
  // sensible strategy, this fails. `npm run calibrate` prints the full table.
  it.each(['easy', 'medium'] as const)('the reference bot wins on average on %s in every market', (id) => {
    const bot = referenceBot();
    for (const m of MARKETS) {
      const pnls: number[] = [];
      for (let seed = 1; seed <= 2_000; seed++) {
        pnls.push(playRound(config(m.id, seed, DIFFICULTIES[id]), bot).summary!.pnl);
      }
      expect(mean(pnls), m.name).toBeGreaterThan(2 * se(pnls));
    }
  });
});
