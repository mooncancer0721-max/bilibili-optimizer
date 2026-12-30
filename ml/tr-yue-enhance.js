/* B站优化助手 - 粤语（Cantonese / yue）翻译增强模块（语料校准版 v3.9.4）
 * 设计原则：
 * 1. 纯 JS UMD IIFE，兼容 Chrome MV3 Service Worker（importScripts）、Node require、vm 沙箱。
 * 2. 高精度区分「粤语口语」与「普通话/书面语粤语歌词」：绝不因单字（系/点/老/打等）误伤普通话。
 * 3. 修复 Google Translate 在 sl=yue&tl=zh-CN 下的三大实测缺陷：
 *    - 对简体粤语/书面语经典歌词误吐英文（如 "Drizzle with rheumatism..."）；
 *    - 对繁体/简体粤语原样回显不翻；
 *    - 粤语惯用语直译/漏翻（濕滯/大鑊/執笠/食死貓/放飛機/散水餅/蛇王/吹水/hea/世一/十卜/點夠洗等）。
 * 4. 提供动态粤语术语表与域适应 few-shot 提示，供 Index-Translate-9B 语境审校使用。
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.__bilioptYueTr = api;
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  // 强粤语单字（普通话日常句几乎不出现；不包含 系/点/老/打/走 等普通话常用字）
  var YUE_STRONG_CHAR_RE = /[嘅咗喺冇佢哋畀俾諗睇搵㗎啩嚟咁乜撚瞓嘥攰嬲啱嗱翳籴糴黐]/;

  // 强粤语多字口语搭配（简繁双覆盖）
  var YUE_COMPOUND_RE = /唔係|唔系|唔使|唔好|唔知|唔會|唔会|唔得|唔夠|唔够|唔該|唔该|點解|点解|點算|点算|點夠洗|点够洗|邊度|边度|幾多|几多|幾好|几好|呢度|嗰度|呢間|呢间|呢個|呢个|呢件|呢班|呢啲|咁樣|咁样|搞掂|痴線|痴线|黐線|黐线|屈機|屈机|黑人憎|求其|得閒|得闲|唔緊要|唔紧要|食嘢|搞錯|搞错|大鑊|大镬|執笠|执笠|執咗笠|执咗笠|傾偈|倾偈|打邊爐|打边炉|尋日|寻日|琴日|聽日|听日|依家|而家|老細|老细|返工|放工|落車|落车|着衫|行街|睇戲|睇戏|吹水|濕滯|湿滞|郁啲|惡睇|恶睇|波士|撲街|扑街|收皮|世一|十卜|巴打|絲打|丝打|好正|好犀利|真係|真系|梗係|梗系|其實係|其实系|直頭係|直头系|確係|确系|係咪|系咪|有冇|得唔得|知唔知|去邊|去边|做乜|做嘢|好掛住|好挂住|錫晒你|锡晒你|走佬|食死貓|食死猫|放飛機|放飞机|炒魷魚|炒鱿鱼|蛇王|拍拖|散水餅|散水饼|出糧|出粮|還卡數|还卡数|頂唔順|顶唔顺|冇眼睇|算罷啦|算罢啦|食咗飯|食咗饭|仲未|仲有|仲係|仲系|好耐|好鬼|勁好|劲好|勁抽|劲抽|喺度hea|度hea|亂嚟|乱嚟|翳親|翳亲|走籴|走糴|最弊|開胃|屋企|細佬|细佬|冇得頂|冇得顶|多謝晒|多谢晒|帶遮|带遮/;

  // 忽略不计入原文英文占比的常见中英混写词
  var ALLOWED_LATIN_RE = /\b(?:hea|ot|mv|mtv|up|tvb|flag|sc|bd|vip|app|ok|rap|dj|live|cover|ost|op|ed|kfc|bgm)\b/gi;

  // 高频粤语 -> 普通话术语表（按词长降序，用于 prompt 提示与文档化映射）
  var YUE_GLOSSARY = [
    ['唔係呀嘛', '不是吧'],
    ['唔好意思', '不好意思'],
    ['唔該借借', '麻烦借过一下'],
    ['唔知點解', '不知道为什么'],
    ['唔知点解', '不知道为什么'],
    ['多謝晒', '非常感谢'],
    ['多谢晒', '非常感谢'],
    ['執咗笠', '倒闭了/关门了'],
    ['执咗笠', '倒闭了/关门了'],
    ['打邊爐', '吃火锅'],
    ['打边炉', '吃火锅'],
    ['炒魷魚', '炒鱿鱼'],
    ['炒鱿鱼', '炒鱿鱼'],
    ['食死貓', '背黑锅'],
    ['食死猫', '背黑锅'],
    ['放飛機', '放鸽子'],
    ['放飞机', '放鸽子'],
    ['散水餅', '离职点心'],
    ['散水饼', '离职点心'],
    ['還卡數', '还信用卡账单'],
    ['还卡数', '还信用卡账单'],
    ['頂唔順', '受不了'],
    ['顶唔顺', '受不了'],
    ['冇眼睇', '没眼看'],
    ['冇得頂', '没得说/超棒'],
    ['冇得顶', '没得说/超棒'],
    ['算罷啦', '算了吧'],
    ['算罢啦', '算了吧'],
    ['點夠洗', '怎么够花'],
    ['点够洗', '怎么够花'],
    ['好掛住', '好想念'],
    ['好挂住', '好想念'],
    ['錫晒你', '最疼你'],
    ['锡晒你', '最疼你'],
    ['通街走籴', '满街奔波'],
    ['唔係掛', '不会吧'],
    ['唔系挂', '不会吧'],
    ['濕滯', '倒霉/难搞'],
    ['湿滞', '倒霉/难搞'],
    ['大鑊', '大事不妙/惨了'],
    ['大镬', '大事不妙/惨了'],
    ['執笠', '倒闭/关门'],
    ['执笠', '倒闭/关门'],
    ['尋日', '昨天'],
    ['寻日', '昨天'],
    ['琴日', '昨天'],
    ['聽日', '明天'],
    ['听日', '明天'],
    ['老細', '老板'],
    ['老细', '老板'],
    ['波士', '老板'],
    ['郁啲', '动不动'],
    ['惡睇', '脸色难看'],
    ['恶睇', '脸色难看'],
    ['傾偈', '聊天'],
    ['倾偈', '聊天'],
    ['吹水', '闲聊/瞎扯'],
    ['蛇王', '摸鱼偷懒'],
    ['走佬', '跑路'],
    ['出糧', '发工资'],
    ['出粮', '发工资'],
    ['人工', '工资'],
    ['世一', '世界第一'],
    ['十卜', '支持'],
    ['巴打', '老哥'],
    ['絲打', '姐妹'],
    ['丝打', '姐妹'],
    ['收皮', '闭嘴/完蛋'],
    ['嘥氣', '白费力气'],
    ['嘥气', '白费力气'],
    ['屋企', '家里'],
    ['帶遮', '带伞'],
    ['带遮', '带伞'],
    ['細佬', '弟弟'],
    ['细佬', '弟弟'],
    ['搞掂', '搞定'],
    ['痴線', '疯了/神经病'],
    ['痴线', '疯了/神经病'],
    ['拍拖', '谈恋爱'],
    ['好嬲', '好生气'],
    ['好攰', '好累'],
    ['好正', '超赞'],
    ['好犀利', '好厉害'],
    ['落車', '下车'],
    ['落车', '下车'],
    ['返工', '上班'],
    ['放工', '下班'],
    ['睇戲', '看电影'],
    ['睇戏', '看电影'],
    ['瞓覺', '睡觉'],
    ['瞓觉', '睡觉'],
    ['行街', '逛街'],
    ['最弊', '最糟糕'],
    ['hea', '偷懒消磨时间'],
    ['OT', '加班'],
    ['黐線', '疯了/神经病'],
    ['黐线', '疯了/神经病'],
    ['屈機', '开挂碾压'],
    ['屈机', '开挂碾压'],
    ['黑人憎', '招人烦/讨人厌'],
    ['唔緊要', '没关系/不要紧'],
    ['唔紧要', '没关系/不要紧'],
    ['求其', '随便/敷衍'],
    ['chok', '装酷摆造型'],
    ['得閒', '有空'],
    ['得闲', '有空'],
    ['食嘢', '吃东西'],
    ['搞錯', '搞错'],
    ['搞错', '搞错']
  ];
  YUE_GLOSSARY.sort(function (a, b) { return b[0].length - a[0].length; });

  // 高频港式繁体 -> 简体映射（用于 zh-CN 目标收尾与本地兜底）
  var TRAD_TO_SIMP = {
    '係': '系', '點': '点', '講': '讲', '問': '问', '題': '题', '錢': '钱',
    '飯': '饭', '飲': '饮', '車': '车', '戲': '戏', '覺': '觉', '買': '买',
    '還': '还', '數': '数', '開': '开', '關': '关', '門': '门', '間': '间',
    '個': '个', '這': '这', '裡': '里', '時': '时', '後': '后', '來': '来',
    '說': '说', '話': '话', '對': '对', '沒': '没', '無': '无', '會': '会',
    '該': '该', '謝': '谢', '經': '经', '樣': '样', '嗎': '吗', '實': '实',
    '氣': '气', '為': '为', '與': '与', '過': '过', '進': '进', '遠': '远',
    '離': '离', '風': '风', '濕': '湿', '滯': '滞', '鑊': '镬', '執': '执',
    '傾': '倾', '爐': '炉', '尋': '寻', '聽': '听', '細': '细', '線': '线',
    '勁': '劲', '頂': '顶', '順': '顺', '罷': '罢', '掛': '挂', '錫': '锡',
    '靚': '靓', '絲': '丝', '飛': '飞', '機': '机', '貓': '猫', '餅': '饼',
    '糧': '粮', '辭': '辞', '職': '职', '記': '记', '帶': '带', '萬': '万',
    '億': '亿', '廣': '广', '東': '东', '粵': '粤', '語': '语', '樂': '乐',
    '愛': '爱', '親': '亲', '頭': '头', '發': '发', '亂': '乱', '惡': '恶',
    '鬱': '郁', '確': '确', '認': '认', '夠': '够', '邊': '边', '幾': '几',
    '誰': '谁', '雙': '双', '擁': '拥', '難': '难', '誇': '夸', '張': '张',
    '錯': '错', '條': '条', '舊': '旧', '鋪': '铺', '總': '总', '請': '请',
    '讓': '让', '給': '给', '從': '从', '現': '现', '報': '报', '強': '强',
    '終': '终', '須': '须', '闋': '阕', '驚': '惊', '歡': '欢', '傷': '伤',
    '闆': '板', '魷': '鱿', '魚': '鱼', '見': '见', '貨': '货', '嚇': '吓',
    '們': '们', '餐': '餐', '廳': '厅', '瞓': '睡', '咁': '这么', '佢': '他',
    '哋': '们', '嘅': '的', '喺': '在', '冇': '没有', '咗': '了', '啲': '些',
    '唔': '不', '乜': '什', '嘢': '东西', '搵': '找', '睇': '看', '諗': '想',
    '嚟': '来', '㗎': '呀', '啩': '吧', '攰': '累', '嬲': '生气', '啱': '对'
  };

  // 本地高准确粤语 -> 普通话兜底替换表（按长度优先，仅在 Google 吐英文或原样回显时接管）
  var LOCAL_PHRASE_RULES = [
    ['唔係呀嘛', '不是吧'],
    ['唔系呀嘛', '不是吧'],
    ['唔係掛', '不会吧'],
    ['唔系挂', '不会吧'],
    ['唔好意思呀', '不好意思呀'],
    ['唔好意思', '不好意思'],
    ['唔該借借', '麻烦借过一下'],
    ['唔该借借', '麻烦借过一下'],
    ['通街走籴', '满街奔波'],
    ['通街走糴', '满街奔波'],
    ['直頭係', '简直是'],
    ['直头系', '简直是'],
    ['確係認真濕滯', '确实真是倒霉难搞'],
    ['确系认真湿滞', '确实真是倒霉难搞'],
    ['認真濕滯', '真是倒霉难搞'],
    ['认真湿滞', '真是倒霉难搞'],
    ['認真開胃', '倒是挺开心'],
    ['认真开胃', '倒是挺开心'],
    ['最弊波士郁啲發威', '最糟糕老板动不动发威'],
    ['最弊波士郁啲发威', '最糟糕老板动不动发威'],
    ['一味喺處系唔系亂嚟吠', '一味在那里不分青红皂白乱吠'],
    ['一味喺处系唔系乱嚟吠', '一味在那里不分青红皂白乱吠'],
    ['翳親加薪塊面嗱起惡睇', '提到加薪就拉长脸很难看'],
    ['翳亲加薪块面嗱起恶睇', '提到加薪就拉长脸很难看'],
    ['點夠洗呀', '怎么够花呀'],
    ['点够洗呀', '怎么够花呀'],
    ['點夠洗', '怎么够花'],
    ['点够洗', '怎么够花'],
    ['搵嗰些少', '挣那点钱'],
    ['搵嗰些少', '挣那点钱'],
    ['執咗笠', '倒闭了'],
    ['执咗笠', '倒闭了'],
    ['執笠', '倒闭'],
    ['执笠', '倒闭'],
    ['炒咗魷魚', '炒鱿鱼了'],
    ['炒咗鱿鱼', '炒鱿鱼了'],
    ['打邊爐', '吃火锅'],
    ['打边炉', '吃火锅'],
    ['食死貓', '背黑锅'],
    ['食死猫', '背黑锅'],
    ['放我飛機', '放我鸽子'],
    ['放我飞机', '放我鸽子'],
    ['放飛機', '放鸽子'],
    ['放飞机', '放鸽子'],
    ['散水餅', '离职点心'],
    ['散水饼', '离职点心'],
    ['還卡數', '还信用卡账单'],
    ['还卡数', '还信用卡账单'],
    ['出糧之後', '发工资之后'],
    ['出粮之后', '发工资之后'],
    ['出糧', '发工资'],
    ['出粮', '发工资'],
    ['頂唔順', '受不了'],
    ['顶唔顺', '受不了'],
    ['冇眼睇', '没眼看'],
    ['冇得頂', '没得说'],
    ['冇得顶', '没得说'],
    ['冇問題', '没问题'],
    ['冇问题', '没问题'],
    ['唔知點解', '不知道为什么'],
    ['唔知点解', '不知道为什么'],
    ['唔使客氣', '不用客气'],
    ['唔使客气', '不用客气'],
    ['多謝晒', '非常感谢'],
    ['多谢晒', '非常感谢'],
    ['好掛住', '好想念'],
    ['好挂住', '好想念'],
    ['錫晒你', '最疼你'],
    ['锡晒你', '最疼你'],
    ['食咗飯未', '吃过饭了吗'],
    ['食咗饭未', '吃过饭了吗'],
    ['睇吓有冇', '看一下有没有'],
    ['睇戏', '看电影'],
    ['睇戲', '看电影'],
    ['行完街', '逛完街'],
    ['行街', '逛街'],
    ['去飲茶傾偈', '去喝茶聊天'],
    ['去饮茶倾偈', '去喝茶聊天'],
    ['傾偈', '聊天'],
    ['倾偈', '聊天'],
    ['吹水', '瞎扯'],
    ['蛇王', '摸鱼偷懒'],
    ['走佬', '跑路'],
    ['搞掂晒', '全搞定了'],
    ['搞掂', '搞定'],
    ['痴線㗎', '疯了吗'],
    ['痴线㗎', '疯了吗'],
    ['痴線', '疯了'],
    ['痴线', '疯了'],
    ['黐線', '疯了'],
    ['黐线', '疯了'],
    ['屈機', '开挂碾压'],
    ['屈机', '开挂碾压'],
    ['黑人憎', '招人烦'],
    ['唔緊要', '没关系'],
    ['唔紧要', '没关系'],
    ['求其', '随便敷衍'],
    ['得閒', '有空'],
    ['得闲', '有空'],
    ['食嘢', '吃东西'],
    ['搞錯', '搞错'],
    ['搞错', '搞错'],
    ['大鑊', '大事不妙'],
    ['大镬', '大事不妙'],
    ['濕滯', '倒霉难搞'],
    ['湿滞', '倒霉难搞'],
    ['波士', '老板'],
    ['老細', '老板'],
    ['老细', '老板'],
    ['郁啲', '动不动'],
    ['惡睇', '脸色难看'],
    ['恶睇', '脸色难看'],
    ['帶遮着多件衫', '带伞多穿件衣服'],
    ['带遮着多件衫', '带伞多穿件衣服'],
    ['帶遮', '带伞'],
    ['带遮', '带伞'],
    ['落好大雨', '下好大雨'],
    ['落車', '下车'],
    ['落车', '下车'],
    ['返工', '上班'],
    ['放工', '下班'],
    ['返屋企', '回家'],
    ['屋企', '家里'],
    ['細佬', '弟弟'],
    ['细佬', '弟弟'],
    ['靚仔', '帅哥'],
    ['靓仔', '帅哥'],
    ['幾多錢', '多少钱'],
    ['几多钱', '多少钱'],
    ['幾好笑', '挺好笑'],
    ['几好笑', '挺好笑'],
    ['勁好飲', '特别好喝'],
    ['劲好饮', '特别好喝'],
    ['好犀利', '好厉害'],
    ['好嬲', '好生气'],
    ['好攰', '好累'],
    ['好正', '很赞'],
    ['瞓覺', '睡觉'],
    ['瞓觉', '睡觉'],
    ['拍拖', '谈恋爱'],
    ['世一', '世界第一'],
    ['十卜', '支持'],
    ['巴打', '老哥'],
    ['絲打', '姐妹'],
    ['丝打', '姐妹'],
    ['收皮', '完蛋'],
    ['嘥氣', '白费力气'],
    ['嘥气', '白费力气'],
    ['算罷啦', '算了吧'],
    ['算罢啦', '算了吧'],
    ['尋日', '昨天'],
    ['寻日', '昨天'],
    ['琴日', '昨天'],
    ['聽日', '明天'],
    ['听日', '明天'],
    ['依家', '现在'],
    ['而家', '现在'],
    ['人工', '工资'],
    ['份', '这份'],
    ['唔係話', '不是说'],
    ['唔系话', '不是说'],
    ['唔係', '不是'],
    ['唔系', '不是'],
    ['都系', '都是'],
    ['都係', '都是'],
    ['只係', '只是'],
    ['只系', '只是'],
    ['真係', '真是'],
    ['真系', '真是'],
    ['確係', '确实'],
    ['确系', '确实'],
    ['係咪', '是不是'],
    ['系咪', '是不是'],
    ['唔使', '不用'],
    ['唔好', '不要'],
    ['唔知', '不知道'],
    ['唔會', '不会'],
    ['唔会', '不会'],
    ['唔得', '不行'],
    ['唔夠', '不够'],
    ['唔够', '不够'],
    ['唔該', '麻烦'],
    ['唔该', '麻烦'],
    ['唔做嘢', '不干活'],
    ['做嘢', '干活'],
    ['點解', '为什么'],
    ['点解', '为什么'],
    ['點算', '怎么办'],
    ['点算', '怎么办'],
    ['乜嘢', '什么'],
    ['邊度', '哪里'],
    ['边度', '哪里'],
    ['呢度hea', '这里偷懒消磨时间'],
    ['喺度hea', '在这里偷懒消磨时间'],
    ['喺度', '在这里'],
    ['喺處', '在那里'],
    ['喺处', '在那里'],
    ['呢間', '这家'],
    ['呢间', '这家'],
    ['呢個', '这个'],
    ['呢个', '这个'],
    ['呢件', '这件'],
    ['呢招', '这招'],
    ['到咁', '到这种地步'],
    ['呢班', '这群'],
    ['呢啲', '这些'],
    ['呢度', '这里'],
    ['嗰度', '那里'],
    ['嗰啲', '那些'],
    ['我哋', '我们'],
    ['你哋', '你们'],
    ['佢哋', '他们'],
    ['仲未', '还没'],
    ['仲有', '还有'],
    ['仲係', '还是'],
    ['仲系', '还是'],
    ['搵唔到', '找不到'],
    ['搵到', '找到'],
    ['諗好', '想好'],
    ['咁樣', '这样'],
    ['咁样', '这样'],
    ['咁多', '这么多'],
    ['咁少', '这么少'],
    ['咁担心', '这么担心'],
    ['咁都得', '这样都行'],
    ['一齊', '一起'],
    ['一齐', '一起'],
    ['次次', '每次'],
    ['成日', '整天'],
    ['OT', '加班']
  ];

  function toSimplifiedCantoneseChars(s) {
    var str = String(s == null ? '' : s);
    var out = '';
    for (var i = 0; i < str.length; i++) {
      var ch = str[i];
      out += TRAD_TO_SIMP[ch] || ch;
    }
    return out;
  }

  function isCantoneseText(text) {
    var s = String(text == null ? '' : text).trim();
    if (!s) return false;
    return YUE_STRONG_CHAR_RE.test(s) || YUE_COMPOUND_RE.test(s);
  }

  function hasCantoneseCues(texts, langHint) {
    var list = Array.isArray(texts) ? texts : (texts ? [texts] : []);
    var hint = String(langHint || '').trim().toLowerCase().replace(/^ai-/, '');
    var nonEmpty = 0;
    var yueCount = 0;
    for (var i = 0; i < Math.min(list.length, 40); i++) {
      var s = String(list[i] == null ? '' : list[i]).trim();
      if (!s) continue;
      nonEmpty++;
      if (isCantoneseText(s)) yueCount++;
    }
    if (!nonEmpty || !yueCount) return false;
    if (hint === 'yue' || hint === 'cantonese') return true;
    var need = nonEmpty <= 2 ? 1 : Math.max(2, Math.ceil(nonEmpty * 0.15));
    return yueCount >= need;
  }

  function isBrokenEnglishSpitout(original, translated) {
    var orig = String(original == null ? '' : original).trim();
    var tr = String(translated == null ? '' : translated).trim();
    if (!orig || !tr) return false;

    var origCleaned = orig.replace(ALLOWED_LATIN_RE, '').replace(/\s+/g, '');
    var origLatin = (origCleaned.match(/[A-Za-z]/g) || []).length;
    var origRatio = origLatin / Math.max(1, origCleaned.length);
    if (origRatio >= 0.2) return false;

    var trCompact = tr.replace(/\s+/g, '');
    var trLatin = (trCompact.match(/[A-Za-z]/g) || []).length;
    var trRatio = trLatin / Math.max(1, trCompact.length);
    if (trRatio >= 0.35) return true;

    var origWords = Object.create(null);
    var ow = orig.match(/[A-Za-z]{2,}/g) || [];
    for (var i = 0; i < ow.length; i++) origWords[ow[i].toLowerCase()] = true;

    var tw = tr.match(/[A-Za-z]{2,}/g) || [];
    var newWords = 0;
    for (var j = 0; j < tw.length; j++) {
      if (!origWords[tw[j].toLowerCase()]) newWords++;
    }
    return newWords >= 4;
  }

  function translateCantoneseLocal(original) {
    var orig = String(original == null ? '' : original).trim();
    if (!orig) return orig;
    if (!isCantoneseText(orig)) return toSimplifiedCantoneseChars(orig);

    var out = orig;
    // 被动 畀/俾 优先判断（例如 俾老細炒 -> 被老板炒）
    out = out.replace(/[畀俾](?=老細|老细|人|佢|波士|老板|老闆|同事)/g, '被');
    for (var i = 0; i < LOCAL_PHRASE_RULES.length; i++) {
      var rule = LOCAL_PHRASE_RULES[i];
      if (out.indexOf(rule[0]) >= 0) {
        out = out.split(rule[0]).join(rule[1]);
      }
    }
    // 句中剩余安全单字归一
    out = out.replace(/[畀俾]/g, '给');
    out = toSimplifiedCantoneseChars(out);
    out = out.replace(/这份份/g, '这份').replace(/没没有/g, '没有').replace(/这么这么/g, '这么')
      .replace(/乱来吠/g, '乱吠').replace(/系不系/g, '是不是').replace(/,,+/g, '，')
      .replace(/。。+/g, '。').replace(/\s{2,}/g, ' ').trim();
    return out;
  }

  function postProcessCantoneseTranslation(original, translated, ctx) {
    var orig = String(original == null ? '' : original);
    var tr = String(translated == null ? '' : translated);
    if (!orig.trim()) return tr;

    var c = ctx || {};
    var target = String(c.target || 'zh-CN');
    if (!/^zh/i.test(target)) return tr;

    var sl = String(c.sourceLang || '').toLowerCase();
    var hasYue = isCantoneseText(orig);
    if (!hasYue && sl !== 'yue' && sl !== 'cantonese') return tr;

    // 书面语粤语歌词（无口语字）：若 Google 吐英文或改坏，直接保留简体原文
    if (!hasYue) {
      if (!tr.trim() || isBrokenEnglishSpitout(orig, tr)) {
        return toSimplifiedCantoneseChars(orig);
      }
      return tr;
    }

    // A) Google 空返回、狂吐英文、或原样回显未翻的粤语口语：启用本地粤语->普通话兜底
    if (!tr.trim() || isBrokenEnglishSpitout(orig, tr) || tr.trim() === orig.trim()) {
      return translateCantoneseLocal(orig);
    }

    // B) 若 Google 返回了中文，检查是否仍有大段未翻译粤语繁体或惯用语直译/漏译
    var out = tr.trim();
    if (/執咗笠|执咗笠/.test(orig) && !/倒闭|关门|停业|执笠|執笠/.test(out)) {
      return translateCantoneseLocal(orig);
    }
    if (/尋日|寻日|琴日/.test(orig)) out = out.replace(/前天/g, '昨天');
    if (/濕滯|湿滞/.test(orig)) out = out.replace(/又湿又黏|湿滞|濕滯|确是认真湿滞/g, '倒霉难搞');
    if (/大鑊|大镬/.test(orig)) out = out.replace(/大鑊|大镬/g, '大事不妙');
    if (/執咗笠|执咗笠/.test(orig)) out = out.replace(/執咗笠|执咗笠|執笠|执笠/g, '倒闭了');
    else if (/執笠|执笠/.test(orig)) out = out.replace(/執笠|执笠/g, '倒闭');
    if (/打邊爐|打边炉/.test(orig)) out = out.replace(/打边炉|打邊爐/g, '吃火锅');
    if (/吹水/.test(orig)) out = out.replace(/吹着水|吹开水|吹水/g, '瞎扯');
    if (/黐[線线]/.test(orig)) out = out.replace(/粘线|黏线/g, '疯了');
    if (/屈[機机]/.test(orig)) out = out.replace(/屈服|弯机/g, '开挂碾压');
    if (/黑人憎/.test(orig)) out = out.replace(/真的很黑/g, '真招人烦').replace(/黑人讨厌|好黑/g, '招人烦');
    if (/呢招/.test(orig)) out = out.replace(/呢招/g, '这招');
    if (/到咁/.test(orig)) out = out.replace(/到这么|到咁/g, '到这种地步');
    if (/收皮/.test(orig)) out = out.replace(/收起皮肤|收集皮肤|收皮/g, '完蛋');
    if (/唔緊要|唔紧要/.test(orig)) out = out.replace(/唔緊要|唔紧要/g, '没关系');
    if (/得閒|得闲/.test(orig)) out = out.replace(/得閒|得闲/g, '有空');
    if (/求其/.test(orig)) out = out.replace(/求其/g, '随便敷衍');
    if (/喺度hea|度hea|\bhea\b/i.test(orig)) out = out.replace(/\bhea\b/gi, '偷懒消磨时间');
    if (/唔該借借|唔该借借/.test(orig)) out = out.replace(/请借借/g, '麻烦借过一下');
    if (/最弊/.test(orig)) out = out.replace(/最弊/g, '最糟糕');
    if (/翳亲加薪块面嗱起|翳親加薪塊面嗱起/.test(orig)) out = out.replace(/翳[亲親]加薪[块塊]面嗱起/g, '提到加薪就拉长脸');
    if (/都系|都係/.test(orig)) out = out.replace(/都系|都係/g, '都是');
    if (/波士/.test(orig)) out = out.replace(/波士/g, '老板');
    if (/郁啲/.test(orig)) out = out.replace(/郁些|郁啲/g, '动不动');
    if (/惡睇|恶睇/.test(orig)) out = out.replace(/恶看|惡睇|恶睇/g, '脸色难看');
    if (/點夠洗|点够洗/.test(orig)) out = out.replace(/点够洗|點夠洗|怎么够洗/g, '怎么够花');
    if (/搵嗰些少/.test(orig)) out = out.replace(/找那些少/g, '挣那点钱');
    if (/蛇王/.test(orig)) out = out.replace(/蛇王/g, '摸鱼偷懒');
    if (/食死貓|食死猫/.test(orig)) out = out.replace(/食死貓|食死猫|吃死猫/g, '背黑锅');
    if (/放我飛機|放我飞机/.test(orig)) out = out.replace(/放我飛機|放我飞机/g, '放我鸽子');
    else if (/放飛機|放飞机/.test(orig)) out = out.replace(/放飛機|放飞机/g, '放鸽子');
    if (/散水餅|散水饼/.test(orig)) out = out.replace(/散水餅|散水饼/g, '离职点心');
    if (/走佬/.test(orig)) out = out.replace(/走佬/g, '跑路');
    if (/出糧|出粮/.test(orig)) out = out.replace(/出糧|出粮/g, '发工资');
    if (/還卡數|还卡数/.test(orig)) out = out.replace(/還卡數|还卡数|还卡数/g, '还信用卡账单');
    if (/世一/.test(orig)) out = out.replace(/世一/g, '世界第一');
    if (/十卜/.test(orig)) out = out.replace(/十卜/g, '支持');
    if (/巴打/.test(orig)) out = out.replace(/巴打/g, '老哥');
    if (/絲打|丝打/.test(orig)) out = out.replace(/絲打|丝打/g, '姐妹');
    if (/收皮/.test(orig)) out = out.replace(/收皮/g, '完蛋');
    if (/嘥氣|嘥气/.test(orig)) out = out.replace(/浪费气|嘥氣|嘥气/g, '白费力气');
    if (/頂唔順|顶唔顺/.test(orig)) out = out.replace(/頂唔順|顶唔顺|顶不顺/g, '受不了');
    if (/冇眼睇/.test(orig)) out = out.replace(/冇眼睇/g, '没眼看');
    if (/冇得頂|冇得顶/.test(orig)) out = out.replace(/冇得頂|冇得顶|无得顶/g, '没得说');
    if (/好掛住|好挂住/.test(orig)) out = out.replace(/好挂着|好掛住|好挂住/g, '好想念');
    if (/錫晒你|锡晒你/.test(orig)) out = out.replace(/亲晒你|錫晒你|锡晒你/g, '最疼你');
    if (/細佬|细佬/.test(orig)) out = out.replace(/細佬|细佬/g, '弟弟');
    if (/搞掂晒/.test(orig)) out = out.replace(/搞掂晒/g, '全搞定了');
    else if (/搞掂/.test(orig)) out = out.replace(/搞掂/g, '搞定');
    if (/唔係掛|唔系挂/.test(orig)) out = out.replace(/不是挂/g, '不会吧');
    if (/好嬲/.test(orig)) out = out.replace(/好嬲/g, '好生气');
    if (/好犀利/.test(orig)) out = out.replace(/好犀利/g, '好厉害');
    if (/拍拖/.test(orig)) out = out.replace(/拍拖拍了/g, '谈恋爱谈了').replace(/拍拖/g, '谈恋爱').replace(/谈恋爱拍了/g, '谈恋爱谈了');
    if (/多謝晒|多谢晒/.test(orig)) out = out.replace(/谢谢晒|多謝晒|多谢晒/g, '非常感谢');
    if (/帶遮/.test(orig) && /着/.test(orig)) out = out.replace(/带遮住多件衣服/g, '带伞多穿件衣服');
    else if (/帶遮|带遮/.test(orig)) out = out.replace(/帶遮|带遮/g, '带伞');
    if (/屋企/.test(orig)) out = out.replace(/屋企/g, '家里');
    if (/喺處|喺处/.test(orig)) out = out.replace(/喺處|喺处|在处/g, '在那里');
    if (/系唔系/.test(orig)) out = out.replace(/系不系|系唔系/g, '是不是');
    if (/亂嚟|乱嚟/.test(orig)) out = out.replace(/乱来吠/g, '乱吠').replace(/亂嚟|乱嚟/g, '胡来');

    // 简体目标下清理残留繁体与粤语字
    if (/^zh-?cn$|^zh-?hans$|^zh$/i.test(target)) {
      out = toSimplifiedCantoneseChars(out);
    }
    // 清理残余的“很大大雨”/逗号空格
    out = out.replace(/很大大雨/g, '很大的雨').replace(/,/g, '，').replace(/!/g, '！')
      .replace(/，+/g, '，').replace(/。。+/g, '。').replace(/\s{2,}/g, ' ').trim();
    // 如果仍残留 3 个以上明显粤语特征字（例如“出粮之后...还卡数”），再过一遍本地兜底
    if (isCantoneseText(out)) {
      out = translateCantoneseLocal(out);
    }
    return out;
  }

  function extractGlossaryHints(texts, ctx) {
    var list = Array.isArray(texts) ? texts : [texts];
    var joined = list.map(function (s) { return String(s == null ? '' : s); }).join('\n');
    if (!joined.trim()) return [];
    var hints = [];
    var seen = Object.create(null);
    for (var i = 0; i < YUE_GLOSSARY.length; i++) {
      var yue = YUE_GLOSSARY[i][0];
      var zh = YUE_GLOSSARY[i][1];
      if (yue.length <= 1) continue;
      if (joined.indexOf(yue) >= 0 && !seen[yue]) {
        var covered = false;
        for (var k = 0; k < hints.length; k++) {
          if (hints[k].indexOf(yue) >= 0) { covered = true; break; }
        }
        if (covered) continue;
        seen[yue] = true;
        hints.push(yue + '=' + zh);
        if (hints.length >= 14) break;
      }
    }
    return hints;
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

  function buildPromptEnhancement(texts, meta, mode) {
    var m = meta || {};
    var list = Array.isArray(texts) ? texts : [texts];
    var customHints = m.customGlossary ? parseCustomGlossary(m.customGlossary).slice(0, 12) : [];
    var hints = extractGlossaryHints(list, m);
    var parts = [];
    if (customHints.length) {
      parts.push('用户自定义术语（最高优先级）：' + customHints.join('；') + '。');
    }
    if (hints.length) {
      parts.push('粤语术语参考（若命中请优先采用）：' + hints.join('；') + '。');
    }
    if (mode === 'refine' || mode === 'direct') {
      parts.push(
        '粤语转简体普通话规则：'
        + '1) 若某行本身已是通顺书面语中文歌词（如「细雨带风湿透黄昏的街道」），保留其优雅原意，严禁翻译成英文；'
        + '2) 口语粤语惯用语须译为自然普通话（注意 尋日=昨天，濕滯=倒霉难搞，大鑊=大事不妙，執笠=倒闭，食死貓=背黑锅，放飛機=放鸽子）；'
        + '3) 示例：「佢尋日俾老細炒咗魷魚，依家大鑊啦。」→「他昨天被老板炒鱿鱼了，现在大事不妙了。」；'
        + '「點解你成日喺度hea，唔返工㗎？」→「为什么你整天在这里偷懒消磨时间，不上班呀？」；'
        + '「呢個UP主世一，一定要十卜！」→「这个UP主世界第一，一定要支持！」。'
      );
    }
    return parts.join('\n');
  }

  return {
    YUE_GLOSSARY: YUE_GLOSSARY,
    isCantoneseText: isCantoneseText,
    hasCantoneseCues: hasCantoneseCues,
    isBrokenEnglishSpitout: isBrokenEnglishSpitout,
    toSimplifiedCantoneseChars: toSimplifiedCantoneseChars,
    translateCantoneseLocal: translateCantoneseLocal,
    postProcessCantoneseTranslation: postProcessCantoneseTranslation,
    extractGlossaryHints: extractGlossaryHints,
    buildPromptEnhancement: buildPromptEnhancement
  };
});
