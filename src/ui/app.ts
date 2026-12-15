/**
 * The page. It keeps a little UI state (which screen, what is typed in the quote
 * boxes) and draws the engine's RoundState. All game rules live in src/engine.
 */
import { DIFFICULTIES, type DifficultyId } from '../engine/difficulty.ts';
import { MARKETS, type MarketId, getMarket } from '../engine/markets.ts';
import {
  type RoundState,
  createRound,
  limitsOf,
  reduce,
  totalTicksFor,
} from '../engine/round.ts';
import type { Quote } from '../engine/traders.ts';
import { fmtNum, fmtQuote, fmtSigned, positionLabel, toneOf } from './format.ts';
import {
  type Draft,
  type Field,
  type Nudge,
  draftOf,
  isChanged,
  nudge,
  parseDraft,
  startingQuote,
} from './quoteDraft.ts';
import { DIFFICULTY_BLURB, MARKET_ICON, itemNoun } from './text.ts';
import { compareWithBot, playView, rangeOf } from './view.ts';

interface AppState {
  screen: 'setup' | 'play';
  marketId: MarketId;
  difficultyId: DifficultyId;
  round: RoundState | null;
  draft: Draft;
  /** Last quote that was valid, used when a box can't be read. */
  fallback: Quote;
  /** Animate reveals and the newest log line on the next draw only. */
  flash: boolean;
  /** Refusal from the engine, if any (should be rare: the page validates first). */
  engineError: string | null;
}

const SETTINGS_KEY = 'make-a-market:settings';

const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function newSeed(): number {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0] ?? 1;
}

function loadSettings(): { marketId: MarketId; difficultyId: DifficultyId } {
  const fallback = { marketId: 'dice-sum' as MarketId, difficultyId: 'easy' as DifficultyId };
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') as Record<string, unknown>;
    const marketId = MARKETS.find((m) => m.id === raw.marketId)?.id ?? fallback.marketId;
    const d = raw.difficultyId;
    const difficultyId = typeof d === 'string' && d in DIFFICULTIES ? (d as DifficultyId) : fallback.difficultyId;
    return { marketId, difficultyId };
  } catch {
    return fallback;
  }
}

function saveSettings(s: AppState): void {
  try {
    localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({ marketId: s.marketId, difficultyId: s.difficultyId }),
    );
  } catch {
    // Private mode or storage full: settings just won't be remembered.
  }
}

