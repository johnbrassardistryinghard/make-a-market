# Make a Market: Roadmap

A browser game where you play a market maker. You quote a **bid** (the price you'll buy at) and an **ask** (the price you'll sell at) on an uncertain outcome, like the sum of three dice. Computer traders then buy from you or sell to you. Some of them know more than you do. When the round ends, the outcome is revealed and your profit or loss is scored.

**Goal:** a polished portfolio piece that shows probability, expected value, risk management and clean engineering. It should be fun enough that people actually play it.

> Working title. Rename it whenever you like. Keep it original: don't use any real trading firm's name, logo or interview questions in the game.

## Decisions (2026-12-10)
These settle questions the roadmap left open. Where they differ from the text below, they win.

- **TypeScript (strict)**, so engine files are `.ts`, not `.js`.
- **Turn-based rounds:** each tick waits for the player to press Next. A timed mode may come later.
- **Prices move in 0.5 steps.** A valid quote has `bid < ask`, `ask − bid ≤ maxWidth`, both prices a multiple of 0.5, and `1 ≤ size ≤ position limit`.
- **A trader takes your full quoted size.** If that trade would break the position limit, that side of your quote is switched off until your position comes back.
- **Reveal schedule:** each market has a `revealSchedule` (how many items are visible after each reveal step), and each difficulty sets `ticksPerReveal`. The last item is only revealed at settlement, because trading after everything is known would be pointless. Dice sum and cards: 1 per step (2 steps). Coins: 3 per step (3 steps). Sixes: 2 per step (2 steps). Product: the first die (1 step).
- **Fair value comes from exact distributions:** each market returns the exact distribution of its settlement value given what has been revealed. Fair value and standard deviation are its moments, which the "How to price this" explainer can also draw.
- **Independent random streams:** the hidden outcome and each tick's trader use their own seeded streams, so the player's quotes never change the dice or which traders arrive. Grading against the reference bot on the same seed stays fair.
- **Informed-trader test:** "never trades when the quote holds the true value with room to spare" is only true when `sigma = 0`. With `sigma > 0`, the test checks that the trade rate matches the normal-tail probability.
- **Grades (Phase 5) are judged against a reference bot.** The bot quotes `fair ± k·stdDev` and leans against its position on the same seed. It is also checked to have positive mean P&L on Easy and Medium, so the game stays winnable.
- **The daily-challenge seed** comes from the UTC date, so everyone gets the same rounds.
- **Max width belongs to each market**, at about 1.35 × its starting sd (at least 2): dice sum 4, coins 2, sixes 2, cards 3.5, product 12. With one shared width of 4, the product of 2 dice (sd ≈ 8.9) lost money at every difficulty, even for the reference bot.
- **Informed traders' `sigma` and `edge` are in units of the market's starting sd**, so each difficulty means the same thing on every market. Easy 0.8 / 0.7 / 0.35, Medium 0.7 / 0.5 / 0.2, Hard 0.55 / 0.3 / 0.1 (pNoise / sigma / edge). `npm run calibrate` prints the reference bot's P&L for each market and difficulty. The bot wins on Easy and Medium in every market (a test guards this) and is about break-even on Hard.
- **CI runs the typecheck and tests before deploying.** Vite `base` is `/make-a-market/`.
- **Phone controls (Phase 3):** add ± buttons next to the arrow keys.

---

## 1. How the game works

### One round
1. A **market** appears, for example *"Sum of 3 dice."* Its true value is hidden.
2. You enter a quote: **bid @ ask** and a **size**, for example `9 @ 12, size 1`.
   - Rule: `ask − bid ≤ max width`, for example 4. This stops you from quoting a uselessly wide market.
3. Over several **ticks**, computer traders arrive one at a time. Each one either:
   - **buys** from you at your ask (you go *short*),
   - **sells** to you at your bid (you go *long*), or
   - **passes**.
4. **Information is revealed** between ticks, for example one die at a time. You can re-quote after every reveal.
5. **Settlement:** the true value is revealed.
   `P&L = cash + position × final value`

### Why it's interesting
The game teaches the main problem in market making:
- **Noise traders** trade at random. You earn the spread from them.
- **Informed traders** only trade when your price is wrong. You lose money to them. This is called *adverse selection*.

A good player quotes tight around fair value, keeps their position small, and moves their quote quickly as information comes out.

### Computer traders (core logic)

```
each tick:
  trader = random() < pNoise ? NoiseTrader : InformedTrader

NoiseTrader:
  pTrade = clamp(1 - width / maxWidth, 0.1, 0.9)   // tighter quotes attract more trades
  if random() < pTrade: buy or sell with 50/50 odds

InformedTrader:
  estimate = trueValue + normal(0, sigma)          // smaller sigma means a smarter trader
  if estimate > ask + edge: BUY at ask
  elif estimate < bid - edge: SELL at bid
  else: pass
```

Difficulty controls `pNoise`, `sigma`, `edge`, the number of ticks and the position limit.

