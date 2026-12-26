// Price history kept in a tab of your Google Sheet, so no extra database is needed.
// Writing: a small Google Apps Script web app inside your sheet (apps-script/price-history.gs) takes the rows.
//   Set HISTORY_URL (the web app address) and HISTORY_SECRET (the same secret as in the script) in Vercel.
// Reading: the page reads that tab back through the sheet's "Anyone with the link: Viewer" sharing, like the game list.
import { parseCsv, sheetUrl } from './sheet.js';
import { getJSON, setJSON } from './store.js';
import { callScript, scriptVersion, SCRIPT_VERSION, FILL_VERSION } from './db.js';

export const HISTORY_TAB = '價格歷史';
export const HISTORY_HEADER = ['時間', '遊戲', '最低價', '中位數', '筆數', '最低價商品', '連結', 'ID'];
const KEEP = 20; // points per game sent to the page

export const historyReady = () => Boolean(process.env.HISTORY_URL && process.env.HISTORY_SECRET);

// Taipei local time as "2026-12-20 16:48", readable in the sheet.
export function stamp(iso) {
  const d = new Date(Date.parse(iso) + 8 * 3600 * 1000);
  return d.toISOString().slice(0, 16).replace('T', ' ');
}

const median = (xs) => {
  if (!xs.length) return '';
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
};

// One row per watched game per scan that found something in your price; nothing in range adds no row.
export function historyRows(results, games) {
  const t = stamp(results.scannedAt);
  return games.filter((g) => g.enabled !== false && g.max > 0 && (results.games?.[g.id]?.matches || []).length).map((g) => {
    const ms = results.games?.[g.id]?.matches || [];
    const prices = ms.map((m) => m.price);
    const best = ms.reduce((a, m) => (!a || m.price < a.price ? m : a), null);
    return [t, g.name, best ? best.price : '', median(prices), ms.length, best ? String(best.title).slice(0, 100) : '', best ? best.url : '', g.id];
  });
}

export async function appendHistory(results, games, fetcher = fetch) {
  if (!historyReady()) return { ok: false, skipped: true };
  const rows = historyRows(results, games);
  if (fetcher === fetch) await labelIdColumn().catch(() => {});
  if (!rows.length) return { ok: true, rows: 0 };
  const r = await fetcher(process.env.HISTORY_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // Apps Script reads the raw body; plain text avoids a preflight
    body: JSON.stringify({ secret: String(process.env.HISTORY_SECRET).trim(), tab: HISTORY_TAB, header: HISTORY_HEADER, rows }),
    redirect: 'follow',
    signal: AbortSignal.timeout(20000),
  });
  const text = await r.text();
  let j = {};
  try { j = JSON.parse(text); } catch { throw new Error('history script did not answer with JSON (HTTP ' + r.status + ')'); }
  if (!j.ok) {
    // Say which web app answered and how long the secret we sent was, so a mismatch can be found without showing the secret.
    const id = String(process.env.HISTORY_URL).match(/\/s\/([\w-]+)\/exec/)?.[1] || '';
    const sent = String(process.env.HISTORY_SECRET).trim();
    throw new Error(`${j.error || 'history script refused the rows'}（網址結尾 …${id.slice(-6)}，送出的密語 ${sent.length} 個字）`);
  }
  return { ok: true, rows: rows.length };
}

// Add a game row to the sheet's game list through the same Apps Script (needs the newer script with addGame).
export async function addGameToSheet(game, fetcher = fetch) {
  if (!historyReady()) throw new Error('要先設定 Apps Script（HISTORY_URL 和 HISTORY_SECRET）才能從這裡寫進試算表');
  const r = await fetcher(process.env.HISTORY_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ secret: String(process.env.HISTORY_SECRET).trim(), action: 'addGame', game }),
    redirect: 'follow',
    signal: AbortSignal.timeout(20000),
  });
  const text = await r.text();
  let j = {};
  try { j = JSON.parse(text); } catch { throw new Error('Apps Script 沒有回傳 JSON（HTTP ' + r.status + '）'); }
  if (j.ok && j.added) return true;
  if (j.ok) throw new Error('試算表的 Apps Script 還是舊版，請貼上新版程式並部署新版本');
  throw new Error(j.error || 'Apps Script 拒絕了這次新增');
}

