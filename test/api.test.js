import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.LOCAL_STORE_FILE = join(mkdtempSync(join(tmpdir(), 'gpt-')), 'store.json');
process.env.APP_PASSWORD = 'secret-pw';
process.env.CRON_SECRET = 'cron-xyz';
process.env.SHEET_URL = 'off'; // these tests use the list saved in the app; sheet.test.js covers the sheet
const { default: state } = await import('../api/state.js');
const { default: games } = await import('../api/games.js');
const { default: scan } = await import('../api/scan.js');
const { cleanGames } = await import('../lib/games.js');
const { newMatches } = await import('../lib/notify.js');

function call(handler, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve) => {
    const res = { headers: {}, statusCode: 200,
      setHeader(k, v) { this.headers[k] = v; },
      status(c) { this.statusCode = c; return this; },
      json(o) { resolve({ status: this.statusCode, body: o }); } };
    handler({ method, headers, body }, res);
  });
}
const pw = { 'x-app-password': 'secret-pw' };

test('everything is locked without the password', async () => {
  for (const h of [state, games, scan]) assert.equal((await call(h, { method: 'POST' })).status, 401);
  assert.equal((await call(state, { headers: { 'x-app-password': 'nope' } })).status, 401);
});

test('state returns the example games before anything is saved', async () => {
  const r = await call(state, { headers: pw });
  assert.equal(r.status, 200);
  assert.equal(r.body.storage, true);
  assert.equal(r.body.games.length, 3);
  assert.equal(r.body.results, null);
});

test('saving games validates and persists', async () => {
  const bad = await call(games, { method: 'PUT', headers: pw, body: { games: [{ name: 'X', platforms: ['PS5'] }] } });
  assert.equal(bad.status, 400);
  const ok = await call(games, { method: 'PUT', headers: pw, body: JSON.stringify({ games: [{ name: '艾爾登法環', max: 600, platforms: ['PS5', 'Bogus'], condition: 'used', chinese: true }] }) });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body.games[0].platforms, ['PS5']);
  assert.equal(ok.body.games[0].query, '艾爾登法環');
  const r = await call(state, { headers: pw });
  assert.equal(r.body.games.length, 1);
});

test('cron secret is accepted for the scheduled scan route', async () => {
  // no network here, so stub fetch: every request fails, the scan still saves a result with errors
  const real = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('offline'); };
  try {
    const r = await call(scan, { headers: { authorization: 'Bearer cron-xyz' } });
    assert.equal(r.status, 200);
    assert.ok(r.body.job.finishedAt); // the daily scan runs as a server job
    const s = await call(state, { headers: pw });
    assert.ok(s.body.results.scannedAt);
    assert.ok(s.body.results.status.ruten.failed >= 1);
    assert.equal(s.body.job.active, false);
  } finally { globalThis.fetch = real; }
});

test('without CRON_SECRET, an open daily GET scans at most once a day and returns no results', async () => {
  const saved = process.env.CRON_SECRET;
  delete process.env.CRON_SECRET;
  try {
    const r = await call(scan, {});
    assert.equal(r.status, 200);
    assert.equal(r.body.skipped, true); // the previous test just scanned
    assert.equal(r.body.results, undefined);
    const p = await call(scan, { method: 'POST' });
    assert.equal(p.status, 401);
  } finally { process.env.CRON_SECRET = saved; }
});

test('cleanGames rejects min above max', () => {
  assert.throws(() => cleanGames([{ name: 'A', min: 900, max: 500, platforms: ['PS5'] }]), /min is above max/);
});

test('alerts only list listings that are new since the last scan', () => {
  const g = [{ id: 'g1', name: '諸神黃昏' }];
  const prev = { games: { g1: { matches: [{ source: 'ruten', id: '1' }] } } };
  const now = { games: { g1: { matches: [{ source: 'ruten', id: '1', platform: 'PS5', price: 690 }, { source: 'yahoo', id: '2', platform: 'PS5', price: 300 }] } } };
  assert.deepEqual(newMatches(now, prev, g), ['諸神黃昏 PS5 $300 (Yahoo)']);
});
