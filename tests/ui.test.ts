import { describe, expect, it } from 'vitest';
import { DIFFICULTIES } from '../src/engine/difficulty.ts';
import { MARKETS, type MarketId, getMarket } from '../src/engine/markets.ts';
import { referenceBot } from '../src/engine/referenceBot.ts';
import {
  type RoundState,
  type TickRecord,
  createRound,
  limitsOf,
  playRound,
  reduce,
} from '../src/engine/round.ts';
import { describeTick, fmtNum, fmtQuote, fmtSigned, positionLabel, toneOf } from '../src/ui/format.ts';
import {
  type Draft,
  isChanged,
  nudge,
  parseDraft,
  parseNumber,
  startingQuote,
} from '../src/ui/quoteDraft.ts';
import { compareWithBot, playView, rangeOf, upcomingOf } from '../src/ui/view.ts';

const MINUS = '−';
const round = (marketId: MarketId = 'dice-sum', seed = 7, d = DIFFICULTIES.medium) =>
  createRound({ marketId, difficulty: d, seed });
const limits = { maxWidth: 4, positionLimit: 5 };
const draft = (bid: string, ask: string, size = '1'): Draft => ({ bid, ask, size });

/** Play `n` ticks with a fixed quote. */
function playTicks(s: RoundState, n: number, quote = { bid: 9, ask: 12, size: 1 }): RoundState {
  for (let i = 0; i < n; i++) {
    s = reduce(reduce(s, { type: 'quote', quote }), { type: 'next' });
  }
  return s;
}

describe('format', () => {
  it('trims numbers and uses a real minus sign', () => {
    expect(fmtNum(9)).toBe('9');
    expect(fmtNum(9.5)).toBe('9.5');
    expect(fmtNum(12.25)).toBe('12.25');
    expect(fmtNum(1 / 3)).toBe('0.33');
    expect(fmtNum(-2)).toBe(`${MINUS}2`);
    expect(fmtNum(-0.001)).toBe('0');
  });

  it('signs P&L', () => {
    expect(fmtSigned(3.5)).toBe('+3.5');
    expect(fmtSigned(-2)).toBe(`${MINUS}2`);
    expect(fmtSigned(0)).toBe('0');
    expect(fmtSigned(0.001)).toBe('0');
  });

  it('labels positions in words', () => {
    expect(positionLabel(2)).toBe('Long 2');
    expect(positionLabel(-1)).toBe('Short 1');
    expect(positionLabel(0)).toBe('Flat');
    expect(fmtQuote({ bid: 9, ask: 12.5, size: 2 })).toBe('9 @ 12.5 ×2');
    expect(toneOf(1)).toBe('good');
    expect(toneOf(-1)).toBe('bad');
    expect(toneOf(0)).toBe('neutral');
  });

  it('describes ticks from your side, and hides trader types until settlement', () => {
    const base: Omit<TickRecord, 'action' | 'trade' | 'blocked'> = {
      tick: 4,
      step: 1,
      quote: { bid: 9, ask: 12, size: 1 },
      fairValue: 10.5,
      stdDev: 2,
      traderId: 4,
      traderType: 'informed',
      positionAfter: 0,
      cashAfter: 0,
    };
    const trade = {
      tick: 4,
      price: 12,
      size: 1,
      traderType: 'informed' as const,
      traderId: 4,
      fairValueAtTime: 10.5,
    };
    const buy = describeTick(
      { ...base, action: 'buy', blocked: false, trade: { ...trade, side: 'buy' } },
      false,
    );
    expect(buy).toMatchObject({ who: 'Trader #4', kind: 'sold', text: 'bought 1 from you at 12' });
    const sell = describeTick(
      { ...base, action: 'sell', blocked: false, trade: { ...trade, side: 'sell', price: 9 } },
      true,
    );
    expect(sell).toMatchObject({ who: 'Trader #4 (informed)', kind: 'bought', text: 'sold you 1 at 9' });
    expect(describeTick({ ...base, action: 'pass', blocked: false, trade: null }, false).kind).toBe('pass');
    const blocked = describeTick({ ...base, action: 'buy', blocked: true, trade: null }, false);
    expect(blocked.kind).toBe('blocked');
    expect(blocked.text).toContain('ask');
  });
});

