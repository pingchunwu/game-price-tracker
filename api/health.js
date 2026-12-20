import { getJSON, storageReady } from '../lib/store.js';
import { loadGamesInfo } from '../lib/games.js';
import { historyReady } from '../lib/history.js';

// No password: counts and error messages only, never game names, prices or listings.
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!storageReady()) return res.status(200).json({ storage: false, historySettings: historyReady() });
  try {
    const [{ games, sheet }, results] = await Promise.all([loadGamesInfo(), getJSON('results')]);
    const ids = new Set(games.map((g) => g.id));
    const rKeys = Object.keys(results?.games || {});
    res.status(200).json({
      storage: true,
      historySettings: historyReady(),
      sheet: sheet ? { read: !sheet.error, fetchedAt: sheet.fetchedAt || null, error: sheet.error || null } : null,
      games: games.length, fromSheet: games.filter((g) => g.fromSheet).length,
      results: results ? {
        scannedAt: results.scannedAt, seconds: Math.round((results.durationMs || 0) / 1000), games: rKeys.length, matchingIds: rKeys.filter((k) => ids.has(k)).length,
        matches: rKeys.reduce((n, k) => n + (results.games[k]?.matches?.length || 0), 0),
        noPrice: rKeys.reduce((n, k) => n + [...(results.games[k]?.matches || []), ...(results.games[k]?.close || [])].filter((m) => !(Number(m.price) > 0)).length, 0),
        sources: Object.fromEntries(Object.entries(results.status || {}).map(([s, v]) => [s, { ok: v.ok, failed: v.failed, firstError: (v.errors || [])[0] || null }])),
      } : null,
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}
