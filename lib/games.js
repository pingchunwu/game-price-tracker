import { DEFAULT_GAMES } from './defaults.js';
import { getJSON, setJSON } from './store.js';
import { PLATFORMS, norm } from './match.js';
import { sheetUrl, fetchSheet, gamesFromRows, gameId, PRICE_ALLOWANCE } from './sheet.js';
import { fetchDb, fillIds } from './db.js';

// The game list comes from the Google Sheet when one is set (SHEET_URL, on by default), else from the list saved here.
// If the sheet can't be read, the last copy that was read is used and the error is shown on the page.
export async function loadGamesInfo({ fetcher } = {}) {
  const url = sheetUrl();
  if (!url) {
    const saved = await getJSON('games');
    return { games: Array.isArray(saved) ? saved : DEFAULT_GAMES, sheet: null };
  }
  // Once the sheet's 遊戲資料庫 tab exists, it holds every game and setting.
  const db = await getJSON('db');
  if (db?.on) {
    const fetchedAt = new Date().toISOString();
    const ov = await getJSON('dbOverride'); // just written from the page: the sheet's export can lag a few seconds
    if (ov?.games && Date.now() < ov.until) return { games: ov.games, sheet: { url, db: true, fetchedAt: ov.at } };
    try {
      const games = await fetchDb(fetcher);
      if (!games?.length) throw new Error('讀不到試算表的「遊戲資料庫」分頁');
      const { dupes = [], strays = 0 } = games;
      const fill = games.some((g) => g.newId) ? await fillIds(games, fetcher).catch((e) => ({ ok: false, error: e.message })) : null;
      if (fill?.ok) games.forEach((g) => delete g.newId);
      await rememberNames(games);
      await setJSON('dbCache', { games, fetchedAt });
      return { games, sheet: { url, db: true, fetchedAt, dupes, strays, ...(fill && !fill.ok ? { idError: fill.error } : {}) } };
    } catch (e) {
      const cache = await getJSON('dbCache');
      if (cache?.games?.length) return { games: cache.games, sheet: { url, db: true, fetchedAt: cache.fetchedAt, error: e.message } };
    }
  }
  const tweaks = (await getJSON('tweaks')) || {};
  try {
    const rows = await fetchSheet(url, fetcher);
    const fetchedAt = new Date().toISOString();
    await setJSON('sheetCache', { rows, fetchedAt });
    return { games: gamesFromRows(rows, tweaks), sheet: { url, fetchedAt } };
  } catch (e) {
    const cache = await getJSON('sheetCache');
    if (cache?.rows?.length) return { games: gamesFromRows(cache.rows, tweaks), sheet: { url, fetchedAt: cache.fetchedAt, error: e.message } };
    const saved = await getJSON('games');
    return { games: Array.isArray(saved) ? saved : DEFAULT_GAMES, sheet: { url, error: e.message } };
  }
}

export async function loadGames(opts) {
  return (await loadGamesInfo(opts)).games;
}

const str = (v, n) => String(v ?? '').trim().slice(0, n);
const num = (v) => { const x = Math.round(Number(v)); return Number.isFinite(x) && x > 0 ? Math.min(x, 1e6) : null; };
const plats = (v) => (Array.isArray(v) ? v : []).filter((p) => p in PLATFORMS);
const cond = (v) => (['used', 'new', 'any'].includes(v) ? v : 'any');

// With a sheet: the sheet owns names and prices; the Edit page only changes how each game is searched.
export function cleanTweaks(input) {
  if (!Array.isArray(input) || input.length > 200) throw new Error('games must be a list of up to 200');
  const out = {};
  for (const g of input) {
    const key = norm(g.key || g.name);
    if (!key) continue;
    const platforms = plats(g.platforms);
    if (!platforms.length) throw new Error(`${str(g.name, 80)}: pick at least one platform`);
    out[key] = {
      query: str(g.query, 80), keywords: str(g.keywords, 300), exclude: str(g.exclude, 300),
      platforms, chinese: Boolean(g.chinese), condition: cond(g.condition), enabled: g.enabled !== false, bought: g.bought === true,
      min: num(g.min), max: num(g.maxOverride),
    };
  }
  return out;
}

export function cleanGames(input) {
  if (!Array.isArray(input) || input.length > 100) throw new Error('games must be a list of up to 100');
  return input.map((g, i) => {
    const name = str(g.name, 80);
    if (!name) throw new Error(`Game ${i + 1} needs a name`);
    const max = num(g.max);
    if (!max) throw new Error(`${name}: set a max price`);
    const min = num(g.min);
    if (min && min > max) throw new Error(`${name}: min is above max`);
    const platforms = plats(g.platforms);
    if (!platforms.length) throw new Error(`${name}: pick at least one platform`);
    return {
      id: typeof g.id === 'string' && /^[a-z0-9]{1,20}$/i.test(g.id) ? g.id : 'g' + Date.now().toString(36) + i,
      name, query: str(g.query, 80) || name, keywords: str(g.keywords, 300), exclude: str(g.exclude, 300),
      platforms, min, max, chinese: Boolean(g.chinese), condition: cond(g.condition),
      enabled: g.enabled !== false, bought: g.bought === true,
    };
  });
}

// With the sheet database: every field is the page's to edit, and is written to the sheet as is.
export function cleanDbGames(input) {
  if (!Array.isArray(input) || input.length > 300) throw new Error('games must be a list of up to 300');
  const seen = new Set();
  return input.map((g, i) => {
    const name = str(g.name, 80);
    if (!name) throw new Error(`第 ${i + 1} 款遊戲要有名稱`);
    const sheetPrice = num(g.sheetPrice), maxOverride = num(g.maxOverride), min = num(g.min);
    if (!sheetPrice && !maxOverride) throw new Error(`${name}：請填表格價格或最高價`);
    const max = maxOverride || sheetPrice + PRICE_ALLOWANCE;
    if (min && min > max) throw new Error(`${name}：最低價高於最高價`);
    const platforms = plats(g.platforms);
    if (!platforms.length) throw new Error(`${name}：至少選一個平台`);
    let id = typeof g.id === 'string' && /^[a-z0-9]{2,24}$/i.test(g.id) ? g.id : gameId(name);
    while (seen.has(id)) id = gameId(name + i + Math.random());
    seen.add(id);
    return {
      id, name, en: str(g.en, 120), oldName: str(g.oldName, 80), nameNote: str(g.nameNote, 60), sheetPrice, min, max, maxOverride,
      platforms, condition: cond(g.condition), chinese: g.chinese !== false, enabled: g.enabled !== false, bought: g.bought === true,
      query: str(g.query, 80) || name, keywords: str(g.keywords, 300), exclude: str(g.exclude, 300),
      fromSheet: true, fromDb: true,
    };
  });
}

// Every name a game has had (its name, old name and English name), so price history written under an
// earlier name still belongs to it after you rename it, in the page or in the sheet.
export async function rememberNames(games) {
  const known = (await getJSON('nameIds')) || {};
  let changed = false;
  for (const g of games) for (const n of [g.name, g.oldName, g.en]) {
    const k = String(n || '').trim();
    if (k && known[k] !== g.id && !games.some((o) => o.id !== g.id && o.name === k)) { known[k] = g.id; changed = true; }
  }
  if (changed) await setJSON('nameIds', known);
  return known;
}
