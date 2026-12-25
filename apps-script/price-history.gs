// 二手遊戲價格追蹤：試算表小程式（第 3 版）
// 貼到你的 Google 試算表（擴充功能 → Apps Script），把全部內容換成這個檔案，改好 SECRET，按儲存，
// 再到「部署 → 管理部署作業 → 筆的圖示 → 版本：新版本 → 部署」。網址不會變。
// Tracker sheet script, version 3: price history rows, plus the 遊戲資料庫 tab that holds every game and setting.
// It only writes when the request carries your secret. It never deletes rows or columns.

const SECRET = '換成你自己想的一串字'; // Replace with your own secret, and put the same value in Vercel as HISTORY_SECRET.
const VERSION = 3;

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    if (!SECRET || SECRET === '換成你自己想的一串字') return reply({ ok: false, error: 'SECRET in the script is still the example text' });
    const got = String(body.secret == null ? '' : body.secret).trim(), want = SECRET.trim();
    if (got !== want) return reply({ ok: false, error: `wrong secret (script has ${want.length} characters, request sent ${got.length})` });
    if (body.action === 'ping') return reply({ ok: true, version: VERSION });
    if (body.action === 'upsert') return reply(upsert(body));
    if (body.action === 'addGame') return reply(addGame(body.game || {}));
    return reply(appendHistory(body));
  } catch (err) {
    return reply({ ok: false, error: String(err), version: VERSION });
  }
}

// Never let a listing title become a formula.
const safe = (v) => (typeof v === 'string' && /^[=+\-@]/.test(v) ? "'" + v : (v == null ? '' : v));

function appendHistory(body) {
  const tab = String(body.tab || '價格歷史').slice(0, 50);
  const rows = Array.isArray(body.rows) ? body.rows : [];
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(tab) || ss.insertSheet(tab);
  if (sh.getLastRow() === 0 && Array.isArray(body.header)) sh.appendRow(body.header);
  if (rows.length) {
    const width = Math.max(...rows.map((r) => r.length));
    const clean = rows.slice(0, 500).map((r) => Array.from({ length: width }, (_, i) => safe(r[i])));
    sh.getRange(sh.getLastRow() + 1, 1, clean.length, width).setValues(clean);
  }
  return { ok: true, rows: rows.length, version: VERSION };
}

// Rows are objects { header: value }. Each is matched by the key column (ID); only the columns it carries change.
// Missing headers are added at the right end. New IDs are added at the bottom.
function upsert(body) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const tab = String(body.tab || '遊戲資料庫').slice(0, 50);
    const key = String(body.key || 'ID');
    const rows = Array.isArray(body.rows) ? body.rows.slice(0, 500) : [];
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let sh = ss.getSheetByName(tab);
    if (!sh) { sh = ss.insertSheet(tab); sh.setFrozenRows(1); }
    let head = sh.getLastColumn() ? sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map((c) => String(c).trim()) : [];
    const want = Array.isArray(body.header) ? body.header.map(String) : [];
    rows.forEach((r) => Object.keys(r).forEach((k) => { if (!want.includes(k)) want.push(k); }));
    const add = want.filter((h) => h && !head.includes(h));
    if (add.length) {
      sh.getRange(1, head.length + 1, 1, add.length).setValues([add]).setFontWeight('bold');
      head = head.concat(add);
    }
    const ki = head.indexOf(key);
    const last = sh.getLastRow();
    const n0 = Math.max(0, last - 1);
    const ids = n0 ? sh.getRange(2, ki + 1, n0, 1).getValues().map((r) => String(r[0]).trim()) : [];
    // Work column by column, so columns this request doesn't carry (yours, formulas included) are never rewritten.
    const touched = {};
    let added = 0, changed = 0;
    rows.forEach((r) => {
      const id = String(r[key] == null ? '' : r[key]).trim();
      if (!id) return;
      let at = ids.indexOf(id);
      if (at < 0) { ids.push(id); at = ids.length - 1; added++; r[key] = id; } else changed++;
      Object.keys(r).forEach((h) => { touched[h] = touched[h] || {}; touched[h][at] = safe(r[h]); });
    });
    const n = ids.length;
    Object.keys(touched).forEach((h) => {
      const c = head.indexOf(h) + 1;
      if (c < 1 || !n) return;
      const col = n0 ? sh.getRange(2, c, n0, 1).getValues() : [];
      while (col.length < n) col.push(['']);
      Object.keys(touched[h]).forEach((at) => { col[at][0] = touched[h][at]; });
      sh.getRange(2, c, n, 1).setValues(col);
    });
    return { ok: true, added, changed, gid: sh.getSheetId(), version: VERSION };
  } finally {
    lock.releaseLock();
  }
}

// Older pages add a game to the game list tab (the first tab), under its Title / Lowest / Console headers.
function addGame(g) {
  const title = String(g.title || '').trim().slice(0, 80);
  const price = Math.round(Number(g.price));
  if (!title || !(price > 0)) return { ok: false, error: 'game needs a name and a price' };
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheets().find((s) => s.getSheetId() === 0) || ss.getSheets()[0];
  const top = sh.getRange(1, 1, Math.min(10, Math.max(1, sh.getLastRow())), Math.max(1, sh.getLastColumn())).getValues();
  const h = top.findIndex((r) => r.some((c) => /^(title|name|game|遊戲|名稱|片名)/i.test(String(c).trim())) && r.some((c) => /(lowest|price|最低|價)/i.test(String(c).trim())));
  const head = h >= 0 ? top[h].map((c) => String(c).trim()) : [];
  const col = (re, d) => { const i = head.findIndex((c) => re.test(c)); return i >= 0 ? i : d; };
  const ti = col(/^(title|name|game|遊戲|名稱|片名)/i, 0), pi = col(/(lowest|price|最低|價)/i, 1), ci = col(/(console|主機)/i, -1);
  const row = new Array(Math.max(head.length, ti + 1, pi + 1, ci + 1)).fill('');
  row[ti] = title; row[pi] = price; if (ci >= 0 && g.consoles) row[ci] = String(g.consoles);
  sh.appendRow(row);
  return { ok: true, added: true, version: VERSION };
}

function reply(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
