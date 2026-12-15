/**
 * View model: everything the page shows, worked out from the engine's RoundState.
 * Pure (no DOM), so the page code only has to draw it and the logic can be tested.
 *
 * It never reads hidden items while the round is trading: only visibleItems().
 */
import { type MarketDef, revealSteps } from '../engine/markets.ts';
import { referenceBot } from '../engine/referenceBot.ts';
import {
  type RoundConfig,
  type RoundState,
  marketOf,
  playRound,
  sideOpen,
  visibleItems,
} from '../engine/round.ts';
import type { RoundSummary } from '../engine/scoring.ts';
import { type TickLine, describeTick } from './format.ts';

export interface Slot {
  /** Display text, or null for an item that is still hidden. */
  readonly text: string | null;
  /** True for items revealed by the most recent reveal (or at settlement). */
  readonly fresh: boolean;
}

export interface Upcoming {
  readonly kind: 'reveal' | 'settle';
  /** Ticks left to play before it happens (1 = after the next tick). */
  readonly inTicks: number;
  /** How many items it shows. */
  readonly count: number;
}

export interface PlayView {
  readonly market: MarketDef;
  readonly slots: readonly Slot[];
  /** Smallest and largest value the market can still settle at. */
  readonly range: { readonly min: number; readonly max: number };
  readonly ticksPlayed: number;
  readonly totalTicks: number;
  readonly upcoming: Upcoming | null;
  readonly justRevealed: boolean;
  readonly cash: number;
  readonly position: number;
  readonly positionLimit: number;
  /**
   * While trading: cash + position × your quote's midpoint (fair value stays hidden).
   * Once settled: the final P&L.
   */
  readonly markedPnl: number;
  /** Whether a trader can buy from you / sell to you at this size without breaking the limit. */
  readonly askOpen: boolean;
  readonly bidOpen: boolean;
  /** Newest first. Trader types are only shown after settlement. */
  readonly log: readonly TickLine[];
}

export function rangeOf(s: RoundState): { min: number; max: number } {
  const keys = [...marketOf(s).distribution(visibleItems(s)).keys()];
  return { min: Math.min(...keys), max: Math.max(...keys) };
}

/** Items shown after `step` reveals. */
const shownAt = (m: MarketDef, step: number): number =>
  step <= 0 ? 0 : (m.revealSchedule[Math.min(step, m.revealSchedule.length) - 1] ?? 0);

export function upcomingOf(s: RoundState): Upcoming | null {
  if (s.phase === 'settled') return null;
  const m = marketOf(s);
  const per = s.config.difficulty.ticksPerReveal;
  const inTicks = (s.step + 1) * per - s.tick;
  if (s.step < revealSteps(m)) {
    return { kind: 'reveal', inTicks, count: shownAt(m, s.step + 1) - shownAt(m, s.step) };
  }
  return { kind: 'settle', inTicks, count: m.itemCount - shownAt(m, s.step) };
}

/** `size` is the size the player is about to quote (to warn before a side switches off). */
export function playView(s: RoundState, size: number): PlayView {
  const m = marketOf(s);
  const per = s.config.difficulty.ticksPerReveal;
  const visible = visibleItems(s);
  const settled = s.phase === 'settled';
  const justRevealed = !settled && s.step > 0 && s.tick === s.step * per;
  const freshFrom = settled ? shownAt(m, revealSteps(m)) : justRevealed ? shownAt(m, s.step - 1) : visible.length;
  const slots: Slot[] = Array.from({ length: m.itemCount }, (_, i) => {
    const item = visible[i];
    return item === undefined
      ? { text: null, fresh: false }
      : { text: m.formatItem(item), fresh: i >= freshFrom };
  });
  const mid = s.quote ? (s.quote.bid + s.quote.ask) / 2 : 0;
  return {
    market: m,
    slots,
    range: rangeOf(s),
    ticksPlayed: s.tick,
    totalTicks: s.totalTicks,
    upcoming: upcomingOf(s),
    justRevealed,
    cash: s.cash,
    position: s.position,
    positionLimit: s.config.difficulty.positionLimit,
    markedPnl: s.summary ? s.summary.pnl : s.cash + s.position * mid,
    askOpen: sideOpen(s, 'buy', size),
    bidOpen: sideOpen(s, 'sell', size),
    log: [...s.ticks].reverse().map((t) => describeTick(t, settled)),
  };
}

export interface Comparison {
  readonly you: RoundSummary;
  readonly bot: RoundSummary;
  /** Your P&L minus the reference bot's. */
  readonly diff: number;
  readonly verdict: string;
}

/**
 * The reference bot plays the same seed. The dice and the traders' arrivals don't
 * depend on quotes, so this compares you and the bot on exactly the same round.
 */
export function compareWithBot(s: RoundState): Comparison | null {
  if (!s.summary) return null;
  const config: RoundConfig = s.config;
  const bot = playRound(config, referenceBot()).summary;
  if (!bot) return null;
  const diff = s.summary.pnl - bot.pnl;
  const verdict =
    Math.abs(diff) < 1e-9
      ? 'You tied the reference market maker.'
      : diff > 0
        ? 'You beat the reference market maker on the same round.'
        : 'The reference market maker did better on the same round.';
  return { you: s.summary, bot, diff, verdict };
}
