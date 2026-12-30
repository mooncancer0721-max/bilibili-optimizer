/**
 * ml/insight.js 的单测（Node，零依赖）
 * 跑法：node ml/insight-test.js
 */
'use strict';
const assert = require('assert');
const path = require('path');
const INS = require(path.join(__dirname, 'insight.js'));

let passed = 0;
const fails = [];
function check(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { fails.push(name + ' → ' + e.message); console.log('  ✗ ' + name + ' → ' + e.message); }
}

console.log('\n[1] 垃圾评论 / 广告识别');
check('站外链接 + 引流话术会被折叠', () => {
  const r = INS.scoreComment('看我主页 vx:abc123 日赚300 加群领福利 https://x.cn/a');
  assert.ok(r.fold, '应折叠，实际 score=' + r.score);
  assert.ok(r.score >= 0.55);
  const ids = r.hits.map(h => h.rule);
  assert.ok(ids.includes('link') && ids.includes('contact') && ids.includes('promo'));
});
check('正常讨论不折叠', () => {
  const r = INS.scoreComment('这期讲得挺清楚的，请问那个显卡型号是 5060 吗？');
  assert.ok(!r.fold, '不该折叠，score=' + r.score);
});
check('纯表情/符号轰炸会被折叠', () => {
  const r = INS.scoreComment('😂😂😂😂😂😂😂😂');
  assert.ok(r.fold, 'score=' + r.score);
});
check('重复发布同一句会加重', () => {
  const once = INS.scoreComment('沙发');
  const twice = INS.scoreComment('沙发', { repeats: 4 });
  assert.ok(twice.score > once.score);
  assert.ok(twice.hits.some(h => h.rule === 'duplicate'));
});
check('阈值可调，且分数封顶 1', () => {
  const r = INS.scoreComment('加微信 看简介 日赚500 https://a.cn', { foldAt: 0.99 });
  assert.ok(r.score <= 1 && r.score > 0.5);
  assert.ok(!r.fold, '阈值 0.99 时不该折叠');
});
check('空文本不炸', () => {
  const r = INS.scoreComment('');
  assert.deepStrictEqual([r.score, r.fold], [0, false]);
});
check('申诉学习：反复出现的词会被记下', () => {
  const learned = INS.learnFromAppeals(['这游戏真好玩', '这游戏我玩过', '手机也行']);
  const words = learned.map(x => x.word);
  assert.ok(words.includes('游戏'), JSON.stringify(words));
});

console.log('\n[2] 视频速览（抽取式）');
check('多分P：给出分段数与分段名', () => {
  const r = INS.summarizeVideo({
    title: '某番剧 第3话', desc: '本集讲述主角的成长。后面还有别的内容。',
    parts: [{ title: 'P1 相遇' }, { title: 'P2 分别' }, { title: 'P3 重逢' }, { title: 'P4 尾声' }],
    comments: ['这一集太感人了', '分镜很棒', '这一集确实好'], tags: ['番剧', '治愈']
  });
  assert.ok(r.bullets[0].startsWith('分 4 段'), r.bullets[0]);
  assert.ok(r.sources.parts === 4);
});
check('简介全文照抄（不截首句）；关键词只从标签与重复评论里取（切碎片不写）', () => {
  const desc = '本期测试显卡在不同分辨率下的帧数。数据都在视频里。最后会给出结论和选购建议。';
  const r = INS.summarizeVideo({
    title: 'RTX 5090 显卡评测', desc,
    parts: [], comments: [], tags: ['显卡', '评测']
  });
  assert.strictEqual(r.desc, desc, '简介被截断了');
  assert.strictEqual(r.descLong, false, '三句话不该算长简介');
  assert.ok(r.keywords.includes('显卡'), r.keywords.join(','));
  assert.ok(!r.keywords.includes('辨率') && !r.keywords.includes('的帧'), '不该把切碎片当关键词：' + r.keywords.join(','));
});
check('极长简介仍然全文保留，只标记长度级别', () => {
  const long = '这是一段很长的简介。'.repeat(70); // 700 字
  const r = INS.summarizeVideo({ title: 't', desc: long, parts: [], comments: [], tags: [] });
  assert.strictEqual(r.desc.length, long.length, '长简介被砍了');
  assert.strictEqual(r.descLong, true);
  assert.strictEqual(r.descVeryLong, true, '600 字以上应标为极长');
  const mid = '中等长度的简介，用来测试临界值。'.repeat(9); // ~180 字
  const r2 = INS.summarizeVideo({ title: 't', desc: mid, parts: [], comments: [], tags: [] });
  assert.strictEqual(r2.descLong, mid.length > 180);
});

