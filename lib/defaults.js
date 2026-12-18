// Example watchlist, used only when no Google Sheet is set (SHEET_URL) and nothing has been saved yet.
// keywords: alternatives separated by commas; words inside one alternative are all required.
const base = { platforms: ['PS5', 'PS4'], min: null, chinese: true, condition: 'used', enabled: true };

export const DEFAULT_GAMES = [
  { id: 'g1', name: '戰神 諸神黃昏', query: '諸神黃昏', keywords: '諸神黃昏, ragnarok', exclude: '刺客, 英靈殿, 維京, 阿普索夫, apsulov, 雷神', max: 700 },
  { id: 'g2', name: '赤血沙漠', query: '赤血沙漠', keywords: '赤血沙漠, crimson desert', exclude: '', max: 1200 },
  { id: 'g7', name: '機戰傭兵VI 境界天火', query: '機戰傭兵 境界天火', keywords: '境界天火, 機戰傭兵6, 機戰傭兵vi, armored core vi, armored core 6', exclude: '', max: 300 },
].map((g) => ({ ...base, ...g }));
