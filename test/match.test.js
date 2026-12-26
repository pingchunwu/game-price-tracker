import test from 'node:test';
import assert from 'node:assert/strict';
import { matchTitle, norm } from '../lib/match.js';
import { DEFAULT_GAMES } from '../lib/defaults.js';

const gow = DEFAULT_GAMES.find((g) => g.id === 'g1');
const ac6 = DEFAULT_GAMES.find((g) => g.id === 'g7');

test('norm folds full-width and spaces', () => {
  assert.equal(norm('ＰＳ５ 戰神　諸神'), 'ps5戰神諸神');
});

test('accepts a used Chinese PS5 copy', () => {
  assert.deepEqual(matchTitle('PS5 戰神 諸神黃昏 中文版 二手', gow, 'PS5'), { ok: true });
});

test('rejects wrong platform, digital codes, excluded games, buying posts', () => {
  assert.equal(matchTitle('PS4 戰神 諸神黃昏 中文 二手', gow, 'PS5').why, 'other platform');
  assert.equal(matchTitle('PS5 諸神黃昏 數位版 二手 中文', gow, 'PS5').why, 'not a game disc');
  assert.equal(matchTitle('PS5 刺客教條 諸神黃昏 二手 中文', gow, 'PS5').why, 'excluded word');
  assert.equal(matchTitle('收 PS5 戰神 諸神黃昏 中文 二手', gow, 'PS5').why, 'not a game disc');
});

test('needs Chinese and used when asked', () => {
  // most sellers write neither the language nor 二手: those pass; a stated other language or "new" does not
  assert.equal(matchTitle('PS5 赤血沙漠', { ...gow, keywords: '赤血沙漠' }, 'PS5').ok, true);
  assert.equal(matchTitle('PS5 戰神 諸神黃昏 日文版 二手', gow, 'PS5').why, 'not Chinese version');
  assert.equal(matchTitle('PS5 戰神 諸神黃昏 日版中文 二手', gow, 'PS5').ok, true);
  assert.equal(matchTitle('PS5 戰神 諸神黃昏 中文 全新未拆', gow, 'PS5').why, 'stated as new');
  assert.equal(matchTitle('PS5 戰神 諸神黃昏 中文', gow, 'PS5', '全新').why, 'stated as new');
  assert.equal(matchTitle('PS5 戰神 諸神黃昏 中文', gow, 'PS5', '二手').ok, true);
  assert.equal(matchTitle('PS5 戰神 諸神黃昏 中文', { ...gow, condition: 'new' }, 'PS5').why, 'not stated as new');
  assert.equal(matchTitle('PS5 戰神 諸神黃昏 中文', { ...gow, condition: 'any' }, 'PS5').ok, true);
});

test('keyword groups: spaces mean all words, commas mean any group', () => {
  assert.equal(matchTitle('PS5 機戰傭兵6 境界天火 中文 二手', ac6, 'PS5').ok, true);
  assert.equal(matchTitle('PS5 Armored Core VI 中文 二手', ac6, 'PS5').ok, true);
  assert.equal(matchTitle('PS5 機戰傭兵 中文 二手', ac6, 'PS5').why, 'not this game');
});

test('Switch does not match Switch 2', () => {
  const g = { ...gow, platforms: ['Switch'] };
  assert.equal(matchTitle('Switch2 諸神黃昏 中文 二手', g, 'Switch').why, 'other platform');
  assert.equal(matchTitle('NS 諸神黃昏 中文 二手', g, 'Switch').ok, true);
});

test('cases and steelbooks without the game are skipped', async () => {
  const { matchTitle } = await import('../lib/match.js');
  const g = { name: '赤血沙漠', query: '赤血沙漠', keywords: '', exclude: '', chinese: true, condition: 'used' };
  for (const t of ['港版PS5赤血沙漠使用的透明收藏保護盒148*60*198', 'PS5 赤血沙漠 紅色沙漠 鐵盒版 單鐵盒', 'PS5《赤血沙漠》鐵盒版，單鐵盒無遊戲', 'PS5-赤血沙漠-預購特典(內含2份預購特典碼)', 'ps5 多款遊戲片 赤血沙漠 人中之龍7'])
    assert.equal(matchTitle(t, g, 'PS5').ok, false, t);
  assert.equal(matchTitle('PS5 赤血沙漠', g, 'PS5').ok, true);
});

