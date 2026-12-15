# Make a Market

[![Test and deploy](https://github.com/johnbrassardistryinghard/make-a-market/actions/workflows/deploy.yml/badge.svg)](https://github.com/johnbrassardistryinghard/make-a-market/actions/workflows/deploy.yml)

A browser game where you play a market maker: quote a bid and an ask on an uncertain outcome, earn the spread from noise traders, and try not to get picked off by the informed ones.

**[Play it](https://johnbrassardistryinghard.github.io/make-a-market/)**

## How to play

1. Pick a market (like the sum of 3 dice) and a difficulty.
2. Set a **bid** (where you buy), an **ask** (where you sell) and a **size**. Prices move in steps of 0.5, and each market has a maximum width.
3. Press **Next tick**. One trader arrives and buys from you, sells to you, or passes. Every few ticks part of the outcome is revealed, so move your quote.
4. At the end the outcome is revealed: **P&L = cash + position × final value**. You also see how the reference market maker did on the same round.

Keys: ↑/↓ move your quote, ←/→ narrow or widen it, Enter plays the next tick. On a phone, use the ± buttons.

## Development

```sh
npm install
npm run dev        # local site
npm test           # Vitest in watch mode
npm run typecheck
npm run sim        # play one round in the terminal with the reference bot
npm run calibrate  # reference-bot P&L for every market and difficulty
```

The game engine in `src/engine/` is pure TypeScript with no browser code. The page in `src/ui/` only draws the engine's state: its testable logic (formatting, quote parsing, the view model) is in plain modules with Vitest tests, and `src/ui/app.ts` does the drawing.

*Educational game only. Not trading or investment advice.*
