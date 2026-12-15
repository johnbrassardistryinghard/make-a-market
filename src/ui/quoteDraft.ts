/**
 * The quote the player is typing, before it is sent to the engine.
 *
 * Inputs are strings (what is in the boxes). parseDraft turns them into a Quote and
 * reuses the engine's own validateQuote, so the page and the engine never disagree
 * about what a valid quote is. nudge applies the ± buttons and arrow keys.
 */
import { roundHalf } from '../engine/referenceBot.ts';
import { type QuoteLimits, validateQuote } from '../engine/round.ts';
import type { Quote } from '../engine/traders.ts';
import { fmtNum } from './format.ts';

export interface Draft {
  readonly bid: string;
  readonly ask: string;
  readonly size: string;
}

export type Field = keyof Draft;

export type ParseResult =
  | { readonly ok: true; readonly quote: Quote }
  | {
      readonly ok: false;
      readonly errors: readonly string[];
      /** Which boxes to mark as wrong. */
      readonly fields: readonly Field[];
    };

/** Read a number from a text box. Accepts "9.5", " 9 ", "9,5" and a typed minus sign. */
export function parseNumber(text: string): number | null {
  const t = text.trim().replace(/−/g, '-').replace(',', '.');
  if (t === '' || !/^-?(\d+\.?\d*|\.\d+)$/.test(t)) return null;
  return Number(t);
}

const LABELS: Record<Field, string> = { bid: 'bid', ask: 'ask', size: 'size' };

export function parseDraft(d: Draft, limits: QuoteLimits): ParseResult {
  const bid = parseNumber(d.bid);
  const ask = parseNumber(d.ask);
  const size = parseNumber(d.size);
  const missing = (['bid', 'ask', 'size'] as const).filter(
    (f) => ({ bid, ask, size })[f] === null,
  );
  if (missing.length > 0) {
    return {
      ok: false,
      fields: missing,
      errors: missing.map((f) => `Enter a number for your ${LABELS[f]}.`),
    };
  }
  const quote: Quote = { bid: bid!, ask: ask!, size: size! };
  const errors = validateQuote(quote, limits);
  if (errors.length === 0) return { ok: true, quote };
  const fields = new Set<Field>();
  for (const e of errors) {
    if (e.includes('0.5')) {
      if (!isHalf(quote.bid)) fields.add('bid');
      if (!isHalf(quote.ask)) fields.add('ask');
    } else if (e.includes('Size')) fields.add('size');
    else {
      fields.add('bid');
      fields.add('ask');
    }
  }
  return { ok: false, errors, fields: [...fields] };
}

const isHalf = (x: number): boolean => Math.abs(x * 2 - Math.round(x * 2)) < 1e-9;

export const draftOf = (q: Quote): Draft => ({
  bid: fmtNum(q.bid).replace('−', '-'),
  ask: fmtNum(q.ask).replace('−', '-'),
  size: String(q.size),
});

/**
 * A neutral first quote: the middle of the range of possible outcomes, at the
 * widest allowed width. It is deliberately not the fair value, so the player
 * still has to think (for skewed markets the middle of the range is far off).
 */
export function startingQuote(range: { min: number; max: number }, maxWidth: number): Quote {
  const center = roundHalf((range.min + range.max) / 2);
  const half = Math.floor(maxWidth) / 2;
  return { bid: center - half, ask: center + half, size: 1 };
}

export type Nudge =
  | 'up'
  | 'down'
  | 'widen'
  | 'narrow'
  | 'bid+'
  | 'bid-'
  | 'ask+'
  | 'ask-'
  | 'size+'
  | 'size-';

const STEP = 0.5;

/**
 * Apply one ± button or arrow key. Boxes that can't be read fall back to `fallback`
 * (the last good quote), so a nudge always lands on a usable quote.
 * up/down move the whole quote, widen/narrow change its width and keep it valid.
 */
export function nudge(d: Draft, n: Nudge, limits: QuoteLimits, fallback: Quote): Draft {
  const read = (f: Field): number => {
    const x = parseNumber(d[f]);
    return x === null ? fallback[f] : f === 'size' ? Math.round(x) : roundHalf(x);
  };
  let bid = read('bid');
  let ask = read('ask');
  let size = read('size');
  const width = ask - bid;
  switch (n) {
    case 'up':
      bid += STEP;
      ask += STEP;
      break;
    case 'down':
      bid -= STEP;
      ask -= STEP;
      break;
    case 'widen':
      if (width + 2 * STEP <= limits.maxWidth) {
        bid -= STEP;
        ask += STEP;
      } else if (width + STEP <= limits.maxWidth) ask += STEP;
      break;
    case 'narrow':
      if (width >= 3 * STEP) {
        bid += STEP;
        ask -= STEP;
      } else if (width >= 2 * STEP) ask -= STEP;
      break;
    case 'bid+':
      if (bid + STEP < ask) bid += STEP;
      break;
    case 'bid-':
      if (ask - (bid - STEP) <= limits.maxWidth) bid -= STEP;
      break;
    case 'ask+':
      if (ask + STEP - bid <= limits.maxWidth) ask += STEP;
      break;
    case 'ask-':
      if (ask - STEP > bid) ask -= STEP;
      break;
    case 'size+':
      size = Math.min(limits.positionLimit, size + 1);
      break;
    case 'size-':
      size = Math.max(1, size - 1);
      break;
  }
  size = Math.min(limits.positionLimit, Math.max(1, size));
  return draftOf({ bid, ask, size });
}

/** True when the boxes hold something other than the quote the engine has. */
export function isChanged(d: Draft, live: Quote | null, limits: QuoteLimits): boolean {
  if (live === null) return true;
  const p = parseDraft(d, limits);
  if (!p.ok) return true;
  return p.quote.bid !== live.bid || p.quote.ask !== live.ask || p.quote.size !== live.size;
}
