import { authorized, deny } from '../lib/auth.js';
import { getJSON, setJSON } from '../lib/store.js';
import { cleanGames, cleanTweaks, cleanDbGames, loadGamesInfo } from '../lib/games.js';
import { migrationRows, upsertRows, toRow, stateRow, gamesFromRows as dbGamesFromRows, scriptVersion, SCRIPT_VERSION, FILL_VERSION, callScript } from '../lib/db.js';
import { stamp } from '../lib/history.js';
import { sheetUrl } from '../lib/sheet.js';
import { addGameToSheet } from '../lib/history.js';
import { PLATFORMS } from '../lib/match.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!authorized(req)) return deny(res);
  if (req.method !== 'PUT' && req.method !== 'POST') return res.status(405).json({ error: 'Use PUT' });
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    const db = sheetUrl() ? await getJSON('db') : null;
    // { migrate: true }: copy today's list (with your edits, official names and condition 全部) into the
    // sheet's 遊戲資料庫 tab, keeping a copy of the old list here first.
    // { emptyHistory: 'count' | 'remove' }: the history rows with no lowest price (written before those stopped).
    if (body?.emptyHistory === 'count' || body?.emptyHistory === 'remove') {
      const v = await scriptVersion({ fresh: true });
      if (!(v.version >= FILL_VERSION)) throw new Error('試算表小程式要更新到第 4 版');
      return res.status(200).json(await callScript(body.emptyHistory === 'remove' ? 'removeEmptyHistory' : 'countEmptyHistory', { tab: '價格歷史' }));
    }
    if (sheetUrl() && body?.migrate) {
      if (db?.on) return res.status(200).json({ ...(await loadGamesInfo()), already: true });
      const v = await scriptVersion({ fresh: true });
      if (!(v.version >= SCRIPT_VERSION)) throw new Error('試算表小程式還是舊版，請貼上新版程式並部署新版本');
      const { games } = await loadGamesInfo();
      await setJSON('backupBeforeDb', { at: new Date().toISOString(), games, tweaks: await getJSON('tweaks') });
      const results = await getJSON('results');
      const t = results?.scannedAt ? stamp(results.scannedAt) : '';
      const rows = migrationRows(games).map((r, i) => ({ ...r, ...(results?.games?.[games[i].id] ? stateRow(games[i], results.games[games[i].id], t) : {}) }));
      await upsertRows(rows);
      const next = dbGamesFromRows(rows);
      await setJSON('dbOverride', { games: next, at: new Date().toISOString(), until: Date.now() + 120000 });
      await setJSON('db', { on: true, at: new Date().toISOString() });
      return res.status(200).json({ ...(await loadGamesInfo()), migrated: rows.length });
    }
    if (db?.on) {
      // The sheet database: saving and adding both write the rows to the sheet.
      const list = body?.add ? [...(await loadGamesInfo()).games, body.add] : body?.games;
      const games = cleanDbGames(list);
      await upsertRows(games.map(toRow));
      await setJSON('dbOverride', { games, at: new Date().toISOString(), until: Date.now() + 120000 });
      const info = await loadGamesInfo();
      return res.status(200).json({ ...info, added: body?.add ? games.at(-1).name : undefined });
    }
    if (sheetUrl() && body?.add) {
      // A new game goes into the Google Sheet itself, so the sheet stays the one list.
      const name = String(body.add.name || '').trim().slice(0, 80);
      const price = Math.round(Number(body.add.price));
      const consoles = (Array.isArray(body.add.platforms) ? body.add.platforms : []).filter((p) => p in PLATFORMS);
      if (!name) throw new Error('請輸入遊戲名稱');
      if (!(price > 0 && price < 1e6)) throw new Error('請輸入表格價格（新台幣）');
      await addGameToSheet({ title: name, price, consoles: consoles.join('/') });
      const { games, sheet } = await loadGamesInfo();
      return res.status(200).json({ games, sheet, added: games.some((g) => g.name === name) });
    }
    if (sheetUrl()) {
      await setJSON('tweaks', cleanTweaks(body?.games));
      const { games, sheet } = await loadGamesInfo();
      return res.status(200).json({ games, sheet });
    }
    const games = cleanGames(body?.games);
    await setJSON('games', games);
    res.status(200).json({ games, sheet: null });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
}