check('评论区高频词会单独成一条', () => {
  const r = INS.summarizeVideo({
    title: '装机避坑', desc: '', parts: [], tags: [],
    comments: ['电源别省', '电源一定要好', '散热也要', '电源别省']
  });
  assert.ok(r.bullets.some(b => b.startsWith('评论区在聊')), JSON.stringify(r.bullets));
});
check('没料时不编：bullets 不超过 4 条且带来源说明', () => {
  const r = INS.summarizeVideo({ title: '', desc: '', parts: [], comments: [], tags: [] });
  assert.ok(r.bullets.length <= 4);
  assert.ok(/不是语音转写/.test(r.note));
});

console.log('\n[3] 画面特征（量出来的，不是猜内容）');
function frame(w, h, fn) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = fn(x, y);
    const i = (y * w + x) * 4;
    data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = 255;
  }
  return { data, width: w, height: h };
}
const describe1 = (f, prev) => INS.describeFrames([INS.frameFeatures(f, prev || null)]);

check('上下黑边 → 标出「电影黑边」并给占比', () => {
  const f = frame(64, 64, (x, y) => (y < 10 || y > 54) ? [0, 0, 0] : [120, 100, 90]);
  const d = describe1(f);
  assert.ok(d.tags.includes('电影黑边'), JSON.stringify(d.tags));
  assert.ok(d.metrics.letterbox > 0.2, String(d.metrics.letterbox));
});
check('两帧完全一样 → 静止占比 100% 且标出「大量静态画面」', () => {
  const a = frame(32, 32, (x) => [x * 7, 90, 90]);
  const b = frame(32, 32, (x) => [x * 7, 90, 90]);
  const fa = INS.frameFeatures(a, null);
  const fb = INS.frameFeatures(b, a);
  assert.strictEqual(fa.motionKnown, false, '第一帧不该声称知道运动');
  assert.strictEqual(fb.motion, 0);
  const d = INS.describeFrames([fa, fb]);
  assert.strictEqual(d.metrics.stillShare, 1);
  assert.ok(d.tags.includes('大量静态画面'), JSON.stringify(d.tags));
});
check('纯白/大面积纯色 → 图文或大面积纯色', () => {
  const f = frame(32, 32, () => [250, 250, 250]);
  const d = describe1(f);
  assert.ok(d.tags.includes('图文 / 课件感') || d.tags.includes('大面积纯色'), JSON.stringify(d.tags));
});
check('普通画面 → 有兜底标签，不会返回空', () => {
  const f = frame(48, 32, (x, y) => [60 + (x * 3), 80 + y, 100 + ((x + y) % 5) * 3]);
  const d = describe1(f);
  assert.ok(d.tags.length >= 1, JSON.stringify(d.tags));
  assert.ok(typeof d.note === 'string' && d.note.length > 0);
});
check('空输入 → describeFrames 返回 null（不编造）', () => {
  assert.strictEqual(INS.describeFrames([]), null);
  assert.strictEqual(INS.describeFrames(null), null);
});

console.log('\n[4] 相似视频 / 相似 UP（在 interest-ml.js 里，这里只验接口契约）');
check('insight 模块导出齐全', () => {
  for (const k of ['scoreComment', 'summarizeVideo', 'topKeywords', 'frameFeatures', 'describeFrames', 'learnFromAppeals']) {
    assert.strictEqual(typeof INS[k], 'function', k);
  }
  assert.strictEqual(INS.VERSION, 1);
});

// 只有一帧（暂停中取帧）时不该编出运动结论
check('单帧不给运动结论', () => {
  const one = [{ w: 640, h: 360, sat: 0.3, flat: 0.3, edge: 0.12, lum: 0.5, colorfulness: 30, letterbox: 0, motion: 0, motionKnown: false }];
  const d = INS.describeFrames(one);
  assert.ok(d && d.tags, 'describeFrames 返回空');
  assert.strictEqual(d.tags.indexOf('大量静态画面'), -1, '单帧不该判静止');
  assert.strictEqual(d.tags.indexOf('快剪 / 高运动'), -1, '单帧不该判高运动');
});

console.log('');
if (fails.length) {
  console.log('❌ 有测试失败（' + passed + ' 项通过，' + fails.length + ' 失败）');
  fails.forEach(f => console.log('   - ' + f));
  process.exitCode = 1;
} else {
  console.log('✅ 全部通过（' + passed + ' 项）');
}
