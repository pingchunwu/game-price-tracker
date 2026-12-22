import { getJSON, setJSON, storageReady } from '../lib/store.js';
import { authorized, deny } from '../lib/auth.js';
import { rutenGone } from '../lib/scan.js';
import { matchTitle } from '../lib/match.js';
import { loadGames } from '../lib/games.js';

// Re-checks the 露天 listings on the page and removes the ones that ended since the last scan.
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!authorized(req)) return deny(res);
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  if (!storageReady()) return res.status(200).json({ gone: [] });
  try {
    const results = await getJSON('results');
    if (!results?.games) return res.status(200).json({ gone: [] });
    const ids = [];
    for (const r of Object.values(results.games)) for (const m of [...(r.matches || []), ...(r.close || []), ...(r.ref || [])]) if (m.source === 'ruten') ids.push(m.id);
    const gone = new Set(await rutenGone(ids));
    // Listings saved before a filter was added are dropped too, so a new rule takes effect without waiting for a scan.
    const games = await loadGames().catch(() => []);
    let filtered = 0;
    const fails = (m, g) => m.source !== 'psstore' && g && (!matchTitle(m.title, g, m.platform, m.cond).ok);
    for (const [id, r] of Object.entries(results.games)) {
      const g = games.find((x) => x.id === id);
      for (const m of [...(r.matches || []), ...(r.close || []), ...(r.ref || [])]) if (fails(m, g)) { gone.add(m.source + ':' + m.id); filtered++; }
    }
    if (gone.size) {
      const fresh = (await getJSON('results')) || results; // a scan may have saved meanwhile
      const keep = (m) => !(m.source === 'ruten' && gone.has(String(m.id))) && !gone.has(m.source + ':' + m.id);
      for (const r of Object.values(fresh.games || {})) { r.matches = (r.matches || []).filter(keep); r.close = (r.close || []).filter(keep); r.ref = (r.ref || []).filter(keep); }
      await setJSON('results', fresh);
    }
    res.status(200).json({ gone: [...gone], checked: ids.length, filtered });
  } catch (e) {
    res.status(200).json({ gone: [], error: String(e.message || e) });
  }
}
