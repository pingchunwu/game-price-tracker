import { authorized, deny } from '../lib/auth.js';
import { getJSON, storageReady } from '../lib/store.js';
import { loadGamesInfo } from '../lib/games.js';
import { readHistory, historyReady } from '../lib/history.js';
import { withActive } from '../lib/job.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!authorized(req)) return deny(res);
  if (!storageReady()) return res.status(200).json({ storage: false, games: (await import('../lib/defaults.js')).DEFAULT_GAMES, results: null });
  try {
    const [{ games, sheet }, results, history, job] = await Promise.all([loadGamesInfo(), getJSON('results'), readHistory(), getJSON('job')]);
    res.status(200).json({ storage: true, notify: Boolean(process.env.NTFY_TOPIC), games, sheet, results, history, historyOn: historyReady(), job: withActive(job) });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}
