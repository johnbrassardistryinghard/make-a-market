# Make a Market

[![Test and deploy](https://github.com/johnbrassardistryinghard/make-a-market/actions/workflows/deploy.yml/badge.svg)](https://github.com/johnbrassardistryinghard/make-a-market/actions/workflows/deploy.yml)

A browser game where you play a market maker: quote a bid and an ask on an uncertain outcome, earn the spread from noise traders, and try not to get picked off by the informed ones.

**[Play it](https://johnbrassardistryinghard.github.io/make-a-market/)** (the playable version is in progress)

## Development

```sh
npm install
npm run dev        # local site
npm test           # Vitest in watch mode
npm run typecheck
npm run sim        # play one round in the terminal with the reference bot
npm run calibrate  # reference-bot P&L for every market and difficulty
```

The game engine in `src/engine/` is pure TypeScript with no browser code. The UI only draws the engine's state.

*Educational game only. Not trading or investment advice.*
