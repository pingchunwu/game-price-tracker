import { authorized, deny } from '../lib/auth.js';
import { getJSON, setJSON } from '../lib/store.js';
import { loadGames } from '../lib/games.js';
import { runScan } from '../lib/scan.js';
import { notifyNew } from '../lib/notify.js';

const DAILY_GAP_MS = 20 * 60 * 60 * 1000;

// GET: Vercel Cron (daily). POST: the "Scan now" button (needs the app password).
// If CRON_SECRET is set, the daily GET must carry it. If not, a GET without the password may start at most
// one scan every 20 hours and gets back only the scan time, never the results or the game list.
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const ok = authorized(req);
  const openCron = !ok && req.method === 'GET' && !process.env.CRON_SECRET && !!process.env.APP_PASSWORD;
  if (!ok && !openCron) return deny(res);
  try {
    const previous = await getJSON('results');
    if (openCron && previous?.scannedAt && Date.now() - Date.parse(previous.scannedAt) < DAILY_GAP_MS) {
      return res.status(200).json({ skipped: true, scannedAt: previous.scannedAt });
    }
    const games = await loadGames();
    const results = await runScan(games);
    results.notified = await notifyNew(results, previous, games);
    await setJSON('results', results);
    res.status(200).json(openCron ? { scannedAt: results.scannedAt } : { results });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}
