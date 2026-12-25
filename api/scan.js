import { authorized, deny } from '../lib/auth.js';
import { getJSON, setJSON } from '../lib/store.js';
import { loadGames } from '../lib/games.js';
import { runScan } from '../lib/scan.js';
import { notifyNew } from '../lib/notify.js';
import { appendHistory } from '../lib/history.js';
import { mergePartial } from '../lib/merge.js';
import { newJob, runJob, jobActive } from '../lib/job.js';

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
    const body0 = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    // { job: true, ids, startId }: start a scan that runs on the server. The job is saved before anything else,
    // so a page that is refreshed right after pressing the button already sees it.
    if (ok && req.method === 'POST' && body0.job && Array.isArray(body0.ids)) {
      const running = await getJSON('job');
      if (jobActive(running)) return res.status(409).json({ error: '已經在更新中', job: running });
      const job = newJob(body0.ids.map(String).slice(0, 200), String(body0.startId || '').slice(0, 40));
      await setJSON('job', job);
      const work = loadGames().then((games) => runJob(job, games))
        .catch(async (e) => { job.error = e.message; job.finishedAt = new Date().toISOString(); await setJSON('job', job); });
      const ctx = globalThis[Symbol.for('@vercel/request-context')]?.get?.();
      if (ctx?.waitUntil) { ctx.waitUntil(work); return res.status(202).json({ job }); }
      await work; // no way to keep working after answering: answer when done (the scan still finishes if the page goes away)
      return res.status(200).json({ job });
    }
    const games = await loadGames();
    // The page sends { ids, runAt }: scan only those games and merge, so it can show each part as it lands.
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    if (ok && req.method === 'POST' && Array.isArray(body.ids)) {
      const runAt = /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(body.runAt || '') ? body.runAt : new Date().toISOString();
      const pick = games.filter((g) => body.ids.includes(g.id)).slice(0, 6);
      const part = await runScan(pick, { deadlineMs: 120000 });
      part.scannedAt = runAt;
      const latest = await getJSON('results');
      const merged = mergePartial(latest, part, runAt, pick.map((g) => g.id));
      merged.notified = await notifyNew(part, latest, pick);
      const history = await appendHistory(part, pick).catch((e) => ({ ok: false, error: e.message }));
      merged.history = latest?.runAt === runAt && latest.history ? { ...history, ok: latest.history.ok !== false && history.ok !== false, rows: (latest.history.rows || 0) + (history.rows || 0), error: history.error || latest.history.error } : history;
      await setJSON('results', merged);
      return res.status(200).json({ results: merged, part: pick.map((g) => g.id) });
    }
    const results = await runScan(games);
    results.notified = await notifyNew(results, previous, games);
    results.history = await appendHistory(results, games).catch((e) => ({ ok: false, error: e.message }));
    await setJSON('results', results);
    res.status(200).json(openCron ? { scannedAt: results.scannedAt } : { results });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}
