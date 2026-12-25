import test from 'node:test';
import assert from 'node:assert/strict';
import { newJob, runJob, jobActive, JOB_BATCH } from '../lib/job.js';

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
