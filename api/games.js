import { authorized, deny } from '../lib/auth.js';
import { setJSON } from '../lib/store.js';
import { cleanGames, cleanTweaks, loadGamesInfo } from '../lib/games.js';
import { sheetUrl } from '../lib/sheet.js';
import { addGameToSheet } from '../lib/history.js';
import { PLATFORMS } from '../lib/match.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!authorized(req)) return deny(res);
  if (req.method !== 'PUT' && req.method !== 'POST') return res.status(405).json({ error: 'Use PUT' });
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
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
