// Search words for the short names used in the sheet. The sheet title is what you see; these decide what is searched
// and which listing titles count. Anything not listed here is searched by its sheet title as typed.
// Each can be changed on the site's Edit page; those changes win over this list.
import { norm } from './match.js';

// [match, settings]. match: exact normalized title, or a prefix when it ends with '*'.
const KNOWN = [
  ['lostlegacy', { label: '秘境探險 失落的遺產', query: '失落的遺產', keywords: '失落的遺產, lost legacy, 盜賊傳奇' }],
  ['人機迷網', { label: '人機迷網 PRAGMATA', query: 'PRAGMATA', keywords: '人機迷網, pragmata' }],
  ['赤血沙漠', { label: '赤血沙漠', query: '赤血沙漠', keywords: '赤血沙漠, crimson desert' }],
  ['物語3', { query: '物語3', keywords: '物語3' }],
  ['relink無盡*', { label: '碧藍幻想 Relink 無盡黃昏', query: 'Relink 無盡黃昏', keywords: '無盡黃昏, endless ragnarok' }],
  ['relink', { label: '碧藍幻想 Relink', query: '碧藍幻想 Relink', keywords: 'relink', exclude: '無盡黃昏, endless' }],
  ['三國無雙起源', { label: '真三國無雙 起源', query: '真三國無雙 起源', keywords: '三國無雙 起源, dynasty warriors origins' }],
  ['刺客教條黑旗*', { label: '刺客教條 黑旗 同步重置', query: '黑旗 同步重置', keywords: '黑旗 重置, 黑旗 resynced, black flag resynced' }],
  ['007firstlight', { label: '007 曙光 First Light', query: '007 First Light', keywords: '007 first light, 007 曙光' }],
  ['羊蹄山', { label: '對馬戰鬼 羊蹄山', query: '羊蹄山', keywords: '羊蹄山, yotei', exclude: '完全版, 導演版, director' }],
  ['羊蹄山完全版', { label: '對馬戰鬼 羊蹄山 完全版', query: '羊蹄山 完全版', keywords: '羊蹄山 完全版, 羊蹄山 導演版, yotei director' }],
  ['sparkingzero', { label: '七龍珠 電光炸裂！ZERO', query: '電光炸裂 ZERO', keywords: '電光炸裂, sparking zero, sparking!zero' }],
  ['巫師三', { label: '巫師3 狂獵', query: '巫師3', keywords: '巫師3, 巫師三, 巫師 3, witcher 3, 狂獵' }],
  ['破曉傳奇', { label: '破曉傳奇', query: '破曉傳奇', keywords: '破曉傳奇, tales of arise' }],
  ['絕地戰兵2', { label: '絕地戰兵2', query: '絕地戰兵2', keywords: '絕地戰兵2, 絕地戰兵 2, helldivers 2, helldivers2' }],
  ['尼爾自動人形', { label: '尼爾：自動人形', query: '尼爾 自動人形', keywords: '自動人形, automata' }],
  ['尼爾人工生命', { label: '尼爾 人工生命', query: '尼爾 人工生命', keywords: '人工生命, replicant' }],
  ['聖獸之王', { label: '聖獸之王', query: '聖獸之王', keywords: '聖獸之王, unicorn overlord' }],
  ['激戰傭兵', { label: '機戰傭兵VI 境界天火', query: '機戰傭兵 境界天火', keywords: '境界天火, 機戰傭兵6, 機戰傭兵vi, armored core vi, armored core 6' }],
  ['ff7-2', { label: 'Final Fantasy VII 重生', query: 'FF7 重生', keywords: 'ff7 重生, 7 重生, vii 重生, ff7 rebirth, vii rebirth' }],
  ['p5s', { label: '女神異聞錄5 亂戰 魅影攻手', query: '女神異聞錄5 亂戰', keywords: '亂戰, p5s, persona 5 strikers' }],
  ['kunitsu-gami*', { label: '祇：女神之道', query: '祇 女神之道', keywords: '女神之道, kunitsu' }],
  ['鬼滅2', { label: '鬼滅之刃 火之神血風譚2', query: '火之神血風譚2', keywords: '血風譚2, 血風譚 2, 血風譚Ⅱ' }],
  ['鬼武者', { label: '鬼武者 劍之道', query: '鬼武者 劍之道', keywords: '劍之道, way of the sword' }],
  ['splitfiction', { label: '雙影奇境 Split Fiction', query: '雙影奇境', keywords: '雙影奇境, split fiction' }],
  ['空戰奇兵8', { label: '空戰奇兵8 希孚之翼', query: '空戰奇兵8', keywords: '空戰奇兵8, 空戰奇兵 8, 希孚之翼, ace combat 8' }],
  ['cod4', { label: '決勝時刻 現代戰爭4', query: '現代戰爭4', keywords: '現代戰爭4, 現代戰爭 4, modern warfare 4, mw4', exclude: '決勝時刻4, 使命召喚4, call of duty 4, cod4mw, remastered, 重製, ps3' }],
  ['隊長小翼2', { label: '隊長小翼2', query: '隊長小翼2', keywords: '隊長小翼2, 隊長小翼 2, captain tsubasa 2' }],
  ['諸神黃昏', { label: '戰神 諸神黃昏', query: '諸神黃昏', keywords: '諸神黃昏, ragnarok', exclude: '刺客, 英靈殿, 維京, 阿普索夫, apsulov, 雷神' }],
  ['黎明行者之血', { label: '黎明行者之血', query: '黎明行者之血', keywords: '黎明行者, dawnwalker' }],
];

export function lookup(title) {
  const t = norm(title);
  for (const [m, v] of KNOWN) {
    if (m.endsWith('*') ? t.startsWith(m.slice(0, -1)) : t === m) return v;
  }
  return null;
}

// Other well-known titles that show up in shops' multi-game listings ("空之軌跡 戰國basara4 尼爾…").
const EXTRA = ['空之軌跡', '戰國basara', '潛龍諜影', '臥龍', '人中之龍', '艾爾登法環', '黑神話', '劍星', '死亡擱淺', '仁王', '惡靈古堡', '最終幻想', '快打旋風', '鐵拳', '真女神轉生', '暗喻幻想', '漫威蜘蛛人', '對馬戰鬼', '刺客教條', '碧血狂殺', '俠盜獵車手', 'gta'];

// Every known game as a list of normalized title words, for spotting listings that sell several games at once.
export const KNOWN_GAMES = [
  ...KNOWN.map(([, v]) => [v.keywords, v.query].filter(Boolean).join(',').split(/[,，]/).map((w) => norm(w)).filter((w) => w.length >= 3)),
  ...EXTRA.map((w) => [norm(w)]),
];
