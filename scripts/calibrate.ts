/**
 * Difficulty calibration: plays the reference bot on many seeds for every market
 * and difficulty, and prints its mean P&L, split into noise and informed.
 *
 *   npm run calibrate            (2,000 seeds)
 *   npm run calibrate -- 10000
 */
import { DIFFICULTIES } from '../src/engine/difficulty.ts';
import { MARKETS } from '../src/engine/markets.ts';
import { referenceBot } from '../src/engine/referenceBot.ts';
import { playRound } from '../src/engine/round.ts';

const n = Number(process.argv[2] ?? 2000);
const bot = referenceBot();
const fmt = (x: number): string => (x >= 0 ? ' ' : '') + x.toFixed(2);

console.log(`Reference bot, ${n} seeds per cell. Mean P&L (±SE)  [noise | informed]  trades\n`);
for (const d of Object.values(DIFFICULTIES)) {
  console.log(d.name);
  for (const m of MARKETS) {
    let s = 0;
    let s2 = 0;
    let noise = 0;
    let informed = 0;
    let trades = 0;
    for (let seed = 1; seed <= n; seed++) {
      const r = playRound({ marketId: m.id, difficulty: d, seed }, bot).summary;
      if (!r) throw new Error('round did not settle');
      s += r.pnl;
      s2 += r.pnl * r.pnl;
      noise += r.pnlNoise;
      informed += r.pnlInformed;
      trades += r.tradeCount;
    }
    const mean = s / n;
    const se = Math.sqrt((s2 / n - mean * mean) / n);
    console.log(
      `  ${m.name.padEnd(20)} ${fmt(mean)} (±${se.toFixed(2)})  [${fmt(noise / n)} | ${fmt(informed / n)}]  ${(trades / n).toFixed(1)}`,
    );
  }
}
