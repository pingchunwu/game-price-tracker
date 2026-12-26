// Title checks: is this listing the game, on the platform, in the version and condition wanted?

// Full-width → half-width, lower case, no spaces, so "ＰＳ５ 戰神" and "ps5戰神" compare equal.
export function norm(s) {
  return String(s || '')
    .replace(/[\u00C0-\u024F]/g, (c) => c.normalize('NFD').replace(/[\u0300-\u036f]/g, '')) // Ragnarök -> Ragnarok
    .replace(/[\uFF01-\uFF5E]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/\u3000/g, ' ')
    .toLowerCase()
    .replace(/\s+/g, '');
}

const list = (s) => String(s || '').split(/[,，、\n]/).map((x) => x.trim()).filter(Boolean);

export const PLATFORMS = {
  PS5: /ps5|playstation5/,
  PS4: /ps4|playstation4/,
  'Switch 2': /switch2|ns2/,
  Switch: /switch(?!2)|ns(?![a-z2])/,
  Xbox: /xbox|xsx/,
};

// Things that are not a physical game disc: digital codes, rentals, save edits, merch, empty boxes, buying requests.
const NOT_A_GAME = /數位|數字版|下載版|下載碼|序號|兌換碼|認證|帳號|租|押金|存檔|修改|金手指|外掛|攻略|貼紙|車貼|周邊|週邊|空盒|換盒|封面|支架|冰格|坐墊|鑰匙|t恤|掛鐘|時鐘|公仔|模型|海報|原聲|藍光|uhd|卡套|收購|徵求|交換|只有盒|無光碟|無遊戲|代儲|單鐵盒|只有鐵盒|保護盒|收藏盒|收納盒|透明盒|補盒|預購特典|特典碼|外接特典|多款|kontrolfreek|類比套|類比帽|搖桿帽|蘑菇頭|手把套|類比頭套|特典專區|資料夾|l夾|壓克力|磁鐵|展示盒|卡盒|卡片盒|不含本體|無本體|前蓋|面板|裝飾|主機配件|紀念幣|通史|設定集|畫集|畫冊|多片|任選|任挑|合售|發碼|拍下碼|ps2|ps3|psp|psv(?!r)|虛寶|序號卡|steam|代打|白金|存檔替換|記錄修改|光盤經過質檢|插上即玩|確保可以玩|檔案夾|文件夾|墊板|徽章|吊飾|立牌|色紙|杯墊|滑鼠墊|手機殼|抱枕|掛布|備份盤|備份光碟|燒錄|單嘰|認証|认证|認證版|隨身|随身|離線版|离线|共享|分享版|帳號版|帐号|副帳|副号|副號|主號|主号|合租|出租|租借|港服|日服|美服|數字版|数字版|下载版|psn|電子版|電子序號|兌換券|兑换|虛擬|线上发送|線上發送|寄信|email|ps ?plus|點數卡|點數|儲值|杯套|杯袋|杯子|馬克杯|水壺|保溫瓶|提袋|手提袋|束口袋|收納包|收納袋|帆布袋|環保袋|托特|背包|毛巾|帽子|襪子|外套|衣服|服飾|別針|胸章|卡貼|明信片|書籤|筆記本|便條|文具|娃娃|玩偶|布偶|figure|figma|景品|手辦|扭蛋|轉蛋|一番賞|桌遊|卡牌|集換式|寫真|畫冊|artbook|art book|小說|漫畫|月曆|桌曆|掛軸|地墊|貼圖|這是1盤|這是一盤|這是1片|這是一片|只有1片|只有一片|只有1盤|只有一盤|缺片|缺光碟|單片出售|單盤出售|有\s*[2二]\s*(盤|片)?\s*我這是\s*[1一]|僅光碟1|只有光碟1|disc ?1 only/;
// Pre-order bonuses and DLC sold on their own. Kept only when the title also says the disc comes with it.
const BONUS = /特典|特點|忒點|dlc|(?<![a-z])dl(?![a-z])/;
// A game entry that is itself an add-on (DLC, expansion, season pass): add-on listings are what it looks for.
export const ADDON_NAME = /(?<![a-z])dlc(?![a-z])|擴充|追加內容|追加劇本|季票|season pass|expansion/i;
export const isAddon = (game) => ADDON_NAME.test(String(game?.name || '')) || ADDON_NAME.test(String(game?.query || ''));
// Stores rarely put the word DLC in an add-on's title (赤血沙漠：強化版 - 未知旅途), so it is not searched for or required.
export const dropDlc = (s) => String(s || '').replace(/(?<![a-z])dlc(?![a-z])/gi, ' ').replace(/\s+/g, ' ').trim();
export const searchText = (game) => { const q = game.query || game.name; return isAddon(game) ? dropDlc(q) || q : q; };
const BONUS_OK = /(附|含|送|贈|帶)[^,，。]{0,8}(特典|dlc)|遊戲片|光碟|光盤|實體/;
// Several games in one listing ("戰神/巫師3/秘境探險"): the price is not for the one you want.
const PLAT_COMBO = /(ps[2-5]|ns2?|switch2?|xbox|steam|pc)(?:[\/／、](?:ps[2-5]|ns2?|switch2?|xbox|steam|pc|[2-5](?![0-9])))+/g;
const isBundle = (t) => (t.replace(PLAT_COMBO, '').match(/[、\/／|｜]/g) || []).length >= 2;
// "不支援中文" mentions Chinese but means the opposite.
const KANA = /[\u3041-\u3096\u30a1-\u30fa]/;
const NO_CHINESE = /(不支援|不支持|無|沒有|不含|不附)中文/g;
const BUYING = /^[【\[(（]?(收|徵|求)[】\])）]?[^藏]/;
const CHINESE = /中文|中英|繁中|繁體|中字|中日|中韓|中日英韓/;
// A title that names another language version and no Chinese. Most sellers don't write the language at all, so silence passes.
const OTHER_LANG = /日文|日版|日板|純日|英文|英版|美版|歐版|韓文|韓版|日英/;
const USED = /二手|中古|已拆|拆封|近全新|九成新|9成新|八成新|8成新|良品|使用過/;
const NEW = /全新|未拆|新品/;

