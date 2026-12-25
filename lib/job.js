// A scan the page starts runs here on the server, a few games at a time, and keeps going if the page is closed or
// refreshed. Progress lives in storage under "job", so any page that opens can show it.
import { getJSON, setJSON } from './store.js';
import { runScan } from './scan.js';
import { notifyNew } from './notify.js';
import { appendHistory } from './history.js';
import { mergePartial } from './merge.js';
import { upsertRows, stateRow } from './db.js';
import { stamp } from './history.js';

export const JOB_BATCH = 3;
// A part can take up to 120 s, so a run starts no new part after this long and stays under the 300 s limit.
export const BUDGET_MS = 170000;
export const MAX_HOPS = 8; // runs after the first, enough for well over 100 games
export const STALE_MS = 320000; // a job not updated for this long has stopped (the function was cut off)

export const withActive = (job) => (job ? { ...job, active: jobActive(job) } : null);
export const jobActive = (job) => Boolean(job && !job.finishedAt && Date.now() - Date.parse(job.updatedAt || job.startedAt) < STALE_MS);

export function newJob(ids, startId = '') {
  const now = new Date().toISOString();
  return { startId, runAt: now, startedAt: now, updatedAt: now, ids, busy: [], done: [], failed: [], error: null, finishedAt: null };
}

// Scan one part and merge it into the saved results, the same way the page's parts used to be merged.
export async function scanPart(pick, runAt) {
  const part = await runScan(pick, { deadlineMs: 120000 });
  part.scannedAt = runAt;
  const latest = await getJSON('results');
  const merged = mergePartial(latest, part, runAt, pick.map((g) => g.id));
  merged.notified = await notifyNew(part, latest, pick);
  const history = await appendHistory(part, pick).catch((e) => ({ ok: false, error: e.message }));
  merged.history = latest?.runAt === runAt && latest.history
    ? { ...history, ok: latest.history.ok !== false && history.ok !== false, rows: (latest.history.rows || 0) + (history.rows || 0), error: history.error || latest.history.error }
    : history;
  // With the sheet database, the state columns (lowest price now, where, how many…) follow each part.
  if ((await getJSON('db'))?.on) {
    merged.dbSync = await upsertRows(pick.map((g) => stateRow(g, merged.games?.[g.id], stamp(runAt))))
      .then(() => ({ ok: true })).catch((e) => ({ ok: false, error: e.message }));
  }
  await setJSON('results', merged);
  return merged;
}

// Work through the games that are still left, a few at a time. When the time this run may use is up, stop between
// parts and leave the job open (job.handover) so a fresh run can carry on; the caller hands it over.
export async function runJob(job, games, { save = (j) => setJSON('job', j), part = scanPart, now = Date.now, budgetMs = BUDGET_MS } = {}) {
  const start = now();
  const byId = new Map(games.map((g) => [g.id, g]));
  const finished = new Set([...job.done, ...job.failed]);
  for (const id of job.ids) if (!byId.has(id) && !finished.has(id)) { job.failed.push(id); finished.add(id); }
  const todo = job.ids.filter((id) => !finished.has(id));
  job.handover = false;
  for (let i = 0; i < todo.length; i += JOB_BATCH) {
    if (now() - start > budgetMs) { job.handover = true; break; }
    const ids = todo.slice(i, i + JOB_BATCH);
    job.busy = ids; job.updatedAt = new Date().toISOString();
    await save(job);
    try { await part(ids.map((id) => byId.get(id)), job.runAt); job.done.push(...ids); }
    catch (e) { job.failed.push(...ids); job.error = e.message; }
    job.busy = []; job.updatedAt = new Date().toISOString();
    await save(job);
  }
  if (!job.handover) job.finishedAt = new Date().toISOString();
  job.updatedAt = new Date().toISOString();
  await save(job);
  return job;
}

// Start a fresh run of the same job by calling this app again, with the app password (only the server has it) and a
// one-time token, so a stray or repeated call can't start a second runner. After MAX_HOPS runs it stops for good.
export async function handOver(job, baseUrl, { save = (j) => setJSON('job', j), fetcher = fetch } = {}) {
  job.hops = (job.hops || 0) + 1;
  if (job.hops > MAX_HOPS || !process.env.APP_PASSWORD || !baseUrl) {
    const left = job.ids.filter((id) => !job.done.includes(id) && !job.failed.includes(id));
    job.failed.push(...left);
    job.error = job.hops > MAX_HOPS ? '接著跑了太多次，剩下的遊戲這次沒更新到' : '沒辦法接著跑，剩下的遊戲這次沒更新到';
    job.finishedAt = new Date().toISOString(); job.updatedAt = job.finishedAt; job.handover = false;
    await save(job);
    return job;
  }
  job.lease = Math.random().toString(36).slice(2, 14);
  job.updatedAt = new Date().toISOString();
  await save(job);
  const r = await fetcher(baseUrl + '/api/scan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-app-password': process.env.APP_PASSWORD },
    body: JSON.stringify({ continueJob: job.runAt, lease: job.lease }),
    signal: AbortSignal.timeout(20000),
  });
  if (!r.ok) throw new Error('接著跑的請求失敗（HTTP ' + r.status + '）');
  return job;
}
