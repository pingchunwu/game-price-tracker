import { authorized, deny } from '../lib/auth.js';
import { getJSON, setJSON } from '../lib/store.js';
import { loadGames } from '../lib/games.js';
import { runScan } from '../lib/scan.js';
import { notifyNew } from '../lib/notify.js';
import { appendHistory } from '../lib/history.js';
import { mergePartial } from '../lib/merge.js';
import { newJob, runJob, jobActive, handOver } from '../lib/job.js';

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
      return background(res, job, baseUrl(req), 202);
    }
    // { continueJob, lease }: this app calling itself to carry on a job whose run ran out of time.
    if (ok && req.method === 'POST' && body0.continueJob) {
      const job = await getJSON('job');
      if (!job || job.finishedAt || job.runAt !== body0.continueJob || !job.lease || job.lease !== body0.lease) return res.status(409).json({ error: 'nothing to continue' });
      job.lease = ''; // used: the same call can't start a second runner
      job.updatedAt = new Date().toISOString();
      await setJSON('job', job);
      return background(res, job, baseUrl(req), 202);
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
    // The daily scan runs all enabled games as a server job too, so it can carry on past the time limit.
    const running = await getJSON('job');
    if (jobActive(running)) return res.status(200).json({ skipped: true, reason: 'a scan is already running' });
    const job = newJob(games.filter((g) => g.enabled !== false && !g.bought).map((g) => g.id), 'daily');
    await setJSON('job', job);
    return background(res, job, baseUrl(req), 200, openCron ? { started: true } : { job });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}

function baseUrl(req) {
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  return host ? `https://${host}` : '';
}

// Run (or carry on) the job after answering, and hand it to a fresh run when this one's time is up.
async function background(res, job, base, status, answer = { job }) {
  const work = loadGames()
    .then((games) => runJob(job, games))
    .then((j) => (j.handover ? handOver(j, base) : j))
    .catch(async (e) => { job.error = e.message; job.finishedAt = new Date().toISOString(); job.updatedAt = job.finishedAt; await setJSON('job', job); });
  const ctx = globalThis[Symbol.for('@vercel/request-context')]?.get?.();
  if (ctx?.waitUntil) { ctx.waitUntil(work); return res.status(status).json(answer); }
  await work; // no way to keep working after answering: answer when done (the scan still finishes if the page goes away)
  return res.status(200).json(answer);
}