// sellerSays: the condition a site states outside the title (Yahoo's 商品狀況), if any.
// A number in a keyword ("現代戰爭 4") belongs to the word before it, so "PS4 現代戰爭 2" is not 現代戰爭 4.
const SEQ = /^(\d{1,4}|ii|iii|iv|v|vi|vii|viii|ix|x)$/i;
const esc = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function altHits(t, alt) {
  const ws = alt.split(/\s+/).filter(Boolean).map(norm);
  return ws.every((w, i) => {
    if (i > 0 && SEQ.test(w)) return new RegExp(esc(ws[i - 1]) + '\\s*[:：\\-]?\\s*' + esc(w) + '(?![0-9a-z])', 'i').test(t);
    const glued = w.match(/^(.*\D)(\d{1,4})$/);
    if (glued && /[\u4e00-\u9fff]/.test(glued[1])) return new RegExp(esc(glued[1]) + '\\s*' + glued[2] + '(?!\\d)').test(t);
    return hasOwn(t, w);
  });
}

// "雙影奇境團隊開發" names the studio's other game, not this listing's game.
const REF_AFTER = /^(團隊|团队|原班|製作組|製作团队|開發商|开发商|同公司|同團隊|工作室|續作|前作|同製作)/;
function hasOwn(t, w) {
  for (let i = t.indexOf(w); i >= 0; i = t.indexOf(w, i + 1)) if (!REF_AFTER.test(t.slice(i + w.length))) return true;
  return false;
}

export function matchTitle(title, game, platform, sellerSays = '') {
  const t = norm(title);
  if (!t) return { ok: false, why: 'no title' };
  const alts = (list(game.keywords).length ? list(game.keywords) : [game.query || game.name]).map((a) => (isAddon(game) ? dropDlc(a) || a : a));
  const hit = alts.some((alt) => altHits(t, alt));
  if (!hit) return { ok: false, why: 'not this game' };
  if (list(game.exclude).some((w) => t.includes(norm(w)))) return { ok: false, why: 'excluded word' };
  // Built-in words that always rule a listing out (another game with a close name), whatever the Edit page says.
  if (list(game.never).some((w) => t.includes(norm(w)))) return { ok: false, why: 'another game' };
  const p = PLATFORMS[platform];
  if (p && !p.test(t)) return { ok: false, why: 'other platform' };
  if (NOT_A_GAME.test(t) || BUYING.test(t)) return { ok: false, why: 'not a game disc' };
  if (BONUS.test(t) && !BONUS_OK.test(t) && !isAddon(game)) return { ok: false, why: 'bonus or DLC only' };
  if (isBundle(t)) return { ok: false, why: 'several games in one listing' };
  const tc = t.replace(NO_CHINESE, '');
  // Japanese kana in a title with no Chinese mark is a Japanese edition (《PRAGMATA（プラグマタ）》).
  if (game.chinese && (!CHINESE.test(tc) && (OTHER_LANG.test(t) || KANA.test(t)) || tc !== t)) return { ok: false, why: 'not Chinese version' };
  const s = norm(sellerSays);
  // The seller's own note can say the version too (an iOPEN page reading 日版，無中文).
  const sc = s.replace(NO_CHINESE, '');
  if (game.chinese && s && (sc !== s || (!CHINESE.test(tc) && !CHINESE.test(sc) && OTHER_LANG.test(s)))) return { ok: false, why: 'not Chinese version' };
  const used = USED.test(t) || USED.test(s);
  const isNew = !used && (NEW.test(t) || NEW.test(s));
  // "Used" means: not sold as new. Many second-hand listings (shops on Feebee, iOPEN Mall) never write 二手 in the title.
  if (game.condition === 'used' && isNew) return { ok: false, why: 'stated as new' };
  if (game.condition === 'new' && !isNew) return { ok: false, why: 'not stated as new' };
  return { ok: true };
}
