// A scan the page starts runs here on the server, a few games at a time, and keeps going if the page is closed or
// refreshed. Progress lives in storage under "job", so any page that opens can show it.
import { getJSON, setJSON } from './store.js';
import { runScan } from './scan.js';
import { notifyNew } from './notify.js';
import { appendHistory } from './history.js';
import { mergePartial } from './merge.js';

export const JOB_BATCH = 3;
const BUDGET_MS = 280000; // stay under the function's 300 s limit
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
  await setJSON('results', merged);
  return merged;
}

export async function runJob(job, games, { save = (j) => setJSON('job', j), part = scanPart, now = Date.now } = {}) {
  const start = now();
  const byId = new Map(games.map((g) => [g.id, g]));
  const todo = job.ids.filter((id) => byId.has(id));
  job.failed.push(...job.ids.filter((id) => !byId.has(id)));
  for (let i = 0; i < todo.length; i += JOB_BATCH) {
    if (now() - start > BUDGET_MS) { job.failed.push(...todo.slice(i)); job.error = '時間不夠，剩下的遊戲這次沒更新到'; break; }
    const ids = todo.slice(i, i + JOB_BATCH);
    job.busy = ids; job.updatedAt = new Date().toISOString();
    await save(job);
    try { await part(ids.map((id) => byId.get(id)), job.runAt); job.done.push(...ids); }
    catch (e) { job.failed.push(...ids); job.error = e.message; }
    job.busy = []; job.updatedAt = new Date().toISOString();
    await save(job);
  }
  job.finishedAt = new Date().toISOString();
  job.updatedAt = job.finishedAt;
  await save(job);
  return job;
}
