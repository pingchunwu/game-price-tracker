import { authorized, deny } from '../lib/auth.js';
import { getJSON, storageReady } from '../lib/store.js';
import { loadGamesInfo } from '../lib/games.js';
import { readHistory, historyReady, historyByGame } from '../lib/history.js';
import { sheetUrl as sheet0 } from '../lib/sheet.js';
import { withActive } from '../lib/job.js';
import { scriptVersion, SCRIPT_VERSION } from '../lib/db.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!authorized(req)) return deny(res);
  if (!storageReady()) return res.status(200).json({ storage: false, games: (await import('../lib/defaults.js')).DEFAULT_GAMES, results: null });
  try {
    const [{ games, sheet }, results, history, job, dbFlag, sv] = await Promise.all([loadGamesInfo(), getJSON('results'), readHistory(), getJSON('job'), getJSON('db'), sheet0() ? scriptVersion() : null]);
    const history2 = historyByGame(history, games, (await getJSON('nameIds')) || {});
    const db = { on: Boolean(dbFlag?.on), script: sv?.version ?? 0, need: SCRIPT_VERSION, scriptError: sv?.error || null };
    res.status(200).json({ storage: true, notify: Boolean(process.env.NTFY_TOPIC), games, sheet, results, history: history2, historyOn: historyReady(), job: withActive(job), db });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}