export function historyCsvUrl(url) {
  const m = String(url).match(/docs\.google\.com\/spreadsheets\/d\/([\w-]{20,})/);
  if (!m) return '';
  return `https://docs.google.com/spreadsheets/d/${m[1]}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(HISTORY_TAB)}`;
}

// { [game name]: [{ t, low }] } oldest first, last KEEP scans per game.
export function parseHistory(csv) {
  const rows = parseCsv(csv);
  const h = rows.findIndex((r) => r[0]?.trim() === HISTORY_HEADER[0] && r[1]?.trim() === HISTORY_HEADER[1]);
  if (h < 0) return {};
  const out = {};
  for (const r of rows.slice(h + 1)) {
    const name = String(r[1] ?? '').trim(), id = String(r[7] ?? '').trim();
    if (!name) continue;
    const low = Math.round(Number(String(r[2] ?? '').replace(/[^\d.]/g, '')));
    const key = /^[a-z0-9]{2,24}$/i.test(id) ? '#' + id : name; // newer rows carry the game's ID
    (out[key] ||= []).push({ t: String(r[0] ?? '').trim(), low: low > 0 ? low : null });
  }
  for (const k of Object.keys(out)) out[k] = out[k].slice(-200);
  return out;
}

export async function readHistory(fetcher = fetch) {
  const u = historyCsvUrl(sheetUrl());
  if (!u) return null;
  try {
    const r = await fetcher(u, { signal: AbortSignal.timeout(6000) });
    if (!r.ok) return null;
    const text = await r.text();
    if (/^\s*</.test(text)) return null; // a sign-in page, not CSV
    return parseHistory(text);
  } catch { return null; }
}

// Each game's points, by its ID: rows with its ID, plus older rows under any name it has had.
export function historyByGame(hist, games, nameIds = {}) {
  if (!hist) return null;
  const out = {};
  for (const g of games) {
    const names = new Set([g.name, g.oldName, g.en, ...Object.keys(nameIds).filter((n) => nameIds[n] === g.id)].filter(Boolean));
    const pts = [...(hist['#' + g.id] || []), ...[...names].flatMap((n) => hist[n] || [])];
    const seen = new Set();
    const at = (p) => p.t.replace(/ (\d):/, ' 0$1:'); // the sheet can drop the leading zero of the hour
    out[g.id] = pts.sort((a, b) => (at(a) < at(b) ? -1 : at(a) > at(b) ? 1 : 0)).filter((p) => !seen.has(p.t) && seen.add(p.t)).slice(-KEEP);
  }
  return out;
}

// Once: give the history tab's new 8th column its ID heading (rows written before have none).
async function labelIdColumn() {
  const v = await scriptVersion();
  if (!(v.version >= SCRIPT_VERSION)) return;
  if (!(await getJSON('histIdHead'))) {
    await callScript('upsert', { tab: HISTORY_TAB, header: HISTORY_HEADER, key: 'ID', rows: [] });
    await setJSON('histIdHead', { at: new Date().toISOString() });
  }
  if (v.version >= FILL_VERSION && !(await getJSON('histIdsFilled'))) await fillOldHistoryIds();
}

// Version 4 of the sheet script fills the ID of older history rows from every name each game has had.
export async function fillOldHistoryIds() {
  const names = (await getJSON('nameIds')) || {};
  const r = await callScript('fillHistoryIds', { tab: HISTORY_TAB, names });
  await setJSON('histIdsFilled', { at: new Date().toISOString(), filled: r.filled, unknown: r.unknown });
  return r;
}