test('controller thumbstick caps are skipped', async () => {
  const { matchTitle } = await import('../lib/match.js');
  const g = { name: '決勝時刻', query: 'Call of Duty', keywords: '', exclude: '', chinese: false, condition: 'used' };
  assert.equal(matchTitle('KontrolFreek Call of Duty MW2 使命召喚 現代戰爭 II 武裝 PS4/PS5 類比搖桿帽', g, 'PS4').ok, false);
});

// Real titles from the Dec 20 scan that matched but were not a playable disc of the one game.
test('add-ons, bonuses, bundles and no-Chinese listings from a real scan are skipped', async () => {
  const { matchTitle } = await import('../lib/match.js');
  const G = (query, chinese = true) => ({ name: query, query, keywords: '', exclude: '', chinese, condition: 'used' });
  const skip = [
    ['聖獸之王', 'PS5', '【就是要玩】NS Switch PS4 PS5 特典 聖獸之王 特點 角色壓克力磁鐵 角色 壓克力 磁鐵 人物 造型'],
    ['聖獸之王', 'PS5', 'PS5 NS 聖獸之王 香草社 港版 特典卡盒 不含本體'],
    ['聖獸之王', 'PS5', '{諮詢客服下單}11月精選PS5NS聖獸之王香草社港版忒點卡片盒不含本體'],
    ['絕地戰兵', 'PS4', '【特典專區】刺客教條奧德賽特典 特點 DLC 碧血狂殺2特典 戰國basara真田幸村傳特典 絕地戰兵特典 PS4遊戲片'],
    ['碧藍幻想', 'PS5', '索尼PS5/4 遊戲 碧藍幻想 Relink 中文 港服首發特典'],
    ['碧藍幻想', 'PS5', 'PS5 PS4 STEAM碧藍幻想relink 無盡黃昏dl'],
    ['羊蹄山', 'PS5', 'PS5 羊蹄山戰鬼 特典'],
    ['真三國無雙', 'PS5', '真三國無雙起源 ps5港版首發特典'],
    ['物語3', 'PS5', 'PS5《怪物獵人：物語3》港版首發特典，拍下碼即送不換不退'],
    ['空戰奇兵8', 'PS5', '【皇牌空戰8首發紀念幣】PS5空戰奇兵8：希孚之翼，首發特典'],
    ['人機迷網', 'PS5', '✨ 人機迷網 Pragmata L夾 / 特典資料夾 PS5 NS2 休·威廉斯 黛安娜 虛實萬'],
    ['尼爾', 'PS4', '【現貨 免運 可開發票】PS4尼爾人工生命典藏版使用的透明收藏展示盒保護'],
    ['巫師', 'PS5', '【🔥臺灣熱銷🔥】巫師4 PS5 Pro前蓋裝飾面板3D打印PS5主機裝飾主機配件'],
    ['空戰奇兵', 'PS5', 'PS3 / PS2 / PS 對應 空戰奇兵3 ~ 另有PS4 PS5 PSVR ACE COM'],
    ['真三國無雙', 'PS5', '[現貨] 無雙系列通史 | 真三國無雙 戰國 帝國 大蛇 各版權連結無雙 系列回顧 PS5 真三'],
    ['羊蹄山', 'PS5', 'PS5片，鬼武者、漫威蜘蛛人2、羊蹄山戰鬼、赤血沙漠、黑神話悟空、仁王3'],
    ['羊蹄山', 'PS5', '🎮 PS5 二手遊戲片｜羊蹄山戰鬼/魔戒 咕嚕/阿凡達 潘朵拉邊境/狂野之心'],
    ['羊蹄山', 'PS5', '【PS5 二手片】對馬戰鬼 羊蹄山戰鬼 劍星 死亡擱淺 FF等多片'],
    ['尼爾', 'PS4', 'PS4 尼爾 人工生命/黑相集 棉蘭號/NBA2K17/人龍4/仁王/巫師年度版'],
    ['戰神', 'PS4', '【Second 3C】Sony PS4 戰神 中英版/中土世界:戰爭之影 中英版/秘境探險 失落'],
    ['機戰傭兵', 'PS4', 'BATTLE ZONE終極戰區 PS4/審判之逝 湮滅的記憶/機戰傭兵vi境界天火'],
    ['女神異聞錄', 'PS4', '{瓜瓜皮}PS4 二手品 原版片 日文版 女神異聞錄5 亂戰 魅影攻手(字幕不支援中文)'],
    ['巫師', 'PS4', '【恆裕】ps4日板巫師3獵魔3Witcher3普通板'],
  ];
  for (const [q, plat, t] of skip) assert.equal(matchTitle(t, G(q), plat).ok, false, t);
  const keep = [
    ['鬼武者', 'PS5', 'PS5+鬼武者+劍之道 港版首發'],
    ['戰神', 'PS4', 'PS4 戰神 戰神 諸神黃昏 PS4 戰神4中文'],
    ['碧藍幻想', 'PS5', 'PS5版碧藍幻想Relink中文光碟，盒裝完好可即插即玩'],
    ['碧藍幻想', 'PS5', '索尼PS5/4 遊戲 碧藍幻想 Relink 中文'],
    ['決勝時刻', 'PS4', 'PS4 PS5《使命召喚19 現代戰爭2》帶DLC特典 決勝時刻'],
    ['電光炸裂', 'PS5', 'PS5《Dragon Ball Super Zero》電光炸裂港版遊戲，附完整限量特典紙收藏版'],
    ['女神異聞錄', 'PS4', 'Ps4 女神異聞錄5 亂戰：魅影攻手'],
  ];
  for (const [q, plat, t] of keep) assert.equal(matchTitle(t, G(q), plat).ok, true, t);
});


