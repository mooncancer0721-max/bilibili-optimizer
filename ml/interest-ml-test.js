/**
 * 兴趣聚类引擎单测（Node，无浏览器依赖）
 * 用法：node ml/interest-ml-test.js
 *
 * 覆盖：分词、TF-IDF、球面 k-means 的簇纯度、自动选 k、c-TF-IDF 命名、
 *       画像序列化/打分、逻辑回归排序头、确定性。
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ML = require(path.join(__dirname, 'interest-ml.js'));

let passed = 0;
function check(name, fn) {
  try {
    fn();
    passed++;
    console.log('  ✓ ' + name);
  } catch (e) {
    console.error('  ✗ ' + name + ' → ' + e.message);
    process.exitCode = 1;
  }
}

// ---------- 构造三簇语料 ----------
const TOPICS = {
  game: {
    tags: ['原神', '游戏实况', '攻略'],
    titles: [
      '原神 5.2 深渊满星速通思路',
      '原神新角色配队测评，这套阵容太强了',
      '原神攻略：圣遗物词条怎么选',
      '原神 深渊 12 层低配打法',
      '原神版本前瞻：新地图实机演示',
      '原神抽卡实录，这次终于满命了'
    ]
  },
  gpu: {
    tags: ['显卡', '装机', '硬件评测'],
    titles: [
      'RTX 5090 实测：4K 光追帧数对比',
      '显卡选购指南，2026 年这档最划算',
      '装机实录：一万五预算怎么配',
      'CPU 与显卡瓶颈测试，别再乱升级了',
      '硬件评测：新一代散热器压得住吗',
      '4K 游戏实测，显卡温度与功耗'
    ]
  },
  anime: {
    tags: ['番剧', '新番', '动画'],
    titles: [
      '本季新番推荐：这三部值得追',
      '番剧杂谈：为什么这部动画后劲这么大',
      '新番第一集观感，作画经费在燃烧',
      '动画电影回顾，那些年我们追过的番',
      '番剧 OP 合集，音乐一响就上头',
      '新番完结吐槽：结局到底算不算烂尾'
    ]
  }
};

function corpusOf(list) {
  const out = [];
  for (const [key, t] of Object.entries(TOPICS)) {
    for (const title of t.titles) {
      out.push({ title, tags: t.tags, tname: key === 'game' ? '游戏' : key === 'gpu' ? '科技' : '动画', kind: 'watch' });
    }
  }
  return out;
}

// ---------- 分词 ----------
check('中文标题切成 2-gram，英文型号保留', () => {
  const t = ML.tokenize('RTX 5090 显卡实测');
  assert.ok(t.includes('rtx'), t.join(','));
  assert.ok(t.includes('显卡'), t.join(','));
  assert.ok(t.includes('实测'), t.join(','));
  assert.ok(!t.includes('5090'), '纯数字不该进词表');
});

check('停用词与单字噪声被过滤', () => {
  const t = ML.tokenize('这个视频');
  assert.ok(!t.includes('视频'), t.join(','));
  assert.ok(!t.includes('这'), t.join(','));
});

// ---------- 聚类 ----------
const corpus = corpusOf();
check('题名/标签能构建非空文档', () => {
  const d = ML.buildDocument({ title: '原神 深渊攻略', tags: ['原神'], tname: '游戏' });
  assert.ok(d.size > 3, 'doc size ' + d.size);
  assert.ok((d.get('原神') || 0) >= 2, 'tag 权重应高于标题');
});

let profile;
check('fitProfile 自动选出 3 个兴趣簇', () => {
  profile = ML.fitProfile(corpus, { seed: 42, now: 1700000000000 });
  assert.strictEqual(profile.k, 3, 'k=' + profile.k);
  assert.strictEqual(profile.docCount, 18);
  assert.ok(profile.silhouette > 0.2, 'silhouette=' + profile.silhouette);
});

check('每个簇的命名词落在自己的主题里', () => {
  const names = profile.clusters.map((c) => c.terms.map(([t]) => t).join(' '));
  const joined = names.join(' | ');
  const hitGame = profile.clusters.some((c) => c.terms.some(([t]) => t.includes('原神')));
  const hitGpu = profile.clusters.some((c) => c.terms.some(([t]) => t.includes('显卡') || t === 'rtx'));
  const hitAnime = profile.clusters.some((c) => c.terms.some(([t]) => t.includes('番') || t.includes('动画')));
  assert.ok(hitGame, joined);
  assert.ok(hitGpu, joined);
  assert.ok(hitAnime, joined);
});

check('同一份数据重复聚类结果完全一致', () => {
  const again = ML.fitProfile(corpus, { seed: 42 });
  assert.deepStrictEqual(
    again.clusters.map((c) => c.terms),
    profile.clusters.map((c) => c.terms)
  );
});

check('簇规模之和等于样本数', () => {
  const sum = profile.clusters.reduce((a, c) => a + c.size, 0);
  assert.strictEqual(sum, profile.docCount);
});

// ---------- 打分 ----------
check('同主题新视频的分数高于跨主题', () => {
  const game = ML.scoreVideo(profile, { title: '原神 新版本深渊阵容推荐', tags: ['原神'] });
  const gpu = ML.scoreVideo(profile, { title: 'RTX 5090 显卡跑分', tags: ['显卡'] });
  const offTopic = ML.scoreVideo(profile, { title: '今天晚饭吃什么', tags: [] });
  assert.ok(game.score > 0.35, 'game score ' + game.score);
  assert.ok(game.cluster !== gpu.cluster, 'game/gpu 不该落进同一个簇');
  assert.ok(offTopic.score < Math.max(game.score, gpu.score), 'offtopic ' + offTopic.score);
});

check('打分能给出可解释的命中词', () => {
  const r = ML.scoreVideo(profile, { title: '原神 深渊 12 层', tags: ['原神'] });
  assert.ok(r.terms.length > 0, JSON.stringify(r.terms));
  assert.ok(r.terms.some(([t]) => t.includes('原神') || t.includes('深渊')), JSON.stringify(r.terms));
});

check('空画像 / 空标题不会抛异常', () => {
  assert.strictEqual(ML.scoreVideo(null, { title: 'x' }).score, 0);
  assert.strictEqual(ML.scoreVideo(profile, { title: '' }).score, 0);
  const tiny = ML.fitProfile([{ title: '只有一条' }], {});
  assert.strictEqual(tiny.k, 0);
  assert.ok(tiny.reason);
});

// ---------- 排序头 ----------
check('逻辑回归能从"看/点"与"不感兴趣"中学出方向', () => {
  const samples = [];
  const positive = ['原神 攻略 深渊', '原神 新角色 配队', '番剧 新番 推荐', '动画 作画 解析',
    '原神 抽卡 实录', '新番 观感 第一集', '原神 圣遗物', '番剧 OP 合集'];
  const negative = ['显卡 装机 跑分', 'RTX 5090 实测', '硬件 评测 散热', 'CPU 瓶颈 测试',
    '装机 预算 配置', '显卡 功耗 温度', '跑分 4K 光追', '硬件 选购 指南'];
  positive.forEach((title) => samples.push({ title, y: 1 }));
  negative.forEach((title) => samples.push({ title, y: 0 }));

  const trained = ML.trainRanker(samples.map((s) => ({ title: s.title, kind: s.y === 1 ? 'watch' : 'dislike' })));
  assert.strictEqual(trained.trained, true, JSON.stringify(trained));
  assert.ok(trained.accuracy >= 0.9, 'accuracy=' + trained.accuracy);

  const pPos = trained.model.predict(
    (() => { const d = ML.buildDocument({ title: '原神 深渊 满星' }); const idx = new ML.TfidfIndex(); return idx; })()
      ? (() => {
        const d = ML.buildDocument({ title: '原神 攻略 深渊' });
        const toks = Array.from(d.keys());
        const ws = toks.map(() => 0.2);
        return { tokens: toks, weights: ws };
      })()
      : null
  );
  const pNeg = trained.model.predict((() => {
    const d = ML.buildDocument({ title: '显卡 装机 跑分' });
    const toks = Array.from(d.keys());
    return { tokens: toks, weights: toks.map(() => 0.2) };
  })());
  assert.ok(pPos > pNeg, 'pPos=' + pPos + ' pNeg=' + pNeg);

  // 序列化往返
  const round = ML.LogisticRanker.fromJSON(JSON.parse(JSON.stringify(trained.model.toJSON())));
  const p2 = round.predict((() => {
    const d = ML.buildDocument({ title: '原神 攻略 深渊' });
    const toks = Array.from(d.keys());
    return { tokens: toks, weights: toks.map(() => 0.2) };
  })());
  assert.ok(Math.abs(p2 - pPos) < 1e-4, 'roundtrip ' + p2 + ' vs ' + pPos);
});

check('样本太少时不训练（返回 trained=false）', () => {
  const r = ML.trainRanker([{ title: 'a b', kind: 'watch' }, { title: 'c d', kind: 'dislike' }]);
  assert.strictEqual(r.trained, false);
});

check('只有单一类别时不训练', () => {
  const items = [];
  for (let i = 0; i < 12; i++) items.push({ title: '原神 攻略 ' + i, kind: 'watch' });
  const r = ML.trainRanker(items);
  assert.strictEqual(r.trained, false);
  assert.strictEqual(r.reason, 'single-class');
});

// ---------- 一站式 buildProfile（内容脚本 / 设置页共用入口） ----------
check('buildProfile：语料不足时明确拒绝，不硬训出一个假模型', () => {
  const r = ML.buildProfile(corpus.slice(0, 5));
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.error, 'need>=6');
  assert.strictEqual(r.samples, 5);
  assert.strictEqual(r.profile, undefined);
});

check('buildProfile：正负样本一起训练，排序头随画像一起返回', () => {
  const negatives = [
    { title: '原神 抽卡沉船实录，退坑了', tags: ['原神'], kind: 'dislike' },
    { title: '原神 又是抽卡骗氪', tags: ['原神'], kind: 'dislike' },
    { title: '原神 深渊打不过就摆烂', tags: ['原神'], kind: 'dislike' },
    { title: '原神 剧情烂到我笑了', tags: ['原神'], kind: 'dislike' }
  ];
  const r = ML.buildProfile(corpus, { negatives, now: 1234 });
  assert.strictEqual(r.ok, true, r.error);
  assert.ok(r.profile.k >= 2, 'k=' + r.profile.k);
  assert.strictEqual(r.samples, corpus.length);
  assert.strictEqual(r.negatives, 4);
  assert.strictEqual(r.profile.watchCount, corpus.length);
  assert.strictEqual(r.profile.updatedAt, 1234);
  assert.ok(r.profile.clusters.length === r.profile.k);
  // 排序头样本够、且两类都有：必须真的训出模型
  assert.ok(r.profile.ranker, 'ranker 应该训练成功');
  assert.ok(r.profile.rankerSamples >= corpus.length);
});

check('buildProfile：同样的语料必然得到同样的模型（可复现）', () => {
  const a = ML.buildProfile(corpus, { now: 7 });
  const b = ML.buildProfile(corpus, { now: 7 });
  assert.strictEqual(a.profile.k, b.profile.k);
  assert.deepStrictEqual(a.profile.clusters.map(c => c.terms), b.profile.clusters.map(c => c.terms));
  assert.strictEqual(JSON.stringify(a.profile), JSON.stringify(b.profile));
});

check('buildProfile：脏记录（缺标题、非法 tags、非数组语料）被丢掉而不是抛错', () => {
  const dirty = corpus.concat([
    null, undefined, {}, { bvid: 'BV1xx' }, { title: '原神 只有标题' },
    { title: '原神 tags 不是数组', tags: '原神' }
  ]);
  const r = ML.buildProfile(dirty, { negatives: 'not-an-array', now: 1 });
  assert.strictEqual(r.ok, true, r.error);
  // 有 bvid 的记录也算一条语料，null/{}/undefined 不算
  assert.strictEqual(r.samples, corpus.length + 3);
  assert.strictEqual(r.negatives, 0);
  assert.strictEqual(r.profile.ranker, null, '没有负样本时排序头应留空而不是硬凑');
  assert.strictEqual(ML.buildProfile(null).ok, false);
  assert.strictEqual(ML.buildProfile(undefined).ok, false);
});

// ---------- 边界 ----------
check('少于 4 条语料返回空画像而不是硬凑 k', () => {
  const p = ML.fitProfile([{ title: 'a' }, { title: 'b' }, { title: 'c' }]);
  assert.strictEqual(p.k, 0);
  assert.strictEqual(p.clusters.length, 0);
});

check('k 选择会拒绝"1 条视频一个簇"的退化解', () => {
  // 18 条里 3 簇时最小簇 6 条；人为把 minShare 拉高到 0.4 就只能选 2 簇
  const strict = ML.fitProfile(corpus, { minShare: 0.4, seed: 42 });
  assert.strictEqual(strict.k, 2, 'k=' + strict.k);
});

// ---------- 用户词条编辑与词条推送（v1.8.2）----------
check('簇词条可按「签名」编辑，删空后该簇不再推送', () => {
  const p = ML.fitProfile(corpus, { seed: 42 });
  const c0 = p.clusters[0];
  const sig = ML.clusterSignature(c0);
  assert.ok(sig.length > 0, '签名不能为空');
  // 没编辑时用算法词（terms 元素是 [词, 权重] 对，取词才是给人看的字符串）
  const algoWords = c0.terms.map(t => ML.termText(t));
  assert.deepStrictEqual(ML.editableTerms(c0, {}), algoWords);
  // 编辑成一个词
  const one = ML.editableTerms(c0, { [sig]: { terms: ['我的说法'] } });
  assert.deepStrictEqual(one, ['我的说法']);
  // 删空 = 这一类不参与推送（这就是"手动删除"的语义）
  assert.deepStrictEqual(ML.editableTerms(c0, { [sig]: { terms: [] } }), []);
  const pushed = ML.pushTerms(p, { [sig]: { terms: [] } }, []);
  assert.ok(pushed.every(t => t.cluster !== sig), '删空的簇不该再有推送词条');
  // 签名对不上（重训后主题变了）时编辑自动失效，不会串到别的簇
  assert.deepStrictEqual(ML.editableTerms(c0, { '无关|签名|xx': { terms: ['不该生效'] } }), algoWords);
});

check('推送词条 = 各簇词条 + 自定义词条，去重且保留来源', () => {
  const p = ML.fitProfile(corpus, { seed: 42 });
  const first = ML.termText(p.clusters[0].terms[0]);
  const list = ML.pushTerms(p, {}, [first, '我的自定义词']);
  const terms = list.map(t => t.term);
  assert.strictEqual(new Set(terms.map(t => t.toLowerCase())).size, terms.length, '不该有重复词条: ' + terms.join(','));
  const custom = list.filter(t => t.from === 'custom');
  assert.deepStrictEqual(custom.map(t => t.term), ['我的自定义词'], '重复的自定义词应被去重，不该也算 custom');
  assert.ok(list.length > custom.length, '簇词条要一起汇总进来');
  // 没有画像时也能只按自定义词条推送
  assert.deepStrictEqual(ML.pushTerms(null, {}, ['原神']).map(t => t.term), ['原神']);
});

check('词条命中给分数下限（只抬不压），单字词条不算命中', () => {
  const base = { score: 0.1, cluster: 0, cosine: 0.1, coverage: 0.1, ranker: 0.5, terms: [] };
  // 没有词条：原样返回
  assert.strictEqual(ML.boostByTerms(base, { title: '原神 4.2 前瞻' }, []).score, 0.1);
  // 命中一个：抬到 0.55（默认阈值 0.45 之上）
  const one = ML.boostByTerms(base, { title: '原神 4.2 前瞻' }, ['原神']);
  assert.strictEqual(one.score, 0.55);
  assert.deepStrictEqual(one.termHits, ['原神']);
  // 命中两个：0.65
  assert.strictEqual(ML.boostByTerms(base, { title: '原神 层岩巨渊' }, ['原神', '层岩巨渊']).score, 0.65);
  // 已经很分数高：不能往下压
  assert.strictEqual(ML.boostByTerms({ score: 0.9 }, { title: '原神' }, ['原神']).score, 0.9);
  // 没命中：不动分
  assert.strictEqual(ML.boostByTerms(base, { title: '显卡驱动' }, ['原神']).score, 0.1);
  // 单字词条忽略（"原" 太容易误命中）
  assert.deepStrictEqual(ML.boostByTerms(base, { title: '原味鸡' }, ['原']).termHits, []);
  // 标签与分区也算命中
  const byTag = ML.boostByTerms(base, { title: '随便', tags: ['原神', '攻略'] }, ['原神']);
  assert.deepStrictEqual(byTag.termHits, ['原神']);
});

// ===== 簇数不设上限 =====
{
  const mk = (nT, per) => {
    const out = [];
    for (let t = 0; t < nT; t++) {
      for (let i = 0; i < per; i++) {
        out.push({
          title: ['alpha' + t, 'beta' + t, 'gamma' + t].join(' ') + ' ep' + i,
          tags: ['alpha' + t], tname: 'zone' + t, kind: 'watch', bvid: 'BV' + t + '_' + i
        });
      }
    }
    return out;
  };
  const five = ML.fitProfile(mk(5, 8), { now: 1 });
  check('簇数：5 类语料能分出 5 个簇', () => {
    assert.strictEqual(five.k, 5, '实际 k=' + five.k);
  });
  const many = ML.fitProfile(mk(14, 8), { now: 1 });
  check('簇数不再卡在 8 个上限：14 类语料能分出 12+ 个簇', () => {
    assert.ok(many.k >= 12, '应当能超过旧上限 8，实际 k=' + many.k);
    assert.ok(many.clusters.length >= 12, '簇数组也要跟着变多');
  });
  check('簇数的上限由「每簇至少 3 条」决定，不是写死的数字', () => {
    const src = fs.readFileSync(path.join(__dirname, 'interest-ml.js'), 'utf8');
    assert.ok(!/o\.kmax == null \? 8 :/.test(src), '还留着 ? 8 : 的旧上限');
    assert.ok(/perCluster/.test(src), '没有按每簇条数算上限');
  });
}

// ---- v2.1.3：小语料也要能分出 3 簇 ----
check('6 条三种主题的语料能分出 3 簇（每簇下限 2 条，不是 3 条）', () => {
  const T = [['原神','深渊','配队'], ['显卡','驱动','黑屏'], ['番剧','新番','作画']];
  const corpus = [];
  for (let i = 0; i < 6; i++) {
    const t = T[i % 3];
    corpus.push({ bvid: 'BVp' + i, title: t.join(' ') + ' ' + i, tags: t.slice(0, 2), tname: t[0], kind: 'watch', ts: 1700000000000 + i });
  }
  const r = ML.buildProfile(corpus, { minSamples: 6 });
  assert.ok(r.ok, '6 条应当能训练');
  assert.ok(r.profile.k >= 3, '6 条三种主题至少能分出 3 簇，实际 k=' + r.profile.k);
  const names = r.profile.clusters.map(c => c.terms.slice(0, 2).map(ML.termText).join('+'));
  assert.ok(names.length === r.profile.k, '簇数量与 k 一致');
});

check('chooseK 的每簇下限必须允许 2 条（防止又写回 Math.max(3', () => {
  const src = fs.readFileSync(path.join(__dirname, 'interest-ml.js'), 'utf8');
  assert.ok(!/const perCluster = Math\.max\(3,/.test(src), 'perCluster 下限不能是 3');
  assert.ok(/const perCluster = Math\.max\(2,/.test(src), 'perCluster 下限应是 2');
});

// ---- v2.1.4：兴趣词必须是人话 ----
check('切出来的碎片不算兴趣词（裁二/草激/励计）', () => {
  const stats = { df: new Map([['裁二', 1], ['草激', 2], ['励计', 2], ['显卡', 2]]), tagDf: new Map([['显卡', 1]]) };
  assert.strictEqual(ML.isHumanTerm('裁二', stats), false, '单条标题里的碎片不能当词');
  assert.strictEqual(ML.isHumanTerm('草激', stats), false, '含「种草」这类通用词的长句碎片不能当词');
  assert.strictEqual(ML.isHumanTerm('励计', stats), false, '两条重复但仍是碎片');
  assert.strictEqual(ML.isHumanTerm('显卡', stats), true, '官方 tag 里的真词要保留');
  assert.strictEqual(ML.isHumanTerm('clannad', stats), true, '英文词照留');
  assert.strictEqual(ML.isHumanTerm('本停不', stats), false, '含虚词「不」的碎片不能当词');
});

check('簇名里不出现营销词/格式词（种草、激励计划、合集…）', () => {
  const corpus = [
    { bvid: 'BVg1', title: '机巧少女不会受伤 ED 旋转吧雪月花', tags: ['回レ！雪月花', '强烈推荐P2', '种草激励计划', '洗脑神曲'], tname: '动画', kind: 'watch', ts: 1 },
    { bvid: 'BVg2', title: '裁判二番战 解说合集', tags: ['篮球', '裁判', '种草激励计划'], tname: '体育', kind: 'watch', ts: 2 },
    { bvid: 'BVg3', title: '裁判判罚争议 慢镜头', tags: ['篮球', '裁判', '解说'], tname: '体育', kind: 'watch', ts: 3 },
    { bvid: 'BVg4', title: '显卡驱动黑屏解决', tags: ['显卡', '驱动', '装机'], tname: '科技', kind: 'watch', ts: 4 },
    { bvid: 'BVg5', title: '显卡价格松动了', tags: ['显卡', '装机', '价格'], tname: '科技', kind: 'watch', ts: 5 },
    { bvid: 'BVg6', title: '原神 深渊 配队 抽卡', tags: ['原神', '深渊', '配队'], tname: '游戏', kind: 'watch', ts: 6 }
  ];
  const r = ML.buildProfile(corpus, { minSamples: 3 });
  const words = [].concat(...r.profile.clusters.map(c => c.terms.map(ML.termText)));
  assert.ok(words.length > 0, '簇名不能为空');
  for (const w of words) {
    assert.ok(!/种草|激励|强烈|合集|高清|字幕|1080p/.test(w), '簇名里不该出现通用营销/格式词：' + w);
    assert.ok(!/[的了是在和与就也都很有这那]/.test(w), '簇名里不该出现虚词碎片：' + w);
  }
  assert.ok(words.includes('显卡') || words.includes('裁判'), '真词要保留下来');
});

// ---- v2.1.5：可以整簇删除 ----
check('splitHidden 按簇签名剔除整簇（重训后同主题仍认得）', () => {
  const T = [['原神','深渊','配队'], ['显卡','驱动','黑屏'], ['番剧','新番','作画']];
  const corpus = [];
  for (let i = 0; i < 9; i++) {
    const t = T[i % 3];
    corpus.push({ bvid: 'BVh' + i, title: t.join(' ') + ' ' + i, tags: t.slice(0, 2), tname: t[0], kind: 'watch', ts: 1700000000000 + i });
  }
  const r = ML.buildProfile(corpus, { minSamples: 3 });
  const first = r.profile.clusters[0];
  const sig = ML.clusterSignature(first);
  const out = ML.splitHidden(r.profile, [sig]);
  assert.strictEqual(out.dropped.length, 1, '应当剔除 1 个簇');
  assert.strictEqual(out.profile.clusters.length, r.profile.k - 1, '剩下簇数应为 k-1');
  assert.ok(!out.profile.clusters.some(c => ML.clusterSignature(c) === sig), '被删的簇不应还在里面');
  const again = ML.splitHidden(r.profile, [sig.toLowerCase()]);
  assert.strictEqual(again.dropped.length, 1, '大小写不同也要认出来');
  assert.strictEqual(ML.splitHidden(r.profile, []).profile.clusters.length, r.profile.k, '没删就不动');
});

// ---- v2.2：手动兴趣簇 + 词条权重自学习 ----
check('自定义簇：清洗、去重、上限', () => {
  const c = ML.normalizeCustomClusters([
    { name: '  剑来 ', terms: ['剑来', ' 陈平安 ', '剑来', ''] },
    { name: '', terms: ['x'] },
    { name: '空词条', terms: [] },
    null
  ]);
  assert.strictEqual(c.length, 1);
  assert.strictEqual(c[0].name, '剑来');
  assert.strictEqual(c[0].terms.join(','), '剑来,陈平安');
  assert.ok(c[0].id, '要补出 id');
});

check('词条权重随行为变化：看/点抬升，不喜欢压低', () => {
  const stats = ML.collectTermStats([
    { title: '我在补剑来解说', tags: ['剑来'], kind: 'watch' },
    { title: '剑来作者访谈', tags: [], kind: 'click' },
    { title: '剑气长城盘点', tags: ['剑气长城'] }
  ], [{ title: '陈平安 广告', tags: ['陈平安'] }], ['剑来', '陈平安', '剑气长城']);
  const w = ML.learnedTermWeights(['剑来', '陈平安', '剑气长城'], stats);
  assert.ok(w['剑来'] > 0.5, '正向词要高于基线');
  assert.ok(w['陈平安'] < 0.5, '负向词要低于基线');
  assert.ok(Math.abs(w['剑来'] - 0.962) < 0.02 || w['剑来'] > 0.9, '权重幅度合理');
  const zero = ML.learnedTermWeights(['全新词'], {});
  assert.strictEqual(zero['全新词'], 0.5, '没数据就是基线 0.5');
});

check('mergeCustomClusters 把自定义簇并进模型且原型归一', () => {
  const customs = ML.normalizeCustomClusters([{ name: '剑来', terms: ['剑来', '陈平安'] }]);
  const stats = ML.collectTermStats([{ title: '剑来 解说', tags: [], kind: 'watch' }], [], ['剑来', '陈平安']);
  const base = { version: 1, k: 1, docCount: 9, silhouette: 0.2, clusters: [{ id: 0, size: 9, terms: [['原神', 0.5]], proto: { '原神': 1 }, examples: [] }], ranker: null, idfTop: [] };
  const m = ML.mergeCustomClusters(base, customs, stats);
  assert.strictEqual(m.k, 2);
  const c = m.clusters[1];
  assert.ok(c.custom === true && c.id.indexOf('custom:') === 0);
  const norm = Math.sqrt(Object.values(c.proto).reduce((s, v) => s + v * v, 0));
  assert.ok(Math.abs(norm - 1) < 1e-6, '原型要归一，否则相似度会被放大');
  assert.ok(c.terms[0][1] >= c.terms[1][1], '词条按权重降序');
});

check('boostByTerms 的权重只缩放命中下限，不影响没命中的分数', () => {
  const hit = ML.boostByTerms({ score: 0 }, { title: '剑来 第一集' }, ['剑来'], { weights: { '剑来': 1.5 } });
  const hitLow = ML.boostByTerms({ score: 0 }, { title: '剑来 第一集' }, ['剑来'], { weights: { '剑来': 0.15 } });
  assert.ok(hit.score > hitLow.score, '高权重要抬得更高');
  const miss = ML.boostByTerms({ score: 0.2 }, { title: '别的视频' }, ['剑来'], { weights: { '剑来': 1.5 } });
  assert.strictEqual(miss.score, 0.2);
});

// ---- v2.2.1：界面词/功能词不进语料 ----
check('界面短语整条抹掉，不再派生 稍后/再看/缓存 这类词', () => {
  const t = ML.stripUiPhrases('稍后再看 剑来 解说 缓存 弹幕 一键三连 收藏');
  assert.ok(t.indexOf('稍后再看') < 0 && t.indexOf('缓存') < 0 && t.indexOf('弹幕') < 0, '界面短语要消失');
  assert.ok(t.indexOf('剑来') >= 0 && t.indexOf('解说') >= 0, '正文要保留');
  const doc = ML.buildDocument({ title: '稍后再看 剑来 解说', tags: ['弹幕', '剑来'] });
  const keys = [...doc.keys()];
  assert.deepStrictEqual(keys.filter(k => /稍后|再看|缓存|弹幕/.test(k)), [], '分词结果里不许有界面词');
  assert.ok(keys.indexOf('剑来') >= 0);
});

check('界面词表覆盖用户点名的那几个', () => {
  ['稍后再看', '缓存', '弹幕', '评论', '投币', '收藏', '关注', '一键三连', '历史记录'].forEach(w => {
    assert.ok(ML.UI_PHRASES.indexOf(w) >= 0, '缺少 ' + w);
  });
});

console.log('\n' + (process.exitCode ? '❌ 有测试失败' : '✅ 全部通过') + '（' + passed + ' 项）');
