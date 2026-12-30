// 运行：node ml/tr-acg-enhance-test.js
'use strict';

const assert = require('assert');
const acg = require('./tr-acg-enhance.js');

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('  ✓ ' + name);
  } catch (e) {
    console.error('  ✗ ' + name + '\n    ' + e.message);
    process.exitCode = 1;
  }
}

console.log('tr-acg-enhance.js 单元测试');

test('isMusicTitle 覆盖主流二次元 / 日语热歌 / 唱见标题', () => {
  for (const t of [
    'YOASOBI「アイドル」 Official Music Video',
    '優里 『ドライフラワー』THE FIRST TAKE',
    'ボカロ名曲 歌ってみた Cover',
    '【VTuber切り抜き】神回歌枠まとめ',
    'アニメ主題歌 PV',
    '青春コンプレックス Drums Coverドラム叩いてみた',
    '【ニコカラ】おしゃかしゃま',
    '【日本人唱见翻唱】死んだらどこへ行くのかな',
    'Ave Mujica - 天球(そら)のMúsica Official MV'
  ]) {
    assert.strictEqual(acg.isMusicTitle(t), true, '应识别为音乐: ' + t);
  }
  assert.strictEqual(acg.isMusicTitle('今天去秋叶原买手办的Vlog'), false);
});

test('detectDomain 正确区分 music / acg / general', () => {
  assert.strictEqual(acg.detectDomain(['無敵の笑顔で荒らすメディア'], { videoTitle: 'YOASOBI Official MV' }), 'music');
  assert.strictEqual(acg.detectDomain(['サビに入ったらペンライト振って'], { videoTitle: '现场记录' }), 'music');
  assert.strictEqual(acg.detectDomain(['今日の配信も最高だった！', '歌枠'], { videoTitle: '日常' }), 'acg');
  assert.strictEqual(acg.detectDomain(['推ししか勝たん！尊すぎて無理…'], { videoTitle: '切片' }), 'acg');
  assert.strictEqual(acg.detectDomain(['今日の天気は晴れです'], { videoTitle: '天气预报' }), 'general');
});

test('postProcessGoogleTranslation 修复热歌与二次元高频错译（源语言锚定）', () => {
  const cases = [
    // 歌词
    ['無敵の笑顔で荒らすメディア', '媒体巨魔带着无敌的微笑', { isMusic: true }, '以无敌的笑容席卷媒体'],
    ['抜けてるとこさえ彼女のエリア', '连缺失的部分都是她的领域', { isMusic: true }, '连迷糊的地方都是她的领域'],
    ['遊びに行くならどこに行くの？', '您想去哪里？', { isMusic: true }, '你想去哪里？'],
    ['何を聞かれてものらりくらり', '我不知道该问什么', { isMusic: true }, '无论被问什么都打太极敷衍'],
    ['この手に掴みたい あなたのその胸の中', '我想用双手抓住你的胸口', { isMusic: true }, '我想用双手抓住你的心底'],
    ['アイラブユー貶してくれ', '我爱你，请宠坏我', { isMusic: true }, '我爱你，请贬低我'],
    ['泥だらけの走馬灯に酔う', '醉在泥泞的灯笼里', { isMusic: true }, '醉在泥泞的走马灯里'],
    ['ありがとう 悲しみよ', '谢谢你，我很难过', { isMusic: true }, '谢谢你，悲伤啊'],
    ['ねえ どうしてこんなに苦しいんだろう', '哎呀，为什么这么痛？', { isMusic: true }, '呐，为什么这么痛？'],
    ['サビに入ったらペンライト振って', '当副歌响起时，挥舞你的笔电', { isMusic: true }, '当副歌响起时，挥舞你的荧光棒'],
    ['イントロから鳥肌が止まらない', '我无法停止从简介中起鸡皮疙瘩', { isMusic: true }, '我无法停止从前奏中起鸡皮疙瘩'],
    ['アウトロのハモリが綺麗すぎる', '片尾曲的和谐太美了', { isMusic: true }, '尾奏的和声太美了'],
    ['秒針を噛むほど焦燥する夜', '焦虑到咬二手手的夜晚', { isMusic: true }, '焦虑到咬秒针的夜晚'],
    // 二次元 / VTuber
    ['推ししか勝たん！尊すぎて無理…', '我只能赢！做起来太珍贵了...', { domain: 'acg' }, '我推天下第一！太戳人了受不了...'],
    ['てぇてぇ…これもう結婚しろよ', '嘿，我们结婚吧', { domain: 'acg' }, '贴贴（太甜了）…我们结婚吧'],
    ['マジかよ、フラグ回収早すぎだろ', '严重地？你收集旗帜的速度太快了。', { domain: 'acg' }, '不是吧，回收Flag的速度太快了。'],
    ['完全に死亡フラグ立ったな', '死亡旗帜彻底升起。', { domain: 'acg' }, '死亡Flag彻底升起。'],
    ['やばい、作画崩壊してるじゃん', '哦不，图画已经散架了。', { domain: 'acg' }, '哦不，作画崩坏了。'],
    ['草、ガチで沼ったわ', '草确实是沼泽地。', { domain: 'acg' }, '笑死，彻底入坑了。'],
    ['今日の配信も最高だった！', '今天的送货也很棒！', { domain: 'acg' }, '今天的直播也很棒！'],
    ['次の歌枠めっちゃ楽しみにしてる', '我真的很期待下一个歌曲插槽。', { domain: 'acg' }, '我真的很期待下一个歌回。'],
    ['この切り抜き職人仕事が早すぎる', '这台刀具工作速度太快了', { domain: 'acg' }, '这个切片佬工作速度太快了'],
    ['赤スパありがとう！', '谢谢红温泉！', { domain: 'acg' }, '谢谢红SC！'],
    ['またガチャで爆死して天井まで引いた', '我又用扭蛋死了，到达了天花板。', { domain: 'acg' }, '我又抽卡沉船，吃保底。'],
    ['円盤予約完了！', '光盘预约完成！', { domain: 'acg' }, '碟片(BD)预约完成！'],
    ['おつかれさまー！また次の配信でね！', '干得好！下期广播再见！', { domain: 'acg' }, '辛苦了！下期直播再见！'],
    ['うぽつ！待ってたよ！', '呜呜！我一直在等待！', { domain: 'acg' }, 'UP主辛苦了！我一直在等待！'],
    ['初見殺しのボスで草生える', '当我第一次看到老板杀了我时，我很生气。', { domain: 'acg' }, '这初见杀Boss，笑死。'],
    ['推しのエモい新曲で尊死した', '他带着他最喜欢的感人的新歌高贵地死去。', { domain: 'acg' }, '他带着他最喜欢的感人的新歌萌到升天（尊死）。'],
    ['お兄ちゃん、いい加減起きてよ！', '大哥，你醒醒吧！', { domain: 'acg' }, '哥哥，你醒醒吧！'],
    ['勘違いしないでよね！べ、別にあんたのために作ったんじゃないんだから！', '别误会我的意思！好吧，我不是专门为你做的！', { domain: 'acg' }, '别误会我的意思！才、才不是专门为你做的！'],
    ['ネタバレ注意！まだ見てない人はブラウザバックして', '剧透警告！如果您还没有看到，请返回您的浏览器', { domain: 'acg' }, '剧透警告！如果你还没有看到，请返回你的浏览器'],
  ];

  for (const [orig, raw, extra, expected] of cases) {
    const got = acg.postProcessGoogleTranslation(orig, raw, Object.assign({ target: 'zh-CN', sourceLang: 'ja' }, extra));
    assert.strictEqual(got, expected, `\n  orig: ${orig}\n  raw : ${raw}\n  got : ${got}\n  exp : ${expected}`);
  }
});

