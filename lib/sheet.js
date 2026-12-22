// Optional game list from a Google Sheet, set with the SHEET_URL environment variable. The sheet must be shared as "Anyone with the link: Viewer".
// Columns are found by their header: a title column (Title / 遊戲 / 名稱) and a price column (Lowest / 最低 / 價格).
// An optional Console / 主機 column (PS5, PS4, Switch…) picks the platforms; otherwise PS5 and PS4 are searched.
import { norm, PLATFORMS } from './match.js';
import { lookup } from './catalog.js';

export const PRICE_ALLOWANCE = 100; // match listings at (sheet price + 100) and below

export function sheetUrl() {
  const v = String(process.env.SHEET_URL ?? '').trim(); // set SHEET_URL in Vercel to use a Google Sheet
  return /^(off|none|false|0)?$/i.test(v) ? '' : v;
}

export function csvUrl(url) {
  const m = String(url).match(/docs\.google\.com\/spreadsheets\/d\/([\w-]{20,})/);
  if (!m) throw new Error('SHEET_URL is not a Google Sheets link');
  const gid = (String(url).match(/[#?&]gid=(\d+)/) || [])[1] || '0';
  return `https://docs.google.com/spreadsheets/d/${m[1]}/export?format=csv&gid=${gid}`;
}

export function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  const s = String(text).replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

const TITLE = /^(title|name|game|遊戲|名稱|片名)/i;
const PRICE = /(lowest|price|最低|價)/i;
const CONSOLE = /(console|主機)/i;

export function sheetRows(csv) {
  const rows = parseCsv(csv);
  let h = rows.findIndex((r) => r.some((c) => TITLE.test(c.trim())) && r.some((c) => PRICE.test(c.trim())));
  let ti = 0, pi = 1, ci = -1;
  if (h >= 0) {
    ti = rows[h].findIndex((c) => TITLE.test(c.trim()));
    pi = rows[h].findIndex((c) => PRICE.test(c.trim()));
    ci = rows[h].findIndex((c) => CONSOLE.test(c.trim()));
  }
  const out = [];
  for (const r of rows.slice(h + 1)) {
    const title = String(r[ti] ?? '').trim().slice(0, 80);
    const price = Math.round(Number(String(r[pi] ?? '').replace(/[^\d.]/g, '')));
    if (!title || !(price > 0)) continue;
    const consoles = ci >= 0 ? String(r[ci] ?? '').split(/[,，/、\s]+/).map((p) => Object.keys(PLATFORMS).find((k) => norm(k) === norm(p))).filter(Boolean) : [];
    out.push({ title, price, consoles });
  }
  return out;
}

// Stable id from the title, so results stay attached when the price changes.
export function gameId(title) {
  let h = 2166136261;
  for (const ch of norm(title)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return 's' + h.toString(36);
}

// Sheet rows + built-in search words + the user's own tweaks (saved from the Edit page) → games to scan.
export function gamesFromRows(rows, tweaks = {}) {
  const byKey = new Map();
  for (const r of rows) {
    const key = norm(r.title);
    const prev = byKey.get(key);
    if (!prev || r.price < prev.price) byKey.set(key, { ...r, consoles: r.consoles.length ? r.consoles : prev?.consoles || [] });
  }
  return [...byKey.entries()].map(([key, r]) => {
    const known = lookup(r.title) || {};
    const t = tweaks[key] || {};
    return {
      id: gameId(r.title), key, fromSheet: true,
      name: r.title, label: known.label || '', sheetPrice: r.price,
      query: t.query || known.query || r.title,
      keywords: t.keywords ?? known.keywords ?? '',
      exclude: t.exclude ?? known.exclude ?? '',
      never: known.never || '',
      platforms: t.platforms?.length ? t.platforms : r.consoles.length ? r.consoles : ['PS5', 'PS4'],
      // The Edit page can set a min and a max of its own; with no max set it is the sheet's price +100.
      min: t.min || null, max: t.max || r.price + PRICE_ALLOWANCE, maxOverride: t.max || null,
      chinese: t.chinese ?? true,
      condition: t.condition || 'used',
      enabled: t.enabled !== false,
    };
  });
}

export async function fetchSheet(url, fetcher = fetch) {
  const r = await fetcher(csvUrl(url), { redirect: 'follow', signal: AbortSignal.timeout(15000) });
  const type = r.headers?.get?.('content-type') || '';
  const text = await r.text();
  if (!r.ok) throw new Error(`Google Sheet: HTTP ${r.status}`);
  if (/text\/html/i.test(type) || /^\s*</.test(text)) throw new Error('Google Sheet is not shared (set Share → Anyone with the link → Viewer)');
  const rows = sheetRows(text);
  if (!rows.length) throw new Error('Google Sheet has no rows with a title and a price');
  return rows;
}
