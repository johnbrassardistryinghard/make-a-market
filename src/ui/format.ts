/**
 * Text formatting for the page. Pure functions, no DOM, so they are easy to test.
 */
import type { TickRecord } from '../engine/round.ts';

const MINUS = '−';

/** Trim a number to at most `digits` decimals: 9 → "9", 9.5 → "9.5", 12.25 → "12.25". */
export function fmtNum(x: number, digits = 2): string {
  const rounded = Math.round(x * 10 ** digits) / 10 ** digits;
  const s = String(Object.is(rounded, -0) ? 0 : rounded);
  return s.startsWith('-') ? MINUS + s.slice(1) : s;
}

/** Signed amount for P&L: "+3.5", "−2", "0". */
export function fmtSigned(x: number, digits = 2): string {
  const s = fmtNum(x, digits);
  return x > 0 && s !== '0' ? `+${s}` : s;
}

/** "Long 2", "Short 1" or "Flat". Words, so the meaning never depends on color. */
export function positionLabel(position: number): string {
  if (position > 0) return `Long ${position}`;
  if (position < 0) return `Short ${-position}`;
  return 'Flat';
}

/** "9 @ 12 ×1" */
export function fmtQuote(q: { bid: number; ask: number; size: number }): string {
  return `${fmtNum(q.bid)} @ ${fmtNum(q.ask)} ×${q.size}`;
}

export type Tone = 'good' | 'bad' | 'neutral';

export const toneOf = (x: number): Tone => (x > 1e-9 ? 'good' : x < -1e-9 ? 'bad' : 'neutral');

export interface TickLine {
  readonly tick: number;
  readonly who: string;
  readonly text: string;
  /** From your side: 'bought' when you bought, 'sold' when you sold. */
  readonly kind: 'bought' | 'sold' | 'pass' | 'blocked';
}

/**
 * One line of the trade log. During play the trader is anonymous ("Trader #7");
 * after settlement `showType` adds whether they were a noise or informed trader.
 */
export function describeTick(t: TickRecord, showType: boolean): TickLine {
  const who = showType
    ? `Trader #${t.traderId} (${t.traderType})`
    : `Trader #${t.traderId}`;
  if (t.trade) {
    const youBought = t.trade.side === 'sell';
    return {
      tick: t.tick,
      who,
      kind: youBought ? 'bought' : 'sold',
      text: youBought
        ? `sold you ${t.trade.size} at ${fmtNum(t.trade.price)}`
        : `bought ${t.trade.size} from you at ${fmtNum(t.trade.price)}`,
    };
  }
  if (t.blocked) {
    const side = t.action === 'buy' ? 'buy, but your ask' : 'sell, but your bid';
    return { tick: t.tick, who, kind: 'blocked', text: `wanted to ${side} was off at your position limit` };
  }
  return { tick: t.tick, who, kind: 'pass', text: 'passed' };
}
