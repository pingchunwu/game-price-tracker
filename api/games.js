import { authorized, deny } from '../lib/auth.js';
import { setJSON } from '../lib/store.js';
import { cleanGames, cleanTweaks, loadGamesInfo } from '../lib/games.js';
import { sheetUrl } from '../lib/sheet.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!authorized(req)) return deny(res);
  if (req.method !== 'PUT' && req.method !== 'POST') return res.status(405).json({ error: 'Use PUT' });
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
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
