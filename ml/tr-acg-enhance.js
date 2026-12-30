/* B站优化助手 - 二次元 / 日语热歌翻译增强模块（语料校准版 v3.9.3）
 * 设计原则：
 * 1. 纯 JS UMD IIFE，同时兼容 Chrome MV3 Service Worker（importScripts）、Node require、vm 沙箱。
 * 2. 所有后处理规则严格「源语言锚定」：仅当目标为中文、源为日文（或含假名）且原文确实命中对应词条、
 *    译文又出现了 Google 常见错译时才修正，避免误伤中文、英文或正常正式敬语。
 * 3. 提供动态术语表提取（extractGlossaryHints）与轻量域适应 few-shot 提示（buildPromptEnhancement），
 *    供 Index-Translate-9B 语境矫正时消除对 Google 直译的锚定偏差。
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.__bilioptAcgTr = api;
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  var MUSIC_TITLE_RE = /\b(?:mv|mtv|pv|official\s*(?:music\s*)?video|music\s*video|official\s*audio|lyrics?|cover|live|op|ed|ost|amv|mad|feat\.?|ver\.?|tv\s*size|full\s*ver|acoustic|remix|the\s*first\s*take|music\s*clip)\b|歌ってみた|弾いてみた|叩いてみた|ボカロ|アニソン|キャラソン|主題歌|挿入歌|歌枠|歌回|歌杂|生歌|手书|手描き|音MAD|翻唱|原唱|填词|空耳|插曲|主题曲|片头曲|片尾曲|角色歌|歌曲|音乐|音楽|música|musica|合唱|独唱|vocal|ニコカラ|唱见|粤语歌|粵語歌|粤语版|粵語版|粤语老歌|广东歌|廣東歌|港乐|港樂|台语歌|台語歌|闽南语歌|閩南語歌|浪子回头|浪子回頭|爱拼才会赢|愛拚才會贏/i;

  var ACG_TITLE_RE = /アニメ|番剧|新番|动漫|二次元|切り抜き|切片|vtuber|vup|配信|直播|雑談|杂谈|ツンデレ|傲娇|声優|声优|ガチャ|抽卡|原神|崩坏|星穹|绝区零|鸣潮|蔚蓝档案|初音|ホロライブ|にじさんじ|マイゴ|mygo|ave\s*mujica|ぼっち|孤独摇滚|推しの子|我推|鬼滅|鬼灭|チェンソーマン|电锯人|進撃|进击|咒术|呪術|夏目|物语|物語|fate|fgo|東方|东方|vocaloid|まのさば|ゆるゆり|op|ed|ost|mad|amv|手书|名场面|名シーン/i;

  var KANA_RE = /[\u3040-\u309f\u30a0-\u30ff]/;
  var FORMAL_KEIGO_RE = /ございます|いらっしゃ|申し上げ|いただき|お客様|恐れ入り|承知|かしこまり|よろしくお願|お願い致し/;
  var INFORMAL_JP_RE = /だ(?:よ|ね|ろ|ぜ|ぞ|な)?[！!？?。…\s]*$|じゃん|かな|んだ|の[？?]|君|あんた|あなた|お前|僕|俺|私|あたし|見てない|して|って|ちゃん|くん|だよ|だね|だろ|だろ？|無理|草|マジ|やばい|めっちゃ|すき|好き/;
  var GACHA_CUE_RE = /ガチャ|課金|引(?:い|く|け)|爆死|石|SSR|UR|SR|連|すり抜け|ピックアップ/;
  var MUSIC_CUE_RE = /歌|曲|サビ|イントロ|アウトロ|ハモリ|ペンライト|ライブ|アンコール|アカペラ|間奏|ギター|ドラム|ベース|ピアノ|楽譜|リズム|メロディ|歌詞|mv|live|cover|op|ed|ost/i;

  // 闽南语 / 台语强识别特征（不含普通话常用字，避免误伤）
  var NAN_STRONG_RE = /闽南语|閩南語|台语|台語|臺語|hokkien|minnan|taiwanese|江蕙|伍佰|茄子蛋|滅火器|灭火器|拍謝少年|拍谢少年|翁立友|蕭煌奇|萧煌奇|浪子回頭|浪子回头|愛拚才會贏|爱拼才会赢/i;
  var NAN_PHRASE_RE = /毋免|歹[勢势]|拍[謝谢]|水啦|甘安捏|敢按呢|毋通|母[湯汤]|袂[曉晓振]|啥物|啥咪|蝦米|逐家|巴豆[妖夭]|無影|无影|足[讚赞好]|免[驚惊]|按怎|佗位|叨位|咱兜|攏總|拢总|龜毛|龟毛|頭家|头家|查某|查埔|古[錐锥]|緣投|缘投|無彩|无彩|食[飽饱]未|三小|啥潲|啥小|尛|呷洨|吃洨|食潲|豪洨|唬[爛烂]|虎[爛烂]|衝啥|創啥|冲啥|创啥|北七|白目|林北|恁爸|靠腰|靠夭/;

  // 英文网络俚语 / YouTube 口语识别特征
  var EN_SLANG_CUES = [
    /\bvlog\b/i, /\bpodcast\b/i, /\breact(?:ion)?\b/i, /\bchallenge\b/i, /\bprank\b/i,
    /tier\s*list/i, /\bgameplay\b/i, /\bplaythrough\b/i, /\bspeedrun\b/i, /\binterview\b/i,
    /\bstandup\b/i, /\bcomedy\b/i, /\bmrbeast\b/i, /\bpewdiepie\b/i, /\bishowspeed\b/i,
    /let\s+(?:him|her|them|me|us)\s+cook/i, /\bcooked\b/i, /no\s+cap/i, /that'?s\s+cap/i,
    /\blowkey\b/i, /\bhighkey\b/i, /\bgoat\b/i, /\bbruh\b/i, /\bslay\b/i, /\bcringe\b/i,
    /\bunhinged\b/i, /touch\s+grass/i, /rent\s+free/i, /skill\s+issue/i, /\bbussin\b/i,
    /\brizz\b/i, /\bdelulu\b/i, /vibe\s+check/i, /hot\s+take/i, /plot\s+twist/i
  ];

  // 语料校验后的高频二次元 / VTuber / 日语热歌术语表（按较长词优先匹配）
  var ACG_GLOSSARY = [
    // 推活 / VTuber / 直播
    ['推ししか勝たん', '我推天下第一'],
    ['尊すぎて無理', '太戳人了受不了'],
    ['切り抜き職人', '切片佬'],
    ['てぇてぇ', '贴贴（太甜了）'],
    ['てえてえ', '贴贴（太甜了）'],
    ['おつかれさま', '辛苦了'],
    ['お疲れ様', '辛苦了'],
    ['初見殺し', '初见杀'],
    ['生配信', '直播'],
    ['雑談枠', '杂谈回'],
    ['切り抜き', '切片'],
    ['スパチャ', 'SC（醒目留言）'],
    ['赤スパ', '红SC'],
    ['中の人', '中之人'],
    ['推し活', '追推应援'],
    ['箱推し', '团推'],
    ['単推し', '单推'],
    ['ガチ恋', '真爱粉'],
    ['尊死', '萌到升天（尊死）'],
    ['尊い', '太戳人/神圣'],
    ['配信', '直播'],
    ['歌枠', '歌回'],
    ['うぽつ', 'UP主辛苦了'],
    ['推し', '推（喜欢的角色/主播）'],

    // 番剧 / 二次元梗 / 游戏
    ['異世界転生', '异世界转生'],
    ['作画崩壊', '作画崩坏'],
    ['フラグ回収', '回收Flag'],
    ['死亡フラグ', '死亡Flag'],
    ['聖地巡礼', '圣地巡礼'],
    ['承認欲求', '认可欲求'],
    ['沼にハマる', '入坑/陷进去了'],
    ['沼にはまる', '入坑/陷进去了'],
    ['草生える', '笑死'],
    ['大草原', '笑死（大草原）'],
    ['黒歴史', '黑历史'],
    ['中二病', '中二病'],
    ['ツンデレ', '傲娇'],
    ['ヤンデレ', '病娇'],
    ['クーデレ', '三无/高冷娇'],
    ['メンヘラ', '病娇/地雷系'],
    ['ネタバレ', '剧透'],
    ['ラスボス', '最终Boss'],
    ['沼った', '入坑/陷进去了'],
    ['ワロタ', '笑死'],
    ['わろた', '笑死'],
    ['マジかよ', '不是吧/真的假的'],
    ['フラグ', 'Flag'],
    ['神回', '神回（封神）'],
    ['円盤', '碟片(BD)'],
    ['課金', '氪金'],
    ['爆死', '抽卡沉船'],
    ['天井', '吃保底'],
    ['ガチャ', '抽卡'],
    ['チート', '开挂'],
    ['モブ', '路人'],
    ['エモい', '好有感觉/泪目'],

    // 日语歌曲 / 音乐
    ['ペンライト', '荧光棒'],
    ['アンコール', '安可'],
    ['アカペラ', '清唱'],
    ['イントロ', '前奏'],
    ['アウトロ', '尾奏'],
    ['のらりくらり', '打太极敷衍'],
    ['走馬灯', '走马灯'],
    ['秒針', '秒针'],
    ['ハモリ', '和声'],
    ['ライブ', 'Live/演唱会'],
    ['サビ', '副歌'],
    ['間奏', '间奏'],
    ['荒らすメディア', '席卷媒体'],
    ['抜けてる', '迷糊的地方'],

    // 称呼 / 常见二次元台词
    ['お兄ちゃん', '哥哥'],
    ['おにいちゃん', '哥哥'],
    ['お姉ちゃん', '姐姐'],
    ['おねえちゃん', '姐姐'],
    ['お兄様', '兄长大人'],
    ['お姉様', '姐姐大人'],
    ['先輩', '前辈'],
    ['歌ってみた', '翻唱'],
    ['叩いてみた', '打鼓翻奏'],
    ['弾いてみた', '演奏翻奏'],
    // 吸收自 YouTube-优化助手 v2.1.0 的 VTuber / ACG / 歌曲意象扩展词
    ['ホロライブ', 'Hololive'],
    ['にじさんじ', '彩虹社（Nijisanji）'],
    ['ポンコツ', '废柴/笨拙呆萌'],
    ['もぐもぐ', '吧唧吧唧/嚼嚼'],
    ['てへぺろ', '吐舌卖萌'],
    ['メスガキ', '雌小鬼（欠揍小恶魔人设）'],
    ['ワンチャン', '说不定有戏/没准能行'],
    ['ドンマイ', '别在意/没事没事'],
    ['しんどい', '虐心/甜到心梗/累到虚脱'],
    ['アフレコ', '配音录制'],
    ['まのさば', '魔法少女的魔女审判'],
    ['ゆるゆり', '摇曳百合'],
    ['新衣装', '新衣服/新皮'],
    ['綺麗事', '冠冕堂皇的漂亮话'],
    ['助かる', '救我狗命/听得太舒坦了'],
    ['それな', '确实/太对了'],
    ['雑魚', '杂鱼（戏谑/傲娇挑衅）'],
    ['ザコ', '杂鱼（戏谑/傲娇挑衅）'],
    ['貴様', '你这家伙（傲慢或古风）'],
    ['てめえ', '你丫/混账（粗鲁挑衅）'],
    ['清楚', '清楚（端庄清纯，常反讽）'],
    ['案件', '商单/恰饭推广'],
    ['完走', '补完/追完全程'],
    ['切ない', '揪心/酸涩难抑'],
    ['眩しい', '耀眼/刺目生辉'],
    ['儚い', '虚幻易逝/转瞬即逝'],
    ['絆', '羁绊'],
    ['結び', '结/宿命羁绊之线']
  ];

  var EN_GLOSSARY = [
    ['let him cook', '让他秀/别打扰他发挥'],
    ['let her cook', '让她秀/别打扰她发挥'],
    ['let them cook', '让他们秀'],
    ['that\'s cap', '那是吹牛/扯淡'],
    ['vibe check', '气质测验/氛围确认'],
    ['rent free', '挥之不去/一直在脑海里打转'],
    ['touch grass', '出门透透气/别整天上网'],
    ['skill issue', '菜就多练/技术问题'],
    ['plot twist', '神反转/剧情反转'],
    ['binge-watch', '一口气刷完/连看'],
    ['cliffhanger', '留悬念/断在关键处'],
    ['hot take', '暴论/争议性观点'],
    ['for real', '真的假的/说真的'],
    ['no cap', '说真的/绝不吹牛'],
    ['i\'m cooked', '我完蛋了/凉透了'],
    ['we\'re cooked', '咱俩完蛋了/凉透了'],
    ['gatekeep', '藏着掖着不分享'],
    ['gaslight', '煤气灯效应/心理操控'],
    ['unhinged', '彻底放飞/疯癫离谱'],
    ['highkey', '非常/毫不掩饰地'],
    ['lowkey', '其实有点/暗戳戳地'],
    ['cooked', '完蛋了/凉透了'],
    ['cringe', '脚趾抠地/尬死了'],
    ['bussin', '巨好吃/绝了'],
    ['delulu', '白日做梦/过于幻想'],
    ['based', '太对了/硬核敢说'],
    ['ratio', '点赞反杀/被评论区群嘲'],
    ['GOAT', '史上最佳'],
    ['slay', '惊艳全场/气场全开'],
    ['bruh', '无语/不是吧/啊这'],
    ['rizz', '撩人魅力/社交魅力'],
    ['mid', '平庸/一般般'],
    ['sus', '可疑/不对劲'],
    ['bet', '行啊/妥了']
  ];

  var NAN_GLOSSARY = [
    ['愛拚才會贏', '爱拼才会赢'],
    ['爱拼才会赢', '爱拼才会赢'],
    ['浪子回頭', '浪子回头'],
    ['浪子回头', '浪子回头'],
    ['袂振袂動', '动弹不得'],
    ['袂振袂动', '动弹不得'],
    ['甘安捏', '是这样吗/真的吗'],
    ['敢按呢', '是这样吗/真的吗'],
    ['巴豆妖', '肚子饿'],
    ['巴豆夭', '肚子饿'],
    ['講三小', '说什么鬼/胡说啥'],
    ['讲三小', '说什么鬼/胡说啥'],
    ['供三小', '说什么鬼/胡说啥'],
    ['看三小', '看什么看/瞅啥'],
    ['食飽未', '吃饱了没'],
    ['食饱未', '吃饱了没'],
    ['查某囝', '小姑娘'],
    ['今仔日', '今天'],
    ['毋免', '不用/免得'],
    ['歹勢', '不好意思/抱歉'],
    ['歹势', '不好意思/抱歉'],
    ['拍謝', '不好意思/抱歉'],
    ['拍谢', '不好意思/抱歉'],
    ['水啦', '太赞了/漂亮'],
    ['毋通', '不行/千万别'],
    ['母湯', '千万别/不行'],
    ['母汤', '千万别/不行'],
    ['袂曉', '不会/不懂'],
    ['袂晓', '不会/不懂'],
    ['啥物', '什么'],
    ['啥咪', '什么'],
    ['蝦米', '什么'],
    ['逐家', '大家'],
    ['無影', '不可能/假的吧'],
    ['无影', '不可能/假的吧'],
    ['足讚', '超赞/很棒'],
    ['足赞', '超赞/很棒'],
    ['免驚', '别怕'],
    ['免惊', '别怕'],
    ['按怎', '怎么了/怎么样'],
    ['佗位', '哪里'],
    ['叨位', '哪里'],
    ['咱兜', '咱们家'],
    ['攏總', '全部/总共'],
    ['拢总', '全部/总共'],
    ['龜毛', '挑剔/磨叽'],
    ['龟毛', '挑剔/磨叽'],
    ['靠北', '吐槽/抱怨'],
    ['靠腰', '吐槽/抱怨'],
    ['靠夭', '吐槽/抱怨'],
    ['三小', '什么鬼'],
    ['啥潲', '什么鬼'],
    ['呷洨', '胡说八道'],
    ['吃洨', '胡说八道'],
    ['食潲', '胡说八道'],
    ['豪洨', '瞎扯/吹牛'],
    ['唬爛', '瞎扯/吹牛'],
    ['唬烂', '瞎扯/吹牛'],
    ['虎爛', '瞎扯/吹牛'],
    ['虎烂', '瞎扯/吹牛'],
    ['衝啥', '干嘛/搞什么'],
    ['創啥', '干嘛/搞什么'],
    ['北七', '白痴/傻瓜'],
    ['白目', '没眼力见/不长眼'],
    ['林北', '老子'],
    ['恁爸', '老子'],
    ['頭家', '老板'],
    ['头家', '老板'],
    ['查某', '女生/女人'],
    ['查埔', '男生/男人'],
    ['古錐', '可爱'],
    ['古锥', '可爱'],
    ['緣投', '帅气'],
    ['缘投', '帅气'],
    ['落雨', '下雨'],
    ['無彩', '可惜/白费'],
    ['无彩', '可惜/白费'],
    ['歹命', '命苦/可怜'],
    ['緊去', '快去'],
    ['紧去', '快去']
  ];

  // 本地闽南语/台语 -> 普通话兜底替换（应对 Google sl=auto 仅简繁转换而不翻译的问题）
  var NAN_LOCAL_RULES = [
    ['袂振袂動', '动弹不得'], ['袂振袂动', '动弹不得'],
    ['甘安捏', '是这样吗'], ['敢按呢', '是这样吗'],
    ['巴豆妖', '肚子饿'], ['巴豆夭', '肚子饿'],
    ['毋免拍謝', '不用不好意思'], ['毋免拍谢', '不用不好意思'],
    ['講三小', '说什么鬼'], ['讲三小', '说什么鬼'], ['供三小', '说什么鬼'],
    ['看三小', '看什么看'],
    ['查某囝', '小姑娘'],
    ['今仔日', '今天'],
    ['食飽未', '吃饱了没'], ['食饱未', '吃饱了没'],
    ['毋免', '不用'],
    ['歹勢', '不好意思'], ['歹势', '不好意思'],
    ['拍謝', '不好意思'], ['拍谢', '不好意思'],
    ['水啦', '太赞了'],
    ['毋通', '千万别'], ['母湯', '千万别'], ['母汤', '千万别'],
    ['袂曉講', '不知道怎么说'], ['袂晓讲', '不知道怎么说'],
    ['袂曉', '不会'], ['袂晓', '不会'],
    ['逐家', '大家'],
    ['無影', '不可能'], ['无影', '不可能'],
    ['足讚', '超赞'], ['足赞', '超赞'],
    ['免驚', '别怕'], ['免惊', '别怕'],
    ['按怎', '怎么样'], ['按呢', '这样'],
    ['佗位', '哪里'], ['叨位', '哪里'],
    ['咱兜', '咱们家'],
    ['攏總', '全部'], ['拢总', '全部'],
    ['龜毛', '挑剔磨叽'], ['龟毛', '挑剔磨叽'],
    ['頭家', '老板'], ['头家', '老板'],
    ['查某', '女生'], ['查埔', '男生'],
    ['古錐', '可爱'], ['古锥', '可爱'],
    ['緣投', '帅气'], ['缘投', '帅气'],
    ['無彩', '可惜'], ['无彩', '可惜'],
    ['呷洨', '胡说八道'], ['吃洨', '胡说八道'], ['食潲', '胡说八道'],
    ['豪洨', '瞎扯吹牛'], ['唬爛', '瞎扯吹牛'], ['唬烂', '瞎扯吹牛'], ['虎爛', '瞎扯吹牛'], ['虎烂', '瞎扯吹牛'],
    ['衝啥', '干嘛'], ['創啥', '干嘛'], ['冲啥', '干嘛'], ['创啥', '干嘛'],
    ['北七', '白痴'], ['白目', '没眼力见'],
    ['林北', '老子'], ['恁爸', '老子'],
    ['三小', '什么鬼'], ['啥潲', '什么鬼'], ['啥小', '什么鬼'], ['尛', '什么鬼'],
    ['啥物', '什么'], ['啥咪', '什么'],
    ['哪會', '怎么会'], ['哪会', '怎么会'],
    ['攏是', '都是'], ['拢是', '都是'],
    ['攏要', '都要'], ['拢要', '都要'],
    ['攏', '都'], ['拢', '都'],
    ['咧', '在'], ['伊', '他'], ['遮', '这么']
  ];

  // 按词长降序，确保「切り抜き職人」「フラグ回収」优先于短词
  ACG_GLOSSARY.sort(function (a, b) { return b[0].length - a[0].length; });
  EN_GLOSSARY.sort(function (a, b) { return b[0].length - a[0].length; });
  NAN_GLOSSARY.sort(function (a, b) { return b[0].length - a[0].length; });

  function isMusicTitle(title) {
    var s = String(title || '');
    if (!s) return false;
    return MUSIC_TITLE_RE.test(s);
  }

  function isEnglishSource(original, sourceLang) {
    var sl = String(sourceLang || '').toLowerCase();
    if (sl === 'en' || sl.indexOf('en-') === 0) return true;
    if (sl && sl !== 'auto') return false;
    var s = String(original || '');
    return !KANA_RE.test(s) && /[A-Za-z]{2,}/.test(s);
  }

  function isHokkienText(text) {
    var s = String(text == null ? '' : text).trim();
    if (!s) return false;
    return NAN_PHRASE_RE.test(s);
  }

  function hasHokkienCues(texts, langHint) {
    var list = Array.isArray(texts) ? texts : (texts ? [texts] : []);
    var hint = String(langHint || '').trim().toLowerCase().replace(/^ai-/, '');
    var nonEmpty = 0;
    var nanCount = 0;
    for (var i = 0; i < Math.min(list.length, 40); i++) {
      var s = String(list[i] == null ? '' : list[i]).trim();
      if (!s) continue;
      nonEmpty++;
      if (isHokkienText(s)) nanCount++;
    }
    if (!nonEmpty || !nanCount) return false;
    if (hint === 'nan' || hint === 'minnan' || hint === 'hokkien' || hint === 'zh-tw-nan') return true;
    var need = nonEmpty <= 2 ? 1 : Math.max(2, Math.ceil(nonEmpty * 0.15));
    return nanCount >= need;
  }

  function translateHokkienLocal(original) {
    var out = String(original == null ? '' : original).trim();
    if (!out) return out;
    var isSeafood = /煮|炒|湯|汤|菜|海鮮|海鲜|乾|干/.test(out);
    for (var i = 0; i < NAN_LOCAL_RULES.length; i++) {
      var r = NAN_LOCAL_RULES[i];
      if (out.indexOf(r[0]) >= 0) out = out.split(r[0]).join(r[1]);
    }
    if (!isSeafood) out = out.replace(/蝦米|虾米/g, '什么');
    out = out.replace(/甲(?=[动動不难好太得])/g, '得')
      .replace(/甲(?=\S)/g, '得')
      .replace(/啥物|啥咪/g, '什么')
      .replace(/逐工/g, '每天')
      .replace(/緊去|紧去/g, '快去')
      .replace(/惡/g, '恶').replace(/動/g, '动').replace(/贏/g, '赢')
      .replace(/這/g, '这').replace(/聽/g, '听').replace(/說/g, '说')
      .replace(/講/g, '讲').replace(/會/g, '会').replace(/嗎/g, '吗')
      .replace(/肚饿得动弹不得/g, '饿得动弹不得')
      .replace(/\s{2,}/g, ' ').trim();
    return out;
  }

  function detectDomain(texts, meta) {
    var m = meta || {};
    var title = String(m.videoTitle || '');
    var list = Array.isArray(texts) ? texts : (texts ? [texts] : []);
    var joined = list.join('\n');
    var combined = title + '\n' + joined;

    // 1) 闽南语 / 台语优先识别（避免台语歌被当成日语歌）
    if (NAN_STRONG_RE.test(combined) || (m.sourceLang && /^nan/i.test(String(m.sourceLang)))) {
      return 'nan';
    }
    if (isHokkienText(joined)) {
      return 'nan';
    }

    // 2) 音乐 / 歌曲
    if (m.isMusic || isMusicTitle(title)) return 'music';
    if (MUSIC_CUE_RE.test(joined) && (/(?:サビ|イントロ|アウトロ|ペンライト|ハモリ|アカペラ|アンコール|間奏)/.test(joined))) {
      return 'music';
    }

    // 3) 二次元 / 番剧 / VTuber
    if (ACG_TITLE_RE.test(title)) return 'acg';
    var acgHits = 0;
    for (var i = 0; i < ACG_GLOSSARY.length; i++) {
      var term = ACG_GLOSSARY[i][0];
      if (term.length >= 2 && joined.indexOf(term) >= 0) {
        acgHits++;
        if (acgHits >= 2) return 'acg';
      }
    }
    if (/(?:推ししか勝たん|尊すぎて無理|てぇてぇ|フラグ回収|作画崩壊|歌枠|赤スパ|うぽつ|初見殺し|尊死|お兄ちゃん|べ[、,っ]+別|ポンコツ|助かる)/.test(joined)) {
      return 'acg';
    }

    // 4) 英文口语 / YouTube 俚语
    var cjkCount = (combined.match(/[\u4e00-\u9fff]/g) || []).length;
    if (!KANA_RE.test(combined) && cjkCount <= 4) {
      var enScore = 0;
      for (var j = 0; j < EN_SLANG_CUES.length; j++) {
        if (EN_SLANG_CUES[j].test(combined)) {
          enScore++;
          if (enScore >= 1 && (String(m.sourceLang || '').toLowerCase().indexOf('en') === 0 || enScore >= 2)) {
            return 'en';
          }
        }
      }
    }
    return 'general';
  }

  function isJapaneseSource(original, sourceLang) {
    var sl = String(sourceLang || '').toLowerCase();
    if (sl === 'ja' || sl === 'jp' || sl.indexOf('ja-') === 0) return true;
    if (sl && sl !== 'auto') return false;
    return KANA_RE.test(String(original || ''));
  }

  // 源语言锚定后处理：支持日语 ACG/热歌、英文网络俚语（en）、闽南语/台语（nan）
  function postProcessGoogleTranslation(original, translated, ctx) {
    var orig = String(original == null ? '' : original);
    var tr = String(translated == null ? '' : translated);
    if (!orig.trim() || !tr.trim()) return tr;

    var c = ctx || {};
    var target = String(c.target || 'zh-CN');
    if (!/^zh/i.test(target)) return tr;

    var isJp = isJapaneseSource(orig, c.sourceLang);
    var isNan = !isJp && (String(c.sourceLang || '').toLowerCase().indexOf('nan') === 0 || isHokkienText(orig));
    var isEn = !isJp && !isNan && isEnglishSource(orig, c.sourceLang);
    if (!isJp && !isNan && !isEn) return tr;

    var domain = c.domain || detectDomain([orig], { isMusic: c.isMusic, videoTitle: c.videoTitle, sourceLang: c.sourceLang });
    var isMusic = !!(c.isMusic || domain === 'music');
    var isAcg = domain === 'acg';
    var out = tr;

    // --- A) 英文网络俚语 / YouTube 口语 ---
    if (isEn && !isJp && !isNan) {
      if (/\blet\s+(?:him|her|them|me|us)\s+cook\b/i.test(orig)) {
        out = out.replace(/做饭|煮饭|烹饪/g, '发挥');
      }
      if (/\b(?:i'm|im|we're|were|he's|she's|they're|you're)\s+cooked\b/i.test(orig)) {
        out = out.replace(/被煮熟了|煮熟了|熟透了/g, '完蛋了');
      }
      if (/\bno\s+cap\b/i.test(orig)) {
        out = out.replace(/没有帽子|无帽|没有上限/g, '说真的');
      }
      if (/\bthat'?s\s+cap\b/i.test(orig)) {
        out = out.replace(/这就是帽子|这是帽子|那是帽子|那是上限/g, '那是吹牛');
      }
      if (/\bgoat\b/i.test(orig) && !/\b(?:farm|milk|cheese|sheep|animal|zoo|barn|herd)\b/i.test(orig)) {
        out = out.replace(/山羊/g, '史上最佳');
      }
      if (/\blowkey\b/i.test(orig)) {
        out = out.replace(/低调的钥匙|低钥匙|低调地认为/g, '其实有点觉得');
        out = out.replace(/低调地/g, '其实有点');
      }
      if (/\bhighkey\b/i.test(orig)) {
        out = out.replace(/高调的钥匙|高钥匙|高调地/g, '非常');
      }
      if (/\bmid\b/i.test(orig)) {
        out = out.replace(/是中期的|挺中期的/g, '挺一般的');
      }
      if (/\btouch\s+grass\b/i.test(orig)) {
        out = out.replace(/摸草|触摸草地/g, '出门透透气');
      }
      if (/\brent\s+free\b/i.test(orig)) {
        out = out.replace(/免租金|免房租|免费存在/g, '挥之不去');
      }
      if (/\bskill\s+issue\b/i.test(orig)) {
        out = out.replace(/技能问题/g, '菜就多练');
      }
      return out.replace(/\s{2,}/g, ' ').replace(/。。+/g, '。').replace(/，，+/g, '，').trim();
    }

    // --- B) 闽南语 / 台语（Google sl=nan 报错、sl=auto 仅简繁转换，需源词修正 + 本地兜底） ---
    if (isNan) {
      if (/毋免/.test(orig)) out = out.replace(/不要免/g, '不用');
      if (/歹[勢势]|拍[謝谢]/.test(orig)) out = out.replace(/坏势|拍谢谢/g, '不好意思');
      if (/水啦/.test(orig)) out = out.replace(/是水啦|喝水啦/g, '太赞了');
      if (/毋通|母[湯汤]/.test(orig)) out = out.replace(/不要汤|妈妈的汤|母亲的汤/g, '不可以');
      if (/巴豆[妖夭]/.test(orig)) out = out.replace(/巴豆妖怪|巴豆精/g, '肚子饿');
      if (/甘安捏|敢按呢/.test(orig)) out = out.replace(/甜安捏/g, '是这样吗');
      if (/啥物|啥咪|蝦米/.test(orig) && !/煮|炒|湯|汤|菜|海鮮|海鲜|乾|干/.test(orig)) {
        out = out.replace(/虾米/g, '什么');
      }
      if (/龜毛|龟毛/.test(orig)) out = out.replace(/乌龟毛|海龟毛/g, '挑剔磨叽');
      if (/看(?:三小|啥潲|啥小|尛)/.test(orig)) out = out.replace(/看三个小的?|看三小/g, '看什么看');
      else if (/三小|啥潲|啥小|尛/.test(orig)) out = out.replace(/三个小的?|三只小/g, '什么鬼');
      if (/呷洨|吃洨|食潲/.test(orig)) out = out.replace(/吃洨|喝洨|吃液体/g, '胡说八道');
      if (/豪洨|唬[爛烂]|虎[爛烂]/.test(orig)) out = out.replace(/豪迈的?洨|虎烂/g, '瞎扯吹牛');
      if (/衝啥|創啥|冲啥|创啥/.test(orig)) out = out.replace(/冲什么|创什么/g, '干什么');
      if (/北七/.test(orig)) out = out.replace(/北方七|北边的?七/g, '白痴');
      if (/白目/.test(orig)) out = out.replace(/白色的?眼睛|白眼睛/g, '没眼力见');
      // Google sl=auto 常原样简繁回显闽南语（如「母汤按呢啦」），检测到仍含闽南语词则启动本地兜底
      if (isHokkienText(out)) {
        out = translateHokkienLocal(out);
      }
      return out.replace(/\s{2,}/g, ' ').replace(/。。+/g, '。').replace(/，，+/g, '，').trim();
    }

    var isFormal = FORMAL_KEIGO_RE.test(orig);

    // 1. 去商务敬语「您/如果您」（正式敬语原句严格保留）
    if (!isFormal && (isMusic || isAcg || INFORMAL_JP_RE.test(orig))) {
      out = out.replace(/如果您/g, '如果你');
      out = out.replace(/请问您/g, '请问你');
      out = out.replace(/您(?!(?:好|们好|贵))/g, '你');
    }

    // 2. 二次元 / VTuber / 番剧高频错译矫正（严格源词锚定）
    if (/推ししか勝たん/.test(orig)) {
      out = out.replace(/我只能赢|只有推才能赢|除了推赢不了/g, '我推天下第一');
    }
    if (/尊すぎて無理/.test(orig)) {
      out = out.replace(/做起来太珍贵了|太珍贵了，?受不了|太珍贵了/g, '太戳人了受不了');
    } else if (/尊すぎ/.test(orig)) {
      out = out.replace(/做起来太珍贵了|太珍贵了/g, '太戳人了');
    }
    if (/尊死/.test(orig)) {
      out = out.replace(/高贵地死去|高贵地死掉|尊贵地死去/g, '萌到升天（尊死）');
    }
    if (/てぇてぇ|てえてえ/.test(orig)) {
      out = out.replace(/^(?:嘿[，,、\s]*|喂喂[…\.，,\s]*|泰泰[，,、\s]*)/, '贴贴（太甜了）…');
    }
    if (/マジかよ/.test(orig)) {
      out = out.replace(/^(?:严重地|认真的|真的地)[？?！!，,\s]*/, '不是吧，');
    }
    if (/フラグ回収/.test(orig)) {
      out = out.replace(/你?(?:收集|回收|集齐)旗帜的速度/g, '回收Flag的速度');
      out = out.replace(/(?:收集|回收|集齐)旗帜/g, '回收Flag');
    } else if (/フラグ/.test(orig)) {
      out = out.replace(/旗帜|旗子/g, 'Flag');
    }
    if (/作画崩壊/.test(orig)) {
      out = out.replace(/(?:图画|绘画|画面|动画)(?:已经)?(?:散架|倒塌|崩溃|崩塌)了?/g, '作画崩坏了');
    }
    if (/聖地巡礼/.test(orig)) {
      out = out.replace(/圣地朝圣/g, '圣地巡礼');
    }
    if (/ネタバレ/.test(orig)) {
      out = out.replace(/扰流板/g, '剧透');
    }
    if (/^草[、,。\s!！]|^草$/.test(orig)) {
      out = out.replace(/^草(?:确实是?|真是?|是|，?彻底)/, '笑死，');
    }
    if (/沼った|沼に(?:ハマ|はま)/.test(orig)) {
      out = out.replace(/确实是沼泽地|掉进沼泽地?|陷入沼泽地?|沼泽地/g, '彻底入坑了');
    }
    if (/^笑死，[，,\s]*彻底入坑了/.test(out)) {
      out = out.replace(/^笑死，[，,\s]*彻底入坑了/, '笑死，彻底入坑了');
    }
    if (/草生える/.test(orig)) {
      out = out.replace(/我很生气|真令人生气|长草/g, '笑死');
    }
    if (/初見殺し/.test(orig)) {
      out = out.replace(/当我第一次看到老板杀了我时/g, '这初见杀Boss');
      out = out.replace(/第一次看到(?:老板|上司|Boss)杀了?我/gi, '初见杀Boss');
      out = out.replace(/老板/g, 'Boss');
    }
    if (/神回/.test(orig)) {
      out = out.replace(/太神奇了/g, '神回太封神了');
      out = out.replace(/太神奇|神奇的?一集/g, '神回');
    }
    if (/赤スパ/.test(orig)) {
      out = out.replace(/红(?:色)?温泉|红色水疗/g, '红SC');
    } else if (/スパチャ/.test(orig)) {
      out = out.replace(/超级聊天|水疗中心|温泉/g, 'SC（醒目留言）');
    }
    if (/生?配信/.test(orig)) {
      out = out.replace(/送货|交货|交付|分发|广播/g, '直播');
    }
    if (/歌枠/.test(orig)) {
      out = out.replace(/歌曲插槽|歌唱框架|歌框|歌曲框架|歌槽/g, '歌回');
    }
    if (/切り抜き職人/.test(orig)) {
      out = out.replace(/(?:这台|这个)?刀具/g, '这个切片佬');
    } else if (/切り抜き/.test(orig)) {
      out = out.replace(/剪报|抠图|切口|刀具/g, '切片');
    }
    if (/円盤/.test(orig) && (isMusic || isAcg)) {
      out = out.replace(/飞盘|圆盘|光盘/g, '碟片(BD)');
    }
    if (/爆死/.test(orig) && GACHA_CUE_RE.test(orig)) {
      out = out.replace(/用扭蛋死了|爆炸死了?/g, '抽卡沉船');
      out = out.replace(/扭蛋/g, '抽卡');
    }
    if (/天井/.test(orig) && GACHA_CUE_RE.test(orig)) {
      out = out.replace(/到达了?天花板|天花板/g, '吃保底');
      out = out.replace(/扭蛋/g, '抽卡');
    }
    if (/おつかれさま|お疲れ様/.test(orig)) {
      out = out.replace(/干得好|做得好/g, '辛苦了');
    }
    if (/うぽつ/.test(orig)) {
      out = out.replace(/^(?:呜呜|乌波茨|乌波)[！!，,\s]*/, 'UP主辛苦了！');
    }
    if (/お兄ちゃん|おにいちゃん/.test(orig)) {
      out = out.replace(/大哥/g, '哥哥');
    }
    if (/お姉ちゃん|おねえちゃん/.test(orig)) {
      out = out.replace(/大姐/g, '姐姐');
    }
    if (/べ[、,っッ]+別[にには]/.test(orig)) {
      out = out.replace(/好吧[，,]?我不是/g, '才、才不是');
    }
    if (/^[ねネ][えぇー〜]+[、,\s]/.test(orig)) {
      out = out.replace(/^(?:哎呀|嘿)[，,、\s]*/, '呐，');
    }
    if (/エモい/.test(orig)) {
      out = out.replace(/情绪化的?/g, '超有感觉的');
    }
    if (/唱见|歌ってみた/.test(orig)) {
      out = out.replace(/日语朗诵/g, '日语唱见翻唱');
    }
    if (/叩いてみた/.test(orig)) {
      out = out.replace(/鼓封面/g, '打鼓翻奏');
    }

    // 3. 日语热歌 / 歌词高频错译矫正（源词锚定，避免误伤日常语义）
    if (/走馬灯/.test(orig)) {
      out = out.replace(/灯笼/g, '走马灯');
    }
    if (/秒針/.test(orig)) {
      out = out.replace(/二手手|第二只手|二手指针/g, '秒针');
    }
    if (/ペンライト/.test(orig) && (isMusic || isAcg || MUSIC_CUE_RE.test(orig))) {
      out = out.replace(/笔电|笔灯|手电筒/g, '荧光棒');
    }
    if (/イントロ/.test(orig) && (isMusic || MUSIC_CUE_RE.test(orig))) {
      out = out.replace(/简介|介绍/g, '前奏');
    }
    if (/アウトロ/.test(orig) && (isMusic || MUSIC_CUE_RE.test(orig))) {
      out = out.replace(/片尾曲|结尾曲|出口/g, '尾奏');
    }
    if (/ハモリ/.test(orig) && (isMusic || MUSIC_CUE_RE.test(orig))) {
      out = out.replace(/和谐/g, '和声');
    }
    if (/アンコール/.test(orig) && (isMusic || MUSIC_CUE_RE.test(orig))) {
      out = out.replace(/加演/g, '安可');
    }
    if (/アカペラ/.test(orig) && (isMusic || MUSIC_CUE_RE.test(orig))) {
      out = out.replace(/无伴奏合唱/g, '清唱');
    }
    if (/サビ/.test(orig) && (isMusic || isAcg || MUSIC_CUE_RE.test(orig))) {
      out = out.replace(/生锈|铁锈|锈/g, '副歌');
    }
    if (/荒らす/.test(orig) && /メディア/.test(orig)) {
      out = out.replace(/媒体巨魔带着无敌的微笑/g, '以无敌的笑容席卷媒体');
      out = out.replace(/媒体巨魔/g, '席卷媒体');
    }
    if (/抜けてる/.test(orig)) {
      out = out.replace(/缺失的部分/g, '迷糊的地方');
    }
    if (/胸の中/.test(orig) && isMusic) {
      out = out.replace(/胸口/g, '心底');
    }
    if (/悲しみよ[！!。…\s]*$/.test(orig)) {
      out = out.replace(/我很难过|我很悲伤/g, '悲伤啊');
    }
    if (/貶してくれ/.test(orig)) {
      out = out.replace(/宠坏我/g, '贬低我');
    }
    if (/のらりくらり/.test(orig)) {
      if (/不知道该问什么/.test(out)) {
        out = '无论被问什么都打太极敷衍';
      } else if (!/敷衍|太极|闪躲|含糊|回避|搪塞/.test(out)) {
        out = out.replace(/[。.!！]*$/, '') + '（打太极敷衍）';
      }
    }
    if (/公式\s*MV|官方\s*MV/i.test(orig)) {
      out = out.replace(/政府\s*MV/gi, '官方MV');
    }

    // 4. 清理多余空格与重复标点
    out = out.replace(/\s{2,}/g, ' ').replace(/。。+/g, '。').replace(/，，+/g, '，').trim();
    return out;
  }

  function parseCustomGlossary(text) {
    var raw = String(text == null ? '' : text);
    if (!raw.trim()) return [];
    var lines = raw.split(/\r?\n/);
    var out = [];
    var seen = Object.create(null);
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (!line || line.indexOf('#') === 0 || line.indexOf('//') === 0) continue;
      var m = line.match(/^([^=＝:：\t]+?)(?:\s*(?:->|→|[=＝:：\t])\s*)(.+)$/);
      if (!m) continue;
      var src = m[1].trim();
      var zh = m[2].trim();
      if (!src || !zh) continue;
      var k = src.toLowerCase();
      if (seen[k]) continue;
      seen[k] = true;
      out.push(src + '=' + zh);
    }
    return out;
  }

  function extractGlossaryHints(texts, ctx) {
    var list = Array.isArray(texts) ? texts : [texts];
    var joined = list.map(function (s) { return String(s == null ? '' : s); }).join('\n');
    if (!joined.trim()) return [];
    var c = ctx || {};
    var domain = c.domain || detectDomain(list, { isMusic: c.isMusic, videoTitle: c.videoTitle, sourceLang: c.sourceLang });
    var hints = [];
    var seen = Object.create(null);
    var joinedLower = joined.toLowerCase();

    var pool = domain === 'nan' ? NAN_GLOSSARY
      : (domain === 'en' ? EN_GLOSSARY : ACG_GLOSSARY);

    for (var i = 0; i < pool.length; i++) {
      var src = pool[i][0];
      var zh = pool[i][1];
      if (src === '円盤' && domain === 'general') continue;
      var srcLower = src.toLowerCase();
      if (joinedLower.indexOf(srcLower) >= 0 && !seen[srcLower]) {
        var covered = false;
        for (var k = 0; k < hints.length; k++) {
          if (hints[k].toLowerCase().indexOf(srcLower) >= 0) { covered = true; break; }
        }
        if (covered) continue;
        seen[srcLower] = true;
        hints.push(src + '=' + zh);
        if (hints.length >= 12) break;
      }
    }
    return hints;
  }

  function buildPromptEnhancement(texts, meta, mode) {
    var m = meta || {};
    var domain = detectDomain(texts, m);
    var customHints = m.customGlossary ? parseCustomGlossary(m.customGlossary).slice(0, 12) : [];
    var hints = extractGlossaryHints(texts, { isMusic: m.isMusic, videoTitle: m.videoTitle, sourceLang: m.sourceLang, domain: domain });
    var parts = [];
    if (customHints.length) {
      parts.push('用户自定义术语（最高优先级）：' + customHints.join('；') + '。');
    }
    if (hints.length) {
      parts.push('术语参考（若命中请优先采用）：' + hints.join('；') + '。');
    }
    if (mode === 'refine' || mode === 'direct') {
      if (domain === 'music') {
        parts.push(
          '风格示例（勿照抄无关句）：'
          + '「泥だらけの走馬灯に酔う」→「沉醉于泥泞的走马灯」；'
          + '「ありがとう 悲しみよ」→「谢谢你，悲伤啊」；'
          + '「サビに入ったらペンライト振って」→「一进副歌就挥荧光棒吧」；'
          + '「綺麗事ばっかじゃいられない 呑まれるな夢の果てへ」→「光靠漂亮话可撑不下去，别被幻梦的深渊吞噬」。'
        );
      } else if (domain === 'acg') {
        parts.push(
          '二次元口语风格参考：保留角色语气与 ACG 梗（避免生硬直译或“您/如果您”），'
          + '示例：「推ししか勝たん！尊すぎて無理…」→「我推天下第一！太戳人了受不了…」；'
          + '「マジかよ、フラグ回収早すぎだろ」→「不是吧，回收Flag也太快了吧」；'
          + '「ここ完全にてぇてぇすぎて限界化するわ…助かる」→「这段贴贴也太尊了，我要激动到语无伦次了……救我狗命」。'
        );
      } else if (domain === 'en') {
        parts.push(
          '英文网络俚语参考：地道意译（禁止把 cook/cooked/no cap/GOAT/touch grass/rent free 直译成字面词），'
          + '示例：「Bro, let him cook! No cap, that play was unhinged.」→「哥们儿让他秀！说真的，那波操作简直离谱到家了。」；'
          + '「Go touch grass bruh, that meme lives in your head rent free.」→「哥们儿快出门透透气吧，这梗在你脑子里赖着不走了。」；'
          + '「That comeback was peak comedy, pure GOAT behavior.」→「那波反杀简直喜剧巅峰，妥妥的历史最佳操作。」'
        );
      } else if (domain === 'nan') {
        parts.push(
          '闽南语/台语转简体普通话参考：准确转化台闽俗字并保留真挚情感与语气，'
          + '示例：「母湯按呢啦，我今仔日巴豆妖甲袂振袂動。」→「千万别这样啦，我今天饿得动都动不了了。」；'
          + '「甘安捏？伊哪會龜毛甲按呢，我袂曉講啦。」→「是这样吗？他怎么这么挑剔磨叽，我都不知道该说啥了。」；'
          + '「你咧供三小？聽你在豪洨呷洨啦！」→「你在说什么鬼？听你在这儿胡说八道瞎扯淡！」'
        );
      }
    }
    return parts.join('\n');
  }

  return {
    ACG_GLOSSARY: ACG_GLOSSARY,
    EN_GLOSSARY: EN_GLOSSARY,
    NAN_GLOSSARY: NAN_GLOSSARY,
    isMusicTitle: isMusicTitle,
    detectDomain: detectDomain,
    isJapaneseSource: isJapaneseSource,
    isEnglishSource: isEnglishSource,
    isHokkienText: isHokkienText,
    hasHokkienCues: hasHokkienCues,
    translateHokkienLocal: translateHokkienLocal,
    parseCustomGlossary: parseCustomGlossary,
    postProcessGoogleTranslation: postProcessGoogleTranslation,
    extractGlossaryHints: extractGlossaryHints,
    buildPromptEnhancement: buildPromptEnhancement
  };
});
