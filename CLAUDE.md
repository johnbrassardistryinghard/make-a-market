# Make a Market

- Read ROADMAP.md. Work one phase at a time, and check off items as you finish them.
- The engine in src/engine must have no browser or page code (no DOM, no window, no Math.random). The UI only draws the engine's state.
- Every engine change needs a Vitest test. Run `npm run typecheck` and `npm run test:run` before calling a task done.
- Keep all game content original. No real firm names or copied interview questions.
- TypeScript strict. All randomness comes from the seeded RNG in src/engine/rng.ts, so the same seed gives the same game.
- Prices move in 0.5 steps. Rounds are turn-based: the player advances each tick.
- Decisions already made are listed in ROADMAP.md under "Decisions". Don't reopen them without the owner.
- Commit after each phase, with a message like `Phase N: ...`.
