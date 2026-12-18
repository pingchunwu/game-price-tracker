import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.LOCAL_STORE_FILE = join(mkdtempSync(join(tmpdir(), 'gpt-sheet-')), 'store.json');
process.env.APP_PASSWORD = 'secret-pw';
process.env.SHEET_URL = 'https://docs.google.com/spreadsheets/d/EXAMPLE_sheet_id_0123456789abcdef/edit?gid=0#gid=0';
const { csvUrl, parseCsv, sheetRows, gamesFromRows, fetchSheet, gameId } = await import('../lib/sheet.js');
const { loadGamesInfo } = await import('../lib/games.js');

// Same shape as the real sheet: Title, Lowest, Platform (the shop where that price was seen), a link column.
const CSV = [
  'Title,Lowest,Platform,',
  'Lost legacy,450,iopen,https://example.com/a',
  ',300,fb,',
  '赤血沙漠,"1,100",fb,',
  'Relink 無盡黃昏,"1,000",carousell,https://example.com/b',
  'Relink,450,fb,',
  '聖獸之王,800,shopee,',
  '聖獸之王,945,ps,',
  'ff7-2,196,ps store,',
  '"Kunitsu-Gami: Path of the Goddess",847,ps store,',
  '黎民行者之血,"1,000",,',
  'No price here,,fb,',
].join('\r\n') + '\r\n';

const res = (body, type = 'text/csv') => ({ ok: true, status: 200, headers: { get: () => type }, text: async () => body });

test('csv link is built from the sheet address', () => {
  assert.equal(csvUrl(process.env.SHEET_URL), 'https://docs.google.com/spreadsheets/d/EXAMPLE_sheet_id_0123456789abcdef/export?format=csv&gid=0');
  assert.throws(() => csvUrl('https://example.com/x'));
});

test('csv parser handles quotes, commas and CRLF', () => {
  assert.deepEqual(parseCsv('a,"b,c","d ""e"""\r\n1,2,3'), [['a', 'b,c', 'd "e"'], ['1', '2', '3']]);
});

test('rows: header found, blank titles and missing prices skipped, 1,100 read as 1100', () => {
  const rows = sheetRows(CSV);
  assert.deepEqual(rows.map((r) => [r.title, r.price]), [
    ['Lost legacy', 450], ['赤血沙漠', 1100], ['Relink 無盡黃昏', 1000], ['Relink', 450],
    ['聖獸之王', 800], ['聖獸之王', 945], ['ff7-2', 196], ['Kunitsu-Gami: Path of the Goddess', 847], ['黎民行者之血', 1000],
  ]);
});

test('games: max is the sheet price + 100, duplicates keep the lower price, search words filled in', () => {
  const games = gamesFromRows(sheetRows(CSV));
  const by = Object.fromEntries(games.map((g) => [g.name, g]));
  assert.equal(games.length, 8);
  assert.equal(by['赤血沙漠'].max, 1200);
  assert.equal(by['聖獸之王'].max, 900);
  assert.equal(by['聖獸之王'].sheetPrice, 800);
  assert.equal(by['Lost legacy'].query, '失落的遺產');
  assert.equal(by['Relink'].exclude, '無盡黃昏, endless');
  assert.equal(by['Relink 無盡黃昏'].keywords, '無盡黃昏, endless ragnarok');
  assert.equal(by['Kunitsu-Gami: Path of the Goddess'].query, '祇 女神之道');
  assert.equal(by['黎民行者之血'].query, '黎民行者之血'); // not in the built-in list: searched as typed
  assert.deepEqual(by['ff7-2'].platforms, ['PS5', 'PS4']);
  assert.equal(by['ff7-2'].id, gameId('FF7-2')); // id ignores case and spaces, so results survive price edits
  assert.ok(games.every((g) => g.min === null && g.condition === 'used' && g.chinese === true));
});

test('tweaks from the Edit page win over the built-in words', () => {
  const games = gamesFromRows(sheetRows(CSV), { relink: { query: 'Relink PS5', keywords: 'relink', exclude: '', platforms: ['PS5'], chinese: false, condition: 'any', enabled: false } });
  const g = games.find((x) => x.name === 'Relink');
  assert.equal(g.query, 'Relink PS5');
  assert.equal(g.exclude, '');
  assert.deepEqual(g.platforms, ['PS5']);
  assert.equal(g.chinese, false);
  assert.equal(g.enabled, false);
  assert.equal(g.max, 550);
});

test('a private sheet (Google sign-in page) is reported plainly', async () => {
  await assert.rejects(fetchSheet(process.env.SHEET_URL, async () => res('<!doctype html><title>Sign in</title>', 'text/html')), /not shared/);
});

test('if the sheet cannot be read, the last good copy is used and the error is shown', async () => {
  const ok = await loadGamesInfo({ fetcher: async () => res(CSV) });
  assert.equal(ok.games.length, 8);
  assert.equal(ok.sheet.error, undefined);
  const bad = await loadGamesInfo({ fetcher: async () => { throw new Error('network down'); } });
  assert.equal(bad.games.length, 8);
  assert.match(bad.sheet.error, /network down/);
  assert.equal(bad.sheet.fetchedAt, ok.sheet.fetchedAt);
});