test('正式敬语与非日文/英文目标不被误伤', () => {
  const formal1 = acg.postProcessGoogleTranslation(
    'お客様、本日はご来店ありがとうございます。',
    '尊敬的顾客，感谢您今天光临我们。',
    { target: 'zh-CN', sourceLang: 'ja' }
  );
  assert.strictEqual(formal1, '尊敬的顾客，感谢您今天光临我们。');

  const formal2 = acg.postProcessGoogleTranslation(
    'ご不明な点がございましたら、お気軽にお問い合わせください。',
    '如果您有任何疑问，请随时与我们联系。',
    { target: 'zh-CN', sourceLang: 'ja' }
  );
  assert.strictEqual(formal2, '如果您有任何疑问，请随时与我们联系。');

  // 非日文英文源不触发规则
  const en = acg.postProcessGoogleTranslation(
    'Please deliver this package',
    '请把包裹送货给您',
    { target: 'zh-CN', sourceLang: 'en' }
  );
  assert.strictEqual(en, '请把包裹送货给您');

  // 目标非中文不触发规则
  const toEn = acg.postProcessGoogleTranslation(
    '推ししか勝たん',
    'Only my oshi wins',
    { target: 'en', sourceLang: 'ja' }
  );
  assert.strictEqual(toEn, 'Only my oshi wins');

  // 源文本无对应日文词时，不误改“灯笼”/“天花板”
  const lamp = acg.postProcessGoogleTranslation(
    '赤い提灯が綺麗だ',
    '红色的灯笼很漂亮',
    { target: 'zh-CN', sourceLang: 'ja', isMusic: true }
  );
  assert.strictEqual(lamp, '红色的灯笼很漂亮');
  const ceil = acg.postProcessGoogleTranslation(
    '部屋の天井が高い',
    '房间的天花板很高',
    { target: 'zh-CN', sourceLang: 'ja', domain: 'acg' }
  );
  assert.strictEqual(ceil, '房间的天花板很高');
});