// Real listings the user flagged on Dec 20.
test('code cards, Steam save edits, bait listings and Japanese editions are skipped', async () => {
  const { matchTitle } = await import('../lib/match.js');
  const G = (query) => ({ name: query, query, keywords: '', exclude: '', chinese: true, condition: 'used' });
  for (const [q, t] of [
    ['物語3', 'Ps5 怪物獵人物語3 命運雙龍 現貨幾乎全新，盤面無劃痕，帶原裝盒，光盤，PS5主機，插上即玩，中文界81155【二手】'],
    ['物語3', '魔物獵人 物語 3 : 命運雙龍 虛寶卡 序號卡 PS5 NS2 Steam 2026 台北國際電玩展 TGS 官方'.replace('物語 3', '物語3')],
    ['pragmata', '【 PS5 Steam 】人機迷網 Pragmata 識質存在 專業存檔修改 金手指'],
    ['pragmata', '【PS5《PRAGMATA》存檔替換服務】一周目通關存檔 / 白金存檔 / 全獎盃代打'],
    ['pragmata', 'PS5《PRAGMATA（プラグマタ）》一般版（卡普空）'],
    ['雙影奇境', '#ps5 PS5 雙影奇境 幻裂奇境 雙人成行2續作光盤 中文 現貨中文字幕，中文語音光盤經過質檢，光盤無劃痕，確保可以玩'],
  ]) assert.equal(matchTitle(t, G(q), 'PS5').ok, false, t);
  assert.equal(matchTitle('PS5 人機迷網 中文版 Pragmata 虛實萬象', G('pragmata'), 'PS5').ok, true);
});

test('a shop listing that names several other games is skipped', async () => {
  const { otherGames } = await import('../lib/scan.js');
  const g = { name: '物語3', query: '物語3', keywords: '物語3' };
  assert.ok(otherGames('PS4 PS5 空之軌跡1st 戰國basara4 尼爾 人工生命 自動人形 真三國無雙 物語3', g) >= 2);
  assert.equal(otherGames('PS5 魔物獵人物語3 命運雙龍 中文版', g), 0);
  const yotei = { name: '羊蹄山', query: '羊蹄山', keywords: '羊蹄山, yotei', label: '對馬戰鬼 羊蹄山' };
  assert.equal(otherGames('PS5 對馬戰鬼 羊蹄山 完全版 中文', yotei), 0); // related titles don't count
});

test('folders and other merchandise are skipped, the disc itself still counts', () => {
  const g = { name: '真三國無雙 起源', query: '真三國無雙 起源', keywords: '', exclude: '', platforms: ['PS5'], min: null, max: 900, chinese: true, condition: 'used' };
  for (const t of ['真三國無雙 起源 夏侯惇 檔案夾', 'PS5 真三國無雙 起源 夏侯惇 文件夾', '真三國無雙 起源 角色立牌 PS5', '真三國無雙 起源 徽章 吊飾', '【75折優惠】真三國無雙起源正版PS4PS5遊戲（國行送備份盤）中文單嘰']) {
    assert.equal(matchTitle(t, g, 'PS5').ok, false, t);
  }
  assert.equal(matchTitle('【東京電玩】PS5 真三國無雙 起源 中文版 中古遊戲 二手片', g, 'PS5').ok, true);
});

