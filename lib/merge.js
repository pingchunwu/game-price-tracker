// The page scans a few games per request so results show up as they arrive. Each part is merged into the saved
// results: games scanned in this run replace their old entry, the others keep last run's entry until their turn.
export function mergePartial(prev, part, runAt, ids) {
  const same = prev?.runAt === runAt;
  const games = { ...(prev?.games || {}) };
  for (const id of ids) if (part.games[id]) games[id] = { ...part.games[id], scannedAt: part.scannedAt };
  const status = {};
  for (const [s, v] of Object.entries(part.status || {})) {
    const o = same ? prev.status?.[s] : null;
    status[s] = o ? { ok: o.ok + v.ok, failed: o.failed + v.failed, errors: [...o.errors, ...v.errors].slice(0, 8) } : v;
  }
  return {
    ...(prev || {}),
    runAt,
    scannedAt: runAt,
    durationMs: (same ? prev.durationMs || 0 : 0) + (part.durationMs || 0),
    status,
    games,
  };
}
