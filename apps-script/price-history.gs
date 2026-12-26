// 二手遊戲價格追蹤：試算表小程式（第 4 版）
// 貼到你的 Google 試算表（擴充功能 → Apps Script），把全部內容換成這個檔案，改好 SECRET，按儲存，
// 再到「部署 → 管理部署作業 → 筆的圖示 → 版本：新版本 → 部署」。網址不會變。
// Tracker sheet script, version 4: price history rows, plus the 遊戲資料庫 tab that holds every game and setting.
// Version 4 also gives a game you add in 遊戲資料庫 its ID as soon as you type its name, and fills the ID column
// of older 價格歷史 rows. The site only writes when the request carries your secret. Rows are deleted only when the
// site asks for the empty history rows to go, which it does only after you say yes.

const SECRET = '換成你自己想的一串字'; // Replace with your own secret, and put the same value in Vercel as HISTORY_SECRET.
const VERSION = 4;

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    if (!SECRET || SECRET === '換成你自己想的一串字') return reply({ ok: false, error: 'SECRET in the script is still the example text' });
    const got = String(body.secret == null ? '' : body.secret).trim(), want = SECRET.trim();
    if (got !== want) return reply({ ok: false, error: `wrong secret (script has ${want.length} characters, request sent ${got.length})` });
    if (body.action === 'ping') return reply({ ok: true, version: VERSION });
    if (body.action === 'upsert') return reply(upsert(body));
    if (body.action === 'addGame') return reply(addGame(body.game || {}));
    if (body.action === 'fillHistoryIds') return reply(fillHistoryIds(body));
    if (body.action === 'countEmptyHistory') return reply(emptyHistory(body, false));
    if (body.action === 'removeEmptyHistory') return reply(emptyHistory(body, true));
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

// When you type a game's name in 遊戲資料庫 and its ID cell is empty, give it an ID right away.
// This runs by itself on your own edits (a simple trigger), with no setup.
function onEdit(e) {
  if (!e || !e.range) return;
  const sh = e.range.getSheet();
  if (sh.getName() !== '遊戲資料庫') return;
  const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map((c) => String(c).trim());
  const ic = head.indexOf('ID') + 1, nc = head.indexOf('遊戲名稱') + 1;
  if (ic < 1 || nc < 1) return;
  const r0 = Math.max(2, e.range.getRow()), r1 = e.range.getLastRow();
  if (r1 < r0) return;
  const n = r1 - r0 + 1;
  const names = sh.getRange(r0, nc, n, 1).getValues(), ids = sh.getRange(r0, ic, n, 1).getValues();
  let changed = false;
  for (let i = 0; i < n; i++) {
    if (String(names[i][0]).trim() && !String(ids[i][0]).trim()) { ids[i][0] = newId(); changed = true; }
  }
  if (changed) sh.getRange(r0, ic, n, 1).setValues(ids);
}
const newId = () => 'g' + Utilities.getUuid().replace(/-/g, '').slice(0, 10).toLowerCase();

// Older 價格歷史 rows have no ID: fill it from the game's name. names maps every name a game has had to its ID.
function fillHistoryIds(body) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(String(body.tab || '價格歷史'));
    const names = body.names || {};
    if (!sh || sh.getLastRow() < 2) return { ok: true, filled: 0, version: VERSION };
    const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map((c) => String(c).trim());
    let ic = head.indexOf('ID') + 1;
    const nc = (head.indexOf('遊戲') + 1) || 2;
    if (ic < 1) { ic = head.length + 1; sh.getRange(1, ic).setValue('ID').setFontWeight('bold'); }
    const n = sh.getLastRow() - 1;
    const nm = sh.getRange(2, nc, n, 1).getValues(), ids = sh.getRange(2, ic, n, 1).getValues();
    let filled = 0, unknown = 0;
    for (let i = 0; i < n; i++) {
      if (String(ids[i][0]).trim()) continue;
      const id = names[String(nm[i][0]).trim()];
      if (id) { ids[i][0] = id; filled++; } else unknown++;
    }
    if (filled) sh.getRange(2, ic, n, 1).setValues(ids);
    return { ok: true, filled, unknown, version: VERSION };
  } finally {
    lock.releaseLock();
  }
}

// History rows with no lowest price (nothing was in range that time): count them, or remove them when asked.
function emptyHistory(body, remove) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(String(body.tab || '價格歷史'));
    if (!sh || sh.getLastRow() < 2) return { ok: true, empty: 0, removed: 0, version: VERSION };
    const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map((c) => String(c).trim());
    const pc = (head.indexOf('最低價') + 1) || 3, nc = (head.indexOf('遊戲') + 1) || 2;
    const n = sh.getLastRow() - 1;
    const p = sh.getRange(2, pc, n, 1).getValues(), nm = sh.getRange(2, nc, n, 1).getValues();
    const rows = [];
    for (let i = 0; i < n; i++) if (String(nm[i][0]).trim() && String(p[i][0]).trim() === '') rows.push(i + 2);
    if (remove && rows.length) {
      // Keep the other rows in order, then trim the leftover rows at the bottom (one write, not one per row).
      const w = sh.getLastColumn(), all = sh.getRange(2, 1, n, w).getValues();
      const gone = {}; rows.forEach((r) => { gone[r] = true; });
      const keep = all.filter((_, i) => !gone[i + 2]);
      if (keep.length) sh.getRange(2, 1, keep.length, w).setValues(keep);
      sh.deleteRows(2 + keep.length, rows.length);
    }
    return { ok: true, empty: rows.length, removed: remove ? rows.length : 0, version: VERSION };
  } finally {
    lock.releaseLock();
  }
}

function reply(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