describe('quote boxes', () => {
  it('reads numbers people type', () => {
    expect(parseNumber(' 9 ')).toBe(9);
    expect(parseNumber('9.5')).toBe(9.5);
    expect(parseNumber('9,5')).toBe(9.5);
    expect(parseNumber('.5')).toBe(0.5);
    expect(parseNumber(`${MINUS}3`)).toBe(-3);
    expect(parseNumber('')).toBeNull();
    expect(parseNumber('abc')).toBeNull();
    expect(parseNumber('9..5')).toBeNull();
  });

  it('accepts a valid quote', () => {
    expect(parseDraft(draft('9', '12.5', '2'), limits)).toEqual({
      ok: true,
      quote: { bid: 9, ask: 12.5, size: 2 },
    });
  });

  it('names empty boxes', () => {
    const r = parseDraft(draft('', '12'), limits);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.fields).toEqual(['bid']);
      expect(r.errors[0]).toContain('bid');
    }
  });

  it('uses the engine rules and marks the right boxes', () => {
    const step = parseDraft(draft('9.3', '12'), limits);
    expect(step.ok || step.fields).toEqual(['bid']);
    const crossed = parseDraft(draft('12', '9'), limits);
    expect(crossed.ok || crossed.fields).toEqual(['bid', 'ask']);
    const wide = parseDraft(draft('8', '12.5'), limits);
    expect(wide.ok || wide.errors.join(' ')).toContain('at most 4 wide');
    const size = parseDraft(draft('9', '12', '6'), limits);
    expect(size.ok || size.fields).toEqual(['size']);
    expect(parseDraft(draft('9', '12', '1.5'), limits).ok).toBe(false);
  });

  it('starts from the middle of the range, not the fair value', () => {
    // Sixes in 6 rolls: range 0..6, fair value 1.
    expect(startingQuote({ min: 0, max: 6 }, 2)).toEqual({ bid: 2, ask: 4, size: 1 });
    // Product of 2 dice: range 1..36.
    expect(startingQuote({ min: 1, max: 36 }, 12)).toEqual({ bid: 12.5, ask: 24.5, size: 1 });
    // Max width 3.5 stays on 0.5 steps.
    const q = startingQuote({ min: 2, max: 14 }, 3.5);
    expect(q.ask - q.bid).toBe(3);
  });

  it('every starting quote is valid for every market and difficulty', () => {
    for (const m of MARKETS) {
      for (const d of Object.values(DIFFICULTIES)) {
        const s = round(m.id, 1, d);
        const q = startingQuote(rangeOf(s), limitsOf(s).maxWidth);
        expect(reduce(s, { type: 'quote', quote: q }).error).toBeNull();
      }
    }
  });

  const fb = { bid: 9, ask: 12, size: 1 };
  it('moves and resizes the quote', () => {
    const d = draft('9', '12');
    expect(nudge(d, 'up', limits, fb)).toEqual(draft('9.5', '12.5'));
    expect(nudge(d, 'down', limits, fb)).toEqual(draft('8.5', '11.5'));
    expect(nudge(d, 'narrow', limits, fb)).toEqual(draft('9.5', '11.5'));
    expect(nudge(d, 'widen', limits, fb)).toEqual(draft('8.5', '12.5'));
    expect(nudge(d, 'bid+', limits, fb)).toEqual(draft('9.5', '12'));
    expect(nudge(d, 'ask-', limits, fb)).toEqual(draft('9', '11.5'));
    expect(nudge(d, 'size+', limits, fb)).toEqual(draft('9', '12', '2'));
    expect(nudge(d, 'size-', limits, fb)).toEqual(draft('9', '12', '1'));
  });

  it('never nudges into an invalid quote', () => {
    // At max width, widen only adds what fits.
    expect(nudge(draft('8.5', '12'), 'widen', limits, fb)).toEqual(draft('8.5', '12.5'));
    expect(nudge(draft('8', '12'), 'widen', limits, fb)).toEqual(draft('8', '12'));
    expect(nudge(draft('8', '12'), 'ask+', limits, fb)).toEqual(draft('8', '12'));
    expect(nudge(draft('8', '12'), 'bid-', limits, fb)).toEqual(draft('8', '12'));
    // At the minimum width, narrowing and crossing are refused.
    expect(nudge(draft('9', '10'), 'narrow', limits, fb)).toEqual(draft('9', '9.5'));
    expect(nudge(draft('9', '9.5'), 'narrow', limits, fb)).toEqual(draft('9', '9.5'));
    expect(nudge(draft('9', '9.5'), 'bid+', limits, fb)).toEqual(draft('9', '9.5'));
    expect(nudge(draft('9', '9.5'), 'ask-', limits, fb)).toEqual(draft('9', '9.5'));
    // Size stays within 1..limit.
    expect(nudge(draft('9', '12', '5'), 'size+', limits, fb).size).toBe('5');
    expect(nudge(draft('9', '12', '1'), 'size-', limits, fb).size).toBe('1');
  });

  it('falls back to the last good quote when a box is unreadable', () => {
    expect(nudge(draft('x', '12'), 'up', limits, fb)).toEqual(draft('9.5', '12.5'));
    // Off-step input snaps to 0.5 first (9.3 → 9.5), then moves.
    expect(nudge(draft('9.3', '12'), 'up', limits, fb).bid).toBe('10');
  });

  it('knows when the boxes differ from the live quote', () => {
    expect(isChanged(draft('9', '12'), null, limits)).toBe(true);
    expect(isChanged(draft('9', '12'), fb, limits)).toBe(false);
    expect(isChanged(draft('9.0', ' 12 '), fb, limits)).toBe(false);
    expect(isChanged(draft('9.5', '12'), fb, limits)).toBe(true);
    expect(isChanged(draft('', '12'), fb, limits)).toBe(true);
  });
});

