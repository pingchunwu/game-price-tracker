// The game list as a database in your Google Sheet: one tab (遊戲資料庫) with a row per game and a column per
// setting, plus columns that show what the tracker last found. The page and the sheet stay the same both ways:
// the server reads this tab on every load, and every change made on the page is written back through the sheet's
// Apps Script. Columns are found by their header, so you may reorder them or add your own; unknown ones are kept.
import { parseCsv, sheetUrl, gameId, PRICE_ALLOWANCE } from './sheet.js';
import { lookup } from './catalog.js';
import { norm, PLATFORMS } from './match.js';
import { getJSON, setJSON } from './store.js';
import { officialName } from './names.js';

export const DB_TAB = '遊戲資料庫';
export const SCRIPT_VERSION = 3; // what writing the 遊戲資料庫 tab needs
export const FILL_VERSION = 4; // filling IDs (new rows as you type, old history rows) and tidying empty history rows // the Apps Script version this app expects
export const COLS = {
  id: 'ID', name: '遊戲名稱', en: '英文名稱', sheetPrice: '表格價格', min: '最低價', max: '最高價',
  platforms: '主機', condition: '狀態', chinese: '必須中文', enabled: '啟用',
  query: '搜尋文字', keywords: '標題必含', exclude: '排除字詞', oldName: '原名稱', nameNote: '名稱來源', bought: '已購買',
};
export const STATE_COLS = { low: '目前最低價', lowSource: '最低價來源', lowTitle: '最低價商品', lowUrl: '最低價連結', inRange: '在價格內筆數', close: '差一點筆數', checked: '最後更新' };
export const HEADER = [...Object.values(COLS), ...Object.values(STATE_COLS)];

const COND_ZH = { any: '全部', used: '二手', new: '全新' };
const ZH_COND = { 全部: 'any', 都可以: 'any', 二手: 'used', 全新: 'new', any: 'any', used: 'used', new: 'new' };
const yes = (v) => !/^(否|no|false|0|n|x)$/i.test(String(v ?? '').trim());
const num = (v) => { const x = Math.round(Number(String(v ?? '').replace(/[^\d.]/g, ''))); return x > 0 ? x : null; };
const SRC = { ruten: '露天', yahoo: 'Yahoo 拍賣', feebee: '飛比', psstore: 'PS 官方' };

export const dbUrl = (url = sheetUrl()) => {
  const m = String(url).match(/docs\.google\.com\/spreadsheets\/d\/([\w-]{20,})/);
  return m ? `https://docs.google.com/spreadsheets/d/${m[1]}/gviz/tq?tqx=out:csv&headers=1&sheet=${encodeURIComponent(DB_TAB)}` : '';
};

// A game as a sheet row: { header: value }, settings only.
export function toRow(g) {
  return {
    [COLS.id]: g.id, [COLS.name]: g.name, [COLS.en]: g.en || '', [COLS.sheetPrice]: g.sheetPrice ?? '',
    [COLS.min]: g.min ?? '', [COLS.max]: g.maxOverride ?? '', [COLS.platforms]: (g.platforms || []).join('/'),
    [COLS.condition]: COND_ZH[g.condition] || '全部', [COLS.chinese]: g.chinese === false ? '否' : '是',
    [COLS.enabled]: g.enabled === false ? '否' : '是', [COLS.query]: g.query || '', [COLS.keywords]: g.keywords || '',
    [COLS.exclude]: g.exclude || '', [COLS.oldName]: g.oldName || '', [COLS.nameNote]: g.nameNote || '', [COLS.bought]: g.bought ? '是' : '否',
  };
}

// What the tracker last found for a game, for the state columns.
export function stateRow(g, r, stamp) {
  const ms = r?.matches || [];
  const best = ms.reduce((a, m) => (!a || m.price < a.price ? m : a), null);
  return {
    [COLS.id]: g.id, [STATE_COLS.low]: best ? best.price : '', [STATE_COLS.lowSource]: best ? SRC[best.source] || best.source : '',
    [STATE_COLS.lowTitle]: best ? String(best.title).slice(0, 100) : '', [STATE_COLS.lowUrl]: best ? best.url || '' : '',
    [STATE_COLS.inRange]: ms.length, [STATE_COLS.close]: (r?.close || []).length, [STATE_COLS.checked]: stamp,
  };
}

