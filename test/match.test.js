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
