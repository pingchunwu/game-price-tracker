import test from 'node:test';
import assert from 'node:assert/strict';
import { newJob, runJob, jobActive, JOB_BATCH, handOver, MAX_HOPS } from '../lib/job.js';

const games = Array.from({ length: 7 }, (_, i) => ({ id: 'g' + i, name: 'G' + i }));

test('a server scan goes through the games in parts and records progress', async () => {
  const saves = [], parts = [];
  const job = newJob(['g0', 'g1', 'g2', 'g3', 'g4', 'g5', 'g6', 'gone']);
  await runJob(job, games, { save: (j) => saves.push(JSON.parse(JSON.stringify(j))), part: async (pick) => parts.push(pick.map((g) => g.id)) });
  assert.deepEqual(parts, [['g0', 'g1', 'g2'], ['g3', 'g4', 'g5'], ['g6']]);
  assert.equal(JOB_BATCH, 3);
  assert.deepEqual(job.done, ['g0', 'g1', 'g2', 'g3', 'g4', 'g5', 'g6']);
  assert.deepEqual(job.failed, ['gone']);
  assert.ok(job.finishedAt);
  assert.deepEqual(saves[0].busy, ['g0', 'g1', 'g2']);
  assert.equal(jobActive(job), false);
});

test('a failing part is recorded and the rest still run', async () => {
  const job = newJob(['g0', 'g1', 'g2', 'g3']);
  await runJob(job, games, { save: async () => {}, part: async (pick) => { if (pick[0].id === 'g0') throw new Error('boom'); } });
  assert.deepEqual(job.failed, ['g0', 'g1', 'g2']);
  assert.deepEqual(job.done, ['g3']);
  assert.equal(job.error, 'boom');
});

test('a job counts as running until it finishes or goes quiet', () => {
  const job = newJob(['g0']);
  assert.equal(jobActive(job), true);
  job.updatedAt = new Date(Date.now() - 400000).toISOString();
  assert.equal(jobActive(job), false);
});

test('a run stops between parts when its time is up and a later run carries on the same job', async () => {
  const job = newJob(games.map((g) => g.id));
  let t = 0;
  const save = async () => {};
  const part = async () => { t += 100; };
  await runJob(job, games, { save, part, now: () => t, budgetMs: 150 });
  assert.equal(job.handover, true);
  assert.equal(job.finishedAt, null);
  assert.deepEqual(job.done, ['g0', 'g1', 'g2', 'g3', 'g4', 'g5']);
  t = 0;
  await runJob(job, games, { save, part, now: () => t, budgetMs: 150 });
  assert.equal(job.handover, false);
  assert.ok(job.finishedAt);
  assert.deepEqual(job.done, games.map((g) => g.id));
});

test('handing over calls the app with a one-time token, and gives up after too many runs', async () => {
  process.env.APP_PASSWORD = 'pw';
  const calls = [];
  const fetcher = async (url, opts) => { calls.push([url, JSON.parse(opts.body), opts.headers['x-app-password']]); return { ok: true }; };
  const job = newJob(['g0', 'g1']);
  job.done.push('g0');
  await handOver(job, 'https://example.test', { save: async () => {}, fetcher });
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 'https://example.test/api/scan');
  assert.equal(calls[0][1].continueJob, job.runAt);
  assert.equal(calls[0][1].lease, job.lease);
  assert.equal(calls[0][2], 'pw');
  job.hops = MAX_HOPS;
  await handOver(job, 'https://example.test', { save: async () => {}, fetcher });
  assert.equal(calls.length, 1);
  assert.ok(job.finishedAt);
  assert.deepEqual(job.failed, ['g1']);
  delete process.env.APP_PASSWORD;
});