// The tab's CSV → games. A row needs a name and a sheet price (or a max price).
export function gamesFromDb(csv) {
  const rows = parseCsv(csv);
  const h = rows.findIndex((r) => r.some((c) => c.trim() === COLS.id) && r.some((c) => c.trim() === COLS.name));
  if (h < 0) return null;
  const head = rows[h].map((c) => c.trim());
  const at = (r, key) => { const i = head.indexOf(COLS[key]); return i >= 0 ? String(r[i] ?? '').trim() : ''; };
  const out = [], seen = new Set(), dupes = [];
  let strays = 0;
  for (const r of rows.slice(h + 1)) {
    const name = at(r, 'name').slice(0, 80);
    const sheetPrice = num(at(r, 'sheetPrice')), maxOverride = num(at(r, 'max'));
    if (!name) { if (at(r, 'id')) strays++; continue; } // only an ID and prices: left over, not used
    if (!(sheetPrice || maxOverride)) continue;
    let id = at(r, 'id'), newId = false;
    if (!/^[a-z0-9]{2,24}$/i.test(id)) { id = gameId(name); newId = true; } // a row you added by hand: the ID is written back
    if (seen.has(id)) { dupes.push(name); continue; } // the first row with an ID wins
    seen.add(id);
    const oldName = at(r, 'oldName');
    const known = lookup(oldName || name) || lookup(name) || {};
    const platforms = at(r, 'platforms').split(/[,，/、\s]+/).map((p) => Object.keys(PLATFORMS).find((k) => norm(k) === norm(p))).filter(Boolean);
    out.push({
      id, ...(newId ? { newId: true } : {}), key: norm(oldName || name), fromSheet: true, fromDb: true,
      name, en: at(r, 'en'), oldName, nameNote: at(r, 'nameNote'), label: '', sheetPrice,
      query: at(r, 'query') || name, keywords: at(r, 'keywords'), exclude: at(r, 'exclude'), never: known.never || '',
      platforms: platforms.length ? platforms : ['PS5', 'PS4'],
      min: num(at(r, 'min')), max: maxOverride || sheetPrice + PRICE_ALLOWANCE, maxOverride,
      condition: ZH_COND[at(r, 'condition')] || 'any', chinese: at(r, 'chinese') ? yes(at(r, 'chinese')) : true,
      enabled: at(r, 'enabled') ? yes(at(r, 'enabled')) : true,
      bought: at(r, 'bought') ? yes(at(r, 'bought')) : false,
    });
  }
  out.dupes = dupes; out.strays = strays;
  return out;
}

export async function fetchDb(fetcher = fetch) {
  const u = dbUrl();
  if (!u) return null;
  const r = await fetcher(u, { redirect: 'follow', signal: AbortSignal.timeout(12000) });
  const text = await r.text();
  if (!r.ok || /^\s*</.test(text)) return null;
  return gamesFromDb(text);
}

// The first move to the database: today's games (sheet + search words + your edits), with official names,
// condition 全部 for every game, and the old title kept so ids, settings and price history stay attached.
export function migrationRows(games) {
  return games.map((g) => {
    const off = officialName(g.name);
    return toRow({
      ...g, oldName: g.name, name: off?.zh || g.name, en: off?.en || '', nameNote: off ? off.note : '待確認',
      condition: 'any',
    });
  });
}

// ----- talking to the sheet's Apps Script -----
export const scriptReady = () => Boolean(process.env.HISTORY_URL && process.env.HISTORY_SECRET);

export async function callScript(action, payload = {}, fetcher = fetch) {
  if (!scriptReady()) throw new Error('要先設定試算表小程式（HISTORY_URL 和 HISTORY_SECRET）');
  const r = await fetcher(process.env.HISTORY_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ secret: String(process.env.HISTORY_SECRET).trim(), action, ...payload }),
    redirect: 'follow',
    signal: AbortSignal.timeout(25000),
  });
  const text = await r.text();
  let j;
  try { j = JSON.parse(text); } catch { throw new Error('試算表小程式沒有回傳 JSON（HTTP ' + r.status + '）'); }
  if (!j.ok) throw new Error(j.error || '試算表小程式拒絕了這次寫入');
  return j;
}

// Which Apps Script version is running, checked at most every 10 minutes (it takes a second or two to answer).
export async function scriptVersion({ fresh = false, fetcher } = {}) {
  if (!scriptReady()) return { version: 0, error: '還沒設定' };
  const c = await getJSON('scriptVersion');
  if (!fresh && c && Date.now() - c.at < 600000) return c;
  let v;
  try { const j = await callScript('ping', {}, fetcher); v = { version: Number(j.version) || 1, at: Date.now() }; }
  catch (e) { v = { version: /unknown action|wrong secret|example text/i.test(e.message) ? 1 : 0, error: e.message, at: Date.now() }; }
  await setJSON('scriptVersion', v);
  return v;
}

// Write rows (matched by ID; new IDs are added at the bottom). Only the columns in each row are changed.
export async function upsertRows(rows, fetcher) {
  // An old script would treat this as price history rows, so check the version first.
  const v = await scriptVersion({ fetcher });
  if (!(v.version >= SCRIPT_VERSION)) throw new Error('試算表小程式還是舊版，請貼上新版程式並部署新版本');
  const j = await callScript('upsert', { tab: DB_TAB, header: HEADER, key: COLS.id, rows }, fetcher);
  if (j.version !== SCRIPT_VERSION && !(j.version > SCRIPT_VERSION)) throw new Error('試算表小程式還是舊版，請貼上新版程式並部署新版本');
  return j;
}

// Row objects (as written to the sheet) back to games, the same way the tab is read.
export function gamesFromRows(rows) {
  const q = (v) => { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const csv = [HEADER.map(q).join(','), ...rows.map((r) => HEADER.map((h) => q(r[h])).join(','))].join('\n');
  return gamesFromDb(csv) || [];
}

// Rows you add by hand in 遊戲資料庫 have no ID yet: write the one the site uses into your row, found by its name.
export async function fillIds(games, fetcher) {
  const rows = games.filter((g) => g.newId).map((g) => ({ [COLS.name]: g.name, [COLS.id]: g.id }));
  if (!rows.length) return { ok: true, filled: 0 };
  const v = await scriptVersion({ fetcher });
  if (!(v.version >= SCRIPT_VERSION)) return { ok: false, error: '試算表小程式還是舊版' };
  await callScript('upsert', { tab: DB_TAB, header: [], key: COLS.name, rows }, fetcher);
  return { ok: true, filled: rows.length };
}