test('account-share and portable-copy listings (認證版, 隨身版 and the like) are skipped', () => {
  const g = { name: '巫師3', query: '巫師3', keywords: '', exclude: '', platforms: ['PS5'], min: null, max: 500, chinese: true, condition: 'used' };
  for (const t of ['PS5 巫師3 中文 認證版', 'PS5 巫師3 隨身版 中文', 'PS4/PS5 巫師3 中文 认证 離線版', 'PS5 巫師3 中文 共享 帳號版', 'PS5 巫師3 中文 港服 PSN 數字版', 'PS5 巫師3 中文 認証版', 'PS5 巫師3 中文 電子序號 寄信', 'PS5 巫師3 中文 兌換券']) {
    assert.equal(matchTitle(t, g, 'PS5').ok, false, t);
  }
  assert.equal(matchTitle('PS5 巫師3 狂獵 完整版 中文版 二手', g, 'PS5').ok, true);
});

test('an add-on entry finds add-on listings; the base game still skips them', async () => {
  const { isAddon } = await import('../lib/match.js');
  const dlc = { name: '真・三國無雙 起源 DLC 夢幻四英傑', query: '夢幻四英傑', keywords: '夢幻四英傑, four heroes', exclude: '', chinese: true };
  const base = { name: '真・三國無雙 起源', query: '真三國無雙 起源', keywords: '三國無雙 起源', exclude: '', chinese: true };
  assert.equal(isAddon(dlc), true);
  assert.equal(isAddon(base), false);
  assert.equal(matchTitle('真・三國無雙 起源 DLC「夢幻四英傑」 (中文版)', dlc, '', '').ok, true);
  assert.equal(matchTitle('真・三國無雙 起源 DLC「夢幻四英傑」 (中文版)', base, '', '').ok, false);
  assert.equal(matchTitle('PS5 真三國無雙 起源 中文版', dlc, '', '').ok, false); // the base game is not the add-on
  assert.equal(matchTitle('夢幻四英傑 序號 下載碼', dlc, '', '').ok, false); // codes are still left out
});

test('an add-on entry named with "dlc" still finds the add-on, whose store title has no "dlc"', async () => {
  const { searchText } = await import('../lib/match.js');
  const g = { name: '赤血沙漠 dlc 未知旅途', query: '赤血沙漠 dlc 未知旅途', keywords: '', exclude: '', chinese: true };
  assert.equal(searchText(g), '赤血沙漠 未知旅途');
  assert.equal(matchTitle('赤血沙漠：強化版 - 未知旅途 (中日英韓文版)', g, '', '').ok, true);
  assert.equal(matchTitle('赤血沙漠：強化版 (簡體中文, 韓文, 英文, 繁體中文, 日文)', g, '', '').ok, false); // the game itself
  assert.equal(matchTitle('赤血沙漠豪華組合包 (中日英韓文版)', g, '', '').ok, false);
});

test('merch with the game name and a platform is still left out', () => {
  const g = { name: '太空戰士 重生', query: '太空戰士 重生', keywords: '', exclude: '', chinese: false };
  assert.equal(matchTitle('PS5 太空戰士 7 重生 杯套 杯袋(45)', g, 'PS5', '').ok, false);
  assert.equal(matchTitle('PS5 太空戰士 7 重生 中文版 二手', g, 'PS5', '').ok, true);
});

test('one disc of a two-disc game is not the game', () => {
  const g = { name: '戰神：諸神黃昏', query: '戰神 諸神黃昏', keywords: '諸神黃昏', exclude: '', chinese: false };
  assert.equal(matchTitle('⭐M78電玩⭐PS4遊戲《戰神：諸神黃昏》光盤遊戲盤這遊戲有2盤我這是1盤別拍錯，裸盤無盒。', g, 'PS4', '').ok, false);
  assert.equal(matchTitle('【中古】PS4 戰神 諸神黃昏 中文版', g, 'PS4', '').ok, true);
});

test('the same one-disc listing with its emoji and 盤 stripped is still left out', () => {
  const g = { name: '戰神：諸神黃昏', query: '戰神 諸神黃昏', keywords: '諸神黃昏', exclude: '', chinese: false };
  assert.equal(matchTitle('?M78電玩?PS4遊戲《戰神：諸神黃昏》光遊戲這遊戲有2我這是1別拍錯，裸無盒', g, 'PS4', '').ok, false);
});
