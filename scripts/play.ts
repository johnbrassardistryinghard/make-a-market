/**
 * Play one round in the terminal with the reference bot.
 *
 *   npm run sim                         (dice-sum, medium, seed 1)
 *   npm run sim -- high-card hard 42
 */
import { DIFFICULTIES, type DifficultyId } from '../src/engine/difficulty.ts';
import { MARKETS, type MarketId, getMarket } from '../src/engine/markets.ts';
import { referenceBot } from '../src/engine/referenceBot.ts';
import { playRound } from '../src/engine/round.ts';

const [marketArg = 'dice-sum', diffArg = 'medium', seedArg = '1'] = process.argv.slice(2);
if (!MARKETS.some((m) => m.id === marketArg) || !(diffArg in DIFFICULTIES)) {
  console.error(
    `Usage: npm run sim -- [${MARKETS.map((m) => m.id).join('|')}] [easy|medium|hard] [seed]`,
  );
  process.exit(1);
}
const market = getMarket(marketArg as MarketId);
const difficulty = DIFFICULTIES[diffArg as DifficultyId];
const s = playRound({ marketId: market.id, difficulty, seed: Number(seedArg) }, referenceBot());

const n = (x: number): string => x.toFixed(2).padStart(6);
console.log(`${market.name} · ${difficulty.name} · seed ${seedArg} · reference bot\n`);
console.log('tick  shown         fair     quote          trader          result        pos');
for (const t of s.ticks) {
  const shown = s.items
    .slice(0, market.revealSchedule[t.step - 1] ?? 0)
    .map(market.formatItem)
    .join(' ');
  const who = `#${t.traderId} ${t.traderType}`;
  const result = t.trade
    ? `${t.trade.side === 'buy' ? 'bought' : 'sold'} ${t.trade.size} @ ${t.trade.price}`
    : t.blocked
      ? `blocked (${t.action})`
      : 'pass';
  console.log(
    `${String(t.tick).padStart(4)}  ${shown.padEnd(12)} ${n(t.fairValue)}  ${`${t.quote.bid} @ ${t.quote.ask} x${t.quote.size}`.padEnd(14)} ${who.padEnd(15)} ${result.padEnd(13)} ${String(t.positionAfter).padStart(3)}`,
  );
}
const r = s.summary!;
console.log(`\nRevealed: ${s.items.map(market.formatItem).join(' ')} → settles at ${r.settlement}`);
console.log(
  `P&L ${r.pnl.toFixed(2)} = cash ${r.cash.toFixed(2)} + position ${r.position} × ${r.settlement}`,
);
console.log(
  `From noise traders ${r.pnlNoise.toFixed(2)}, lost to informed ${r.pnlInformed.toFixed(2)}; ` +
    `avg edge ${r.avgEdge === null ? 'n/a' : r.avgEdge.toFixed(2)}; max |position| ${r.maxAbsPosition}; ` +
    `risk-adjusted ${r.riskAdjusted.toFixed(2)}`,
);