### Markets (MVP: 4 to 5 types, all with exact math)
| Market | Fair value before any reveal | Notes |
|---|---|---|
| Sum of N dice | `3.5 × N` | Dice revealed one at a time: `known sum + 3.5 × dice remaining` |
| Heads in N coin flips | `N / 2` | Binomial distribution, with variance `N/4` |
| Number of sixes in N rolls | `N / 6` | Good for learning that skewed outcomes are hard to price |
| Highest of K cards drawn (Ace = 14) | computed exactly | Drawn without replacement, so the expected value is harder to work out |
| Product of 2 dice | `12.25` | Widely spread outcomes teach you to quote wider |

**Later:** estimation markets (how many words in this paragraph?), two linked markets for hedging, and options-style payoffs like `max(sum − 10, 0)`.

---

## 2. Tech stack

| Piece | Choice | Why |
|---|---|---|
| Build tool | **Vite**, plain JavaScript or TypeScript | Fast, simple, and deploys easily to GitHub Pages |
| Tests | **Vitest** | Tests the game math. Employers notice tests. |
| Charts | **Chart.js**, or hand-drawn SVG | P&L over time and the post-round report |
| Storage | `localStorage` | High scores and settings, with no server needed |
| Hosting | **GitHub Pages** via GitHub Actions | Free, with a public link for your portfolio |

**Main architecture rule:** the **game engine is pure logic with no page or browser code**, and the **UI** only draws the engine's state. That makes the engine easy to test, and it's good design to point to.

### Folder structure
```
make-a-market/
├─ index.html
├─ src/
│  ├─ engine/
│  │  ├─ rng.js            # seeded random numbers (same seed = same game)
│  │  ├─ markets.js        # market definitions: generate, reveal, fairValue, settle
│  │  ├─ traders.js        # noise and informed traders
│  │  ├─ round.js          # one round, step by step (tick, reveal, settle)
│  │  └─ scoring.js        # P&L, stats, grades
│  ├─ ui/
│  │  ├─ quotePanel.js
│  │  ├─ tradeLog.js
│  │  ├─ positionBar.js
│  │  └─ reportCard.js
│  ├─ main.js
│  └─ styles.css
├─ tests/
│  ├─ markets.test.js
│  ├─ traders.test.js
│  └─ round.test.js
├─ .github/workflows/deploy.yml
├─ README.md
└─ ROADMAP.md              # this file
```

---

## 3. Build phases

Check off items as you go. Each phase ends with something that works.

### Phase 0: Setup (about 1 hour)
- [x] Create a GitHub repo named `make-a-market` and clone it in VS Code
- [x] `npm create vite@latest .` and choose **Vanilla** (JavaScript or TypeScript)
- [x] `npm i -D vitest` and add `"test": "vitest"` to `package.json`
- [x] Add a GitHub Actions workflow that deploys to Pages on every push to `main`
- [x] Write a README stub with the title, a one-line pitch and a "Play it" link

**Done when:** a "Hello" page is live at `https://<you>.github.io/make-a-market/`.

### Phase 1: Game engine (no UI)
- [x] `rng.js`: a seeded random number generator (for example mulberry32), so the same seed always gives the same game
- [x] `markets.js`: every market has `generate(rng)`, `reveal(step)`, `fairValue(revealed)`, `stdDev(revealed)` and `settle()`
- [x] Implement the 5 MVP markets from the table above
- [x] Tests:
  - [x] Each market's fair value matches the formula
  - [x] Simulate 100,000 rounds and check that the average outcome is close to the fair value
  - [x] Fair value updates correctly after each reveal

**Done when:** `npm test` passes and the simulated averages match the math.

### Phase 2: Traders and the round loop
- [x] `traders.js`: noise and informed traders, as in the logic above
- [x] `round.js`: a state machine that goes `quoting → tick → (reveal) → … → settled`
- [x] Enforce the max width, position limits and trade size
- [x] Record each trade as `{tick, side, price, size, traderType, fairValueAtTime}`
- [x] `scoring.js`: cash, position, mark-to-market P&L (what the position would be worth at current fair value) and final P&L
- [x] Tests:
  - [x] An informed trader never trades when the quote contains the true value with room to spare (at least `edge` on each side)
  - [x] Quoting exactly fair value ± 1 against noise traders only gives positive expected P&L
  - [x] P&L always equals cash plus position times the final value

**Done when:** you can play a whole round in the terminal or in a test.

### Phase 3: Playable UI (MVP)
- [x] Market card: the market's name, what has been revealed so far and the tick count
- [x] Quote panel: bid and ask inputs, a size input, a **Quote** button, and a width warning
- [x] Trade log, with traders shown as anonymous "Trader #7" during play
- [x] Position meter running from −limit to +limit, plus live P&L
- [x] Settlement screen: the true value, final P&L and a **Play again** button
- [x] Keyboard shortcuts: arrow keys move the quote, and `Enter` submits it

