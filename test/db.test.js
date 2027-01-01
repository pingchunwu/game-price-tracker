import test from 'node:test';
import assert from 'node:assert/strict';
import { toRow, gamesFromRows, gamesFromDb, migrationRows, stateRow, HEADER, COLS } from '../lib/db.js';
import { cleanDbGames } from '../lib/games.js';
import { gamesFromRows as sheetGames } from '../lib/sheet.js';

test('a game written as a sheet row reads back the same', () => {
  const [g] = cleanDbGames([{ name: '戰神：諸神黃昏', en: 'God of War Ragnarök', sheetPrice: 700, min: 300, platforms: ['PS5'], condition: 'any', chinese: true, query: '諸神黃昏', keywords: '諸神黃昏, ragnarok', exclude: '刺客', oldName: '諸神黃昏' }]);
  const back = gamesFromRows([toRow(g)])[0];
  for (const k of ['id', 'name', 'en', 'sheetPrice', 'min', 'max', 'platforms', 'condition', 'chinese', 'enabled', 'query', 'keywords', 'exclude', 'oldName']) assert.deepEqual(back[k], g[k], k);
  assert.equal(back.max, 700); // the cap is the sheet price
  assert.equal(toRow(g)[COLS.condition], '全部');
});

test('the move to the database keeps ids and edits, uses official names and sets condition 全部', () => {
  const games = sheetGames([{ title: '諸神黃昏', price: 700, consoles: [] }, { title: '惡魔夜瘋狂', price: 900, consoles: [] }], { 諸神黃昏: { query: 'x', keywords: 'y', exclude: 'z', platforms: ['PS5'], condition: 'used', chinese: false, enabled: true, min: 100, max: 900 } });
  const rows = migrationRows(games);
  const back = gamesFromRows(rows);
  assert.equal(back[0].id, games[0].id);
  assert.equal(back[0].name, '戰神：諸神黃昏');
  assert.equal(back[0].en, 'God of War Ragnarök');
  assert.equal(back[0].oldName, '諸神黃昏');
  assert.equal(back[0].query, 'x');
  assert.equal(back[0].maxOverride, 900);
  assert.equal(back[0].chinese, false);
  assert.equal(back[0].condition, 'any');
  assert.equal(back[1].name, '惡魔夜瘋狂');
  assert.match(back[1].nameNote, /待確認/);
});

test('columns are found by header, extra columns are ignored, and empty rows skipped', () => {
  const csv = `"備註","遊戲名稱","ID","表格價格","主機","狀態"\n"x","巫師3：狂獵","abc12","350","PS4","二手"\n"","","","",""`;
  const [g] = gamesFromDb(csv);
  assert.equal(g.id, 'abc12');
  assert.equal(g.max, 350);
  assert.deepEqual(g.platforms, ['PS4']);
  assert.equal(g.condition, 'used');
  assert.equal(gamesFromDb('a,b\n1,2'), null);
});

test('state columns carry the lowest price found', () => {
  const r = stateRow({ id: 'a' }, { matches: [{ price: 500, source: 'ruten', title: 't', url: 'u' }, { price: 400, source: 'yahoo', title: 'v', url: 'w' }], close: [{}] }, '2026-12-26 10:00');
  assert.equal(r['目前最低價'], 400);
  assert.equal(r['最低價來源'], 'Yahoo 拍賣');
  assert.equal(r['在價格內筆數'], 2);
  assert.equal(r['差一點筆數'], 1);
  assert.ok(HEADER.includes('最後更新'));
});

test('bought games keep that mark through the sheet, and old rows without the column count as not bought', () => {
  const [a, b] = cleanDbGames([{ name: '甲', sheetPrice: 500, platforms: ['PS5'], bought: true }, { name: '乙', sheetPrice: 500, platforms: ['PS5'] }]);
  assert.equal(toRow(a)[COLS.bought], '是');
  const back = gamesFromRows([toRow(a), toRow(b)]);
  assert.equal(back[0].bought, true);
  assert.equal(back[1].bought, false);
  const row = toRow(b); delete row[COLS.bought];
  assert.equal(gamesFromRows([row])[0].bought, false);
});

test('a row added by hand without an ID gets one from its name, marked to be written back; repeats and left-over rows are counted', () => {
  const csv = [HEADER.join(','), ',自己加的,,500,,,PS5,,,,,,,,', 'sabc12,重複,,500,,,PS5,,,,,,,,', 'sabc12,重複,,600,,,PS5,,,,,,,,', 'szz99,,,,,,,,,,,,,,'].join('\n');
  const games = gamesFromDb(csv);
  assert.equal(games.length, 2);
  assert.equal(games[0].newId, true);
  assert.match(games[0].id, /^s[a-z0-9]+$/);
  assert.equal(games[1].newId, undefined);
  assert.deepEqual(games.dupes, ['重複']);
  assert.equal(games.strays, 1);
});
