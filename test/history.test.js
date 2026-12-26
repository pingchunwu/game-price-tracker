import test from 'node:test';
import assert from 'node:assert/strict';
import { historyRows, parseHistory, appendHistory, stamp, HISTORY_HEADER, historyByGame } from '../lib/history.js';
import { mergePartial } from '../lib/merge.js';

const games = [{ id: 'a', name: '戰神', max: 800 }, { id: 'b', name: '赤血沙漠', max: 1200 }, { id: 'c', name: '暫停', max: 500, enabled: false }];
const results = { scannedAt: '2026-12-20T08:48:00.000Z', games: {
  a: { matches: [{ price: 690, title: 'PS5 戰神', url: 'https://www.ruten.com.tw/item/1/' }, { price: 500, title: '=HYPERLINK("x")', url: 'u2' }, { price: 750, title: 't', url: 'u3' }] },
  b: { matches: [] } } };

test('one history row per watched game that found something in range, Taipei time; nothing in range adds no row', () => {
  assert.equal(stamp('2026-12-20T08:48:00.000Z'), '2026-12-20 16:48');
  assert.deepEqual(historyRows(results, games), [
    ['2026-12-20 16:48', '戰神', 500, 690, 3, '=HYPERLINK("x")', 'u2', 'a'],
  ]);
});

test('history tab is read back per game, oldest first', () => {
  const csv = [HISTORY_HEADER.map((h) => `"${h}"`).join(','), '"2026-12-19 08:00","戰神","720","","2","",""', '"2026-12-20 16:48","戰神","500","690","3","",""', '"2026-12-20 16:48","赤血沙漠","","","0","",""'].join('\n');
  assert.deepEqual(parseHistory(csv), { 戰神: [{ t: '2026-12-19 08:00', low: 720 }, { t: '2026-12-20 16:48', low: 500 }], 赤血沙漠: [{ t: '2026-12-20 16:48', low: null }] });
  assert.deepEqual(parseHistory('"Title","Lowest"\n"x","1"'), {}); // the game list tab is not history
});

test('appendHistory posts rows with the secret, and is skipped until set up', async () => {
  delete process.env.HISTORY_URL; delete process.env.HISTORY_SECRET;
  assert.deepEqual(await appendHistory(results, games, async () => { throw new Error('should not fetch'); }), { ok: false, skipped: true });
  process.env.HISTORY_URL = 'https://script.google.com/macros/s/EXAMPLE/exec'; process.env.HISTORY_SECRET = 's3';
  let sent;
  const r = await appendHistory(results, games, async (url, opts) => { sent = { url, body: JSON.parse(opts.body) }; return { status: 200, text: async () => '{"ok":true,"rows":2}' }; });
  assert.deepEqual(r, { ok: true, rows: 1 });
  assert.equal(sent.body.secret, 's3');
  assert.equal(sent.body.rows.length, 1);
  assert.deepEqual(await appendHistory({ ...results, games: { a: { matches: [] } } }, games, async () => { throw new Error('nothing to send'); }), { ok: true, rows: 0 });
  await assert.rejects(appendHistory(results, games, async () => ({ status: 200, text: async () => '{"ok":false,"error":"wrong secret"}' })), /wrong secret/);
  await assert.rejects(appendHistory(results, games, async () => ({ status: 200, text: async () => '<html>sign in</html>' })), /JSON/);
  delete process.env.HISTORY_URL; delete process.env.HISTORY_SECRET;
});

test('scan parts merge into the saved results and keep older games until their turn', () => {
  const runAt = '2026-12-20T09:00:00.000Z';
  const prev = { scannedAt: '2026-12-19T00:00:00.000Z', games: { a: { matches: [{ price: 1 }] }, b: { matches: [{ price: 2 }] } }, status: { ruten: { ok: 5, failed: 0, errors: [] } } };
  const p1 = { scannedAt: runAt, durationMs: 10, games: { a: { matches: [{ price: 9 }], close: [] } }, status: { ruten: { ok: 2, failed: 1, errors: ['x'] } } };
  const m1 = mergePartial(prev, p1, runAt, ['a']);
  assert.equal(m1.games.a.matches[0].price, 9);
  assert.equal(m1.games.a.scannedAt, runAt);
  assert.equal(m1.games.b.matches[0].price, 2); // not scanned yet: last run's result stays
  assert.deepEqual(m1.status.ruten, { ok: 2, failed: 1, errors: ['x'] }); // a new run starts its own counts
  const m2 = mergePartial(m1, { scannedAt: runAt, durationMs: 5, games: { b: { matches: [] } }, status: { ruten: { ok: 3, failed: 0, errors: [] } } }, runAt, ['b']);
  assert.deepEqual(m2.status.ruten, { ok: 5, failed: 1, errors: ['x'] });
  assert.equal(m2.durationMs, 15);
  assert.deepEqual(m2.games.b.matches, []);
});

test('history stays with a game by ID: rows with its ID, and older rows under any name it had', () => {
  const csv = [HISTORY_HEADER.map((h) => `"${h}"`).join(','),
    '"2026-12-19 8:00","諸神黃昏","720","","2","",""',          // before the move, old name, no ID
    '"2026-12-26 4:04","戰神：諸神黃昏","500","","3","",""',      // after the move, official name, no ID
    '"2026-12-27 9:00","戰神：諸神黃昏","480","","3","","","sx1"', // with ID
    '"2026-12-28 10:00","God of War Ragnarok","470","","3","","","sx1"', // renamed, still the same ID
  ].join('\n');
  const h = parseHistory(csv);
  const renamed = [{ id: 'sx1', name: 'God of War Ragnarok', oldName: '諸神黃昏' }];
  const pts = historyByGame(h, renamed, { '戰神：諸神黃昏': 'sx1', 諸神黃昏: 'sx1' }).sx1;
  assert.deepEqual(pts.map((p) => p.low), [720, 500, 480, 470]);
});
