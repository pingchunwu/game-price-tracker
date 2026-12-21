// 價格歷史：貼到你的 Google 試算表（擴充功能 → Apps Script），部署成網頁應用程式。
// Price history: paste into your Google Sheet (Extensions → Apps Script) and deploy as a web app.
// It only appends rows to one tab of this sheet, and only when the request carries your secret.

const SECRET = '換成你自己想的一串字'; // Replace with your own secret, and put the same value in Vercel as HISTORY_SECRET.

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    if (!SECRET || SECRET === '換成你自己想的一串字') return reply({ ok: false, error: 'SECRET in the script is still the example text' });
    if (String(body.secret).trim() !== SECRET.trim()) return reply({ ok: false, error: 'wrong secret' });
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

function reply(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
