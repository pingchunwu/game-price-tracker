import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// A small stand-in for Google Sheets, enough to run the sheet script here.
function sheet(name, rows) {
  const data = rows.map((r) => [...r]);
  const width = () => Math.max(0, ...data.map((r) => r.length));
  const s = {
    getName: () => name, getSheetId: () => 1, setFrozenRows() {},
    getLastRow: () => { let n = data.length; while (n && data[n - 1].every((c) => c === '' || c == null)) n--; return n; },
    getLastColumn: () => width(),
    appendRow: (r) => data.push([...r]),
    deleteRows: (at, n) => data.splice(at - 1, n),
    getRange: (r, c, nr = 1, nc = 1) => ({
      getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => (data[r - 1 + i] || [])[c - 1 + j] ?? '')),
      setValues: (v) => { v.forEach((row, i) => row.forEach((x, j) => { while (data.length < r + i) data.push([]); data[r - 1 + i][c - 1 + j] = x; })); return s; },
      setValue: (x) => { while (data.length < r) data.push([]); data[r - 1][c - 1] = x; return { setFontWeight() {} }; },
      setFontWeight() {},
      getSheet: () => s, getRow: () => r, getLastRow: () => r + nr - 1,
    }),
    data,
  };
  return s;
}
function load(tabs) {
  const ctx = {
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: (n) => tabs[n] || null, insertSheet: (n) => (tabs[n] = sheet(n, [])), getSheets: () => Object.values(tabs) }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Utilities: { getUuid: () => 'ABCDEF12-3456-7890-abcd-ef1234567890' },
    ContentService: { createTextOutput: (t) => ({ setMimeType: () => JSON.parse(t) }), MimeType: { JSON: 'json' } },
  };
  vm.createContext(ctx);
  vm.runInContext(readFileSync(new URL('../apps-script/price-history.gs', import.meta.url), 'utf8').replace("'換成你自己想的一串字'; // Replace", "'s3cret'; // Replace"), ctx);
  return ctx;
}
const post = (ctx, body) => ctx.doPost({ postData: { contents: JSON.stringify({ secret: 's3cret', ...body }) } });

test('typing a new game name in 遊戲資料庫 gives it an ID; rows that have one keep it', () => {
  const db = sheet('遊戲資料庫', [['ID', '遊戲名稱', '表格價格'], ['sold1', '舊遊戲', 500], ['', '新遊戲', 800]]);
  const ctx = load({ 遊戲資料庫: db });
  ctx.onEdit({ range: db.getRange(2, 1, 2, 3) });
  assert.equal(db.data[1][0], 'sold1');
  assert.match(db.data[2][0], /^g[a-z0-9]{10}$/);
});

test('version 4 fills IDs in old history rows by name, counts empty rows and removes them only when asked', () => {
  const hist = sheet('價格歷史', [
    ['時間', '遊戲', '最低價', '中位數', '筆數', '最低價商品', '連結', 'ID'],
    ['12-19', '諸神黃昏', 720, '', 2, '', ''],
    ['12-19', '赤血沙漠', '', '', 0, '', ''],
    ['12-26', '戰神：諸神黃昏', 500, '', 3, '', ''],
    ['12-27', '戰神：諸神黃昏', 480, '', 3, '', '', 'sx1'],
    ['12-27', '不知道', 300, '', 1, '', ''],
  ]);
  const ctx = load({ 價格歷史: hist });
  assert.equal(post(ctx, { action: 'ping' }).version, 4);
  const f = post(ctx, { action: 'fillHistoryIds', names: { 諸神黃昏: 'sx1', '戰神：諸神黃昏': 'sx1', 赤血沙漠: 'sy2' } });
  assert.deepEqual([f.filled, f.unknown], [3, 1]);
  assert.deepEqual(hist.data.slice(1).map((r) => r[7] || ''), ['sx1', 'sy2', 'sx1', 'sx1', '']);
  assert.equal(post(ctx, { action: 'countEmptyHistory' }).empty, 1);
  assert.equal(hist.data.length, 6); // counting deletes nothing
  const r = post(ctx, { action: 'removeEmptyHistory' });
  assert.equal(r.removed, 1);
  assert.deepEqual(hist.data.slice(1).map((x) => x[1]), ['諸神黃昏', '戰神：諸神黃昏', '戰神：諸神黃昏', '不知道']);
});
