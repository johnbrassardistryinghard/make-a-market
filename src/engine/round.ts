/**
 * One round, as a pure reducer: reduce(state, action) returns a new state.
 *
 * Turn-based flow:
 *   createRound → [quote] → next → [quote] → next → … → settled
 * A reveal happens after every `ticksPerReveal` ticks. After the last trading
 * window the round settles on its own.
 *
 * Randomness: the hidden items come from hashSeed(seed, 0), and trader #t from
 * hashSeed(seed, 1, t). The player's quotes can change what a trader does, but
 * never which trader arrives or what they know.
 */
import type { Difficulty } from './difficulty.ts';
import {
  type MarketDef,
  type MarketId,
  fairValue,
  getMarket,
  revealSteps,
  revealedAt,
  stdDev,
} from './markets.ts';
import { createRng, hashSeed } from './rng.ts';
import { type RoundSummary, type Trade, applyTrade, summarize } from './scoring.ts';
import {
  type Quote,
  type TraderAction,
  type TraderType,
  arrive,
  informedTrader,
  noiseTrader,
} from './traders.ts';

export interface RoundConfig {
  readonly marketId: MarketId;
  readonly difficulty: Difficulty;
  readonly seed: number;
}

export interface TickRecord {
  readonly tick: number;
  /** Reveal step in force during this tick. */
  readonly step: number;
  readonly quote: Quote;
  /** Fair value and sd from what was revealed during this tick (what the player could know). */
  readonly fairValue: number;
  readonly stdDev: number;
  readonly traderId: number;
  readonly traderType: TraderType;
  readonly action: TraderAction;
  /** True when the trader wanted to trade but the position limit switched that side off. */
  readonly blocked: boolean;
  readonly trade: Trade | null;
  readonly positionAfter: number;
  readonly cashAfter: number;
}

export type Phase = 'trading' | 'settled';

export interface RoundState {
  readonly config: RoundConfig;
  /** Hidden items. The UI must only show revealedAt(market, items, step). */
  readonly items: readonly number[];
  readonly step: number;
  /** Ticks played so far. */
  readonly tick: number;
  readonly totalTicks: number;
  readonly quote: Quote | null;
  readonly cash: number;
  readonly position: number;
  readonly trades: readonly Trade[];
  readonly ticks: readonly TickRecord[];
  readonly phase: Phase;
  readonly summary: RoundSummary | null;
  /** Why the last action was refused, for the UI to show. */
  readonly error: string | null;
}

export type Action = { readonly type: 'quote'; readonly quote: Quote } | { readonly type: 'next' };

const OUTCOME_STREAM = 0;
const TRADER_STREAM = 1;

export const isHalfStep = (x: number): boolean =>
  Number.isFinite(x) && Math.abs(x * 2 - Math.round(x * 2)) < 1e-9;

export interface QuoteLimits {
  readonly maxWidth: number;
  readonly positionLimit: number;
}

/** Every reason a quote is not allowed (empty when it is valid). */
export function validateQuote(q: Quote, limits: QuoteLimits): string[] {
  const errors: string[] = [];
  if (!isHalfStep(q.bid) || !isHalfStep(q.ask)) errors.push('Prices must move in steps of 0.5.');
  if (!(q.bid < q.ask)) errors.push('Your bid must be below your ask.');
  if (q.ask - q.bid > limits.maxWidth) {
    errors.push(`Your quote can be at most ${limits.maxWidth} wide.`);
  }
  if (!Number.isInteger(q.size) || q.size < 1 || q.size > limits.positionLimit) {
    errors.push(`Size must be a whole number from 1 to ${limits.positionLimit}.`);
  }
  return errors;
}

/** Quote limits for a round: width from the market, position limit from the difficulty. */
export const limitsOf = (s: RoundState): QuoteLimits => ({
  maxWidth: marketOf(s).maxWidth,
  positionLimit: s.config.difficulty.positionLimit,
});

export function totalTicksFor(market: MarketDef, d: Difficulty): number {
  return d.ticksPerReveal * (revealSteps(market) + 1);
}

