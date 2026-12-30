// 运行：node ml/tr-yue-enhance-test.js
'use strict';

const assert = require('assert');
const yue = require('./tr-yue-enhance.js');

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

console.log('tr-yue-enhance.js 单元测试');

test('isCantoneseText 高精度识别简繁粤语口语，不误伤普通话和书面语歌词', () => {
  for (const s of [
    '我哋呢班打工仔',
    '搵嗰些少到月底点够洗',
    '确系认真湿滞',
    '佢尋日俾老細炒咗魷魚，依家大鑊啦。',
    '點解你成日喺度hea，唔返工㗎？',
    '呢間茶餐廳嘅奶茶真係好正，勁好飲！',
    '你唔好再喺度吹水啦，痴線㗎！',
    '呢個UP主世一，一定要十卜！',
    '好挂住以前一齐行街嘅日子',
    '点解每次都系我食死猫'
  ]) {
    assert.strictEqual(yue.isCantoneseText(s), true, '应识别为粤语: ' + s);
  }
  for (const m of [
    '今天天气真好，我们去吃火锅吧。',
    '请问这个插件怎么重新加载？',
    '老板说今天不用加班，早点下班。',
    '原谅我这一生不羁放纵爱自由',
    '细雨带风湿透黄昏的街道',
    '那双眼动人 笑声更迷人',
    '这个系统有点问题'
  ]) {
    assert.strictEqual(yue.isCantoneseText(m), false, '不应误判为粤语: ' + m);
  }
});

test('isBrokenEnglishSpitout 准确拦截 Google 吐英文，不误伤含 MV/UP/Flag/SC 的中文', () => {
  assert.strictEqual(
    yue.isBrokenEnglishSpitout('细雨带风湿透黄昏的街道', 'Drizzle with rheumatism drenches streets at dusk'),
    true
  );
  assert.strictEqual(
    yue.isBrokenEnglishSpitout('确系认真湿滞', 'indeed seriously damp stagnation'),
    true
  );
  assert.strictEqual(
    yue.isBrokenEnglishSpitout('呢個UP主世一，一定要十卜！', '这个UP主世界第一，一定要支持！'),
    false
  );
  assert.strictEqual(
    yue.isBrokenEnglishSpitout('老細叫我OT', '老板叫我加班'),
    false
  );
});

test('postProcessCantoneseTranslation 修复吐英文、原样回显与粤语惯用语', () => {
  const cases = [
    // 书面语粤语歌词误吐英文 -> 恢复简体原句
    ['细雨带风湿透黄昏的街道', 'Drizzle with rheumatism drenches streets at dusk', '细雨带风湿透黄昏的街道'],
    ['原谅我这一生不羁放纵爱自由', 'Forgive me for uninhibited indulgence in this life Love freedom', '原谅我这一生不羁放纵爱自由'],
    // 口语粤语吐英文 -> 本地粤语转普通话
    ['确系认真湿滞', 'indeed seriously damp stagnation', '确实真是倒霉难搞'],
    ['点解每次都系我食死猫', 'I eat the dead cat every time', '为什么每次都是我背黑锅'],
    // Google 漏翻执咗笠
    ['行过条街见到好多旧铺头执咗笠', '行过街，見到好多老店。', '行过条街见到好多旧铺头倒闭了'],
    // Google 返回中文但留有繁体/惯用语
    ['佢尋日俾老細炒咗魷魚，依家大鑊啦。', '他昨天被老闆炒了魷魚,現在大鑊了。', '他昨天被老板炒了鱿鱼，现在大事不妙了。'],
    ['今日放工去邊度打邊爐？我請客，搞掂！', '今天下班去哪里打边炉？我请客，搞定！', '今天下班去哪里吃火锅？我请客，搞定！'],
    ['佢成日蛇王唔做嘢，真係冇眼睇。', '他整天蛇王不做事，真是没眼看。', '他整天摸鱼偷懒不做事，真是没眼看。'],
    ['唔好意思呀，唔該借借，我要落車。', '不好意思呀，请借借，我要下车。', '不好意思呀，麻烦借过一下，我要下车。'],
    ['你唔好再喺度吹水啦，痴線㗎！', '你不要再在这里吹水了，疯了！', '你不要再在这里瞎扯了，疯了！'],
    ['呢個UP主世一，一定要十卜！', '这个UP主世一，必须十卜！', '这个UP主世界第一，必须支持！'],
    ['聽日辭職記得買散水餅請同事食。', '明天辞职记得买散水饼请同事吃。', '明天辞职记得买离职点心请同事吃。'],
    ['搵嗰些少到月底点够洗', '找那些少到月底点够洗', '挣那点钱到月底怎么够花'],
    ['最弊波士郁啲发威', '最弊波士郁些发威', '最糟糕老板动不动发威'],
    ['唔好再放我飞机啦', '不要再放我飞机了', '不要再放我鸽子了'],
    ['份人工咁少，點夠洗呀？', '份人工这么少，怎么够洗呢？', '份人工这么少，怎么够花呢？'],
    ['唔使客氣，多謝晒！', '不用客气，谢谢晒！', '不用客气，非常感谢！'],
    ['今日落好大雨，記得帶遮着多件衫。', '今天下很大大雨，记得带遮住多件衣服。', '今天下很大的雨，记得带伞多穿件衣服。'],
  ];
  for (const [orig, raw, expected] of cases) {
    const got = yue.postProcessCantoneseTranslation(orig, raw, { target: 'zh-CN', sourceLang: 'yue' });
    assert.strictEqual(got, expected, `\n  orig: ${orig}\n  raw : ${raw}\n  got : ${got}\n  exp : ${expected}`);
  }
});

