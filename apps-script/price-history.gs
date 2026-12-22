// 價格歷史：貼到你的 Google 試算表（擴充功能 → Apps Script），部署成網頁應用程式。
// Price history: paste into your Google Sheet (Extensions → Apps Script) and deploy as a web app.
// It only appends rows to one tab of this sheet, and only when the request carries your secret.

const SECRET = '換成你自己想的一串字'; // Replace with your own secret, and put the same value in Vercel as HISTORY_SECRET.

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    if (!SECRET || SECRET === '換成你自己想的一串字') return reply({ ok: false, error: 'SECRET in the script is still the example text' });
    const got = String(body.secret ?? '').trim(), want = SECRET.trim();
    if (got !== want) return reply({ ok: false, error: `wrong secret (script has ${want.length} characters, request sent ${got.length})` });
    if (body.action === 'addGame') return reply(addGame(body.game || {}));
    const tab = String(body.tab || '價格歷史').slice(0, 50);
    const rows = Array.isArray(body.rows) ? body.rows : [];
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sh = ss.getSheetByName(tab) || ss.insertSheet(tab);
    if (sh.getLastRow() === 0 && Array.isArray(body.header)) sh.appendRow(body.header);
    if (rows.length) {
      const width = Math.max(...rows.map((r) => r.length));
      const clean = rows.slice(0, 500).map((r) => Array.from({ length: width }, (_, i) => {
        const v = r[i] ?? '';
        return typeof v === 'string' && /^[=+\-@]/.test(v) ? "'" + v : v; // never let a listing title become a formula
      }));
      sh.getRange(sh.getLastRow() + 1, 1, clean.length, width).setValues(clean);
    }
    return reply({ ok: true, rows: rows.length });
  } catch (err) {
    return reply({ ok: false, error: String(err) });
  }
}

// Adds one game row to the game list (the first tab), under its 名稱 / 價格 / 主機 headers.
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
  return { ok: true, added: true };
}

function reply(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
