import { DEFAULT_GAMES } from './defaults.js';
import { getJSON, setJSON } from './store.js';
import { PLATFORMS, norm } from './match.js';
import { sheetUrl, fetchSheet, gamesFromRows } from './sheet.js';

// The game list comes from the Google Sheet when one is set (SHEET_URL, on by default), else from the list saved here.
// If the sheet can't be read, the last copy that was read is used and the error is shown on the page.
export async function loadGamesInfo({ fetcher } = {}) {
  const url = sheetUrl();
  if (!url) {
    const saved = await getJSON('games');
    return { games: Array.isArray(saved) ? saved : DEFAULT_GAMES, sheet: null };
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
const cond = (v) => (['used', 'new', 'any'].includes(v) ? v : 'used');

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
      platforms, chinese: Boolean(g.chinese), condition: cond(g.condition), enabled: g.enabled !== false,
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
      id: /^[a-z0-9]{1,20}$/i.test(g.id) ? g.id : 'g' + Date.now().toString(36) + i,
      name, query: str(g.query, 80) || name, keywords: str(g.keywords, 300), exclude: str(g.exclude, 300),
      platforms, min, max, chinese: Boolean(g.chinese), condition: cond(g.condition),
      enabled: g.enabled !== false,
    };
  });
}