test('extractGlossaryHints 与 buildPromptEnhancement 按批次命中生成粤语提示', () => {
  const hints = yue.extractGlossaryHints(['佢尋日俾老細炒咗魷魚，依家大鑊啦。', '呢件事確係認真濕滯。']);
  assert.ok(hints.some(h => h.startsWith('尋日=')), '应命中 尋日');
  assert.ok(hints.some(h => h.startsWith('濕滯=')), '应命中 濕滯');
  assert.ok(hints.some(h => h.startsWith('大鑊=')), '应命中 大鑊');

  const p = yue.buildPromptEnhancement(['佢尋日俾老細炒咗魷魚，依家大鑊啦。'], { isMusic: false }, 'refine');
  assert.ok(p.includes('粤语术语参考'));
  assert.ok(p.includes('细雨带风湿透黄昏的街道'));
});

test('目标为繁体或非粤语普通话不被误改', () => {
  const m = yue.postProcessCantoneseTranslation(
    '今天天气真好，我们去吃火锅吧。',
    '今天天气真好，我们去吃火锅吧。',
    { target: 'zh-CN', sourceLang: 'auto' }
  );
  assert.strictEqual(m, '今天天气真好，我们去吃火锅吧。');
});

test('补充现代港式粤语词条与自定义术语注入（吸收自 YouTube v2.1.0）', () => {
  assert.strictEqual(yue.isCantoneseText('你哋有冇搞錯呀，黐線㗎，呢招屈機到咁！'), true);
  assert.strictEqual(
    yue.postProcessCantoneseTranslation(
      '你哋有冇搞錯呀，黐線㗎，呢招屈機到咁！',
      '你們有冇搞錯呀,黐線㗎,呢招屈機到咁!',
      { target: 'zh-CN', sourceLang: 'yue' }
    ),
    '你们有没有搞错呀，疯了呀，这招开挂碾压到这种地步！'
  );
  assert.strictEqual(
    yue.postProcessCantoneseTranslation(
      '唔該唔好再吹水啦，聽落真係好黑人憎。',
      '请不要再吹水了，听起来真的很黑。',
      { target: 'zh-CN', sourceLang: 'yue' }
    ),
    '请不要再瞎扯了，听起来真招人烦。'
  );
  const p = yue.buildPromptEnhancement(['唔緊要，得閒再一齊去食嘢！'], { customGlossary: '試當真=试当真（香港频道）' }, 'refine');
  assert.ok(p.includes('用户自定义术语（最高优先级）'));
  assert.ok(p.includes('試當真=试当真（香港频道）'));
  assert.ok(p.includes('唔緊要='));
});

console.log(`\n全部 ${passed} 项测试` + (process.exitCode ? '存在失败' : '通过'));