export function createRound(config: RoundConfig): RoundState {
  const market = getMarket(config.marketId);
  const items = market.generate(createRng(hashSeed(config.seed, OUTCOME_STREAM)));
  return {
    config,
    items,
    step: 0,
    tick: 0,
    totalTicks: totalTicksFor(market, config.difficulty),
    quote: null,
    cash: 0,
    position: 0,
    trades: [],
    ticks: [],
    phase: 'trading',
    summary: null,
    error: null,
  };
}

export const marketOf = (s: RoundState): MarketDef => getMarket(s.config.marketId);

/** Items the player can see right now. */
export const visibleItems = (s: RoundState): number[] =>
  s.phase === 'settled' ? [...s.items] : revealedAt(marketOf(s), s.items, s.step);

export const currentFairValue = (s: RoundState): number => fairValue(marketOf(s), visibleItems(s));
export const currentStdDev = (s: RoundState): number => stdDev(marketOf(s), visibleItems(s));

/** Whether a trader may take this side at your current size without breaking the limit. */
export function sideOpen(s: RoundState, traderSide: 'buy' | 'sell', size: number): boolean {
  const next = s.position + (traderSide === 'buy' ? -size : size);
  return Math.abs(next) <= s.config.difficulty.positionLimit;
}

export function reduce(s: RoundState, action: Action): RoundState {
  if (s.phase === 'settled') return { ...s, error: 'The round is over.' };
  switch (action.type) {
    case 'quote': {
      const errors = validateQuote(action.quote, limitsOf(s));
      if (errors.length > 0) return { ...s, error: errors.join(' ') };
      return { ...s, quote: { ...action.quote }, error: null };
    }
    case 'next':
      if (s.quote === null) return { ...s, error: 'Enter a quote first.' };
      return playTick(s, s.quote);
  }
}

function playTick(s: RoundState, quote: Quote): RoundState {
  const { difficulty: d, seed } = s.config;
  const market = marketOf(s);
  const tick = s.tick + 1;
  const visible = revealedAt(market, s.items, s.step);
  const fair = fairValue(market, visible);
  const sd = stdDev(market, visible);
  const trueValue = market.settle(s.items);
  const scale = stdDev(market, []); // informed sigma and edge are in units of the starting sd

  const rng = createRng(hashSeed(seed, TRADER_STREAM, tick));
  const traderType = arrive(rng, d.pNoise);
  const action =
    traderType === 'noise'
      ? noiseTrader(rng, quote, market.maxWidth)
      : informedTrader(rng, quote, trueValue, d.sigma * scale, d.edge * scale);

  let trade: Trade | null = null;
  let blocked = false;
  let book = { cash: s.cash, position: s.position };
  if (action !== 'pass') {
    if (sideOpen(s, action, quote.size)) {
      trade = {
        tick,
        side: action,
        price: action === 'buy' ? quote.ask : quote.bid,
        size: quote.size,
        traderType,
        traderId: tick,
        fairValueAtTime: fair,
      };
      book = applyTrade(book, trade);
    } else {
      blocked = true;
    }
  }

  const record: TickRecord = {
    tick,
    step: s.step,
    quote,
    fairValue: fair,
    stdDev: sd,
    traderId: tick,
    traderType,
    action,
    blocked,
    trade,
    positionAfter: book.position,
    cashAfter: book.cash,
  };
  const trades = trade ? [...s.trades, trade] : s.trades;
  const ticks = [...s.ticks, record];
  const base = { ...s, tick, cash: book.cash, position: book.position, trades, ticks, error: null };

  if (tick >= s.totalTicks) {
    const settlement = market.settle(s.items);
    return {
      ...base,
      step: revealSteps(market),
      phase: 'settled',
      summary: summarize(
        trades,
        ticks.map((t) => t.positionAfter),
        settlement,
        d.lambda,
      ),
    };
  }
  const step = tick % d.ticksPerReveal === 0 ? s.step + 1 : s.step;
  return { ...base, step };
}

/** A strategy picks a quote from what the player can see. It must not read state.items. */
export type Strategy = (s: RoundState) => Quote;

/** Play a whole round with a strategy that re-quotes before every tick. */
export function playRound(config: RoundConfig, strategy: Strategy): RoundState {
  let s = createRound(config);
  while (s.phase === 'trading') {
    s = reduce(s, { type: 'quote', quote: strategy(s) });
    if (s.error) throw new Error(`Strategy gave an invalid quote: ${s.error}`);
    s = reduce(s, { type: 'next' });
  }
  return s;
}
