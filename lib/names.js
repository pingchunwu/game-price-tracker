// Official Traditional Chinese (Taiwan) and English names for the games in the sheet, keyed by the sheet's title.
// note says where the name came from: "PS Store 台灣" (seen on the store page),
// "已知譯名" (the publisher's usual Taiwan name, not checked one by one), or "待確認" (no official Chinese name found yet). Edit the sheet to change any of them.
import { norm } from './match.js';

const NAMES = [
  ['人機迷網', '人機迷網', 'PRAGMATA', '待確認：PS Store 台灣只寫 PRAGMATA'],
  ['赤血沙漠', '赤血沙漠', 'Crimson Desert', '已知譯名'],
  ['空戰奇兵8', '空戰奇兵8 希孚之翼', 'ACE COMBAT 8: WINGS OF THEVE', 'PS Store 台灣'],
  ['relink無盡黃昏', '碧藍幻想 Relink 無盡黃昏', 'Granblue Fantasy: Relink Endless Ragnarok', '待確認'],
  ['kunitsu-gami:pathofthegoddess', '祇：女神之道', 'Kunitsu-Gami: Path of the Goddess', '已知譯名'],
  ['lostlegacy', '秘境探險：失落的遺產', 'Uncharted: The Lost Legacy', '已知譯名'],
  ['cod4', '決勝時刻：現代戰爭4', 'Call of Duty: Modern Warfare 4', '待確認'],
  ['三國無雙起源', '真・三國無雙 起源', 'Dynasty Warriors: Origins', '已知譯名'],
  ['刺客教條黑旗', '刺客教條：黑旗 同步重置', "Assassin's Creed Black Flag Resynced", 'PS Store 台灣'],
  ['黎明行者之血', '黎明行者之血', 'The Blood of Dawnwalker', '待確認'],
  ['進擊的巨人3', '進擊的巨人3', '', '待確認'],
  ['諸神黃昏', '戰神：諸神黃昏', 'God of War Ragnarök', '已知譯名'],
  ['羊蹄山', '羊蹄山戰鬼', 'Ghost of Yōtei', 'PS Store 台灣'],
  ['羊蹄山完全版', '羊蹄山戰鬼 完全版', "Ghost of Yōtei Director's Cut", '待確認：英文名稱'],
  ['鬼滅2', '鬼滅之刃 火之神血風譚2', 'Demon Slayer -Kimetsu no Yaiba- The Hinokami Chronicles 2', '已知譯名'],
  ['sparkingzero', '七龍珠 電光炸裂！ZERO', 'DRAGON BALL Sparking! ZERO', '已知譯名'],
  ['sparkingzeroneo', 'Sparking zero neo', '', '待確認'],
  ['激戰傭兵', '機戰傭兵VI 境界天火', 'ARMORED CORE VI FIRES OF RUBICON', '已知譯名'],
  ['splitfiction', '雙影奇境', 'Split Fiction', '已知譯名'],
  ['破曉傳奇', '破曉傳奇', 'Tales of Arise', '已知譯名'],
  ['隊長小翼2', '隊長小翼2', '', '待確認'],
  ['尼爾自動人形', '尼爾：自動人形', 'NieR:Automata', '已知譯名'],
  ['尼爾人工生命', '尼爾 人工生命 ver.1.22474487139...', 'NieR Replicant ver.1.22474487139...', 'PS Store 台灣'],
  ['巫師三', '巫師3：狂獵', 'The Witcher 3: Wild Hunt', '已知譯名'],
  ['p5s', '女神異聞錄5 亂戰：魅影攻手', 'Persona 5 Strikers', '已知譯名'],
  ['絕地戰兵2', '絕地戰兵2', 'HELLDIVERS 2', '已知譯名'],
  ['惡魔夜瘋狂', '惡魔夜瘋狂', '', '待確認'],
  ['daemonxmachina:titanicscion', 'Daemon X Machina: Titanic Scion', 'Daemon X Machina: Titanic Scion', '待確認：中文名稱'],
  ['三國無雙起源dlc夢幻四英傑', '真・三國無雙 起源 DLC 夢幻四英傑', 'Dynasty Warriors: Origins DLC', '已知譯名'],
];

export function officialName(title) {
  const t = norm(title);
  const hit = NAMES.find(([k]) => norm(k) === t);
  return hit ? { zh: hit[1], en: hit[2], note: hit[3] } : null;
}
