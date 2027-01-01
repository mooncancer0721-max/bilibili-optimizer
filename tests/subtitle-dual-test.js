/**
 * 字幕双轨 & 人工读取B站视频 & 非中文双语翻译单元测试
 * 用法：node tests/subtitle-dual-test.js [插件目录]
 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const pluginDir = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve(__dirname, '..');
require(path.join(pluginDir, 'i18n.js'));
const SD = require(path.join(pluginDir, 'subtitle-dual.js'));

let passed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log('  ✓ ' + name);
  } catch (e) {
    console.error('  ✗ ' + name + ' → ' + e.message);
    process.exitCode = 1;
  }
}

async function run() {
  console.log('字幕双语逻辑测试：' + path.basename(pluginDir));

  check('模式循环：off → both → human → ai → off', () => {
    assert.strictEqual(SD.cycleMode('off'), 'both');
    assert.strictEqual(SD.cycleMode('both'), 'human');
    assert.strictEqual(SD.cycleMode('human'), 'ai');
    assert.strictEqual(SD.cycleMode('ai'), 'off');
    assert.strictEqual(SD.cycleMode('weird'), 'both');
  });

  check('语言识别：中文 / 英文 / 含汉字的日文 / 韩文', () => {
    assert.strictEqual(SD.isChineseText('今天天气真不错，适合看番'), true);
    assert.strictEqual(SD.isChineseText('CPU 100% 运行正常'), true);
    assert.strictEqual(SD.isChineseText('Hello everyone, welcome back'), false);
    assert.strictEqual(SD.isChineseText('日本語の字幕テストです'), false);
    assert.strictEqual(SD.isChineseText('안녕하세요 여러분'), false);
    assert.strictEqual(SD.isChineseText('12345 !!!'), null);
  });

  check('整轨语言检测：日文含大量汉字仍判为 non-zh', () => {
    const jaCues = [
      { from: 0, to: 2, text: '東京大学の研究発表' },
      { from: 2, to: 4, text: 'これは新しい技術です' }
    ];
    assert.strictEqual(SD.detectCuesLanguage(jaCues, ''), 'non-zh');
    const zhCues = [
      { from: 0, to: 2, text: '这是中文测试字幕' },
      { from: 2, to: 4, text: '第二句也是中文' }
    ];
    assert.strictEqual(SD.detectCuesLanguage(zhCues, ''), 'zh');
  });

  check('双轨挑选与时间轴对齐：同时存在原文轨与中文轨时正确配对', () => {
    const tracks = [
      { lan: 'ai-zh', ai_status: 1, subtitle_url: '//s/ai-zh.json' },
      { lan: 'en', ai_status: 0, subtitle_url: '//s/en.json' },
      { lan: 'zh-CN', ai_status: 0, subtitle_url: '//s/zh.json' }
    ];
    const pair = SD.pickTracksPair(tracks);
    assert.strictEqual(pair.origTrack.lan, 'en');
    assert.strictEqual(pair.zhTrack.lan, 'zh-CN');

    const orig = [{ from: 1, to: 3, text: 'Hello world' }, { from: 4, to: 6, text: 'Goodbye' }];
    const zh = [{ from: 1.1, to: 2.9, text: '你好世界' }, { from: 4.2, to: 5.8, text: '再见' }];
    assert.deepStrictEqual(SD.alignTracksByTime(orig, zh), ['你好世界', '再见']);
  });

  check('解析多种字幕文件格式（SRT / VTT / ASS / LRC / BCC）', () => {
    const srt = '1\n00:00:01,000 --> 00:00:03,500\nHello world\n\n2\n00:00:04,000 --> 00:00:06,000\nSecond line';
    const c1 = SD.parseSubtitleText(srt, 'test.srt');
    assert.strictEqual(c1.length, 2);
    assert.strictEqual(c1[0].from, 1);
    assert.strictEqual(c1[0].text, 'Hello world');

    const vtt = 'WEBVTT\n\n00:01.000 --> 00:03.200\n<i>Line one</i>';
    const c2 = SD.parseSubtitleText(vtt, 'test.vtt');
    assert.strictEqual(c2.length, 1);
    assert.strictEqual(c2[0].text, 'Line one');

    const ass = 'Dialogue: 0,0:00:02.00,0:00:05.00,Default,,0,0,0,,{\\an8}第一行\\N第二行';
    const c3 = SD.parseSubtitleText(ass, 'test.ass');
    assert.strictEqual(c3.length, 1);
    assert.strictEqual(c3[0].text, '第一行 第二行');

    const bcc = JSON.stringify({ body: [{ from: 0.5, to: 2.5, content: 'BCC cue' }] });
    const c4 = SD.parseSubtitleText(bcc, 'test.bcc');
    assert.strictEqual(c4.length, 1);
    assert.strictEqual(c4[0].text, 'BCC cue');
  });

  check('mergeTracks 与 activeCueAt 二分查找', () => {
    const merged = SD.mergeTracks(
      [{ from: 0, to: 2, text: 'Good morning' }, { from: 2, to: 5, text: 'How are you?' }],
      ['早上好', '你好吗？']
    );
    assert.strictEqual(merged[0].human, 'Good morning');
    assert.strictEqual(merged[0].ai, '早上好');
    assert.strictEqual(SD.activeCueAt(merged, 1.0).ai, '早上好');
    assert.strictEqual(SD.activeCueAt(merged, 3.0).human, 'How are you?');
    assert.strictEqual(SD.activeCueAt(merged, 6.0), null);
  });

  await check('manualRead 人工读取非中文 CC 后自动翻译为中文并装配双语', async () => {
    let persisted = '';
    globalThis.localStorage = { length: 0, key() { return null; }, getItem() { return null; }, setItem() {}, removeItem() {} };
    globalThis.document = {
      documentElement: { dataset: {} },
      querySelector() { return null; },
      createElement() { return { style: {}, classList: { toggle() {}, contains() { return false; } }, querySelector() { return null; }, addEventListener() {}, appendChild() {}, isConnected: true }; }
    };
    globalThis.__bilioptSubtitleDeps = {
      target: () => 'zh-CN',
      autoBilingual: () => true,
      aiSource: () => 'asr',
      resolveIds: async () => ({ bvid: 'BV1test12345', aid: '100', cid: 987654 }),
      wbiSigned: async () => ({
        code: 0,
        data: { subtitle: { subtitles: [{ lan: 'en', ai_status: 0, subtitle_url: '//aisubtitle.hdslb.com/test.json' }] } }
      }),
      fetchSubtitleJson: async () => ({
        body: [
          { from: 0, to: 2.5, content: 'Welcome to this video' },
          { from: 3, to: 5.5, content: 'Let us begin' }
        ]
      }),
      translate: async (texts) => texts.map(t => ({ translated: t === 'Welcome to this video' ? '欢迎观看本视频' : '让我们开始吧' })),
      persistMode: (m) => { persisted = m; },
      video: () => ({ currentTime: 1.0 })
    };
    SD.init({ bvid: 'BV1test12345', cid: 987654, mode: 'off' });
    await SD.manualRead();
    assert.strictEqual(SD.state.lang, 'non-zh');
    assert.strictEqual(SD.state.mode, 'both');
    assert.strictEqual(persisted, 'both');
    assert.strictEqual(SD.state.merged.length, 2);
    assert.strictEqual(SD.state.merged[0].human, 'Welcome to this video');
    assert.strictEqual(SD.state.merged[0].ai, '欢迎观看本视频');
  });

  await check('manualRead 无 CC 字幕时优先走 asrTranscribeUrl 代理', async () => {
    let proxyCalled = null;
    const prevLocation = globalThis.location;
    globalThis.location = { origin: 'https://www.bilibili.com' };
    globalThis.localStorage = { length: 0, key() { return null; }, getItem() { return null; }, setItem() {}, removeItem() {} };
    globalThis.document = {
      documentElement: { dataset: {} },
      querySelector() { return null; },
      createElement() { return { style: {}, classList: { toggle() {}, contains() { return false; } }, querySelector() { return null; }, addEventListener() {}, appendChild() {}, isConnected: true }; }
    };
    globalThis.__bilioptSubtitleDeps = {
      target: () => 'zh-CN',
      autoBilingual: () => true,
      aiSource: () => 'asr',
      asrUrl: () => 'http://127.0.0.1:8091',
      resolveIds: async () => ({ bvid: 'BV1asrproxy1', aid: '200', cid: 112233 }),
      wbiSigned: async () => ({ code: 0, data: { subtitle: { subtitles: [] } } }),
      audioUrl: async () => 'https://upos-sz-mirror.bilivideo.com/audio.m4s',
      asrTranscribeUrl: async (endpoint, payload) => {
        proxyCalled = { endpoint, payload };
        return {
          ok: true,
          status: 200,
          data: {
            language: 'zh',
            dur: 5,
            segments: [
              { start: 0, end: 2, text: '代理识别第一句' },
              { start: 2, end: 4, text: '代理识别第二句' }
            ]
          }
        };
      },
      persistMode() {},
      video: () => ({ currentTime: 0.5 })
    };
    try {
      SD.init({ bvid: 'BV1asrproxy1', cid: 112233, mode: 'off' });
      await SD.manualRead();
      await new Promise(r => setTimeout(r, 30));
      assert.ok(proxyCalled, '应调用 deps.asrTranscribeUrl');
      assert.strictEqual(proxyCalled.endpoint, 'http://127.0.0.1:8091');
      assert.strictEqual(proxyCalled.payload.url, 'https://upos-sz-mirror.bilivideo.com/audio.m4s');
      assert.strictEqual(SD.state.cues.length, 2);
      assert.strictEqual(SD.state.cues[0].text, '代理识别第一句');
    } finally {
      globalThis.location = prevLocation;
    }
  });

  await check('detectCuesLanguage 采信明确的非中文 langHint（含纯汉字日文句）', () => {
    const kanjiOnlyJa = [
      { from: 0, to: 2, text: '東京大学' },
      { from: 2, to: 4, text: '大丈夫' }
    ];
    assert.strictEqual(SD.detectCuesLanguage(kanjiOnlyJa, 'ja'), 'non-zh');
    assert.strictEqual(SD.detectCuesLanguage(kanjiOnlyJa, 'en'), 'non-zh');
    assert.strictEqual(SD.detectCuesLanguage(kanjiOnlyJa, 'zh'), 'zh');
  });

  await check('manualRead 优先走异步任务接口 asrStartJob + asrPollJob 轮询', async () => {
    let startPayload = null;
    let pollCount = 0;
    let trOptsSeen = null;
    const prevLocation = globalThis.location;
    globalThis.location = { origin: 'https://www.bilibili.com' };
    globalThis.localStorage = { length: 0, key() { return null; }, getItem() { return null; }, setItem() {}, removeItem() {} };
    globalThis.document = {
      documentElement: { dataset: {} },
      querySelector() { return null; },
      createElement() { return { style: {}, classList: { toggle() {}, contains() { return false; } }, querySelector() { return null; }, addEventListener() {}, appendChild() {}, isConnected: true }; }
    };
    globalThis.__bilioptSubtitleDeps = {
      target: () => 'zh-CN',
      autoBilingual: () => true,
      aiSource: () => 'asr',
      asrUrl: () => 'http://127.0.0.1:8091',
      resolveIds: async () => ({ bvid: 'BV1asyncjob1', aid: '300', cid: 445566 }),
      wbiSigned: async () => ({ code: 0, data: { subtitle: { subtitles: [] } } }),
      audioUrls: async () => ['https://cdn1.bilivideo.com/a.m4s', 'https://cdn2.bilivideo.com/a.m4s'],
      asrStartJob: async (endpoint, payload) => {
        startPayload = { endpoint, payload };
        return { ok: true, status: 202, data: { job_id: 'job_abc123', status: 'downloading' } };
      },
      asrPollJob: async (endpoint, jobId) => {
        pollCount++;
        assert.strictEqual(jobId, 'job_abc123');
        if (pollCount === 1) return { ok: true, status: 200, data: { status: 'downloading' } };
        return {
          ok: true,
          status: 200,
          data: {
            status: 'done',
            language: 'ja',
            dur: 4,
            segments: [{ start: 0, end: 2, text: '東京大学' }]
          }
        };
      },
      translate: async (texts, target, opts) => {
        trOptsSeen = { texts, target, opts };
        return texts.map(() => ({ translated: '东京大学' }));
      },
      persistMode() {},
      video: () => ({ currentTime: 0.5 })
    };
    try {
      SD.init({ bvid: 'BV1asyncjob1', cid: 445566, mode: 'off' });
      await SD.manualRead();
      await new Promise(r => setTimeout(r, 1750));
      assert.ok(startPayload, '应调用 deps.asrStartJob');
      assert.strictEqual(startPayload.payload.urls.length, 2, '应透传候选音轨列表');
      assert.ok(pollCount >= 2, '应轮询直至 done');
      assert.ok(trOptsSeen, '应对日文纯汉字句调用 translate');
      assert.strictEqual(trOptsSeen.opts.sourceLang, 'ja');
      assert.strictEqual(trOptsSeen.opts.contextMode, true);
      assert.strictEqual(SD.state.lang, 'non-zh');
      assert.strictEqual(SD.state.merged[0].ai, '东京大学');
    } finally {
      globalThis.location = prevLocation;
    }
  });

  await check('appendAsrCues 在 langHint=ja 时翻译纯汉字日文句并透传 sourceLang', async () => {
    let seen = null;
    globalThis.__bilioptSubtitleDeps = {
      target: () => 'zh-CN',
      autoBilingual: () => true,
      translate: async (texts, target, opts) => {
        seen = { texts, target, opts };
        return texts.map(() => ({ translated: '没关系' }));
      },
      video: () => ({ currentTime: 0 })
    };
    SD.resetVideoState();
    SD.appendAsrCues([{ from: 0, to: 2, text: '大丈夫' }], 'ja');
    await new Promise(r => setTimeout(r, 20));
    assert.ok(seen, '应调用 translate');
    assert.deepStrictEqual(seen.texts, ['大丈夫']);
    assert.strictEqual(seen.opts.sourceLang, 'ja');
    assert.strictEqual(seen.opts.contextMode, true);
    assert.strictEqual(SD.state.merged[0].ai, '没关系');
  });

  await check('ensureReadToolbar 在播单页 .video-toolbar-container 下可成功挂载', () => {
    const inserted = [];
    const makeEl = (tag) => ({
      tagName: String(tag || 'DIV').toUpperCase(),
      className: '',
      textContent: '',
      title: '',
      attrs: {},
      children: [],
      parentNode: null,
      isConnected: true,
      style: {},
      classList: { toggle() {}, add() {}, contains() { return false; } },
      setAttribute(k, v) { this.attrs[k] = v; },
      appendChild(child) { child.parentNode = this; this.children.push(child); return child; },
      insertBefore(child, ref) { child.parentNode = this; this.children.push(child); inserted.push(child); return child; },
      querySelector() { return null; },
      addEventListener() {},
      closest() { return null; }
    });
    const host = makeEl('div');
    const bar = {
      querySelector(sel) {
        if (sel === '.video-toolbar-left') return host;
        return null;
      }
    };
    globalThis.document = {
      documentElement: { dataset: {} },
      querySelector(sel) {
        if (sel === '#arc_toolbar_report') return null;
        if (sel === '.video-toolbar-container') return bar;
        return null;
      },
      createElement: makeEl,
      createElementNS: (_, tag) => makeEl(tag)
    };
    const ok = SD.ensureReadToolbar();
    assert.strictEqual(ok, true, '无 #arc_toolbar_report 时应兼容 .video-toolbar-container');
    assert.ok(host.children.length >= 1, '应把读视频/CC 按钮挂载到 .video-toolbar-left');
  });

  await check('manualRead 跳过并丢弃稀疏毒缓存（如 274s 仅 1 条 "You"）重新发起 ASR', async () => {
    const store = new Map();
    const staleKey = 'biliopt.asr.BV1sparse1.555666';
    store.set(staleKey, JSON.stringify({
      dur: 274,
      language: 'en',
      at: Date.now(),
      segs: [{ start: 0.74, end: 2.74, text: 'You' }]
    }));
    let started = false;
    const prevLocation = globalThis.location;
    globalThis.location = { origin: 'https://www.bilibili.com' };
    globalThis.localStorage = {
      get length() { return store.size; },
      key(i) { return Array.from(store.keys())[i] || null; },
      getItem(k) { return store.has(k) ? store.get(k) : null; },
      setItem(k, v) { store.set(k, v); },
      removeItem(k) { store.delete(k); }
    };
    globalThis.document = {
      documentElement: { dataset: {} },
      querySelector() { return null; },
      createElement() { return { style: {}, classList: { toggle() {}, add() {}, contains() { return false; } }, querySelector() { return null; }, addEventListener() {}, appendChild() {}, isConnected: true }; }
    };
    globalThis.__bilioptSubtitleDeps = {
      target: () => 'zh-CN',
      autoBilingual: () => true,
      aiSource: () => 'asr',
      asrUrl: () => 'http://127.0.0.1:8091',
      resolveIds: async () => ({ bvid: 'BV1sparse1', aid: '111', cid: 555666 }),
      wbiSigned: async () => ({ code: 0, data: { subtitle: { subtitles: [] } } }),
      audioUrls: async () => ['https://cdn.bilivideo.com/song.m4s'],
      asrStartJob: async () => {
        started = true;
        return { ok: true, status: 202, data: { job_id: 'job_fresh', status: 'downloading' } };
      },
      asrPollJob: async () => ({
        ok: true,
        status: 200,
        data: {
          status: 'done',
          language: 'ja',
          dur: 274,
          segments: [
            { start: 19, end: 29, text: 'ずっと明日へと美しい時を' },
            { start: 29, end: 34, text: '人を忘れていく' },
            { start: 34, end: 40, text: '心が戦ってた' }
          ]
        }
      }),
      translate: async (texts) => texts.map(t => ({ translated: '译:' + t })),
      persistMode() {},
      video: () => ({ currentTime: 20 })
    };
    try {
      SD.init({ bvid: 'BV1sparse1', cid: 555666, mode: 'off' });
      await SD.manualRead();
      await new Promise(r => setTimeout(r, 80));
      assert.strictEqual(started, true, '应跳过旧毒缓存并重新调用 asrStartJob');
      assert.strictEqual(SD.state.cues.length, 3, '应写入新识别的 3 条字幕');
      assert.strictEqual(SD.state.lang, 'non-zh');
    } finally {
      globalThis.location = prevLocation;
    }
  });

  await check('isMusicTitle 与歌曲模式：向 ASR 传 isMusic=true、处理 separating 状态并向 translate 传歌名', async () => {
    assert.strictEqual(SD.isMusicTitle('Ave Mujica - 天球(そら)のMúsica (Official Music Video)'), true);
    assert.strictEqual(SD.isMusicTitle('【释怀了】天球のMúsica中文填词'), true);
    assert.strictEqual(SD.isMusicTitle('優里 『ドライフラワー』THE FIRST TAKE'), true);
    assert.strictEqual(SD.isMusicTitle('【VTuber】神回歌枠まとめ'), true);
    assert.strictEqual(SD.isMusicTitle('ボカロ新曲 PV'), true);
    assert.strictEqual(SD.isMusicTitle('アニメ主題歌 Full Ver.'), true);
    assert.strictEqual(SD.isMusicTitle('如何配置本地 Python 环境'), false);

    let startPayload = null;
    let pollIdx = 0;
    let seenTrOpts = null;
    const prevLocation = globalThis.location;
    globalThis.location = { origin: 'https://www.bilibili.com' };
    globalThis.localStorage = { length: 0, key() { return null; }, getItem() { return null; }, setItem() {}, removeItem() {} };
    globalThis.document = {
      documentElement: { dataset: {} },
      querySelector() { return null; },
      createElement() { return { style: {}, classList: { toggle() {}, add() {}, contains() { return false; } }, querySelector() { return null; }, addEventListener() {}, appendChild() {}, isConnected: true }; }
    };
    globalThis.__bilioptSubtitleDeps = {
      videoMeta: () => ({ title: 'Ave Mujica - 天球(そら)のMúsica (Official Music Video)', author: 'MyGO_AveMujica' }),
      target: () => 'zh-CN',
      autoBilingual: () => true,
      aiSource: () => 'asr',
      asrUrl: () => 'http://127.0.0.1:8091',
      resolveIds: async () => ({ bvid: 'BV1music123', aid: '900', cid: 778899 }),
      wbiSigned: async () => ({ code: 0, data: { subtitle: { subtitles: [] } } }),
      audioUrls: async () => ['https://cdn.bilivideo.com/mv.m4s'],
      asrStartJob: async (endpoint, payload) => {
        startPayload = payload;
        return { ok: true, status: 202, data: { job_id: 'job_music', status: 'downloading' } };
      },
      asrPollJob: async () => {
        pollIdx++;
        if (pollIdx === 1) return { ok: true, status: 200, data: { status: 'separating' } };
        return {
          ok: true, status: 200,
          data: {
            status: 'done', language: 'ja', dur: 280, vocal_separated: true,
            segments: [
              { start: 30, end: 37, text: '時は人を忘れてく' },
              { start: 47, end: 52, text: '嘘も真実も' },
              { start: 53, end: 57, text: '弱さなのかもしれない' }
            ]
          }
        };
      },
      translate: async (texts, target, opts) => {
        seenTrOpts = opts;
        return texts.map(t => ({ translated: '歌译:' + t }));
      },
      persistMode() {},
      video: () => ({ currentTime: 35 })
    };
    try {
      SD.init({ bvid: 'BV1music123', cid: 778899, mode: 'off' });
      await SD.manualRead();
      await new Promise(r => setTimeout(r, 1700));
      assert.strictEqual(startPayload.isMusic, true, 'MV 标题应传 isMusic=true');
      assert.strictEqual(seenTrOpts.isMusic, true, '翻译应传 isMusic=true');
      assert.ok(seenTrOpts.videoTitle.includes('Ave Mujica'), '翻译应传作品标题');
    } finally {
      globalThis.location = prevLocation;
    }
  });

  await check('finalizeCues 单批翻译失败时自动以 engine=google 重试，后续批次不中断', async () => {
    const calls = [];
    globalThis.localStorage = { length: 0, key() { return null; }, getItem() { return null; }, setItem() {}, removeItem() {} };
    globalThis.document = {
      documentElement: { dataset: {} },
      querySelector() { return null; },
      createElement() { return { style: {}, classList: { toggle() {}, add() {}, contains() { return false; } }, querySelector() { return null; }, addEventListener() {}, appendChild() {}, isConnected: true }; }
    };
    globalThis.__bilioptSubtitleDeps = {
      videoMeta: () => ({ title: 'Test MV', author: 'A' }),
      target: () => 'zh-CN',
      autoBilingual: () => true,
      translate: async (texts, target, opts) => {
        calls.push({ n: texts.length, engine: opts && opts.engine });
        if (calls.length === 1) throw new Error('simulated timeout');
        return texts.map(t => ({ translated: '译:' + t }));
      },
      persistMode() {},
      video: () => ({ currentTime: 0 })
    };
    const cues = Array.from({ length: 12 }, (_, i) => ({ from: i * 2, to: i * 2 + 1.5, text: 'あいう' + i }));
    await SD.finalizeCues(cues, 'ja', 'asr', null, { skipCache: true });
    assert.strictEqual(calls.length, 3, '第 1 批失败应重试 1 次，加上第 2 批共 3 次');
    assert.strictEqual(calls[1].engine, 'google', '重试应强制回退 engine=google');
    assert.strictEqual(SD.state.merged[0].ai, '译:あいう0');
    assert.strictEqual(SD.state.merged[11].ai, '译:あいう11');
  });

  await check('粤语字幕检测：口语粤语判为 non-zh 并传 sourceLang=yue，纯书面语歌词/普通话保持 zh', async () => {
    assert.strictEqual(SD.detectCuesLanguage([
      { text: '佢尋日俾老細炒咗魷魚，依家大鑊啦。' },
      { text: '點解你成日喺度hea，唔返工㗎？' }
    ], 'yue'), 'non-zh');
    assert.strictEqual(SD.detectCuesLanguage([
      { text: '佢尋日俾老細炒咗魷魚，依家大鑊啦。' },
      { text: '點解你成日喺度hea，唔返工㗎？' }
    ], 'zh'), 'non-zh', '误标为 zh 的强粤语口语也应识别为 non-zh');
    assert.strictEqual(SD.detectCuesLanguage([
      { text: '细雨带风湿透黄昏的街道' },
      { text: '原谅我这一生不羁放纵爱自由' }
    ], 'yue'), 'zh', '纯书面语经典粤语歌词不应被强制翻成英文');
    assert.strictEqual(SD.detectCuesLanguage([
      { text: '今天天气真好，我们去吃火锅吧。' },
      { text: '老板说今天不用加班，早点下班。' }
    ], 'zh'), 'zh', '纯普通话保持 zh');
    assert.strictEqual(SD.isMusicTitle('经典老歌MTV（粤语篇）'), true);
    assert.strictEqual(SD.isMusicTitle('精选80首经典粤语老歌'), true);

    let seenOpts = null;
    globalThis.localStorage = { length: 0, key() { return null; }, getItem() { return null; }, setItem() {}, removeItem() {} };
    globalThis.document = {
      documentElement: { dataset: {} },
      querySelector() { return null; },
      createElement() { return { style: {}, classList: { toggle() {}, add() {}, contains() { return false; } }, querySelector() { return null; }, addEventListener() {}, appendChild() {}, isConnected: true }; }
    };
    globalThis.__bilioptSubtitleDeps = {
      videoMeta: () => ({ title: '经典粤语老歌 MV', author: 'UP' }),
      target: () => 'zh-CN',
      autoBilingual: () => true,
      translate: async (texts, target, opts) => {
        seenOpts = opts;
        return texts.map(() => ({ translated: '他昨天被老板炒鱿鱼了，现在大事不妙了。' }));
      },
      persistMode() {},
      video: () => ({ currentTime: 0 })
    };
    await SD.finalizeCues([
      { from: 0, to: 3, text: '佢尋日俾老細炒咗魷魚，依家大鑊啦。' },
      { from: 3, to: 6, text: '點解你成日喺度hea，唔返工㗎？' }
    ], 'zh', 'asr', null, { skipCache: true });
    assert.strictEqual(seenOpts.sourceLang, 'yue', '粤语口语应透传 sourceLang=yue');
  });

  await check('闽南语 / 台语字幕检测：自动识别并透传 sourceLang=nan，不误伤普通话', async () => {
    assert.strictEqual(SD.isHokkienText('母湯按呢啦，我今仔日巴豆妖甲袂振袂動。'), true);
    assert.strictEqual(SD.isHokkienText('今天天气真好，我们去吃火锅吧。'), false);
    assert.strictEqual(SD.detectCuesLanguage([
      { text: '母湯按呢啦，我今仔日巴豆妖甲袂振袂動。' },
      { text: '逐家早安！毋免拍謝啦！' }
    ], 'nan'), 'non-zh');
    assert.strictEqual(SD.detectCuesLanguage([
      { text: '母湯按呢啦，我今仔日巴豆妖甲袂振袂動。' },
      { text: '逐家早安！毋免拍謝啦！' }
    ], 'zh'), 'non-zh', '误标为 zh 的强闽南语也应识别为 non-zh');
    assert.strictEqual(SD.isMusicTitle('经典台语歌 浪子回头 MV'), true);

    let seenOpts = null;
    globalThis.__bilioptSubtitleDeps = {
      videoMeta: () => ({ title: '台语歌 浪子回头', author: 'UP' }),
      target: () => 'zh-CN',
      autoBilingual: () => true,
      translate: async (texts, target, opts) => {
        seenOpts = opts;
        return texts.map(() => ({ translated: '千万别这样啦，我今天肚子饿得动弹不得。' }));
      },
      persistMode() {},
      video: () => ({ currentTime: 0 })
    };
    await SD.finalizeCues([
      { from: 0, to: 3, text: '母湯按呢啦，我今仔日巴豆妖甲袂振袂動。' },
      { from: 3, to: 6, text: '逐家早安！毋免拍謝啦！' }
    ], 'zh', 'asr', null, { skipCache: true });
    assert.strictEqual(seenOpts.sourceLang, 'nan', '闽南语口语应透传 sourceLang=nan');
  });

  SD.resetVideoState();
  console.log('\n' + (process.exitCode ? '❌ 有测试失败' : '✅ 全部通过') + '（' + passed + ' 项）');
}

run();