export function mountApp(root: HTMLElement): void {
  const settings = loadSettings();
  const state: AppState = {
    screen: 'setup',
    ...settings,
    round: null,
    draft: { bid: '', ask: '', size: '1' },
    fallback: { bid: 0, ask: 1, size: 1 },
    flash: false,
    engineError: null,
  };

  // ---------- actions ----------

  function start(seed: number): void {
    const round = createRound({
      marketId: state.marketId,
      difficulty: DIFFICULTIES[state.difficultyId],
      seed,
    });
    const first = startingQuote(rangeOf(round), limitsOf(round).maxWidth);
    Object.assign(state, {
      screen: 'play',
      round,
      draft: draftOf(first),
      fallback: first,
      flash: false,
      engineError: null,
    });
    saveSettings(state);
    draw();
    root.querySelector<HTMLElement>('#next')?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }

  function playNext(): void {
    const s = state.round;
    if (!s || s.phase !== 'trading') return;
    const parsed = parseDraft(state.draft, limitsOf(s));
    if (!parsed.ok) {
      drawQuoteFeedback();
      return;
    }
    let next = reduce(s, { type: 'quote', quote: parsed.quote });
    if (!next.error) next = reduce(next, { type: 'next' });
    state.engineError = next.error;
    state.round = next;
    state.fallback = parsed.quote;
    state.flash = true;
    draw();
    if (next.phase === 'settled') {
      root.querySelector<HTMLElement>('#again')?.focus({ preventScroll: true });
      root.querySelector('#settlement')?.scrollIntoView({ block: 'start' });
    }
  }

  function applyNudge(n: Nudge): void {
    const s = state.round;
    if (!s || s.phase !== 'trading') return;
    state.draft = nudge(state.draft, n, limitsOf(s), state.fallback);
    for (const f of ['bid', 'ask', 'size'] as const) {
      const input = root.querySelector<HTMLInputElement>(`#in-${f}`);
      if (input) input.value = state.draft[f];
    }
    drawQuoteFeedback();
  }

  // ---------- drawing ----------

  function draw(): void {
    const focusedId = document.activeElement instanceof HTMLElement ? document.activeElement.id : '';
    root.innerHTML = `${header()}${state.screen === 'setup' ? setupScreen() : playScreen()}${footer()}`;
    state.flash = false;
    if (state.screen === 'play') drawQuoteFeedback();
    if (focusedId) {
      const el = document.getElementById(focusedId);
      if (el instanceof HTMLInputElement) {
        el.focus({ preventScroll: true });
        el.setSelectionRange(el.value.length, el.value.length);
      } else el?.focus({ preventScroll: true });
    }
  }

  function header(): string {
    return `
      <header class="top">
        <button class="brand" data-act="home" aria-label="Make a Market, back to market selection">
          <svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="7" fill="#0b1222"/><path d="M6 20h8v-4H6zM18 16h8v-4h-8z" fill="#38bdf8"/><path d="M16 5v22" stroke="#e2e8f0" stroke-width="2"/></svg>
          <span>Make a Market</span>
        </button>
        ${state.screen === 'play' ? '<button class="ghost small" data-act="home">Change market</button>' : ''}
      </header>`;
  }

  function footer(): string {
    return `<footer class="foot">Educational game only. Not trading or investment advice. · <a href="https://github.com/johnbrassardistryinghard/make-a-market">Source</a></footer>`;
  }

  function setupScreen(): string {
    const d = DIFFICULTIES[state.difficultyId];
    const markets = MARKETS.map((m) => {
      const ticks = totalTicksFor(m, d);
      const checked = m.id === state.marketId;
      return `
        <label class="market-option${checked ? ' selected' : ''}">
           <input type="radio" id="mk-${m.id}" name="market" value="${m.id}" ${checked ? 'checked' : ''} />
          <span class="mo-icon" aria-hidden="true">${MARKET_ICON[m.id]}</span>
          <span class="mo-body">
            <span class="mo-name">${esc(m.name)}</span>
            <span class="mo-desc">${esc(m.description)}</span>
            <span class="mo-meta">${ticks} ticks · ${m.revealSchedule.length} reveal${m.revealSchedule.length === 1 ? '' : 's'} · max width ${fmtNum(m.maxWidth)}</span>
          </span>
        </label>`;
    }).join('');
    const diffs = Object.values(DIFFICULTIES)
      .map((x) => {
        const checked = x.id === state.difficultyId;
        return `
        <label class="seg${checked ? ' selected' : ''}">
          <input type="radio" id="df-${x.id}" name="difficulty" value="${x.id}" ${checked ? 'checked' : ''} />
          <span>${x.name}</span>
        </label>`;
      })
      .join('');
    return `
      <main class="setup">
        <section class="hero">
          <h1>You're the market maker.</h1>
          <p>Quote a price you'll buy at (your <strong>bid</strong>) and a price you'll sell at (your <strong>ask</strong>) on an outcome nobody knows yet. Random traders pay you the spread. Informed traders only trade when your price is wrong.</p>
        </section>
        <section class="panel">
          <h2><span class="num">1</span> Pick a market</h2>
          <div class="market-grid" role="radiogroup" aria-label="Market">${markets}</div>
        </section>
        <section class="panel">
          <h2><span class="num">2</span> Pick a difficulty</h2>
          <div class="segmented" role="radiogroup" aria-label="Difficulty">${diffs}</div>
          <p class="hint">${esc(DIFFICULTY_BLURB[d.id])} Position limit ${d.positionLimit}, a reveal every ${d.ticksPerReveal} ticks.</p>
        </section>
        <section class="panel how">
          <h2><span class="num">3</span> How a round works</h2>
          <ol>
            <li>Set a bid, an ask and a size. Your ask has to be above your bid, prices move in steps of 0.5, and the gap can't be wider than the market allows.</li>
            <li>Press <strong>Next tick</strong>. One trader arrives: they buy from you at your ask, sell to you at your bid, or pass.</li>
            <li>Every few ticks some of the outcome is revealed. Move your quote as you learn more.</li>
            <li>At the end the outcome is revealed. Your profit is <strong>cash + position × final value</strong>.</li>
          </ol>
        </section>
        <div class="start-row">
          <button class="primary big" data-act="start">Start round</button>
        </div>
      </main>`;
  }

  function playScreen(): string {
    const s = state.round;
    if (!s) return '';
    const parsed = parseDraft(state.draft, limitsOf(s));
    const size = parsed.ok ? parsed.quote.size : (s.quote?.size ?? 1);
    const v = playView(s, size);
    const d = s.config.difficulty;
    const settled = s.phase === 'settled';
    const flash = state.flash;

    const slots = v.slots
      .map((slot, i) => {
        const red = slot.text !== null && /[♥♦]/.test(slot.text);
        return slot.text === null
          ? `<li class="tile hidden" aria-label="Item ${i + 1}, hidden">?</li>`
          : `<li class="tile${red ? ' red' : ''}${slot.fresh && flash ? ' fresh' : ''}${slot.fresh ? ' latest' : ''}" aria-label="Item ${i + 1}: ${esc(slot.text)}">${esc(slot.text)}</li>`;
      })
      .join('');

    let upcoming = '';
    if (v.upcoming) {
      const what = itemNoun(v.market.id, v.upcoming.count);
      const when = v.upcoming.inTicks === 1 ? 'after the next tick' : `after ${v.upcoming.inTicks} more ticks`;
      upcoming =
        v.upcoming.kind === 'reveal'
          ? `${what} ${v.upcoming.count === 1 ? 'is' : 'are'} revealed ${when}.`
          : `The round settles ${when}. The last ${what} ${v.upcoming.count === 1 ? 'is' : 'are'} shown then.`;
    }
    const banner =
      v.justRevealed && flash
        ? `<p class="banner" role="status">New information: ${esc(itemNoun(v.market.id, v.slots.filter((x) => x.fresh).length))} revealed. Rethink your quote.</p>`
        : '';

    const pct = (v.ticksPlayed / v.totalTicks) * 100;
    const marketCard = `
      <section class="panel market-card" aria-labelledby="mk-name">
        <div class="mk-head">
          <div>
            <p class="eyebrow">${esc(d.name)} · ${settled ? 'Settled' : `Tick ${Math.min(v.ticksPlayed + 1, v.totalTicks)} of ${v.totalTicks}`}</p>
            <h1 id="mk-name">${esc(v.market.name)}</h1>
          </div>
          <span class="mk-icon" aria-hidden="true">${MARKET_ICON[v.market.id]}</span>
        </div>
        <p class="mk-desc">${esc(v.market.description)}</p>
        <div class="progress" role="progressbar" aria-label="Ticks played" aria-valuemin="0" aria-valuemax="${v.totalTicks}" aria-valuenow="${v.ticksPlayed}"><span style="width:${pct}%"></span></div>
        <ol class="tiles" aria-label="Revealed so far">${slots}</ol>
        ${banner}
        <p class="mk-range">${settled ? '' : `Can still settle anywhere from <strong>${fmtNum(v.range.min)}</strong> to <strong>${fmtNum(v.range.max)}</strong>.`} ${esc(upcoming)}</p>
      </section>`;

    const limit = v.positionLimit;
    const markerPct = ((v.position + limit) / (2 * limit)) * 100;
    const book = `
      <section class="panel book" aria-label="Your book">
        <h2>Your book</h2>
        <div class="meter" aria-label="Position ${esc(positionLabel(v.position))}, limit ${limit} either way">
          <div class="meter-track">
            <span class="meter-zero"></span>
            <span class="meter-fill ${v.position < 0 ? 'short' : 'long'}" style="left:${Math.min(50, markerPct)}%;width:${Math.abs(markerPct - 50)}%"></span>
            <span class="meter-dot" style="left:${markerPct}%"></span>
          </div>
          <div class="meter-labels"><span>Short ${limit}</span><span>Flat</span><span>Long ${limit}</span></div>
        </div>
        <dl class="stats">
          <div><dt>Position</dt><dd>${esc(positionLabel(v.position))}</dd></div>
          <div><dt>Cash</dt><dd>${fmtSigned(v.cash)}</dd></div>
          <div><dt>P&amp;L <span class="dt-note">${settled ? 'final' : 'marked at your mid'}</span></dt><dd class="tone-${toneOf(v.markedPnl)}">${fmtSigned(v.markedPnl)}</dd></div>
        </dl>
      </section>`;

    const logItems = v.log
      .map(
        (l, i) =>
          `<li class="log-${l.kind}${i === 0 && flash ? ' new' : ''}"><span class="log-tick">${l.tick}</span><span class="log-text"><strong>${esc(l.who)}</strong> ${esc(l.text)}</span>${l.kind === 'bought' || l.kind === 'sold' ? `<span class="log-tag">You ${l.kind}</span>` : ''}</li>`,
      )
      .join('');
    const log = `
      <section class="panel log" aria-label="Trade log">
        <h2>Trade log</h2>
        ${logItems ? `<ol class="log-list" aria-live="polite">${logItems}</ol>` : '<p class="hint">No traders yet. Set your quote and press Next tick.</p>'}
      </section>`;

    return `
      <main class="play${settled ? ' is-settled' : ''}">
        ${settled ? settlementPanel(s) : ''}
        <div class="play-grid">
          <div class="col-main">
            ${marketCard}
            ${settled ? '' : quotePanel(s)}
          </div>
          <div class="col-side">
            ${book}
            ${log}
          </div>
        </div>
      </main>`;
  }

  function fieldRow(f: Field, label: string, hint: string): string {
    return `
      <div class="field">
        <label for="in-${f}">${label} <span class="field-hint">${hint}</span></label>
        <div class="stepper">
          <button type="button" class="step" data-nudge="${f}-" aria-label="Lower ${label.toLowerCase()}">−</button>
          <input id="in-${f}" name="${f}" type="text" inputmode="${f === 'size' ? 'numeric' : 'decimal'}" autocomplete="off" spellcheck="false" value="${esc(state.draft[f])}" aria-describedby="quote-errors" />
          <button type="button" class="step" data-nudge="${f}+" aria-label="Raise ${label.toLowerCase()}">+</button>
        </div>
      </div>`;
  }

  function quotePanel(s: RoundState): string {
    const lim = limitsOf(s);
    return `
      <section class="panel quote" aria-labelledby="quote-title">
        <div class="quote-head">
          <h2 id="quote-title">Your quote</h2>
          <p class="live" id="live-quote"></p>
        </div>
        <form id="quote-form" novalidate>
          <div class="fields">
            ${fieldRow('bid', 'Bid', 'you buy at')}
            ${fieldRow('ask', 'Ask', 'you sell at')}
            ${fieldRow('size', 'Size', `1 to ${lim.positionLimit}`)}
          </div>
          <div class="shift-row">
            <div class="shift-group" role="group" aria-label="Move the whole quote">
              <span>Move</span>
              <button type="button" class="step" data-nudge="down" aria-label="Move quote down 0.5">↓</button>
              <button type="button" class="step" data-nudge="up" aria-label="Move quote up 0.5">↑</button>
            </div>
            <div class="shift-group" role="group" aria-label="Change the width">
              <span>Width</span>
              <button type="button" class="step" data-nudge="narrow" aria-label="Narrow the quote">−</button>
              <button type="button" class="step" data-nudge="widen" aria-label="Widen the quote">+</button>
            </div>
          </div>
          <div class="width-meter" aria-hidden="true"><span id="width-fill"></span></div>
          <p class="width-text" id="width-text"></p>
          <div id="quote-feedback" aria-live="polite"></div>
          <button id="next" class="primary big wide" type="submit">Next tick</button>
          <p class="keys">Keys: <kbd>↑</kbd><kbd>↓</kbd> move · <kbd>←</kbd><kbd>→</kbd> width · <kbd>Enter</kbd> next tick</p>
        </form>
      </section>`;
  }

  /** Redraw only the parts that depend on what is typed, so the inputs keep focus. */
  function drawQuoteFeedback(): void {
    const s = state.round;
    if (!s || s.phase !== 'trading') return;
    const lim = limitsOf(s);
    const parsed = parseDraft(state.draft, lim);
    const bad = new Set<Field>(parsed.ok ? [] : parsed.fields);
    for (const f of ['bid', 'ask', 'size'] as const) {
      const input = root.querySelector<HTMLInputElement>(`#in-${f}`);
      if (!input) continue;
      input.classList.toggle('invalid', bad.has(f));
      input.setAttribute('aria-invalid', String(bad.has(f)));
    }
    const msgs: string[] = [];
    if (!parsed.ok) {
      msgs.push(...parsed.errors.map((e) => `<li class="err">${esc(e)}</li>`));
    } else {
      const v = playView(s, parsed.quote.size);
      if (!v.askOpen) {
        msgs.push(
          `<li class="warn">At your limit: a trade at your ask would take you past short ${lim.positionLimit}, so your ask is off until you buy some back.</li>`,
        );
      }
      if (!v.bidOpen) {
        msgs.push(
          `<li class="warn">At your limit: a trade at your bid would take you past long ${lim.positionLimit}, so your bid is off until you sell some.</li>`,
        );
      }
    }
    if (state.engineError) msgs.push(`<li class="err">${esc(state.engineError)}</li>`);
    const fb = root.querySelector('#quote-feedback');
    if (fb) fb.innerHTML = msgs.length ? `<ul id="quote-errors" class="msgs">${msgs.join('')}</ul>` : '<span id="quote-errors"></span>';

    const width = parsed.ok ? parsed.quote.ask - parsed.quote.bid : null;
    const fill = root.querySelector<HTMLElement>('#width-fill');
    if (fill) {
      const w = width === null ? 0 : Math.max(0, Math.min(1, width / lim.maxWidth));
      fill.style.width = `${w * 100}%`;
    }
    const wt = root.querySelector('#width-text');
    if (wt) {
      wt.textContent =
        width === null
          ? `Max width ${fmtNum(lim.maxWidth)}.`
          : `Width ${fmtNum(width)} of max ${fmtNum(lim.maxWidth)}. Tighter quotes get more random trades.`;
    }
    const live = root.querySelector('#live-quote');
    if (live) {
      live.textContent = s.quote
        ? `Last quote ${fmtQuote(s.quote)}${isChanged(state.draft, s.quote, lim) ? ' · changes apply on Next tick' : ''}`
        : 'Not quoted yet';
    }
    const btn = root.querySelector<HTMLButtonElement>('#next');
    if (btn) {
      btn.disabled = !parsed.ok;
      const last = s.tick + 1 >= s.totalTicks;
      btn.textContent = parsed.ok
        ? `${last ? 'Last tick' : 'Next tick'}: quote ${fmtQuote(parsed.quote)}`
        : 'Fix your quote to continue';
    }
  }

  function settlementPanel(s: RoundState): string {
    const c = compareWithBot(s);
    if (!c) return '';
    const r = c.you;
    const m = getMarket(s.config.marketId);
    return `
      <section class="panel settlement" id="settlement" aria-labelledby="settle-title">
        <p class="eyebrow">Round over</p>
        <h1 id="settle-title">Settled at ${fmtNum(r.settlement)}</h1>
        <p class="all-items">${s.items.map((x) => esc(m.formatItem(x))).join(' · ')}</p>
        <div class="final">
          <p class="final-label">Final P&amp;L</p>
          <p class="final-pnl tone-${toneOf(r.pnl)}">${fmtSigned(r.pnl)}</p>
          <p class="formula">cash ${fmtSigned(r.cash)} + position ${fmtNum(r.position)} × ${fmtNum(r.settlement)}</p>
        </div>
        <dl class="stats four">
          <div><dt>From random traders</dt><dd class="tone-${toneOf(r.pnlNoise)}">${fmtSigned(r.pnlNoise)}</dd></div>
          <div><dt>From informed traders</dt><dd class="tone-${toneOf(r.pnlInformed)}">${fmtSigned(r.pnlInformed)}</dd></div>
          <div><dt>Trades</dt><dd>${r.tradeCount}</dd></div>
          <div><dt>Avg edge per unit</dt><dd>${r.avgEdge === null ? '–' : fmtSigned(r.avgEdge)}</dd></div>
        </dl>
        <div class="versus">
          <p><strong>${esc(c.verdict)}</strong></p>
          <p>You ${fmtSigned(c.you.pnl)} · Reference bot ${fmtSigned(c.bot.pnl)} (${c.bot.tradeCount} trades). The bot quotes around fair value, a bit wider when less is known, and leans against its position.</p>
        </div>
        <div class="actions">
          <button id="again" class="primary big" data-act="again">Play again</button>
          <button class="ghost" data-act="replay">Replay this round</button>
          <button class="ghost" data-act="home">Change market</button>
        </div>
        <p class="seed">Round #${s.config.seed}. The trade log below now shows which traders were informed.</p>
      </section>`;
  }

  // ---------- events ----------

  root.addEventListener('click', (e) => {
    const t = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-act],[data-nudge]') : null;
    if (!t) return;
    const n = t.dataset.nudge as Nudge | undefined;
    if (n) {
      applyNudge(n);
      return;
    }
    switch (t.dataset.act) {
      case 'start':
        start(newSeed());
        break;
      case 'again':
        start(newSeed());
        break;
      case 'replay':
        if (state.round) start(state.round.config.seed);
        break;
      case 'home':
        state.screen = 'setup';
        draw();
        window.scrollTo({ top: 0 });
        break;
    }
  });

  root.addEventListener('change', (e) => {
    const t = e.target;
    if (!(t instanceof HTMLInputElement) || t.type !== 'radio') return;
    if (t.name === 'market') state.marketId = t.value as MarketId;
    if (t.name === 'difficulty') state.difficultyId = t.value as DifficultyId;
    saveSettings(state);
    draw();
  });

  root.addEventListener('input', (e) => {
    const t = e.target;
    if (!(t instanceof HTMLInputElement) || !t.id.startsWith('in-')) return;
    const f = t.name as Field;
    state.draft = { ...state.draft, [f]: t.value };
    state.engineError = null;
    drawQuoteFeedback();
  });

  root.addEventListener('submit', (e) => {
    e.preventDefault();
    playNext();
  });

  document.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const s = state.round;
    if (state.screen !== 'play' || !s) return;
    if (s.phase === 'settled') {
      if (e.key === 'Enter' && !(document.activeElement instanceof HTMLButtonElement)) {
        e.preventDefault();
        start(newSeed());
      }
      return;
    }
    const active = document.activeElement;
    if (e.key === 'Enter' && !(active instanceof HTMLButtonElement) && !(active instanceof HTMLInputElement)) {
      e.preventDefault();
      playNext();
      return;
    }
    const inField = active instanceof HTMLInputElement && active.id.startsWith('in-');
    const map: Record<string, Nudge> = inField
      ? { ArrowUp: `${active.name as Field}+`, ArrowDown: `${active.name as Field}-` }
      : { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'narrow', ArrowRight: 'widen' };
    const n = map[e.key];
    if (n) {
      e.preventDefault();
      applyNudge(n);
    }
  });

  draw();
}