Notes on how Phase 3 was built (change any of these if you disagree):
- Quoting and playing a tick are one button, **Next tick**, which sends the quote in the boxes and plays the next trader. The ± buttons sit beside each box for phones; ↑/↓ move the whole quote and ←/→ narrow or widen it.
- The first quote of a round starts at the middle of the range of possible outcomes, not at fair value, so the player still has to price it (sixes and the product of 2 dice start far off).
- Live P&L is marked at the player's own quote midpoint, because fair value stays hidden until Phase 4's "Show fair value" toggle.
- The settlement screen also shows the reference bot's P&L on the same seed, and the P&L split into random and informed traders. Letter grades still wait for Phase 5.
- Page logic that can be tested without a browser lives in `src/ui/format.ts`, `src/ui/quoteDraft.ts` and `src/ui/view.ts` (tested in `tests/ui.test.ts`). `src/ui/app.ts` only draws.

**Done when:** a friend can play a round without you explaining anything.

### Phase 4: Learning mode and report card ⭐ (the portfolio feature)
- [ ] After each round, show:
  - [ ] Your quote midpoint compared with fair value at every tick, as a chart
  - [ ] P&L split into **earned from noise traders** and **lost to informed traders**
  - [ ] Average edge per trade
  - [ ] Your largest position and how much it hurt you
- [ ] An optional "Show fair value" toggle for practice mode
- [ ] A one-line tip, such as *"You quoted 4 wide while fair value was obvious. Tighten up after reveals."*
- [ ] A short "How to price this" explainer for each market, showing the expected-value calculation

**Done when:** a new player can see *why* they won or lost.

### Phase 5: Difficulty, scoring and replay value
- [ ] Easy, Medium and Hard settings (see the difficulty controls above)
- [ ] A score that adjusts for risk, for example `P&L − λ × average |position|`, so huge risky bets don't win
- [ ] Grades from A to F for each round, plus a 5-round "session" score
- [ ] **Daily challenge:** today's date is used as the seed, so everyone plays the same rounds
- [ ] High scores saved in `localStorage`
- [ ] A shareable result string (like Wordle), for example `Make a Market 2026-12-12 · +14.5 · A-`

### Phase 6: Advanced markets (stretch)
- [ ] **Two linked markets** (A = die 1 + die 2, B = die 2 + die 3) where you can hedge one with the other
- [ ] **Options-style payoff:** `max(sum − strike, 0)`
- [ ] **Trader with a known direction:** you're told "this trader is a buyer," so you should adjust your quote
- [ ] **Head-to-head mode:** two people quote the same market on one screen

### Phase 7: Polish and portfolio
- [ ] Responsive layout that works on a phone
- [ ] Accessibility: labels, focus states, enough contrast and no meaning shown by color alone
- [ ] README with:
  - [ ] A GIF of gameplay
  - [ ] A **"The math"** section covering fair value, adverse selection and how the traders work
  - [ ] An **"Architecture"** section explaining the pure engine, the thin UI and the tests
  - [ ] The test badge and the live link
- [ ] A short write-up for LinkedIn or a résumé:
  *"Built a market-making simulator with tested trading logic: pricing by expected value, computer traders modeling adverse selection, and a performance report card."*
- [ ] Pin the repo on your GitHub profile

---

## 4. Math cheat sheet (for "How to price this")

- **Expected value of one die:** `(1+2+3+4+5+6)/6 = 3.5`, variance `35/12 ≈ 2.92`
- **Sum of N independent dice:** expected value `3.5N`, variance `N × 35/12`
- **Binomial (heads in N flips):** expected value `Np`, variance `Np(1−p)`
- **Fair value after reveals:** `known part + expected value of the unknown part`
- **Quote width rule of thumb:** wider when the outcome is more uncertain (larger standard deviation) and when informed traders are more likely
- **Adverse selection:** if a trade with you happens *because* your price was wrong, the counterparty expects to profit, so your average result on those trades is negative
- **Inventory risk:** a large position means a large swing in P&L at settlement. Shift your quote to reduce the position: lower both bid and ask when you're long, and raise both when you're short.

---

## 5. Using this roadmap with Claude Code in VS Code

1. Put this file in the repo root as `ROADMAP.md`.
2. Add a short `CLAUDE.md`:
   ```
   - Read ROADMAP.md. Work one phase at a time and check off items as you finish.
   - The engine in src/engine must have no browser or page code. The UI only draws the engine's state.
   - Every engine change needs a Vitest test. Run `npm test` before you call a task done.
   - Keep all game content original. No real firm names or copied interview questions.
   ```
3. Example prompts, one phase per session:
   - *"Do Phase 0 from ROADMAP.md. Set up Vite, Vitest and a GitHub Pages deploy workflow."*
   - *"Do Phase 1. Build the seeded RNG and the 5 markets with tests, including the 100,000-round simulation check."*
   - *"Do Phase 3. Build the playable UI and keep the engine separate from the page code."*
4. Commit after each phase with a clear message, such as `Phase 1: market engine + tests`. A clean commit history is part of the portfolio.

---

## 6. Definition of done (MVP = Phases 0 to 4)
- [ ] Live on GitHub Pages
- [ ] 5 markets, noise and informed traders, reveals and settlement
- [ ] A report card that explains the P&L
- [ ] Engine tests pass in CI
- [ ] README with a GIF, the math and the architecture

*Educational game only. Not trading or investment advice.*