describe('play view', () => {
  it('hides every item at the start and shows the full range', () => {
    const v = playView(round(), 1);
    expect(v.slots.every((x) => x.text === null)).toBe(true);
    expect(v.range).toEqual({ min: 3, max: 18 });
    expect(v.ticksPlayed).toBe(0);
    expect(v.totalTicks).toBe(9);
    expect(v.upcoming).toEqual({ kind: 'reveal', inTicks: 3, count: 1 });
    expect(v.justRevealed).toBe(false);
    expect(v.log).toEqual([]);
  });

  it('shows a reveal right after it happens, and narrows the range', () => {
    const s = playTicks(round(), 3);
    const v = playView(s, 1);
    expect(s.step).toBe(1);
    expect(v.justRevealed).toBe(true);
    expect(v.slots[0]?.text).toBe(String(s.items[0]));
    expect(v.slots[0]?.fresh).toBe(true);
    expect(v.slots.slice(1).every((x) => x.text === null)).toBe(true);
    const first = s.items[0] ?? 0;
    expect(v.range).toEqual({ min: first + 2, max: first + 12 });
    expect(v.upcoming).toEqual({ kind: 'reveal', inTicks: 3, count: 1 });
    // One tick later the reveal is no longer new.
    expect(playView(playTicks(s, 1), 1).justRevealed).toBe(false);
  });

  it('announces settlement after the last reveal', () => {
    const s = playTicks(round(), 7);
    expect(upcomingOf(s)).toEqual({ kind: 'settle', inTicks: 2, count: 1 });
  });

  it('never shows hidden items while trading', () => {
    for (const m of MARKETS) {
      let s = round(m.id, 3);
      while (s.phase === 'trading') {
        const v = playView(s, 1);
        const shown = v.slots.filter((x) => x.text !== null).length;
        expect(shown).toBe(s.step === 0 ? 0 : (m.revealSchedule[s.step - 1] ?? 0));
        expect(shown).toBeLessThan(m.itemCount);
        expect(v.log.every((l) => !l.who.includes('('))).toBe(true);
        s = reduce(reduce(s, { type: 'quote', quote: referenceBot()(s) }), { type: 'next' });
      }
      const end = playView(s, 1);
      expect(end.slots.every((x) => x.text !== null)).toBe(true);
      expect(end.upcoming).toBeNull();
      expect(end.markedPnl).toBe(s.summary?.pnl);
      expect(end.log.every((l) => l.who.includes('('))).toBe(true);
    }
  });

  it('marks P&L at your quote midpoint, and lists the log newest first', () => {
    const s = playTicks(round('dice-sum', 11), 5);
    const v = playView(s, 1);
    expect(v.markedPnl).toBeCloseTo(s.cash + s.position * 10.5);
    expect(v.log.map((l) => l.tick)).toEqual([5, 4, 3, 2, 1]);
  });

  it('warns when a side would break the position limit', () => {
    const d = DIFFICULTIES.hard; // limit 3
    const s = { ...round('dice-sum', 1, d), position: -3 };
    const v = playView(s, 1);
    expect(v.askOpen).toBe(false);
    expect(v.bidOpen).toBe(true);
    expect(playView({ ...s, position: 2 }, 2).bidOpen).toBe(false);
  });
});

describe('comparison with the reference bot', () => {
  it('compares you with the bot on the same seed', () => {
    const config = { marketId: 'coin-heads' as const, difficulty: DIFFICULTIES.easy, seed: 5 };
    const you = playRound(config, () => ({ bid: 4, ask: 6, size: 1 }));
    const c = compareWithBot(you);
    const bot = playRound(config, referenceBot()).summary;
    expect(c?.bot).toEqual(bot);
    expect(c?.diff).toBeCloseTo((you.summary?.pnl ?? 0) - (bot?.pnl ?? 0));
    expect(c?.verdict).toMatch(/reference market maker/);
  });

  it('ties when you play exactly like the bot', () => {
    const config = { marketId: 'dice-sum' as const, difficulty: DIFFICULTIES.medium, seed: 9 };
    const c = compareWithBot(playRound(config, referenceBot()));
    expect(c?.diff).toBe(0);
    expect(c?.verdict).toBe('You tied the reference market maker.');
  });

  it('has nothing to compare before settlement', () => {
    expect(compareWithBot(round())).toBeNull();
    expect(getMarket('dice-sum').name).toBe('Sum of 3 dice');
  });
});
