// Run one scan on your own computer and print what it finds (no storage, no password needed).
//   node scripts/scan-local.mjs            all 12 default games
//   node scripts/scan-local.mjs 諸神        only games whose name contains 諸神
import { DEFAULT_GAMES } from '../lib/defaults.js';
import { runScan } from '../lib/scan.js';

const filter = process.argv[2];
const games = DEFAULT_GAMES.filter((g) => !filter || g.name.includes(filter));
const r = await runScan(games, { deadlineMs: 600000 });
for (const g of games) {
  const v = r.games[g.id];
  console.log(`\n${g.name}  (≤ $${g.max})`);
  for (const m of v.matches) console.log(`  ✓ $${m.price}  ${m.platform}  ${m.source}  ${m.title}\n      ${m.url}`);
  for (const m of v.close) console.log(`  ~ $${m.price}  ${m.platform}  ${m.source}  ${m.title}`);
  if (!v.matches.length && !v.close.length) console.log('  (nothing)');
}
console.log('\nstatus', JSON.stringify(r.status), `${Math.round(r.durationMs / 1000)}s`);
