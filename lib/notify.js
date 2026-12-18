// Optional phone alerts through ntfy (free, no account): install the ntfy app, subscribe to a
// hard-to-guess topic name, and put the same name in the NTFY_TOPIC environment variable.
// Uses ntfy's JSON publish so Chinese titles work (HTTP headers can't carry them).
export function newMatches(results, previous, games) {
  const before = new Set();
  for (const v of Object.values(previous?.games || {})) for (const m of v.matches || []) before.add(m.source + m.id);
  const lines = [];
  for (const g of games) {
    for (const m of results.games[g.id]?.matches || []) {
      if (!before.has(m.source + m.id)) lines.push(`${g.name} ${m.platform} $${m.price} (${m.source === 'ruten' ? '露天' : 'Yahoo'})`);
    }
  }
  return lines;
}

export async function notifyNew(results, previous, games, fetcher = fetch) {
  const topic = process.env.NTFY_TOPIC;
  if (!topic) return 0;
  const lines = newMatches(results, previous, games);
  if (!lines.length) return 0;
  const appUrl = process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? 'https://' + process.env.VERCEL_PROJECT_PRODUCTION_URL : '');
  await fetcher('https://ntfy.sh/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      topic,
      title: `二手遊戲：${lines.length} 筆新的在價格內`,
      message: lines.slice(0, 15).join('\n'),
      ...(appUrl ? { click: appUrl } : {}),
    }),
  }).catch(() => {});
  return lines.length;
}