test('extractGlossaryHints 与 buildPromptEnhancement 按批次命中动态生成', () => {
  const hints = acg.extractGlossaryHints(['この切り抜き職人仕事が早すぎる', '赤スパありがとう！'], { domain: 'acg' });
  assert.ok(hints.some(h => h.startsWith('切り抜き職人=')), '应命中长词 切り抜き職人');
  assert.ok(!hints.some(h => h.startsWith('切り抜き=')), '长词覆盖后不应重复短词');
  assert.ok(hints.some(h => h.startsWith('赤スパ=')), '应命中 赤スパ');

  const pMusic = acg.buildPromptEnhancement(['泥だらけの走馬灯に酔う'], { isMusic: true }, 'refine');
  assert.ok(pMusic.includes('术语参考'), '命中术语应注入术语参考');
  assert.ok(pMusic.includes('走馬灯=走马灯'));
  assert.ok(pMusic.includes('风格示例'));

  const pEmpty = acg.buildPromptEnhancement(['今天天气真好'], { videoTitle: '日常' }, 'refine');
  assert.strictEqual(pEmpty, '', 'general 且无命中时不应注入额外噪声');
});

test('英文网络俚语增强与农场 goat 防误伤（吸收自 YouTube v2.1.0）', () => {
  assert.strictEqual(
    acg.postProcessGoogleTranslation(
      'Bro, let him cook! No cap, that play was unhinged.',
      '兄弟，让他做饭吧！没有上限，那场比赛很疯狂。',
      { target: 'zh-CN', sourceLang: 'en' }
    ),
    '兄弟，让他发挥吧！说真的，那场比赛很疯狂。'
  );
  assert.strictEqual(
    acg.postProcessGoogleTranslation(
      "That's a skill issue, no cap, he is the GOAT.",
      '这是一个技能问题，没有上限，他是山羊。',
      { target: 'zh-CN', sourceLang: 'en' }
    ),
    '这是一个菜就多练，说真的，他是史上最佳。'
  );
  assert.strictEqual(
    acg.postProcessGoogleTranslation(
      "That's cap bro, you never beat the boss.",
      '这就是帽子，兄弟，你从来没有打败过老板。',
      { target: 'zh-CN', sourceLang: 'en' }
    ),
    '那是吹牛，兄弟，你从来没有打败过老板。'
  );
  assert.strictEqual(
    acg.postProcessGoogleTranslation(
      'I lowkey thought the movie was mid, not gonna lie.',
      '我低调地认为这部电影是中期的，不会撒谎。',
      { target: 'zh-CN', sourceLang: 'en' }
    ),
    '我其实有点觉得这部电影挺一般的，不会撒谎。'
  );
  assert.strictEqual(
    acg.postProcessGoogleTranslation(
      'We saw a cute goat on the farm drinking milk.',
      '我们在农场看到一只可爱的山羊在喝奶。',
      { target: 'zh-CN', sourceLang: 'en' }
    ),
    '我们在农场看到一只可爱的山羊在喝奶。',
    '农场语境 goat 不应被改成史上最佳'
  );
});

test('闽南语 / 台语增强、回显本地兜底与海鲜「虾米」防误伤', () => {
  assert.strictEqual(acg.isHokkienText('母湯按呢啦，我今仔日巴豆妖甲袂振袂動。'), true);
  assert.strictEqual(acg.isHokkienText('今天天气真好，我们去吃火锅吧。'), false);
  assert.strictEqual(
    acg.postProcessGoogleTranslation(
      '母湯按呢啦，我今仔日巴豆妖甲袂振袂動。',
      '母汤按呢啦，我今仔日巴豆妖甲袂振袂动。',
      { target: 'zh-CN', sourceLang: 'nan' }
    ),
    '千万别这样啦，我今天肚子饿得动弹不得。'
  );
  assert.strictEqual(
    acg.postProcessGoogleTranslation(
      '你咧供三小？聽你在豪洨呷洨啦！',
      '你咧供三小？听你在豪洨呷洨啦！',
      { target: 'zh-CN', sourceLang: 'auto' }
    ),
    '你在说什么鬼？听你在瞎扯吹牛胡说八道啦！'
  );
  assert.strictEqual(
    acg.postProcessGoogleTranslation(
      '妈妈今晚炒了一盘虾米白菜汤。',
      '妈妈今晚炒了一盘虾米白菜汤。',
      { target: 'zh-CN', sourceLang: 'auto' }
    ),
    '妈妈今晚炒了一盘虾米白菜汤。',
    '海鲜语境 虾米 不应被误改'
  );
  assert.strictEqual(acg.isMusicTitle('经典台语歌 浪子回头 MV'), true);
});

test('parseCustomGlossary 与扩展 ACG 词条注入', () => {
  const parsed = acg.parseCustomGlossary('# 注释\n\n推し = 主推\nまのさば：魔法少女的魔女审判\nポンコツ -> 废柴\n推し=重复忽略');
  assert.deepStrictEqual(parsed, ['推し=主推', 'まのさば=魔法少女的魔女审判', 'ポンコツ=废柴']);
  const prompt = acg.buildPromptEnhancement(['ポンコツだけど助かるわ'], { customGlossary: '推し=主推\nまのさば=魔法少女的魔女审判' }, 'refine');
  assert.ok(prompt.includes('用户自定义术语（最高优先级）'));
  assert.ok(prompt.includes('推し=主推'));
  assert.ok(prompt.includes('ポンコツ='));
  assert.ok(prompt.includes('助かる='));
});

console.log(`\n全部 ${passed} 项测试` + (process.exitCode ? '存在失败' : '通过'));
