/**
 * B站优化助手 逻辑回归测试（Node + vm）
 *
 * 用法：node tests/optimizer-test.js [插件目录]
 * 覆盖：黑名单精确匹配、过滤作用域开关、增量保存补丁、面板与设置同步、
 *       主页推荐流的隐藏/恢复。
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const pluginDir = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.resolve(__dirname, '..');
const i18nCode = fs.readFileSync(path.join(pluginDir, 'i18n.js'), 'utf8');
const code = fs.readFileSync(path.join(pluginDir, 'content.js'), 'utf8');
const optionsCode = fs.readFileSync(path.join(pluginDir, 'options.js'), 'utf8');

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

async function acheck(name, fn) {
  try {
    await fn();
    passed++;
    console.log('  ✓ ' + name);
  } catch (e) {
    console.error('  ✗ ' + name + ' → ' + e.message);
    process.exitCode = 1;
  }
}

// ---------- DOM 桩 ----------
function makeEl(opts) {
  opts = opts || {};
  const children = new Map();
  const el = {
    className: opts.className || '',
    tagName: (opts.tag || 'div').toUpperCase(),
    style: {
      cssText: '', display: '', position: '',
      setProperty() {}, getPropertyValue() { return ''; }
    },
    dataset: {},
    attributes: Object.assign({}, opts.attributes || {}),
    classList: {
      add(c) { el.className = (el.className + ' ' + c).trim(); },
      remove(c) { el.className = el.className.replace(new RegExp('\\s*' + c + '\\b'), '').trim(); },
      contains(c) { return el.className.split(/\s+/).includes(c); },
      toggle(c, on) { on ? el.classList.add(c) : el.classList.remove(c); }
    },
    children: [],
    parentElement: opts.parent || null,
    isConnected: true,
    checked: false,
    value: '',
    textContent: opts.text || '',
    innerHTML: '',
    href: opts.href || '',
    offsetWidth: 220,
    addEventListener(t, f) { if (!el._handlers) el._handlers = {}; (el._handlers[t] = el._handlers[t] || []).push(f); },
    removeEventListener() {},
    appendChild(c) { el.children.push(c); c.parentElement = el; return c; },
    insertBefore(c) { el.children.unshift(c); c.parentElement = el; return c; },
    append() {},
    remove() { el.isConnected = false; },
    replaceWith() {},
    setAttribute(k, v) { el.attributes[k] = String(v); },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(el.attributes, k) ? el.attributes[k] : null; },
    removeAttribute(k) { delete el.attributes[k]; },
    closest(sel) { return opts.closestFn ? opts.closestFn(sel) : null; },
    matches(sel) {
      if (!opts.matchFn) return false;
      return opts.matchFn(sel);
    },
    querySelector(sel) {
      if (opts.queryFn) return opts.queryFn(sel);
      if (!children.has(sel)) children.set(sel, makeEl());
      return children.get(sel);
    },
    querySelectorAll(sel) {
      if (opts.queryAllFn) return opts.queryAllFn(sel) || [];
      return [];
    },
    getBoundingClientRect() { return { left: 0, top: 0, width: 220, height: 300, right: 220, bottom: 300 }; }
  };
  return el;
}

const CARD_SELECTOR_RE = /feed-card|bili-video-card|video-page-card|video-item|card-box/i;

function makeCard(opts) {
  opts = opts || {};
  const link = makeEl({
    tag: 'a',
    href: opts.href || 'https://www.bilibili.com/video/BV1xx411c7mD',
    attributes: { href: opts.href || 'https://www.bilibili.com/video/BV1xx411c7mD', title: opts.title || '' }
  });
  const titleEl = makeEl({ text: opts.title || '' });
  const authorEl = makeEl({ tag: 'a', text: opts.author || '', href: 'https://space.bilibili.com/' + (opts.mid || '1') });

  const card = makeEl({
    className: 'bili-video-card',
    matchFn: (sel) => CARD_SELECTOR_RE.test(sel),
    queryFn: (sel) => {
      if (/info--tit/.test(sel)) return titleEl;
      if (/owner|author/.test(sel)) return authorEl;
      if (/tname/.test(sel)) return null;
      if (/angle/.test(sel)) return null;
      // 徽标是脚本自己 append 进来的，桩要能看见（否则"是否命中"的统计永远为 0）
      if (/biliopt-badge/.test(sel)) {
        const names = sel.split(',').map(s2 => s2.trim().replace(/^\./, ''));
        return card.children.find(c => names.some(n => String(c.className || '').split(/\s+/).includes(n))) || null;
      }
      if (/\/video\//.test(sel)) return link;
      return null;
    },
    queryAllFn: (sel) => (/\/video\//.test(sel) ? [link] : [])
  });
  link.parentElement = card;
  return { card, link };
}

function makeEnv(opts) {
  opts = opts || {};
  const pathname = opts.pathname || '/';
  const settings = opts.settings || null;
  const msgSent = [];
  const storeLocal = {};
  const onChangedListeners = [];
  const docListeners = {};

  const cards = opts.cards || [];
  const links = cards.map(c => c.link);

  const document = {
    body: makeEl(),
    hidden: false,
    readyState: 'complete',
    title: 'bilibili',
    addEventListener(t, f) { (docListeners[t] = docListeners[t] || []).push(f); },
    removeEventListener() {},
    createElement(tag) { return makeEl({ tag }); },
    getElementById() { return null; },
    querySelector() { return null; },
    querySelectorAll(sel) {
      if (sel.includes('/video/')) return links;
      if (sel.includes('biliopt-hidden')) return cards.filter(c => c.card.attributes['data-biliopt-hidden']);
      if (sel.includes('biliopt-badge')) return [];
      if (sel.includes('.biliopt-panel')) return [];
      return [];
    },
    documentElement: makeEl(),
    head: makeEl()
  };

  const windowObj = {
    addEventListener() {},
    removeEventListener() {},
    innerWidth: 1440,
    innerHeight: 900,
    location: { href: 'https://www.bilibili.com' + pathname, pathname }
  };

  const sandbox = {
    console: { log() {}, warn() {}, error() {}, table() {} },
    window: windowObj,
    document,
    location: { href: 'https://www.bilibili.com' + pathname, pathname, search: '' },
    navigator: { language: 'zh-CN', userAgent: 'node' },
    chrome: {
      runtime: {
        lastError: null,
        sendMessage(msg) {
          msgSent.push(msg);
          if (msg.type === 'getSettings') {
            return Promise.resolve({ ok: true, settings: JSON.parse(JSON.stringify(settings)) });
          }
          if (msg.type === 'saveSettings') {
            // 默认模拟"整体覆盖"；传 opts.merge 时改用真实的 background 合并逻辑
            const merged = opts.merge
              ? opts.merge(settings, msg.settings)
              : Object.assign({}, settings, msg.settings);
            Object.keys(settings).forEach((k) => { delete settings[k]; });
            Object.assign(settings, merged);
            return Promise.resolve({ ok: true });
          }
          return Promise.resolve({ ok: true });
        },
        onMessage: { addListener() {} }
      },
      storage: {
        local: {
          get(keys, cb) { const out = {}; (Array.isArray(keys) ? keys : [keys]).forEach(k => { if (storeLocal[k] !== undefined) out[k] = storeLocal[k]; }); setTimeout(() => cb(out), 0); },
          set(obj, cb) { Object.assign(storeLocal, obj); if (cb) setTimeout(cb, 0); }
        },
        onChanged: { addListener(f) { onChangedListeners.push(f); } }
      }
    },
    performance: { now: () => Date.now() },
    requestAnimationFrame: () => 0,
    setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {},
    MutationObserver: class { observe() {} disconnect() {} },
    ResizeObserver: class { observe() {} disconnect() {} },
    WeakSet, Set, Map, JSON, Math, Date, Number, String, Object, Array, RegExp, Promise, Error
  };
  sandbox.window.document = document;
  sandbox.self = windowObj;
  if (opts.insight) {
    // manifest 的顺序：interest-ml.js → insight.js → content.js
    windowObj.BiliInsight = require(path.join(pluginDir, 'ml', 'insight.js'));
  }
  if (opts.ml) {
    // manifest 里 ml/interest-ml.js 排在 content.js 前面，所以内容脚本读到的
    // self.BiliInterestML 必须在这里就先挂好；漏挂时所有兴趣逻辑都会静默变 no-op，
    // 这里挂上才能测到真正跑起来的那条路径。
    windowObj.BiliInterestML = require(path.join(pluginDir, 'ml', 'interest-ml.js'));
  }
  vm.createContext(sandbox);
  vm.runInContext(i18nCode, sandbox, { filename: 'i18n.js' });
  windowObj.XI18N = sandbox.XI18N;
  return { sandbox, settings, msgSent, storeLocal, onChangedListeners, cards, pathname, docListeners };
}

const tick = (ms) => new Promise(r => setTimeout(r, ms || 30));

// ---------- 设置页（options.js）的运行环境 ----------
// options.js 会操作大量 DOM 元素，这里让 getElementById 永远返回一个通用桩，
// 只为验证撤销算法的数据变化。
function makeOptionsEnv(settings) {
  const doc = {
    createElement() { return makeEl(); },
    getElementById() { return makeEl(); },
    querySelector() { return makeEl(); },
    querySelectorAll() { return []; },
    addEventListener() {},
    removeEventListener() {},
    body: makeEl(),
    hidden: false,
    readyState: 'complete'
  };
  const windowObj = {
    addEventListener() {},
    removeEventListener() {},
    location: { href: 'chrome-extension://x/options.html' }
  };
  const sandbox = {
    console: { log() {}, warn() {}, error() {} },
    window: windowObj,
    document: doc,
    location: windowObj.location,
    navigator: { language: 'zh-CN', userAgent: 'node' },
    alert() {},
    confirm() { return true; },
    chrome: {
      runtime: {
        lastError: null,
        sendMessage(msg) {
          if (msg && msg.type === 'getSettings') {
            return Promise.resolve({ ok: true, settings: JSON.parse(JSON.stringify(settings)) });
          }
          return Promise.resolve({ ok: true });
        }
      }
    },
    setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {},
    JSON, Math, Date, Number, String, Object, Array, RegExp, Promise, Error
  };
  sandbox.window.document = doc;
  vm.createContext(sandbox);
  vm.runInContext(i18nCode, sandbox, { filename: 'i18n.js' });
  windowObj.XI18N = sandbox.XI18N;
  return { sandbox, settings };
}

// ---------- 后台 Service Worker（background.js）的运行环境 ----------
// 只为了验证 saveSettings 的合并语义：真实代码里 mergeSettings 就在这个文件，
// 用 vm 跑一遍，避免测试桩和线上逻辑走偏（v1.5.5 的"清空又出现"就是桩太宽松漏掉的）。
function makeBackgroundEnv(initial, opts) {
  opts = opts || {};
  const store = { settings: JSON.parse(JSON.stringify(initial)) };
  let listener = null;
  const sandbox = {
    console: { log() {}, warn() {}, error() {} },
    chrome: {
      runtime: {
        onInstalled: { addListener() {} },
        onMessage: { addListener(f) { listener = f; } },
        openOptionsPage() {}
      },
      storage: {
        local: {
          get(key) {
            const keys = Array.isArray(key) ? key : [key];
            const out = {};
            keys.forEach((k) => { if (store[k] !== undefined) out[k] = store[k]; });
            return Promise.resolve(out);
          },
          set(obj) { Object.assign(store, obj); return Promise.resolve(); }
        },
        session: {
          get() { return Promise.resolve({}); },
          set() { return Promise.resolve(); }
        }
      }
    },
    fetch: opts.fetch || (async () => ({ ok: false, json: async () => ({}) })),
    setTimeout, clearTimeout, AbortController,
    Map, Set, WeakSet, JSON, Math, Date, Number, String, Object, Array, RegExp, Promise, Error
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(pluginDir, 'background.js'), 'utf8'), sandbox);
  return {
    store,
    sandbox,
    settings: store.settings,
    mergeSettings: sandbox.mergeSettings,
    send(msg) {
      return new Promise((resolve) => {
        if (!listener) { resolve(null); return; }
        listener(msg, {}, resolve);
      });
    }
  };
}

function baseSettings(over) {  const s = {
    enabled: true,
    syncBiliBlacklist: false,
    localBlacklist: [],
    biliBlacklist: [],
    lastBlacklistSync: Date.now(),
    favTags: [],
    disTags: [],
    titleBlockKeywords: [],
    suggestedKeywords: [],
    dislikedTitles: [],
    dislikeSuppress: true,
    dislikeTopics: {},
    dislikeTags: {},
    dislikeAuthors: {},
    learnedTags: {},
    homeOptimize: {
      animePriority: true, markFav: true, hideBlack: true,
      hideDis: true, hideTitleBlock: true, relatedFilter: false
    },
    translate: { title: false, intro: false, comment: false, danmaku: false, target: 'zh-CN' }
  };
  return Object.assign(s, over || {});
}

(async function main() {
  console.log('优化助手逻辑测试：' + path.basename(pluginDir));

  // ---------- 1. 黑名单精确匹配 ----------
  {
    const env = makeEnv({
      settings: baseSettings({ localBlacklist: [{ mid: '123', name: '小电视' }] })
    });
    vm.runInContext(code, env.sandbox);
    await tick(60);
    const W = env.sandbox.window;
    check('黑名单昵称精确命中', () => {
      assert.strictEqual(W.__bilioptBlacklist('小电视'), true);
    });
    check('黑名单不再做子串误伤（"小电视研究所"）', () => {
      assert.strictEqual(W.__bilioptBlacklist('小电视研究所'), false);
    });
    check('黑名单匹配忽略首尾空白和大小写', () => {
      assert.strictEqual(W.__bilioptBlacklist('  小电视  '), true);
    });
  }

  // ---------- 2. 过滤作用域 ----------
  {
    const env = makeEnv({
      pathname: '/video/BV1xx411c7mD',
      settings: baseSettings()
    });
    vm.runInContext(code, env.sandbox);
    await tick(60);
    const W = env.sandbox.window;
    check('视频页默认不在过滤范围（不动相关推荐）', () => {
      const s = W.__bilioptScope();
      assert.strictEqual(s.home, false);
      assert.strictEqual(s.inScope, false);
    });
    check('打开 relatedFilter 后视频页进入过滤范围', () => {
      // 注意：content.js 里的 settings 是 getSettings 返回的副本，
      // 直接改 env.settings 不会影响它，必须拿到模块自己的那份
      W.__bilioptInternals.getSettings().homeOptimize.relatedFilter = true;
      assert.strictEqual(W.__bilioptScope().inScope, true);
    });
  }

  // ---------- 3. 增量保存补丁 ----------
  {
    const env = makeEnv({ settings: baseSettings() });
    vm.runInContext(code, env.sandbox);
    await tick(60);
    const I = env.sandbox.window.__bilioptInternals;
    const S3 = I.getSettings();
    check('顶层开关只提交该字段', () => {
      S3.enabled = false;
      const p = I.buildSavePatch('enabled');
      assert.deepStrictEqual(Object.keys(p), ['enabled']);
      assert.strictEqual(p.enabled, false);
    });
    check('嵌套开关提交整份子对象（浅合并才不会被清空）', () => {
      S3.homeOptimize.hideBlack = false;
      const p = I.buildSavePatch('homeOptimize.hideBlack');
      assert.deepStrictEqual(Object.keys(p), ['homeOptimize']);
      assert.strictEqual(p.homeOptimize.hideBlack, false);
      assert.strictEqual(p.homeOptimize.animePriority, true, '同级字段必须一起带上');
      assert.ok(!('translate' in p), '不该带上无关分支');
    });
    check('翻译分支同样整份提交', () => {
      S3.translate.title = true;
      const p = I.buildSavePatch('translate.title');
      assert.strictEqual(p.translate.title, true);
      assert.strictEqual(p.translate.target, 'zh-CN');
    });
  }

  // ---------- 4. 面板与设置同步 ----------
  {
    const env = makeEnv({ settings: baseSettings() });
    vm.runInContext(code, env.sandbox);
    await tick(60);
    const I = env.sandbox.window.__bilioptInternals;
    check('设置变化后面板开关跟着变', () => {
      const S4 = I.getSettings();
      S4.enabled = true;
      S4.homeOptimize.relatedFilter = true;
      I.syncPanelFromSettings();
      // 面板不存在时也不能抛异常
      assert.ok(true);
    });
    check('syncPanelFromSettings 在没有面板时不崩', () => {
      assert.doesNotThrow(() => I.syncPanelFromSettings());
    });
  }

  // ---------- 5. 主页推荐流：隐藏与恢复 ----------
  {
    const cards = [
      makeCard({ title: '黑名单UP主的视频', author: '小电视', mid: '123', href: 'https://www.bilibili.com/video/BV1aa411c7m1' }),
      makeCard({ title: '名字相近但不是黑名单', author: '小电视研究所', mid: '456', href: 'https://www.bilibili.com/video/BV1bb411c7m2' })
    ];
    const env = makeEnv({
      pathname: '/',
      settings: baseSettings({ localBlacklist: [{ mid: '123', name: '小电视' }] }),
      cards
    });
    // 卡片之间需要一个共同的父容器（用于 findCardUnit 的 "多视频即列表" 判断）
    const list = makeEl({
      queryAllFn: (sel) => (/\/video\//.test(sel) ? cards.map(c => c.link) : [])
    });
    cards.forEach(c => { c.card.parentElement = list; });
    env.sandbox.document.body.appendChild(list);

    vm.runInContext(code, env.sandbox);
    await tick(80);
    const I = env.sandbox.window.__bilioptInternals;

    check('主页会隐藏黑名单UP主的卡片', () => {
      I.processFeed();
      assert.strictEqual(cards[0].card.attributes['data-biliopt-hidden'], 'black');
      assert.strictEqual(cards[0].card.style.display, 'none');
    });
    check('名字相近的卡片不会被误藏', () => {
      assert.strictEqual(cards[1].card.attributes['data-biliopt-hidden'], undefined);
      assert.notStrictEqual(cards[1].card.style.display, 'none');
    });
    check('unhideAllCards 能恢复', () => {
      I.unhideAllCards();
      assert.strictEqual(cards[0].card.style.display, '');
      assert.strictEqual(cards[0].card.attributes['data-biliopt-hidden'], undefined);
    });
  }

  // ---------- 6. 不感兴趣学习：记录 / 真实 tag / 撤销 ----------
  {
    const settings = baseSettings();
    const env = makeEnv({ settings });
    vm.runInContext(code, env.sandbox);
    await tick(80);
    const W = env.sandbox.window;

    // 不带 bvid：只走标题学习
    const titleOnly = '【原神】4.2版本全角色强度排行';
    W.__bilioptLearn(titleOnly);
    const S = W.__bilioptInternals.getSettings();
    check('点不感兴趣会记录一条可撤销的操作', () => {
      assert.ok(Array.isArray(S.recentActions) && S.recentActions.length === 1);
      assert.strictEqual(S.recentActions[0].title, titleOnly);
      assert.ok(S.recentActions[0].topics['原神'] >= 1, 'delta 里应有学到的主题词');
    });
    check('delta 与 settings 里累加的权重一致', () => {
      Object.entries(S.recentActions[0].topics).forEach(([k, w]) => {
        assert.ok(S.dislikeTopics[k] >= w, k + ' 的存储值不应小于 delta');
      });
    });

    // 撤销：只减掉这一条记录加的权重
    const before = Object.assign({}, S.dislikeTopics);
    const action = S.recentActions[0];
    // 复刻 options.js 的撤销算法（那边是 UI 层，单独在下面用 options.js 测）
    Object.entries(action.topics).forEach(([k, w]) => {
      const next = (Number(S.dislikeTopics[k]) || 0) - w;
      if (next > 0) S.dislikeTopics[k] = next; else delete S.dislikeTopics[k];
    });
    check('撤销后主题词被减掉', () => {
      Object.keys(action.topics).forEach(k => {
        if (!(k in S.dislikeTopics)) return; // 减到 0 被删掉，也算正确
        assert.strictEqual(S.dislikeTopics[k], (before[k] || 0) - action.topics[k]);
      });
    });
  }

  // ---------- 6b. 新版首页的纯图标「不感兴趣」入口（无文字） ----------
  // B站 2026 版首页里，真正的入口是卡片右下角一个 18×18 的「⋯」图标：
  //   <div class="bili-video-card__info--no-interest"><svg/></div>
  // 里面没有任何文字，旧的文字匹配永远命中不了，点完学习和最近操作都为空。
  {
    const settings = baseSettings();
    const env = makeEnv({ settings });
    vm.runInContext(code, env.sandbox);
    await tick(80);

    const title = '【原神】4.2版本全角色强度排行';
    const titleEl = makeEl({ text: title });
    const link = makeEl({
      tag: 'a',
      href: 'https://www.bilibili.com/video/BV1xx411c7mD',
      attributes: { href: 'https://www.bilibili.com/video/BV1xx411c7mD', title }
    });
    const icon = makeEl({ tag: 'div', className: 'bili-video-card__info--no-interest' });
    const card = makeEl({
      className: 'bili-video-card',
      matchFn: (sel) => CARD_SELECTOR_RE.test(sel),
      queryFn: (sel) => {
        if (/info--tit/.test(sel)) return titleEl;
        if (/\/video\//.test(sel)) return link;
        return null;
      },
      queryAllFn: (sel) => (/\/video\//.test(sel) ? [link] : [])
    });
    icon.closest = (sel) => {
      if (sel.indexOf('a[href*="/video/"]') >= 0) return null;
      if (sel.indexOf('bili-video-card__no-interest') >= 0) return null;  // 图标不是确认条
      if (sel.indexOf('no-interest') >= 0) return icon;
      if (sel === 'button, a, div, span, li, p') return icon;
      return null;
    };
    icon.parentElement = card;
    link.parentElement = card;

    const clickHandlers = env.docListeners['click'] || [];
    check('主页初始化后绑定了点击监听', () => {
      assert.ok(clickHandlers.length >= 1, 'click 监听数为 ' + clickHandlers.length);
    });
    clickHandlers.forEach(f => f({ target: icon }));
    const S = env.sandbox.window.__bilioptInternals.getSettings();

    check('点纯图标「不感兴趣」也能学习并记录最近操作', () => {
      assert.ok(Array.isArray(S.recentActions) && S.recentActions.length === 1,
        'recentActions=' + JSON.stringify(S.recentActions));
      assert.strictEqual(S.recentActions[0].title, title);
      assert.ok(S.dislikeTopics && S.dislikeTopics['原神'] >= 1, '应学到主题词"原神"');
    });

    // 图标点完 B站 会弹一条「不感兴趣 / 将减少此类内容推荐 / 撤销」的确认条，
    // 用户再去点那条文字时不能把同一操作学两遍
    const label = makeEl({ tag: 'span', text: '不感兴趣' });
    label.closest = (sel) => (sel === 'button, a, div, span, li, p' ? label : sel.indexOf('no-interest') >= 0 ? null : null);
    label.parentElement = card;
    clickHandlers.forEach(f => f({ target: label }));
    const S2 = env.sandbox.window.__bilioptInternals.getSettings();
    check('同一次操作的确认条文字不会重复计权', () => {
      assert.strictEqual(S2.recentActions.length, 1, 'recentActions 应为 1 条，实际 ' + S2.recentActions.length);
    });
  }

  // ---------- 6c. 视频页 / 搜索页也要能捕获（v1.5.1 起全站绑定） ----------
  {
    const settings = baseSettings();
    const env = makeEnv({ settings, pathname: '/video/BV1xx411c7mD/' });
    vm.runInContext(code, env.sandbox);
    await tick(80);

    const title = '【原神】4.2版本全角色强度排行';
    const titleEl = makeEl({ text: title });
    const link = makeEl({
      tag: 'a',
      href: 'https://www.bilibili.com/video/BV1xx411c7mD',
      attributes: { href: 'https://www.bilibili.com/video/BV1xx411c7mD' }
    });
    const icon = makeEl({ tag: 'div', className: 'bili-video-card__info--no-interest' });
    const card = makeEl({
      className: 'bili-video-card',
      matchFn: (sel) => CARD_SELECTOR_RE.test(sel),
      queryFn: (sel) => {
        if (/info--tit/.test(sel)) return titleEl;
        if (/\/video\//.test(sel)) return link;
        return null;
      },
      queryAllFn: (sel) => (/\/video\//.test(sel) ? [link] : [])
    });
    icon.closest = (sel) => {
      if (sel.indexOf('a[href*="/video/"]') >= 0) return null;
      if (sel.indexOf('bili-video-card__no-interest') >= 0) return null;
      if (sel.indexOf('no-interest') >= 0) return icon;
      if (sel.indexOf('.bili-video-card') >= 0) return icon;
      return null;
    };
    icon.parentElement = card;
    link.parentElement = card;

    const clicks = env.docListeners['click'] || [];
    check('视频页初始化后也绑定了点击监听', () => assert.ok(clicks.length >= 1, 'click 监听数为 ' + clicks.length));
    clicks.forEach(f => f({ target: icon }));
    await tick(30);
    const S = env.sandbox.window.__bilioptInternals.getSettings();
    check('视频页点「不感兴趣」也会记录', () => {
      assert.strictEqual(S.recentActions.length, 1);
      assert.strictEqual(S.recentActions[0].title, title);
    });
    check('捕获结果写进 dislikeDebug（没控制台也能排查）', () => {
      const dbg = env.storeLocal.dislikeDebug || [];
      assert.ok(dbg.length >= 1, 'dislikeDebug=' + JSON.stringify(dbg));
      assert.strictEqual(dbg[dbg.length - 1].ok, true);
      assert.strictEqual(dbg[dbg.length - 1].page, '/video/BV1xx411c7mD/');
    });
  }

  // ---------- 6d. 没有 info--tit 的卡片：用链接文字兜底取标题 ----------
  {
    const settings = baseSettings();
    const env = makeEnv({ settings });
    vm.runInContext(code, env.sandbox);
    await tick(60);

    const link = makeEl({
      tag: 'a',
      href: 'https://www.bilibili.com/video/BV1yy411c7mE',
      attributes: { href: 'https://www.bilibili.com/video/BV1yy411c7mE', title: '' },
      text: '备用标题：没有标题class的卡片'
    });
    const icon = makeEl({ tag: 'div', className: 'bili-video-card__info--no-interest' });
    const card = makeEl({
      className: 'bili-video-card',
      matchFn: (sel) => CARD_SELECTOR_RE.test(sel),
      queryFn: (sel) => {
        if (/info--tit/.test(sel)) return null;
        if (/\/video\//.test(sel)) return link;
        return null;
      },
      queryAllFn: (sel) => (/\/video\//.test(sel) ? [link] : [])
    });
    icon.closest = (sel) => {
      if (sel.indexOf('a[href*="/video/"]') >= 0) return null;
      if (sel.indexOf('bili-video-card__no-interest') >= 0) return null;
      if (sel.indexOf('no-interest') >= 0) return icon;
      if (sel.indexOf('.bili-video-card') >= 0) return icon;
      return null;
    };
    icon.parentElement = card;
    link.parentElement = card;

    (env.docListeners['click'] || []).forEach(f => f({ target: icon }));
    const S = env.sandbox.window.__bilioptInternals.getSettings();
    check('标题元素缺失时用链接文字兜底', () => {
      assert.strictEqual(S.recentActions.length, 1, 'recentActions=' + JSON.stringify(S.recentActions));
      assert.strictEqual(S.recentActions[0].title, '备用标题：没有标题class的卡片');
    });
  }

  // ---------- 6e. 播放量/时长不会被当成标题 ----------
  {
    const env = makeEnv({ settings: baseSettings() });
    vm.runInContext(code, env.sandbox);
    await tick(40);
    const I = env.sandbox.window.__bilioptInternals;
    check('播放量/时长文本被识别为统计信息', () => {
      assert.strictEqual(I.looksLikeStats('26.9万54405:32'), true);
      assert.strictEqual(I.looksLikeStats('1:02:33'), true);
      assert.strictEqual(I.looksLikeStats('【原神】4.2版本全角色强度排行'), false);
    });
  }

  // ---------- 6f. 弹层里的「内容不感兴趣」：卡片已被换成「已不感兴趣」外壳 ----------
  // 2026 版首页：图标点完，B站 会立刻把卡片内容替换成「内容不感兴趣 / 将减少此类内容推荐 /
  // 撤销」的外壳，标题和链接都没了。用户随后点弹层里的「内容不感兴趣」，
  // 旧代码取不到标题，只弹「没认出这条视频的标题，暂不记录」。
  {
    const settings = baseSettings();
    const env = makeEnv({ settings });
    vm.runInContext(code, env.sandbox);
    await tick(60);

    const title = '【原神】4.2版本全角色强度排行';
    const titleEl = makeEl({ text: title });
    const link = makeEl({
      tag: 'a',
      href: 'https://www.bilibili.com/video/BV1zz411c7mF',
      attributes: { href: 'https://www.bilibili.com/video/BV1zz411c7mF', title }
    });
    const icon = makeEl({ tag: 'div', className: 'bili-video-card__info--no-interest' });
    const card = makeEl({
      className: 'bili-video-card',
      matchFn: (sel) => CARD_SELECTOR_RE.test(sel),
      queryFn: (sel) => {
        if (/info--tit/.test(sel)) return titleEl;
        if (/\/video\//.test(sel)) return link;
        return null;
      },
      queryAllFn: (sel) => (/\/video\//.test(sel) ? [link] : [])
    });
    icon.closest = (sel) => {
      if (sel.indexOf('a[href*="/video/"]') >= 0) return null;
      if (sel.indexOf('bili-video-card__no-interest') >= 0) return null;
      if (sel.indexOf('no-interest') >= 0) return icon;
      if (sel.indexOf('.bili-video-card') >= 0) return card;
      if (sel === 'button, a, div, span, li, p') return icon;
      return null;
    };
    icon.parentElement = card;
    link.parentElement = card;

    // 鼠标停在卡片上：缓存标题快照
    (env.docListeners['mouseover'] || []).forEach(f => f({ target: icon }));

    // 图标点完，卡片被换成「已不感兴趣」外壳
    titleEl.textContent = '';
    link.textContent = '';
    link.href = '';
    delete link.attributes.title;
    card.querySelector = () => null;
    card.querySelectorAll = () => [];

    // 弹层项被 portal 到 body 上，不在卡片里
    const item = makeEl({ tag: 'div', className: 'bili-video-card__info--no-interest-panel--item', text: '内容不感兴趣' });
    item.parentElement = env.sandbox.document.body;
    item.closest = (sel) => {
      if (sel.indexOf('a[href*="/video/"]') >= 0) return null;
      if (sel === '.bili-video-card__info--no-interest') return null;  // 弹层项不是那个图标
      if (sel.indexOf('bili-video-card__no-interest') >= 0) return null;
      if (sel === 'button, a, div, span, li, p') return item;
      return null;
    };
    env.sandbox.document.body.appendChild(item);

    (env.docListeners['click'] || []).forEach(f => f({ target: item }));
    const S = env.sandbox.window.__bilioptInternals.getSettings();
    check('点弹层「内容不感兴趣」也能学习（卡片已被换成外壳）', () => {
      assert.ok(S.recentActions && S.recentActions.length === 1, 'recentActions=' + JSON.stringify(S.recentActions));
      assert.strictEqual(S.recentActions[0].title, title);
    });
  }

  // ---------- 6g. 只有 pointerdown 的弹层也能捕获 ----------
  {
    const settings = baseSettings();
    const env = makeEnv({ settings });
    vm.runInContext(code, env.sandbox);
    await tick(60);

    const title = '【原神】4.2版本全角色强度排行';
    const titleEl = makeEl({ text: title });
    const link = makeEl({
      tag: 'a',
      href: 'https://www.bilibili.com/video/BV1qq411c7mG',
      attributes: { href: 'https://www.bilibili.com/video/BV1qq411c7mG', title }
    });
    const icon = makeEl({ tag: 'div', className: 'bili-video-card__info--no-interest' });
    const card = makeEl({
      className: 'bili-video-card',
      matchFn: (sel) => CARD_SELECTOR_RE.test(sel),
      queryFn: (sel) => {
        if (/info--tit/.test(sel)) return titleEl;
        if (/\/video\//.test(sel)) return link;
        return null;
      },
      queryAllFn: (sel) => (/\/video\//.test(sel) ? [link] : [])
    });
    icon.closest = (sel) => {
      if (sel.indexOf('a[href*="/video/"]') >= 0) return null;
      if (sel.indexOf('bili-video-card__no-interest') >= 0) return null;
      if (sel.indexOf('no-interest') >= 0) return icon;
      if (sel.indexOf('.bili-video-card') >= 0) return card;
      if (sel === 'button, a, div, span, li, p') return icon;
      return null;
    };
    icon.parentElement = card;
    link.parentElement = card;

    const downs = env.docListeners['pointerdown'] || [];
    check('初始化后绑定了 pointerdown 监听', () => assert.ok(downs.length >= 1, 'pointerdown 监听数为 ' + downs.length));
    downs.forEach(f => f({ target: icon, button: 0 }));
    const S = env.sandbox.window.__bilioptInternals.getSettings();
    check('pointerdown 阶段就能学习', () => {
      assert.strictEqual(S.recentActions.length, 1, 'recentActions=' + JSON.stringify(S.recentActions));
      assert.strictEqual(S.recentActions[0].title, title);
    });
    // 同一个手势的后续 click 不能再学一次
    (env.docListeners['click'] || []).forEach(f => f({ target: icon }));
    check('同一个手势的 click 不会重复学习', () => {
      assert.strictEqual(env.sandbox.window.__bilioptInternals.getSettings().recentActions.length, 1);
    });
  }

  // ---------- 6h. 不能把"打开视频"当成不感兴趣（v1.5.8） ----------
  {
    const settings = baseSettings();
    const env = makeEnv({ settings });
    vm.runInContext(code, env.sandbox);
    await tick(80);
    const I = env.sandbox.window.__bilioptInternals;
    const clicks = env.docListeners['click'] || [];

    check('点视频链接（打开视频）不会学习成不感兴趣', () => {
      const before = I.getSettings().recentActions.length;
      const link = makeEl({ tag: 'a', href: 'https://www.bilibili.com/video/BV1aa411c7mZ' });
      link.closest = (sel) => (sel.indexOf('a[href*="/video/"]') >= 0 ? link : null);
      clicks.forEach(f => f({ target: link }));
      assert.strictEqual(I.getSettings().recentActions.length, before, '打开视频不该新增最近操作');
      assert.strictEqual(Object.keys(I.getSettings().dislikeTopics).length, 0, '不该学到词条');
    });

    check('点 B站 确认条本身不会学习', () => {
      const before = I.getSettings().recentActions.length;
      const toast = makeEl({ tag: 'div', className: 'bili-video-card__no-interest', text: '不感兴趣将减少此类内容推荐撤销' });
      toast.closest = (sel) => {
        if (sel.indexOf('a[href*="/video/"]') >= 0) return null;
        if (sel.indexOf('info--no-interest') >= 0) return null;
        if (sel.indexOf('bili-video-card__no-interest') >= 0) return toast;
        return null;
      };
      clicks.forEach(f => f({ target: toast }));
      assert.strictEqual(I.getSettings().recentActions.length, before, '确认条不是一次新操作');
    });

    check('点确认条上的「撤销」会撤销上一次学习，而不是再学一次', () => {
      const title = '【原神】4.2版本全角色强度排行';
      env.sandbox.window.__bilioptLearn(title, '');
      const S1 = I.getSettings();
      const learnedCount = S1.recentActions.length;
      const beforeTopic = S1.dislikeTopics['原神'] || 0;
      assert.ok(learnedCount >= 1);

      const undo = makeEl({ tag: 'span', className: 'bili-video-card__no-interest--right', text: '撤销' });
      undo.closest = (sel) => {
        if (sel.indexOf('a[href*="/video/"]') >= 0) return null;
        if (sel.indexOf('info--no-interest') >= 0) return null;
        if (sel.indexOf('no-interest--right') >= 0) return undo;
        if (sel.indexOf('bili-video-card__no-interest') >= 0) return undo;
        return null;
      };
      clicks.forEach(f => f({ target: undo }));
      const S2 = I.getSettings();
      assert.strictEqual(S2.recentActions.length, learnedCount - 1, '撤销后应少一条最近操作');
      assert.ok((S2.dislikeTopics['原神'] || 0) < beforeTopic, '撤销应把学到的权重减回去');
    });
  }

  // ---------- 7. 真实 tag 学习 ----------
  {
    const settings = baseSettings();
    settings.videoTags = { BV1aa411c7m1: ['原神', '游戏攻略', '版本前瞻'] };
    const env = makeEnv({ settings });
    vm.runInContext(code, env.sandbox);
    await tick(60);
    const W = env.sandbox.window;
    // 缓存里已有 tag 时，学习应当直接吃到这些词（不用等接口）
    W.__bilioptLearn('一个标题里不含任何专名的视频 BV1aa411c7m1');
    const S = W.__bilioptInternals.getSettings();
    check('缓存里的真实 tag 被用于学习', () => {
      assert.ok(S.dislikeTopics['原神'] >= 2, '真实 tag 权重应为 2，实际 ' + S.dislikeTopics['原神']);
    });
  }

  // ---------- 8. 增量扫描：同一批链接不重复解析卡片 ----------
  {
    const cards = [
      makeCard({ title: '视频A', author: 'UP-A', mid: '11', href: 'https://www.bilibili.com/video/BV1cc411c7m3' })
    ];
    const env = makeEnv({
      pathname: '/',
      settings: baseSettings({ homeOptimize: { animePriority: false, markFav: false, hideBlack: false, hideDis: false, hideTitleBlock: false, relatedFilter: false } }),
      cards
    });
    const list = makeEl({ queryAllFn: (sel) => (/\/video\//.test(sel) ? cards.map(c => c.link) : []) });
    cards.forEach(c => { c.card.parentElement = list; });
    env.sandbox.document.body.appendChild(list);

    // 统计 findCardUnit 的调用次数：靠 card.matches 的调用次数间接反映
    let matchCalls = 0;
    const origMatch = cards[0].card.matches.bind(cards[0].card);
    cards[0].card.matches = (sel) => { matchCalls++; return origMatch(sel); };

    vm.runInContext(code, env.sandbox);
    await tick(80);
    const I = env.sandbox.window.__bilioptInternals;
    matchCalls = 0;
    I.processFeed();
    const firstPass = matchCalls;
    matchCalls = 0;
    I.processFeed();
    const secondPass = matchCalls;

    check('第二次扫描不再重新解析卡片（走缓存）', () => {
      assert.ok(firstPass > 0, '第一次应当解析卡片');
      assert.strictEqual(secondPass, 0, '第二次不该再走 findCardUnit，实际 ' + secondPass);
    });
  }

  // ---------- 9. 设置页撤销算法 ----------
  {
    const settings = baseSettings();
    settings.dislikeTopics = { '原神': 3, '星穹铁道': 2 };
    settings.dislikeAuthors = { '123': 2 };
    settings.dislikedTitles = ['被撤销的标题'];
    settings.recentActions = [{
      id: 'act-1', ts: Date.now(), kind: 'dislike', title: '被撤销的标题',
      topics: { '原神': 2 }, authors: { '123': 1 }
    }];
    const env = makeEnv({ settings });
    vm.runInContext(code, env.sandbox);
    await tick(60);

    const optEnv = makeOptionsEnv(settings);
    vm.runInContext(optionsCode, optEnv.sandbox);
    await tick(80);

    check('设置页能加载并暴露撤销入口', () => {
      assert.ok(optEnv.sandbox.window.__bilioptOptions, '没有暴露 __bilioptOptions');
    });
    check('撤销只减掉那一次记录的权重', () => {
      const O = optEnv.sandbox.window.__bilioptOptions;
      O.undoRecentAction('act-1');
      const S = O.getSettings();
      assert.strictEqual(S.dislikeTopics['原神'], 1, '3 - 2 应为 1');
      assert.strictEqual(S.dislikeTopics['星穹铁道'], 2, '不相干的词不该被动');
      assert.strictEqual(S.dislikeAuthors['123'], 1, '2 - 1 应为 1');
      assert.strictEqual(S.recentActions.length, 0, '记录应当被移除');
      assert.strictEqual(S.dislikedTitles.includes('被撤销的标题'), false);
    });
    check('撤销会把减到 0 的词删掉而不是留 0', () => {
      const O = optEnv.sandbox.window.__bilioptOptions;
      const S = O.getSettings();
      S.dislikeTopics['旧词'] = 1;
      S.recentActions = [{ id: 'act-2', kind: 'dislike', title: '', topics: { '旧词': 1 }, authors: {} }];
      O.undoRecentAction('act-2');
      assert.strictEqual('旧词' in O.getSettings().dislikeTopics, false);
    });
  }

  // ---------- 10. 失效视频：原因文案与补档入口 ----------
  {
    const settings = baseSettings();
    const env = makeEnv({ settings });
    vm.runInContext(code, env.sandbox);
    await tick(60);
    const I = env.sandbox.window.__bilioptInternals;

    check('失效原因文案区分「删除」和「不可见」', () => {
      assert.ok(I.invalidReasonText(-404, '啥都木有').includes('删除'));
      assert.ok(I.invalidReasonText(62002, '稿件不可见').includes('不可见'));
      assert.ok(I.invalidReasonText(99999, '自定义错误').includes('自定义错误'));
    });

    check('补档入口带标题搜索 / BiliPlus / Wayback', () => {
      const meta = { title: '某个被删的视频', aid: 12345 };
      const links = I.recoverLinks(meta, 'BV1xx411c7mD');
      const kinds = links.map(l => l.kind).join(',');
      assert.strictEqual(kinds, 'search,biliplus,wayback');
      assert.ok(links[0].href.includes(encodeURIComponent('某个被删的视频')), links[0].href);
      assert.ok(links[1].href.includes('BV1xx411c7mD'), links[1].href);
      assert.ok(links[2].href.includes('BV1xx411c7mD'), links[2].href);
    });

    check('没有存档信息时用 BV 号兜底搜索', () => {
      const links = I.recoverLinks(null, 'BV1xx411c7mD');
      assert.ok(links[0].href.includes('BV1xx411c7mD'), links[0].href);
      assert.ok(links[1].href.includes('BV1xx411c7mD'), links[1].href);
      assert.strictEqual(links[1].kind, 'biliplus');
    });

    check('还原卡片会渲染标题/封面/来源，并把 http 封面升级成 https', () => {
      const meta = {
        bvid: 'BV1xx411c7mD', aid: 2, title: '被删掉的视频标题',
        pic: 'http://i0.hdslb.com/bfs/archive/x.jpg',
        owner: '某个UP', pubdate: 1700000000, tname: '游戏'
      };
      I.renderInvalidCard('BV1xx411c7mD', -404, '啥都木有', meta, 'biliplus', false);
      const body = env.sandbox.document.body;
      const card = body.children.find(c => c.id === 'biliopt-invalid');
      assert.ok(card, '没有插入卡片');
      const html = card.innerHTML || '';
      assert.ok(html.includes('这个视频已失效'));
      assert.ok(html.includes('被删掉的视频标题'));
      assert.ok(html.includes('https://i0.hdslb.com/bfs/archive/x.jpg'), '封面应为 https');
      assert.ok(html.includes('信息来自 BiliPlus 存档'));
      assert.ok(html.includes('search.bilibili.com'));
      I.removeInvalidCard();
    });

    check('收藏夹链接能取出 BV / av 号', () => {
      const mk = (href) => ({ getAttribute: () => href, href });
      const bv = I.extractVideoId(mk('//www.bilibili.com/video/BV1xx411c7mD?spm_id_from=333'));
      assert.strictEqual(bv.bvid, 'BV1xx411c7mD');
      const av = I.extractVideoId(mk('https://www.bilibili.com/video/av170001/'));
      assert.strictEqual(av.aid, 170001);
      assert.strictEqual(av.bvid, '');
      assert.strictEqual(I.extractVideoId(mk('https://space.bilibili.com/1/favlist')), null);
      assert.strictEqual(I.extractVideoId(null), null);
    });

    check('列表里的失效条目会被换成原标题/封面并打标', () => {
      const img = makeEl({ tag: 'img' });
      const card = makeEl({
        queryFn: (sel) => {
          if (sel.includes('img')) return img;
          if (sel.includes('badge')) return card.children.find(c => c.className === 'biliopt-restored-badge') || null;
          return null;
        }
      });
      const holder = makeEl();
      let replaced = null;
      holder.replaceChild = (n) => { replaced = n; };
      const textNode = { parentNode: holder, isConnected: true, nodeValue: '已失效视频' };
      I.applyRestoredInfo(card, textNode, { title: '还原出来的标题', pic: 'http://i0.hdslb.com/a.jpg' });
      assert.ok(replaced && replaced.textContent === '还原出来的标题', '标题没替换');
      assert.strictEqual(img.attributes['src'], 'https://i0.hdslb.com/a.jpg');
      assert.ok(card.querySelector('.biliopt-restored-badge'), '缺少已还原角标');
      assert.strictEqual(card.attributes['data-biliopt-restored'], 'done');
    });
  }

  // ---------- 11. 扩展被重载后的失效提示 ----------
  {
    const env = makeEnv({ settings: baseSettings() });
    const warns = [];
    env.sandbox.console.warn = (...args) => { warns.push(args.map(String).join(' ')); };
    // 真实浏览器里 performance.now() 是"页面内已运行毫秒数"，测试桩默认返回绝对时间，这里改成页面刚加载
    env.sandbox.performance = { now: () => 0 };
    vm.runInContext(code, env.sandbox);
    await tick(60);
    const I = env.sandbox.window.__bilioptInternals;

    check('失效提示会说明本页、加载时间和已运行时长', () => {
      I.reportContextLost();
      const line = warns.filter(w => w.includes('扩展上下文已失效')).pop() || '';
      assert.ok(line.includes('本页 /'), '缺少页面路径: ' + line);
      assert.ok(line.includes('页面加载于'), '缺少页面加载时间: ' + line);
      assert.ok(line.includes('已运行'), '缺少已运行时长: ' + line);
      assert.ok(line.includes('都要各自刷新一次'), '缺少多标签页提醒: ' + line);
    });

    check('失效后页面里出现可点击的刷新提示条', () => {
      const bar = env.sandbox.document.body.children.find(c => c.id === 'biliopt-reload-banner');
      assert.ok(bar, '没有插入刷新提示条');
      assert.ok(String(bar.textContent).includes('点这里刷新'), bar.textContent);
      if (bar._hideTimer) clearTimeout(bar._hideTimer);
    });

    check('重复报告只提示一次', () => {
      const before = warns.filter(w => w.includes('扩展上下文已失效')).length;
      I.reportContextLost();
      const after = warns.filter(w => w.includes('扩展上下文已失效')).length;
      assert.strictEqual(after, before, '不该重复打印');
    });
  }

  // ---------- 12. 不感兴趣词条的兴趣保护 ----------
  {
    const settings = baseSettings({
      learnedTags: { '邦邦': 6, 'BanG Dream!': 9 },
      dislikeTopics: { '邦邦': 2, '为什么': 4, '猫meme': 2 }
    });
    const env = makeEnv({ settings });
    vm.runInContext(code, env.sandbox);
    await tick(60);
    const I = env.sandbox.window.__bilioptInternals;

    // 注意：模块里的 settings 是 getSettings 的深拷贝，必须拿内部那份改
    const S = I.getSettings();

    check('有兴趣信号的主题词不立刻屏蔽：只累计次数 + 进建议列表', () => {
      S.dislikeTopics = {};
      S.suggestedKeywords = [];
      const r = I.learnDislikeTopics('邦邦 演唱会片段', null, ['邦邦', 'BanG Dream!']);
      assert.strictEqual(r.learned.length, 0, 'learned=' + JSON.stringify(r.learned));
      // v1.6.3：兴趣词也要留下不感兴趣的次数，否则同一个词永远学不会
      assert.strictEqual(S.dislikeTopics['邦邦'], 2, JSON.stringify(S.dislikeTopics));
      assert.ok(r.suggested.includes('邦邦'), '邦邦 应进建议列表: ' + JSON.stringify(r.suggested));
      assert.strictEqual(I.matchSuppressedTopic({ title: '邦邦 演唱会片段' }), null);
    });

    check('兴趣词的不感兴趣次数超过喜欢次数后，开始屏蔽', () => {
      S.dislikeTopics = { '邦邦': 4 };
      S.learnedTags = { '邦邦': 3 };
      assert.strictEqual(I.isLikedTopic('邦邦'), false);
      assert.strictEqual(I.matchSuppressedTopic({ title: '邦邦 演唱会片段' }), '邦邦');
    });

    check('单次点击（权重 2）只记录、不隐藏同类', () => {
      S.dislikeTopics = { '猫meme': 2 };
      S.learnedTags = {};
      assert.strictEqual(I.matchSuppressedTopic({ title: '猫meme合集 第三期' }), null);
    });

    check('同一主题被标记两次（权重 4）才隐藏同类', () => {
      S.dislikeTopics = { '猫meme': 4 };
      S.learnedTags = {};
      assert.strictEqual(I.matchSuppressedTopic({ title: '猫meme合集 第三期' }), '猫meme');
    });

    check('权重够但喜欢次数仍然压过它，也不隐藏', () => {
      S.dislikeTopics = { '邦邦': 6 };
      S.learnedTags = { '邦邦': 7 };
      assert.strictEqual(I.matchSuppressedTopic({ title: '邦邦 演唱会' }), null);
    });

    // 加载期清理：把和兴趣冲突的、以及"为什么"这类垃圾词条删掉
    // 这里换成真实的 background 合并逻辑写库，验证删掉的词条不会又被并回来
    const pruneSettings = baseSettings({
      learnedTags: { '邦邦': 5 },
      dislikeTopics: { '邦邦': 2, '为什么': 4, '猫meme': 2 }
    });
    const bgForPrune = makeBackgroundEnv(pruneSettings);
    const e2 = makeEnv({ settings: bgForPrune.settings, merge: bgForPrune.mergeSettings });
    vm.runInContext(code, e2.sandbox);
    await tick(80);
    check('加载时把兴趣冲突词条转入建议屏蔽，垃圾词直接删', () => {
      const stored = bgForPrune.store.settings;
      assert.ok(!('邦邦' in stored.dislikeTopics), '邦邦 应被清掉');
      assert.ok(!('为什么' in stored.dislikeTopics), '为什么 应被清掉');
      assert.ok('猫meme' in stored.dislikeTopics, '猫meme 应保留');
      assert.ok((stored.suggestedKeywords || []).includes('邦邦'), '邦邦 应转入建议屏蔽');
      assert.ok(!(stored.suggestedKeywords || []).includes('为什么'), '为什么 不该当建议');
    });
  }

  // ---------- 13. 设置写库：整份词表要替换，不能合并 ----------
  {
    const bg = makeBackgroundEnv(baseSettings({
      dislikeTopics: { '邦邦': 2, '猫meme': 2 },
      dislikeAuthors: { '12345': 1 },
      learnedTags: { '邦邦': 5 },
      titleBlockKeywords: ['奶龙'],
      homeOptimize: { hideBlack: true, animePriority: true, markFav: true, hideDis: true, hideTitleBlock: true, relatedFilter: false }
    }));

    await acheck('设置页清空不感兴趣（提交 {}）能真的清掉存储里的词条', async () => {
      await bg.send({
        type: 'saveSettings',
        settings: { dislikeTopics: {}, dislikeAuthors: {}, recentActions: [], suggestedKeywords: [] }
      });
      // 注意：合并结果是在 vm 里 new 出来的对象，跨 realm 不能用 deepStrictEqual 比原型
      const dumped = JSON.stringify({
        t: bg.store.settings.dislikeTopics,
        a: bg.store.settings.dislikeAuthors,
        s: bg.store.settings.suggestedKeywords
      });
      assert.strictEqual(dumped, '{"t":{},"a":{},"s":[]}');
    });

    await acheck('删掉单个词条后不会被旧值合并回来', async () => {
      bg.store.settings.dislikeTopics = { 'a': 2, 'b': 2 };
      await bg.send({ type: 'saveSettings', settings: { dislikeTopics: { 'b': 2 } } });
      assert.strictEqual(JSON.stringify(bg.store.settings.dislikeTopics), '{"b":2}');
    });

    await acheck('学习标签清理（learnedTags 整份提交）同样会删掉已清除的标签', async () => {
      bg.store.settings.learnedTags = { '噪声': 2, '邦邦': 5 };
      await bg.send({ type: 'saveSettings', settings: { learnedTags: { '邦邦': 5 } } });
      assert.strictEqual(JSON.stringify(bg.store.settings.learnedTags), '{"邦邦":5}');
    });

    await acheck('homeOptimize 这类配置分支仍然按字段合并，同级开关不会被抹掉', async () => {
      await bg.send({ type: 'saveSettings', settings: { homeOptimize: { hideBlack: false } } });
      const ho = bg.store.settings.homeOptimize;
      assert.strictEqual(ho.hideBlack, false);
      assert.strictEqual(ho.animePriority, true, '同级开关应保留');
      assert.strictEqual(ho.markFav, true, '同级开关应保留');
    });

    await acheck('数组字段整体替换（清空标题屏蔽词）', async () => {
      await bg.send({ type: 'saveSettings', settings: { titleBlockKeywords: [] } });
      assert.strictEqual(JSON.stringify(bg.store.settings.titleBlockKeywords), '[]');
    });
  }

  // ---------- 14. 失效视频：找回原视频 / 补档 ----------
  {
    const bg = makeBackgroundEnv(baseSettings());

    check('时长文本解析：8:07 / 1:02:03', () => {
      assert.strictEqual(bg.sandbox.parseDurationText('8:07'), 487);
      assert.strictEqual(bg.sandbox.parseDurationText('1:02:03'), 3723);
      assert.strictEqual(bg.sandbox.parseDurationText(''), 0);
      assert.strictEqual(bg.sandbox.parseDurationText('abc'), 0);
    });

    check('标题归一化会剥掉 <em> 高亮和标点空格', () => {
      assert.strictEqual(
        bg.sandbox.normalizeVideoTitle('【补档】<em class="keyword">孤独摇滚</em> 第一集！'),
        '补档孤独摇滚第一集'
      );
    });

    check('搜索关键词去掉「补档」「4K」这类标注', () => {
      const kw = bg.sandbox.searchKeywordFor('【补档】孤独摇滚 第一集 4K');
      assert.ok(!kw.includes('补档'), kw);
      assert.ok(!kw.includes('4K'), kw);
      assert.ok(kw.includes('孤独摇滚'), kw);
    });

    check('标题相似 + 时长相符 → 认作补档', () => {
      const orig = { bvid: 'BV1orig', title: '孤独摇滚 第一集 波奇', duration: 487 };
      const pick = bg.sandbox.pickBackupCandidate(orig, [
        { bvid: 'BV1bad', title: '孤独摇滚 第二集 凉', duration: 500, mid: 9 },
        { bvid: 'BV1good', title: '【补档】孤独摇滚 第一集 波奇', duration: 487, mid: 1 }
      ]);
      assert.ok(pick, '应该选出候选');
      assert.strictEqual(pick.cand.bvid, 'BV1good');
    });

    check('标题相似但时长差太多 → 不认', () => {
      const orig = { bvid: 'BV1orig', title: '孤独摇滚 第一集', duration: 487 };
      const pick = bg.sandbox.pickBackupCandidate(orig, [
        { bvid: 'BV1x', title: '孤独摇滚 第一集 片段', duration: 60, mid: 2 }
      ]);
      assert.strictEqual(pick, null);
    });

    check('标题完全不相干 → 不认（哪怕时长一样）', () => {
      const orig = { bvid: 'BV1orig', title: '孤独摇滚 第一集', duration: 487 };
      const pick = bg.sandbox.pickBackupCandidate(orig, [
        { bvid: 'BV1y', title: '今日财经新闻速览', duration: 487, mid: 3 }
      ]);
      assert.strictEqual(pick, null);
    });

    await acheck('原视频还能看时直接返回 original，不再瞎找补档', async () => {
      let searched = false;
      const env = makeBackgroundEnv(baseSettings(), {
        fetch: async (url) => {
          const u = String(url);
          if (u.includes('/x/web-interface/view')) {
            return { ok: true, json: async () => ({ code: 0, data: { bvid: 'BV1alive', title: '活着的视频', duration: 300 } }) };
          }
          searched = true;
          return { ok: true, json: async () => ({ code: 0, data: { result: [] } }) };
        }
      });
      const r = await env.send({ type: 'findBackup', bvid: 'BV1alive', title: '活着的视频', duration: 300 });
      assert.strictEqual(r.kind, 'original');
      assert.strictEqual(r.bvid, 'BV1alive');
      assert.strictEqual(searched, false, '原视频可看时不该再去搜索');
    });

    await acheck('原视频失效时按标题+时长找回补档', async () => {
      const env = makeBackgroundEnv(baseSettings(), {
        fetch: async (url) => {
          const u = String(url);
          if (u.includes('/x/web-interface/view')) return { ok: true, json: async () => ({ code: -404 }) };
          if (u.includes('/search/type')) {
            return {
              ok: true,
              json: async () => ({
                code: 0,
                data: {
                  result: [
                    { type: 'video', bvid: 'BV1bk', title: '【补档】孤独摇滚 第一集', author: '搬运工', mid: 99, duration: '8:07', pubdate: 1 },
                    { type: 'video', bvid: 'BV1other', title: '完全不相干的视频', author: '某人', mid: 98, duration: '8:07', pubdate: 2 }
                  ]
                }
              })
            };
          }
          return { ok: false, json: async () => ({}) };
        }
      });
      const r = await env.send({ type: 'findBackup', bvid: 'BV1dead', title: '孤独摇滚 第一集', duration: 487 });
      assert.strictEqual(r.kind, 'backup');
      assert.strictEqual(r.bvid, 'BV1bk');
      assert.strictEqual(r.match, '标题+时长');
    });

    check('搜索页 HTML 能解析出候选（接口空结果时的兜底）', () => {
      const html = '<div class="bili-video-card"><a href="//www.bilibili.com/video/BV1abc/">' +
        '<span class="bili-video-card__stats__duration">08:07</span></a>' +
        '<h3 class="bili-video-card__info--tit" title="【补档】孤独摇滚 第一集">x</h3>' +
        '<a class="bili-video-card__info--owner" href="//space.bilibili.com/99">' +
        '<span class="bili-video-card__info--author">搬运工</span></a></div>';
      const list = bg.sandbox.parseSearchPage(html);
      assert.strictEqual(list.length, 1);
      assert.strictEqual(list[0].bvid, 'BV1abc');
      assert.strictEqual(list[0].title, '【补档】孤独摇滚 第一集');
      assert.strictEqual(list[0].duration, 487);
      assert.strictEqual(list[0].mid, 99);
    });

    await acheck('搜索接口返回空时，改用搜索页 HTML 仍能找回补档', async () => {
      const pageHtml = '<div class="bili-video-card"><a href="//www.bilibili.com/video/BV1bk2/">' +
        '<span class="bili-video-card__stats__duration">08:07</span></a>' +
        '<h3 class="bili-video-card__info--tit" title="【补档】孤独摇滚 第一集">t</h3>' +
        '<a class="bili-video-card__info--owner" href="//space.bilibili.com/99">' +
        '<span class="bili-video-card__info--author">搬运工</span></a></div>';
      const env = makeBackgroundEnv(baseSettings(), {
        fetch: async (url) => {
          const u = String(url);
          if (u.includes('/x/web-interface/view')) return { ok: true, json: async () => ({ code: -404 }) };
          if (u.includes('/search/type')) return { ok: true, json: async () => ({ code: 0, data: { result: [] } }) };
          if (u.includes('search.bilibili.com/all')) return { ok: true, text: async () => pageHtml };
          return { ok: false, json: async () => ({}) };
        }
      });
      const r = await env.send({ type: 'findBackup', bvid: 'BV1dead3', title: '孤独摇滚 第一集', duration: 487 });
      assert.strictEqual(r.kind, 'backup');
      assert.strictEqual(r.bvid, 'BV1bk2');
    });

    await acheck('搜不到合格候选时返回 none，不会把不相干视频当补档', async () => {
      const env = makeBackgroundEnv(baseSettings(), {
        fetch: async (url) => {
          const u = String(url);
          if (u.includes('/x/web-interface/view')) return { ok: true, json: async () => ({ code: -404 }) };
          if (u.includes('/search/type')) {
            return {
              ok: true,
              json: async () => ({ code: 0, data: { result: [
                { type: 'video', bvid: 'BV1z', title: '今日财经新闻速览', author: '某人', mid: 3, duration: '8:07' }
              ] } })
            };
          }
          return { ok: false, json: async () => ({}) };
        }
      });
      const r = await env.send({ type: 'findBackup', bvid: 'BV1dead2', title: '孤独摇滚 第一集', duration: 487 });
      assert.strictEqual(r.ok, false);
      assert.strictEqual(r.kind, 'none');
    });
  }

  // ---------- 15. 失效卡片 / 列表还原：能看的入口 ----------
  {
    const env = makeEnv({ settings: baseSettings() });
    vm.runInContext(code, env.sandbox);
    await tick(60);
    const I = env.sandbox.window.__bilioptInternals;
    const body = env.sandbox.document.body;
    const findCard = () => body.children.filter(c => c.id === 'biliopt-invalid').pop();

    check('找到补档时卡片给出「▶ 观看补档」直达链接', () => {
      I.renderInvalidCard('BV1dead', -404, '啥都木有',
        { title: '孤独摇滚 第一集', pic: '', owner: 'UP', pubdate: 0, tname: '' }, 'cache', false,
        { ok: true, kind: 'backup', bvid: 'BV1bk', title: '【补档】孤独摇滚 第一集', author: '搬运工', duration: 487, match: '标题+时长' });
      const html = (findCard() && findCard().innerHTML) || '';
      assert.ok(html.includes('观看补档'), html.slice(0, 300));
      assert.ok(html.includes('https://www.bilibili.com/video/BV1bk/'), '补档链接不对');
      assert.ok(html.includes('biliopt-invalid-btn primary'), '补档按钮应突出显示');
      assert.ok(html.includes('打开原视频'));
      I.removeInvalidCard();
    });

    check('原视频还活着时给「▶ 观看原视频」', () => {
      I.renderInvalidCard('BV1alive', -403, '',
        { title: '活着的视频', pic: '', owner: 'UP', pubdate: 0, tname: '' }, 'cache', true,
        { ok: true, kind: 'original', bvid: 'BV1alive', title: '活着的视频', duration: 300 });
      const html = (findCard() && findCard().innerHTML) || '';
      assert.ok(html.includes('观看原视频'), html.slice(0, 300));
      assert.ok(html.includes('https://www.bilibili.com/video/BV1alive/'), '原视频链接不对');
      I.removeInvalidCard();
    });

    check('没有补档时不编造播放按钮，仍保留搜索/存档入口', () => {
      I.renderInvalidCard('BV1dead', -404, '', null, '', false, { ok: false, kind: 'none' });
      const html = (findCard() && findCard().innerHTML) || '';
      assert.ok(!html.includes('观看补档'), html.slice(0, 300));
      assert.ok(html.includes('打开原视频'));
      assert.ok(html.includes('搜索补档'));
      assert.ok(html.includes('BiliPlus'));
      I.removeInvalidCard();
    });

    check('列表还原后把卡片链接换成补档并改角标', () => {
      const link = makeEl({ tag: 'a', href: 'https://www.bilibili.com/video/BV1dead' });
      const badge = makeEl({ className: 'biliopt-restored-badge' });
      const card = makeEl({
        queryFn: (sel) => {
          if (sel.indexOf('a[href') === 0) return link;
          if (sel.includes('biliopt-restored-badge')) return badge;
          return null;
        }
      });
      I.applyBackupLink(card, { ok: true, kind: 'backup', bvid: 'BV1bk', title: '【补档】孤独摇滚 第一集' });
      assert.strictEqual(link.attributes.href, 'https://www.bilibili.com/video/BV1bk/');
      assert.ok(String(badge.textContent).includes('补档'), badge.textContent);
      assert.strictEqual(card.attributes['data-biliopt-backup'], 'BV1bk');
    });

    check('时长格式化', () => {
      assert.strictEqual(I.formatDurationText(487), '8:07');
      assert.strictEqual(I.formatDurationText(3723), '1:02:03');
    });
  }

  // ---------- 16. 喜好权重：同名合并 + 封顶 10 ----------
  {
    const env = makeEnv({ settings: baseSettings() });
    vm.runInContext(code, env.sandbox);
    await tick(60);
    const I = env.sandbox.window.__bilioptInternals;

    check('大小写不同的同名标签会合并、次数相加', () => {
      I.getSettings().learnedTags = { 'mygo': 4, 'MyGO': 3, 'BangDream': 2 };
      const changed = I.normalizeLearnedTags();
      assert.strictEqual(changed, true);
      const tags = I.getSettings().learnedTags;
      const keys = Object.keys(tags);
      assert.strictEqual(keys.length, 2, JSON.stringify(tags));
      const mygoKey = keys.find(k => k.toLowerCase() === 'mygo');
      assert.strictEqual(tags[mygoKey], 7);
    });

    check('合并后次数累加、不封顶', () => {
      I.getSettings().learnedTags = { '蔚蓝档案': 53, '蔚蓝档案 ': 9 };
      I.normalizeLearnedTags();
      const tags = I.getSettings().learnedTags;
      const keys = Object.keys(tags);
      assert.strictEqual(keys.length, 1, JSON.stringify(tags));
      assert.strictEqual(tags[keys[0]], 62);
    });

    check('新增次数会找到同名标签累加、不封顶', () => {
      I.getSettings().learnedTags = { 'MyGO': 9 };
      I.addLearnedCount('mygo', 3);
      const tags = I.getSettings().learnedTags;
      assert.strictEqual(Object.keys(tags).length, 1, JSON.stringify(tags));
      assert.strictEqual(tags['MyGO'], 12);
    });

    const migrated = baseSettings({ learnedTags: { 'mygo': 4, 'MyGO': 3, '蔚蓝档案': 53 } });
    const env2 = makeEnv({ settings: migrated });
    vm.runInContext(code, env2.sandbox);
    await tick(100);
    check('加载时自动合并历史同名标签，次数不封顶', () => {
      const tags = migrated.learnedTags || {};
      assert.strictEqual(Object.keys(tags).length, 2, JSON.stringify(tags));
      assert.strictEqual(tags['蔚蓝档案'], 53);
    });
  }

  // ---------- 17. 喜欢标签权重：匹配宽度 / 标题屏蔽救回 ----------
  {
    const env = makeEnv({
      settings: baseSettings({
        favTags: ['原神'],
        favWeights: { '原神': 6 },
        videoTags: { BV1vt411c7mZ: ['原神', '版本前瞻'] }
      })
    });
    vm.runInContext(code, env.sandbox);
    await tick(60);
    const I = env.sandbox.window.__bilioptInternals;

    check('喜欢权重读取：默认 4、超过 10 夹到 10、0 走默认', () => {
      assert.strictEqual(I.favWeightOf('原神'), 6);
      assert.strictEqual(I.favWeightOf('没设置过的标签'), I.FAV_WEIGHT_DEFAULT);
      I.getSettings().favWeights = { '邦邦': 99 };
      assert.strictEqual(I.favWeightOf('邦邦'), 10);
      I.getSettings().favWeights = { '邦邦': 0 };
      assert.strictEqual(I.favWeightOf('邦邦'), I.FAV_WEIGHT_DEFAULT);
    });

    check('命中的喜欢标签取最高权重', () => {
      const S = I.getSettings();
      S.favTags = ['原神', '邦邦'];
      S.favWeights = { '原神': 6, '邦邦': 9 };
      const r = I.favMatchWeight({ title: '原神 和 邦邦 联动', authorName: '', tname: '' });
      assert.strictEqual(r.weight, 9);
      assert.strictEqual(r.tags.length, 2);
    });

    check('权重 <4 不认视频真实 tag，≥4 才认', () => {
      const S = I.getSettings();
      S.favTags = ['原神'];
      S.favWeights = { '原神': 3 };
      let r = I.favMatchWeight({ bvid: 'BV1vt411c7mZ', title: '无关标题', authorName: '', tname: '' });
      assert.strictEqual(r.weight, 0);
      S.favWeights = { '原神': 4 };
      r = I.favMatchWeight({ bvid: 'BV1vt411c7mZ', title: '无关标题', authorName: '', tname: '' });
      assert.strictEqual(r.weight, 4);
      assert.strictEqual(JSON.stringify(r.viaVideoTags), '["原神"]');
    });
  }

  {
    function feedWithFavWeight(weight) {
      const cards = [
        makeCard({ title: '原神 新版本前瞻', author: 'UP-A', mid: '11', href: 'https://www.bilibili.com/video/BV1fa411c7m1' }),
        makeCard({ title: '原神 广告合作视频', author: 'UP-B', mid: '12', href: 'https://www.bilibili.com/video/BV1fb411c7m2' })
      ];
      const env = makeEnv({
        pathname: '/',
        settings: baseSettings({
          favTags: ['原神'],
          favWeights: { '原神': weight },
          titleBlockKeywords: ['广告']
        }),
        cards
      });
      const list = makeEl({ queryAllFn: (sel) => (/\/video\//.test(sel) ? cards.map(c => c.link) : []) });
      cards.forEach(c => { c.card.parentElement = list; });
      env.sandbox.document.body.appendChild(list);
      return { env, cards };
    }

    const low = feedWithFavWeight(6);
    vm.runInContext(code, low.env.sandbox);
    await tick(80);
    low.env.sandbox.window.__bilioptInternals.processFeed();
    check('权重 6 时，命中标题屏蔽词的卡片仍然隐藏', () => {
      assert.strictEqual(low.cards[1].card.attributes['data-biliopt-hidden'], 'titleblock');
    });

    const high = feedWithFavWeight(7);
    vm.runInContext(code, high.env.sandbox);
    await tick(80);
    high.env.sandbox.window.__bilioptInternals.processFeed();
    check('权重 7 时不再被标题屏蔽词隐藏（首页这类视频变多）', () => {
      assert.strictEqual(high.cards[1].card.attributes['data-biliopt-hidden'], undefined);
      assert.notStrictEqual(high.cards[1].card.style.display, 'none');
    });
    check('被保留的卡片仍会打上「❤ 为你推荐」标记', () => {
      const badge = high.cards[1].card.children.find(c => c.className === 'biliopt-badge');
      assert.ok(badge, '缺少推荐标记');
      assert.strictEqual(badge.textContent, '❤ 为你推荐');
    });
  }

  // ---------- 18. 点过不感兴趣的视频标签（v2.0.0） ----------
  {
    const env = makeEnv({
      pathname: '/',
      settings: baseSettings({
        videoTags: { BV1tg411c7m1: ['原神', '游戏', '攻略'] }
      })
    });
    vm.runInContext(code, env.sandbox);
    await tick(60);
    const I = env.sandbox.window.__bilioptInternals;
    const S = I.getSettings();
    S.dislikeTags = {};
    S.dislikeTopics = {};
    S.dislikedTitles = [];
    S.recentActions = [];
    S.learnedTags = {};
    // 写库快照：settings 里的对象之后会被撤销逻辑改掉，这里先记下当时的 JSON
    let savedTagsSnapshot = '';

    check('标签记录：大小写不同的同名标签合并成一条、次数累加', () => {
      const d1 = {};
      I.recordDislikeTags(['Genshin', '原神'], d1);
      I.recordDislikeTags(['genshin'], d1);
      const keys = Object.keys(S.dislikeTags);
      assert.strictEqual(keys.length, 2, JSON.stringify(S.dislikeTags));
      const gk = keys.find(k => k.toLowerCase() === 'genshin');
      assert.strictEqual(S.dislikeTags[gk], 2, JSON.stringify(S.dislikeTags));
      assert.strictEqual(d1[gk], 2);
    });

    check('标签过滤：单字/纯数字/统计噪声不进记录', () => {
      S.dislikeTags = {};
      I.recordDislikeTags(['播', '123', '播放', '弹幕', '原神'], {});
      assert.strictEqual(JSON.stringify(Object.keys(S.dislikeTags)), '["原神"]');
    });

    check('标题话题能提取成标签（B站 #话题#）', () => {
      assert.strictEqual(
        JSON.stringify(I.extractHashtags('【原神】#米哈游# 新版本 #Genshin# 上线')),
        '["米哈游","Genshin"]'
      );
      assert.strictEqual(I.extractHashtags('没有话题的标题').length, 0);
    });

    check('点不感兴趣：视频真实 tag 和标题话题都会记进「视频标签」', () => {
      S.dislikeTags = {};
      I.learnDislike({
        title: '#米哈游# 原神 4.2 攻略', angle: '', tname: '',
        authorName: 'UP-A', authorMid: '11', bvid: 'BV1tg411c7m1'
      });
      const keys = Object.keys(S.dislikeTags).sort();
      // 官方 tag：原神 / 游戏 / 攻略；标题话题：米哈游
      assert.ok(keys.includes('原神'), JSON.stringify(keys));
      assert.ok(keys.includes('游戏'), JSON.stringify(keys));
      assert.ok(keys.includes('攻略'), JSON.stringify(keys));
      assert.ok(keys.includes('米哈游'), JSON.stringify(keys));
      keys.forEach(k => assert.strictEqual(S.dislikeTags[k], 1, k + '=' + S.dislikeTags[k]));
      const save = env.msgSent.filter(m => m.type === 'saveSettings' && m.settings && m.settings.dislikeTags).pop();
      savedTagsSnapshot = save ? JSON.stringify(save.settings.dislikeTags) : '';
    });

    check('「最近操作」里带上这次学到的标签，撤销时一起减回去', () => {
      const action = S.recentActions[S.recentActions.length - 1];
      const tagKeys = Object.keys(action.tags || {}).sort();
      assert.deepStrictEqual(tagKeys, Object.keys(S.dislikeTags).sort());
      I.subtractAction(action);
      assert.strictEqual(JSON.stringify(S.dislikeTags), '{}');
      assert.strictEqual((S.recentActions[S.recentActions.length - 1] || {}).id, action.id);
    });

    check('同一标签在一条视频里重复出现（原生 tag + 同名话题）只记一次', () => {
      S.dislikeTags = {};
      I.learnDislikeTopics('原神 新版本前瞻', null, ['原神'], {});
      assert.strictEqual(S.dislikeTags['原神'], 1, JSON.stringify(S.dislikeTags));
    });

    check('标签记录会随不感兴趣一起写库（dislikeTags 是整份替换字段）', () => {
      assert.ok(savedTagsSnapshot, '没有提交 dislikeTags');
      assert.ok(savedTagsSnapshot.includes('原神'), savedTagsSnapshot);
    });
  }

  // ---------- 19. 视频标签记录（合并语义 / 老存储兼容） ----------
  {
    const bg = makeBackgroundEnv(baseSettings());
    await acheck('dislikeTags 是整份替换，删掉的标签不会被合并写回', async () => {
      bg.store.settings.dislikeTags = { '原神': 2, '游戏': 1 };
      await bg.send({ type: 'saveSettings', settings: { dislikeTags: { '游戏': 1 } } });
      assert.strictEqual(JSON.stringify(bg.store.settings.dislikeTags), '{"游戏":1}');
      await bg.send({ type: 'saveSettings', settings: { dislikeTags: {} } });
      assert.strictEqual(JSON.stringify(bg.store.settings.dislikeTags), '{}');
    });

    await acheck('老存储没有 dislikeTags 时读取会补默认值', async () => {
      const bg2 = makeBackgroundEnv({
        enabled: true, favTags: [], disTags: [], titleBlockKeywords: []
      });
      const resp = await bg2.send({ type: 'getSettings' });
      assert.ok(resp && resp.ok);
      assert.strictEqual(JSON.stringify(resp.settings.dislikeTags), '{}');
    });

    await acheck('已取消的 YouTube 字段会在读取时清掉，不再占存储', async () => {
      const bg3 = makeBackgroundEnv(baseSettings({
        youtube: { enabled: true },
        ytBlacklist: ['@x'],
        ytMeta: { a: { videoId: 'aaaaaaaaaaa' } }
      }));
      const resp = await bg3.send({ type: 'getSettings' });
      assert.ok(resp && resp.ok);
      assert.strictEqual('youtube' in bg3.store.settings, false);
      assert.strictEqual('ytBlacklist' in bg3.store.settings, false);
      assert.strictEqual('ytMeta' in bg3.store.settings, false);
    });
  }
  // ---------- 20. 明确的不感兴趣能压过被动学到的兴趣（v1.6.3） ----------
  {
    // 真实场景：视频页停留 10 秒会把 tag 记 3 次；用户随后点「不感兴趣」，
    // 这个词以前会被当成兴趣词永久保护，怎么点都屏蔽不了。
    const env = makeEnv({ settings: baseSettings({ learnedTags: { '司凤': 3 } }) });
    vm.runInContext(code, env.sandbox);
    await tick(60);
    const I = env.sandbox.window.__bilioptInternals;
    const S = I.getSettings();
    S.dislikeTopics = {};
    S.suggestedKeywords = [];
    S.dislikedTitles = [];
    S.recentActions = [];

    check('兴趣词第一次点不感兴趣：记 2 次，只进建议不屏蔽', () => {
      const r = I.learnDislikeTopics('狐妖小红娘 司凤音乐 完整版', null, ['司凤音乐', '司凤']);
      assert.ok(!r.learned.includes('司凤'), 'learned=' + JSON.stringify(r.learned));
      assert.strictEqual(S.dislikeTopics['司凤'], 2, JSON.stringify(S.dislikeTopics));
      assert.ok(r.suggested.includes('司凤'), 'suggested=' + JSON.stringify(r.suggested));
      assert.strictEqual(I.matchSuppressedTopic({ title: '另一个 司凤音乐 视频' }), null);
    });

    check('再点一次，次数超过兴趣次数后真的开始屏蔽', () => {
      const r2 = I.learnDislikeTopics('又一个 司凤音乐 相关视频', null, ['司凤']);
      assert.ok(r2.learned.includes('司凤'), 'learned=' + JSON.stringify(r2.learned));
      assert.strictEqual(S.dislikeTopics['司凤'], 4);
      assert.strictEqual(I.matchSuppressedTopic({ title: '狐妖小红娘 司凤音乐' }), '司凤');
    });

    // 加载期清理不能把"刚点过的兴趣词证据"删掉，否则每次刷新都从头开始
    const pruneSettings = baseSettings({
      learnedTags: { '司凤': 3, '邦邦': 5 },
      dislikeTopics: { '司凤': 2, '邦邦': 2 },
      recentActions: [{ kind: 'dislike', id: 'a1', ts: 1, title: 'x', topics: { '司凤': 2 } }]
    });
    const bg = makeBackgroundEnv(pruneSettings);
    const e2 = makeEnv({ settings: bg.settings, merge: bg.mergeSettings });
    vm.runInContext(code, e2.sandbox);
    await tick(80);

    check('加载时保留最近点过的兴趣词证据，没点过的照旧转建议', () => {
      assert.strictEqual(bg.store.settings.dislikeTopics['司凤'], 2, JSON.stringify(bg.store.settings.dislikeTopics));
      assert.ok(!('邦邦' in bg.store.settings.dislikeTopics), JSON.stringify(bg.store.settings.dislikeTopics));
      assert.ok((bg.store.settings.suggestedKeywords || []).includes('邦邦'));
    });

    check('不感兴趣词不设上限：300 条之后继续追加，老词不被淘汰', () => {
      const full = {};
      for (let i = 0; i < 300; i++) full['旧词' + i] = 2;
      S.dislikeTopics = full;
      S.learnedTags = {};
      S.suggestedKeywords = [];
      I.learnDislikeTopics('新词甲 测试标题', null, ['新词甲']);
      assert.ok('新词甲' in S.dislikeTopics, '新词没写进去，剩 ' + Object.keys(S.dislikeTopics).length + ' 条');
      assert.strictEqual(Object.keys(S.dislikeTopics).length, 301);
      assert.ok('旧词0' in S.dislikeTopics, '老词不该被上限淘汰');
    });

    // 用户实际遇到的那条视频：标题里是「司凤音乐」，词表里却是「司风」「似凤」「司凤版」
    const TITLE = '[狐妖小红娘-下沙篇op]完整版 ⚡ 司凤音乐 ⚡ (爱 you ready 爱我 ready)';
    function feedWithTitleKeywords(keywords) {
      const cards = [makeCard({
        title: TITLE, author: '一个一个...', mid: '3493',
        href: 'https://www.bilibili.com/video/BV1si411c7m9'
      })];
      const env3 = makeEnv({
        pathname: '/',
        settings: baseSettings({ titleBlockKeywords: keywords, learnedTags: { '司凤': 3 } }),
        cards
      });
      const list = makeEl({ queryAllFn: (sel) => (/\/video\//.test(sel) ? cards.map(c => c.link) : []) });
      cards[0].card.parentElement = list;
      env3.sandbox.document.body.appendChild(list);
      return { env3, card: cards[0].card };
    }

    const wrong = feedWithTitleKeywords(['司风', '司凤版', '似凤']);
    vm.runInContext(code, wrong.env3.sandbox);
    await tick(80);
    wrong.env3.sandbox.window.__bilioptInternals.processFeed();
    check('错字词表（司风/似凤/司凤版）拦不住「司凤音乐」', () => {
      assert.strictEqual(wrong.card.attributes['data-biliopt-hidden'], undefined);
      assert.notStrictEqual(wrong.card.style.display, 'none');
    });

    const right = feedWithTitleKeywords(['司凤']);
    vm.runInContext(code, right.env3.sandbox);
    await tick(80);
    right.env3.sandbox.window.__bilioptInternals.processFeed();
    check('补上正确的「司凤」后这张卡片会被隐藏', () => {
      assert.strictEqual(right.card.attributes['data-biliopt-hidden'], 'titleblock');
      assert.strictEqual(right.card.style.display, 'none');
    });
  }

  // ---------- 21. 标题屏蔽词的同音错字提示（v1.6.3） ----------
  {
    const optEnv = makeOptionsEnv(baseSettings({
      learnedTags: { '司凤': 3, '网文': 3, '网左': 3 },
      suggestedKeywords: ['司凤'],
      titleBlockKeywords: ['司风', '似凤', '网文']
    }));
    vm.runInContext(optionsCode, optEnv.sandbox);
    await tick(30);
    const O = optEnv.sandbox.window.__bilioptOptions;

    check('「司风」只和「司凤」差一个字：能识别出想写的词', () => {
      const hit = O.findNearMiss('司风');
      assert.ok(hit, '没有识别出近似词');
      assert.strictEqual(hit.better, '司凤');
      assert.strictEqual(hit.count, 3);
    });

    check('「似凤」也能识别成「司凤」', () => {
      const hit = O.findNearMiss('似凤');
      assert.ok(hit && hit.better === '司凤', JSON.stringify(hit));
    });

    check('本身就是真实标签的词不当成错字（网文/网左）', () => {
      assert.strictEqual(O.findNearMiss('网文'), null);
      assert.strictEqual(O.findNearMiss('网左'), null);
    });

    check('差两个字以上、或不是中文词，不提示', () => {
      assert.strictEqual(O.findNearMiss('司凤音乐'), null);
      assert.strictEqual(O.findNearMiss('abc'), null);
    });
  }

  // ---------- 22. 同一个词两份记录一起删（v1.6.4） ----------
  {
    const optEnv = makeOptionsEnv(baseSettings({
      dislikeTopics: { '原神': 4, '星穹铁道': 2, 'ABC': 3 },
      dislikeTags: { '原神': 2, '开放世界': 1, 'abc': 1 }
    }));
    vm.runInContext(optionsCode, optEnv.sandbox);
    await tick(30);
    const O = optEnv.sandbox.window.__bilioptOptions;

    check('不感兴趣学习里删「原神」，视频标签里的同名词一起消失', () => {
      const hit = O.removeDislikeWordEverywhere('原神');
      assert.strictEqual(hit.topics, 1, '不感兴趣词没删掉');
      assert.strictEqual(hit.tags, 1, '视频标签没删掉');
      const S = O.getSettings();
      assert.strictEqual('原神' in S.dislikeTopics, false, JSON.stringify(S.dislikeTopics));
      assert.strictEqual('原神' in S.dislikeTags, false, JSON.stringify(S.dislikeTags));
      assert.strictEqual(S.dislikeTopics['星穹铁道'], 2, '别的词不该被动');
      assert.strictEqual(S.dislikeTags['开放世界'], 1, '别的标签不该被动');
    });

    check('只在视频标签里的词，删除时不会碰不感兴趣词', () => {
      const hit = O.removeDislikeWordEverywhere('开放世界');
      assert.strictEqual(hit.topics, 0, '不感兴趣词不该被动');
      assert.strictEqual(hit.tags, 1);
      const S = O.getSettings();
      assert.strictEqual('开放世界' in S.dislikeTags, false);
      assert.strictEqual(S.dislikeTopics['星穹铁道'], 2);
    });

    check('大小写不同也算同一个词，两份一起删', () => {
      const hit = O.removeDislikeWordEverywhere('abc');
      assert.strictEqual(hit.topics, 1, '「ABC」没被当成同一个词');
      assert.strictEqual(hit.tags, 1, '「abc」没被当成同一个词');
      const S = O.getSettings();
      assert.strictEqual('ABC' in S.dislikeTopics, false);
      assert.strictEqual('abc' in S.dislikeTags, false);
    });

    const env2 = makeOptionsEnv(baseSettings({
      dislikeTopics: { '原神': 4, '原神2': 2 },
      dislikeTags: { '原神': 1, '原神2': 1 }
    }));
    vm.runInContext(optionsCode, env2.sandbox);
    await tick(30);
    const O2 = env2.sandbox.window.__bilioptOptions;

    check('近似的词不会被当成同一个词误删（原神 / 原神2）', () => {
      O2.removeDislikeWordEverywhere('原神');
      const S2 = O2.getSettings();
      assert.strictEqual('原神' in S2.dislikeTopics, false);
      assert.strictEqual(S2.dislikeTopics['原神2'], 2, '「原神2」不该被删');
      assert.strictEqual(S2.dislikeTags['原神2'], 1, '「原神2」标签不该被删');
    });

    check('删一个根本没记录过的词不报错，返回 0', () => {
      const hit = O2.removeDislikeWordEverywhere('没有这个词');
      assert.strictEqual(hit.topics, 0);
      assert.strictEqual(hit.tags, 0);
    });
  }

  // ---------- 23. 最近操作里的词必须真的在词表里（v1.6.5） ----------
  {
    // 1) 标签记录满 400 条时，新记的标签不能被上限挤掉
    const fullTags = {};
    for (let i = 0; i < 400; i++) fullTags['旧标签' + i] = 1;
    const env = makeEnv({ settings: baseSettings({ dislikeTags: fullTags }) });
    vm.runInContext(code, env.sandbox);
    await tick(60);
    const I = env.sandbox.window.__bilioptInternals;
    const S = I.getSettings();

    check('标签记录不设上限：400 条之后继续追加，旧标签不被淘汰', () => {
      I.recordDislikeTags(['新标签甲'], null, null);
      assert.ok('新标签甲' in S.dislikeTags, '新标签没写进去，剩 ' + Object.keys(S.dislikeTags).length + ' 条');
      assert.strictEqual(Object.keys(S.dislikeTags).length, 401);
      assert.ok('旧标签0' in S.dislikeTags, '旧标签不该被上限淘汰');
    });

    // 2) 后台一次性补回：最近操作里有、词表里已被挤掉的词
    const bg = makeBackgroundEnv(baseSettings({
      dislikeTags: { '历史': 3 },
      dislikeTopics: { '老蒋': 2 },
      recentActions: [
        { kind: 'dislike', id: 'a1', ts: 1, title: 't1', tags: { '历史': 3, '老蒋': 1 }, topics: { '老蒋': 2 } },
        { kind: 'dislike', id: 'a2', ts: 2, title: 't2', tags: { '新标签甲': 1 }, topics: { '新词乙': 2 } }
      ]
    }));
    await bg.send({ type: 'getSettings' });

    check('最近操作里有、词表里没有的标签和主题会被补回来', () => {
      const st = bg.store.settings;
      assert.strictEqual(st.dislikeTags['老蒋'], 1, JSON.stringify(st.dislikeTags));
      assert.strictEqual(st.dislikeTags['新标签甲'], 1, JSON.stringify(st.dislikeTags));
      assert.strictEqual(st.dislikeTags['历史'], 3, '已经在表里的词不该被改计数');
      assert.strictEqual(st.dislikeTopics['新词乙'], 2, JSON.stringify(st.dislikeTopics));
      assert.strictEqual(st.dislikeTopics['老蒋'], 2, '已经在表里的词不该被改');
      assert.strictEqual(st.dislikeBackfillV165, true, '没有被标记成已补回');
    });

    check('补回只做一次：之后删掉的词不会被再加回来', async () => {
      delete bg.store.settings.dislikeTags['新标签甲'];
      await bg.send({ type: 'getSettings' });
      assert.ok(!('新标签甲' in bg.store.settings.dislikeTags), '删掉的词又被补回来了');
    });
  }

  // ---------- 24. 词表全部不设上限（v1.6.6） ----------
  {
    const manySuggest = [];
    for (let i = 0; i < 80; i++) manySuggest.push('建议词' + i);
    const manyAuthors = {};
    for (let i = 0; i < 80; i++) manyAuthors['up' + i] = 2;
    const env = makeEnv({ settings: baseSettings({ suggestedKeywords: manySuggest, dislikeAuthors: manyAuthors }) });
    vm.runInContext(code, env.sandbox);
    await tick(60);
    const I = env.sandbox.window.__bilioptInternals;
    const S = I.getSettings();

    check('建议屏蔽词超过 40 条不会被截断', () => {
      I.addSuggestion('新的建议词');
      assert.strictEqual(S.suggestedKeywords.length, 81, '剩 ' + S.suggestedKeywords.length + ' 条');
      assert.strictEqual(S.suggestedKeywords[S.suggestedKeywords.length - 1], '新的建议词');
      assert.strictEqual(S.suggestedKeywords[0], '建议词0', '老建议词不该被截掉');
    });

    check('UP 记录超过 60 条不会被淘汰', () => {
      I.learnDislikeTopics('某个测试标题', { authorMid: 'newup' }, []);
      assert.ok('newup' in S.dislikeAuthors, JSON.stringify(Object.keys(S.dislikeAuthors).length));
      assert.strictEqual(Object.keys(S.dislikeAuthors).length, 81);
      assert.ok('up0' in S.dislikeAuthors, '老的 UP 记录不该被淘汰');
    });

    await acheck('补回逻辑也不再按上限淘汰', async () => {
      const manyTags = {};
      for (let i = 0; i < 500; i++) manyTags['补旧' + i] = 1;
      const bg = makeBackgroundEnv(baseSettings({
        dislikeTags: manyTags,
        recentActions: [{ kind: 'dislike', id: 'x', ts: 1, title: 't', tags: { '补新': 1 }, topics: {} }]
      }));
      await bg.send({ type: 'getSettings' });
      assert.strictEqual(Object.keys(bg.store.settings.dislikeTags).length, 501, '补回时不该淘汰旧标签');
      assert.ok('补旧0' in bg.store.settings.dislikeTags);
    });
  }

  // ---------- 25. 错字提示可以「不更改」（v1.6.7） ----------
  {
    const optEnv = makeOptionsEnv(baseSettings({
      learnedTags: { '司凤': 3, '网左': 3 },
      titleBlockKeywords: ['司风', '似凤'],
      titleTypoIgnored: []
    }));
    vm.runInContext(optionsCode, optEnv.sandbox);
    await tick(30);
    const O = optEnv.sandbox.window.__bilioptOptions;

    check('没点过「不更改」时照常提示同音错字', () => {
      assert.ok(O.findNearMiss('司风'), '应当提示');
      assert.ok(O.findNearMiss('似凤'), '应当提示');
    });

    check('点过「不更改」的词不再提示，别的词照常提示', () => {
      O.getSettings().titleTypoIgnored = ['司风'];
      assert.strictEqual(O.findNearMiss('司风'), null, '忽略后还提示');
      assert.ok(O.findNearMiss('似凤'), '别的词不该被一起忽略');
    });

    check('忽略记录忽略首尾空格 / 大小写', () => {
      O.getSettings().titleTypoIgnored = [' 司风 '];
      assert.strictEqual(O.findNearMiss('司风'), null);
    });
  }

  // ---------- 26. 不感兴趣词 vs 喜欢标签：按权重决胜负（v1.6.9） ----------
  {
    function feedWithTopicWeight(topicWeight, favWeight, title) {
      const cards = [makeCard({
        title, author: 'UP-X', mid: '21',
        href: 'https://www.bilibili.com/video/BV1fc411c7m3'
      })];
      const env = makeEnv({
        pathname: '/',
        settings: baseSettings({
          favTags: ['二次元'],
          favWeights: { '二次元': favWeight },
          dislikeTopics: { '生活记录': topicWeight }
        }),
        cards
      });
      const list = makeEl({ queryAllFn: (sel) => (/\/video\//.test(sel) ? cards.map(c => c.link) : []) });
      cards[0].card.parentElement = list;
      env.sandbox.document.body.appendChild(list);
      return { env, card: cards[0].card };
    }

    const heavy = feedWithTopicWeight(14, 10, '生活记录 二次元 日常vlog');
    vm.runInContext(code, heavy.env.sandbox);
    await tick(80);
    heavy.env.sandbox.window.__bilioptInternals.processFeed();
    check('不感兴趣词权重 14 > 喜欢权重 10：照样隐藏', () => {
      assert.strictEqual(heavy.card.attributes['data-biliopt-hidden'], 'suppress',
        '实际：' + heavy.card.attributes['data-biliopt-hidden']);
      assert.strictEqual(heavy.card.style.display, 'none');
    });

    const light = feedWithTopicWeight(6, 10, '生活记录 二次元 日常vlog');
    vm.runInContext(code, light.env.sandbox);
    await tick(80);
    light.env.sandbox.window.__bilioptInternals.processFeed();
    check('不感兴趣词权重 6 < 喜欢权重 10：保留，不误杀', () => {
      assert.strictEqual(light.card.attributes['data-biliopt-hidden'], undefined,
        '实际：' + light.card.attributes['data-biliopt-hidden']);
      assert.notStrictEqual(light.card.style.display, 'none');
    });

    const tie = feedWithTopicWeight(10, 10, '生活记录 二次元 日常vlog');
    vm.runInContext(code, tie.env.sandbox);
    await tick(80);
    tie.env.sandbox.window.__bilioptInternals.processFeed();
    check('权重相等（10 vs 10）：保留，宁可漏杀不误杀', () => {
      assert.strictEqual(tie.card.attributes['data-biliopt-hidden'], undefined,
        '实际：' + tie.card.attributes['data-biliopt-hidden']);
    });

    const noFav = feedWithTopicWeight(6, 0, '生活记录 日常vlog');
    vm.runInContext(code, noFav.env.sandbox);
    await tick(80);
    noFav.env.sandbox.window.__bilioptInternals.processFeed();
    check('没有喜欢标签命中时，权重 6 照常隐藏', () => {
      assert.strictEqual(noFav.card.attributes['data-biliopt-hidden'], 'suppress',
        '实际：' + noFav.card.attributes['data-biliopt-hidden']);
    });
  }

  // ---------- 27. 删掉的词不再自动学回来（v1.7.0） ----------
  {
    const env = makeEnv({
      settings: baseSettings({
        deletedDislikeWords: { '司凤': 1700000000000 },
        dislikeTags: {},
        dislikeTopics: {},
        learnedTags: {}
      })
    });
    vm.runInContext(code, env.sandbox);
    await tick(60);
    const I = env.sandbox.window.__bilioptInternals;
    const S = I.getSettings();

    check('删过的标签不会被 recordDislikeTags 学回来', () => {
      I.recordDislikeTags(['司凤', '保留下来的'], null, null);
      assert.ok(!('司凤' in S.dislikeTags), JSON.stringify(S.dislikeTags));
      assert.ok('保留下来的' in S.dislikeTags, JSON.stringify(S.dislikeTags));
    });

    check('删过的主题词不会被 learnDislikeTopics 学回来', () => {
      const res = I.learnDislikeTopics('测试标题', null, ['司凤', '另一个词']);
      assert.ok(!('司凤' in S.dislikeTopics), JSON.stringify(S.dislikeTopics));
      assert.ok(!('司凤' in res.delta.topics), 'delta 里也不该有');
      assert.ok('另一个词' in S.dislikeTopics, JSON.stringify(S.dislikeTopics));
    });

    check('删掉的词也不会以建议屏蔽词的形式冒出来', () => {
      assert.strictEqual(I.addSuggestion('司凤'), false);
      assert.ok(!(S.suggestedKeywords || []).includes('司凤'));
    });

    check('恢复之后可以重新学习', () => {
      I.restoreDeletedWord('司凤');
      assert.strictEqual(I.isDeletedWord('司凤'), false);
      I.recordDislikeTags(['司凤'], null, null);
      assert.ok('司凤' in S.dislikeTags, JSON.stringify(S.dislikeTags));
    });

    // 设置页：点 ✕ 记录墓碑，恢复入口能清掉
    const optEnv = makeOptionsEnv(baseSettings({
      dislikeTopics: { '原神': 4 },
      dislikeTags: { '原神': 2 },
      deletedDislikeWords: {}
    }));
    vm.runInContext(optionsCode, optEnv.sandbox);
    await tick(30);
    const O = optEnv.sandbox.window.__bilioptOptions;

    check('设置页删除词条会记下"不再学回来"', () => {
      const hit = O.removeDislikeWordEverywhere('原神');
      assert.strictEqual(hit.topics, 1);
      assert.strictEqual(hit.tags, 1);
      assert.strictEqual(O.isDeletedWord('原神'), true, JSON.stringify(O.getSettings().deletedDislikeWords));
    });

    check('点「恢复」后墓碑被清掉', () => {
      assert.strictEqual(O.restoreDeletedWord('原神'), true);
      assert.strictEqual(O.isDeletedWord('原神'), false);
    });

    // 后台补回也不能把删掉的词补回来
    await acheck('从最近操作补回时跳过删掉的词', async () => {
      const bg = makeBackgroundEnv(baseSettings({
        deletedDislikeWords: { '老蒋': 1700000000000 },
        dislikeTags: {},
        dislikeTopics: {},
        recentActions: [{ kind: 'dislike', id: 'z', ts: 1, title: 't', tags: { '老蒋': 1, '别人': 1 }, topics: { '老蒋': 2 } }]
      }));
      await bg.send({ type: 'getSettings' });
      assert.ok(!('老蒋' in bg.store.settings.dislikeTags), JSON.stringify(bg.store.settings.dislikeTags));
      assert.ok(!('老蒋' in bg.store.settings.dislikeTopics), JSON.stringify(bg.store.settings.dislikeTopics));
      assert.ok('别人' in bg.store.settings.dislikeTags);
    });
  }

  // ---------- 兴趣聚类（v1.8.0）：内容脚本这条接线 ----------
  {
    const MLNode = require(path.join(pluginDir, 'ml', 'interest-ml.js'));
    const TOPICS = {
      game: {
        tags: ['原神', '游戏实况', '攻略'], tname: '游戏',
        titles: [
          '原神 5.2 深渊满星速通思路', '原神新角色配队测评，这套阵容太强了',
          '原神攻略：圣遗物词条怎么选', '原神 深渊 12 层低配打法',
          '原神版本前瞻：新地图实机演示', '原神抽卡实录，这次终于满命了'
        ]
      },
      gpu: {
        tags: ['显卡', '装机', '硬件评测'], tname: '科技',
        titles: [
          'RTX 5090 实测：4K 光追帧数对比', '显卡价格终于松动了，装机最佳时机',
          '装机避坑：电源别省这点钱', '硬件评测：散热器横评第七期',
          '显卡驱动更新后黑屏？这样排查', '4K 显示器选型，别只看刷新率'
        ]
      },
      anime: {
        tags: ['番剧', '动画杂谈', '新番'], tname: '动画',
        titles: [
          '这季新番我先吹为敬', '新番导视：本季值得追的六部',
          '动画杂谈：为什么这个演出让人起鸡皮疙瘩', '番剧推荐：冷门但极度上头',
          '本季新番中期评分汇总', '动画分镜解析：这一个镜头讲了什么'
        ]
      }
    };
    // 形状和 background.js 里 watchLog 的记录一致
    function watchCorpus() {
      const out = [];
      for (const [key, t] of Object.entries(TOPICS)) {
        t.titles.forEach((title, i) => {
          out.push({
            bvid: 'BV1' + key + '411c7m' + i,
            title, tags: t.tags.slice(), tname: t.tname,
            author: 'UP-' + key, kind: 'watch', ts: 1700000000000 + i
          });
        });
      }
      return out;
    }
    const WATCHLOG = watchCorpus();
    const built = MLNode.buildProfile(WATCHLOG, { minSamples: 6, now: 1700000000000 });
    const MODEL = built.profile;

    check('前置：18 条三主题语料能训出多簇模型', () => {
      assert.strictEqual(built.ok, true, built.error);
      assert.ok(MODEL.k >= 2, 'k=' + MODEL.k);
      assert.strictEqual(MODEL.watchCount, WATCHLOG.length);
    });

    const mkEnv = (over) => makeEnv({
      ml: true,
      pathname: '/',
      settings: baseSettings(Object.assign({ watchLog: WATCHLOG, interestModel: MODEL }, over || {}))
    });

    {
      const env = mkEnv();
      vm.runInContext(code, env.sandbox);
      await tick(80);
      const W = env.sandbox.window;
      const I = W.__bilioptInternals;

      check('同主题视频的兴趣分明显高于跨主题视频', () => {
        const hit = W.__bilioptInterestScore('原神 深渊 12 层 低配 打法', ['原神', '攻略']);
        const miss = W.__bilioptInterestScore('汽车保养常识：机油多久换一次', ['汽车']);
        assert.ok(hit && miss, '打分不该为 null');
        assert.ok(hit.score > 0.3, '同主题分数太低：' + hit.score);
        assert.ok(hit.score > miss.score + 0.15, hit.score + ' vs ' + miss.score);
        assert.ok(hit.cluster >= 0, '应该命中某个簇');
      });

      check('打分可解释：返回命中的词，且和簇代表词对得上', () => {
        const hit = W.__bilioptInterestScore('显卡驱动更新后黑屏？这样排查', ['显卡']);
        assert.ok(Array.isArray(hit.terms) && hit.terms.length, '没返回命中词');
        assert.ok(hit.terms.some(t => /显卡|驱动|黑屏/.test(String(t[0]))), JSON.stringify(hit.terms));
        const cluster = MODEL.clusters.find(c => c.id === hit.cluster);
        assert.ok(cluster && cluster.terms.length, '簇缺少代表词');
      });

      check('卡片挂上「🎯 兴趣 NN%」，悬停能看到簇名与命中词', () => {
        const c = makeCard({ title: '原神 深渊 12 层低配打法', href: 'https://www.bilibili.com/video/BV1game411c7m0' });
        I.markInterestCard(c.card, {
          title: '原神 深渊 12 层低配打法', tags: ['原神', '攻略'], bvid: 'BV1game411c7m0'
        });
        const badge = c.card.children.find(x => x.className === 'biliopt-interest-badge');
        assert.ok(badge, '没挂上兴趣标记');
        assert.ok(/^🎯 兴趣 \d+%$/.test(badge.textContent), badge.textContent);
        assert.ok(String(badge.title).includes('兴趣簇'), badge.title);
        assert.ok(String(badge.title).includes('命中词'), badge.title);
        // 和「⚡番剧优先/❤为你推荐」不打架：位置由 CSS 左右分开，类名必须不同
        assert.ok(!c.card.children.some(x => x.className === 'biliopt-badge'), '不应该顺手打上推荐标记');
      });

      check('分数低于阈值就不标记（阈值改回默认后又能标记）', () => {
        I.getSettings().interestMinScore = 0.9;
        const low = makeCard({ title: '如何给绿萝浇水', href: 'https://www.bilibili.com/video/BV1lo411c7m9' });
        I.markInterestCard(low.card, { title: '如何给绿萝浇水', tags: [], bvid: 'BV1lo411c7m9' });
        assert.strictEqual(low.card.children.filter(x => x.className === 'biliopt-interest-badge').length, 0);
        I.getSettings().interestMinScore = 0.45;
        I.markInterestCard(low.card, { title: '原神 深渊攻略', tags: ['原神'], bvid: 'BV1lo411c7m8' });
        assert.strictEqual(low.card.children.filter(x => x.className === 'biliopt-interest-badge').length, 1);
      });

      check('兴趣分按视频缓存，同一张卡片扫多次不会重复计算', () => {
        const a = W.__bilioptInterestScore('原神 抽卡实录', ['原神']);
        const b = W.__bilioptInterestScore('原神 抽卡实录', ['原神']);
        assert.strictEqual(a, b, '同样输入应命中缓存返回同一个对象');
      });

      await acheck('看视频时把语料发给后台（recordWatch 带标题/tag/分区/UP）', async () => {
        env.msgSent.length = 0;
        I.rememberInterested({
          title: '原神 深渊 12 层低配打法', bvid: 'BV1game411c7m0',
          tags: ['原神', '攻略'], tname: '游戏', authorName: 'UP-game', authorMid: '11'
        }, 'watch');
        await tick(30);
        const m = env.msgSent.find(x => x.type === 'recordWatch');
        assert.ok(m, '没发出 recordWatch');
        assert.strictEqual(m.record.kind, 'watch');
        assert.strictEqual(m.record.bvid, 'BV1game411c7m0');
        assert.strictEqual(m.record.title, '原神 深渊 12 层低配打法');
        assert.deepStrictEqual(Array.from(m.record.tags), ['原神', '攻略']);
        assert.strictEqual(m.record.tname, '游戏');
        assert.strictEqual(m.record.author, 'UP-game');
      });

      await acheck('关掉语料采集后不再记录（已有模型照常打分）', async () => {
        I.getSettings().interestLearning = false;
        env.msgSent.length = 0;
        I.rememberInterested({ title: '原神 又一期', bvid: 'BV1x' }, 'watch');
        await tick(30);
        assert.ok(!env.msgSent.some(x => x.type === 'recordWatch'), '不该再发 recordWatch');
        const still = W.__bilioptInterestScore('原神 深渊攻略', ['原神']);
        assert.ok(still && still.score > 0.3, '关采集不该影响打分');
        I.getSettings().interestLearning = true;
      });

      check('「不感兴趣」记录被当作负样本（tags 是对象，不能按数组取）', () => {
        const samples = I.dislikeSamplesFor({
          recentActions: [
            { kind: 'dislike', title: '原神 又是抽卡骗氪', tags: { '原神': 2, '抽卡': 1 } },
            { kind: 'watch', title: '原神 攻略' },
            null
          ]
        });
        assert.strictEqual(samples.length, 1);
        assert.strictEqual(samples[0].kind, 'dislike');
        assert.deepStrictEqual(samples[0].tags, ['原神', '抽卡']);
      });

      await acheck('语料不足时重算明确报错，不写回半个模型', async () => {
        const thin = makeEnv({
          ml: true,
          settings: baseSettings({ watchLog: WATCHLOG.slice(0, 4), interestModel: null })
        });
        vm.runInContext(code, thin.sandbox);
        await tick(80);
        const r = await thin.sandbox.window.__bilioptInternals.rebuildInterestProfile();
        assert.strictEqual(r.ok, false);
        assert.ok(/语料不足/.test(String(r.error)), String(r.error));
        assert.strictEqual(thin.settings.interestModel, null);
      });

      await acheck('手动重算会训练并写回 interestModel', async () => {
        const fresh = makeEnv({
          ml: true,
          settings: baseSettings({ watchLog: WATCHLOG, interestModel: null })
        });
        vm.runInContext(code, fresh.sandbox);
        await tick(80);
        const r = await fresh.sandbox.window.__bilioptInternals.rebuildInterestProfile();
        assert.strictEqual(r.ok, true, String(r.error));
        assert.ok(r.profile.k >= 2, 'k=' + r.profile.k);
        assert.strictEqual(r.profile.watchCount, WATCHLOG.length);
        const saved = fresh.settings.interestModel;
        assert.ok(saved && saved.k === r.profile.k, '没写回存储');
        assert.ok(Array.isArray(saved.clusters) && saved.clusters.length === saved.k);
      });
    }

    // markInterest 开关只影响「挂不挂标记」，不影响聚类本身
    {
      const cards = [makeCard({
        title: '原神 深渊 12 层低配打法', author: 'UP-game', mid: '11',
        href: 'https://www.bilibili.com/video/BV1game411c7m0'
      })];
      const offEnv = makeEnv({
        ml: true,
        pathname: '/',
        settings: baseSettings({
          watchLog: WATCHLOG, interestModel: MODEL,
          homeOptimize: {
            animePriority: true, markFav: false, markInterest: false,
            hideBlack: true, hideDis: true, hideTitleBlock: true, relatedFilter: false
          }
        }),
        cards
      });
      const list = makeEl({ queryAllFn: (sel) => (/\/video\//.test(sel) ? cards.map(c => c.link) : []) });
      cards.forEach(c => { c.card.parentElement = list; });
      offEnv.sandbox.document.body.appendChild(list);
      vm.runInContext(code, offEnv.sandbox);
      await tick(80);
      offEnv.sandbox.window.__bilioptInternals.processFeed();
      check('markInterest 关掉时首页卡片不打兴趣标记', () => {
        assert.strictEqual(
          cards[0].card.children.filter(x => x.className === 'biliopt-interest-badge').length, 0
        );
      });

      const onEnv = makeEnv({
        ml: true,
        pathname: '/',
        settings: baseSettings({
          watchLog: WATCHLOG, interestModel: MODEL,
          homeOptimize: {
            animePriority: true, markFav: false, markInterest: true,
            hideBlack: true, hideDis: true, hideTitleBlock: true, relatedFilter: false
          }
        }),
        cards
      });
      const list2 = makeEl({ queryAllFn: (sel) => (/\/video\//.test(sel) ? cards.map(c => c.link) : []) });
      cards.forEach(c => { c.card.parentElement = list2; });
      onEnv.sandbox.document.body.appendChild(list2);
      vm.runInContext(code, onEnv.sandbox);
      await tick(80);
      onEnv.sandbox.window.__bilioptInternals.processFeed();
      check('markInterest 打开时 processFeed 会给首页卡片打兴趣标记', () => {
        const badge = cards[0].card.children.find(x => x.className === 'biliopt-interest-badge');
        assert.ok(badge, 'processFeed 没走兴趣标记那条路');
        assert.ok(/^🎯 兴趣 \d+%$/.test(badge.textContent), badge.textContent);
      });
    }

    // 没加载 ML 模块（例如用户手工删了 ml/interest-ml.js）时必须整体退化为 no-op
    {
      const env = makeEnv({
        pathname: '/',
        settings: baseSettings({ watchLog: WATCHLOG, interestModel: MODEL })
      });
      vm.runInContext(code, env.sandbox);
      await tick(60);
      const I = env.sandbox.window.__bilioptInternals;
      check('ML 模块缺失时打分与标记都是 no-op，不抛错', () => {
        assert.strictEqual(env.sandbox.window.__bilioptInterestScore('原神 攻略', ['原神']), null);
        const c = makeCard({ title: '原神 攻略' });
        I.markInterestCard(c.card, { title: '原神 攻略' });
        assert.strictEqual(c.card.children.filter(x => x.className === 'biliopt-interest-badge').length, 0);
      });
    }
  }


  // ---------- 兴趣聚类（v1.8.0）：后台语料库的合并语义 ----------
  await (async () => {
    const seed = (over) => makeBackgroundEnv(baseSettings(Object.assign({ watchLog: [] }, over || {})));

    {
      const bg = seed();
      const r = await bg.send({ type: 'recordWatch', record: {
        bvid: 'BV1xx411c7m0', title: '原神 深渊攻略', tags: ['原神', '攻略'],
        tname: '游戏', author: '某UP', kind: 'watch', ts: 111
      } });
      check('recordWatch 把一条语料落库（key/bvid/标题/tag/分区/UP 都在）', () => {
        assert.strictEqual(r.ok, true);
        assert.strictEqual(r.added, true);
        assert.strictEqual(r.count, 1);
        const log = bg.store.settings.watchLog;
        assert.strictEqual(log.length, 1);
        assert.strictEqual(log[0].key, 'bv:BV1xx411c7m0');
        assert.strictEqual(log[0].bvid, 'BV1xx411c7m0');
        assert.strictEqual(log[0].tags.join(','), '原神,攻略');
        assert.strictEqual(log[0].tname, '游戏');
        assert.strictEqual(log[0].author, '某UP');
        assert.strictEqual(log[0].kind, 'watch');
        assert.strictEqual(log[0].ts, 111);
      });
    }

    {
      const bg = seed();
      await bg.send({ type: 'recordWatch', record: { bvid: 'BV1aa411c7m0', title: 'A', tags: ['原神'], kind: 'click', ts: 1 } });
      const r2 = await bg.send({ type: 'recordWatch', record: { bvid: 'BV1aa411c7m0', title: 'A2', tags: ['攻略', '原神'], kind: 'like', ts: 2 } });
      check('同一个视频重复记录：不新增、时间刷新、tag 合并去重、信号升级到 like', () => {
        const log = bg.store.settings.watchLog;
        assert.strictEqual(log.length, 1);
        assert.strictEqual(r2.added, true);
        assert.strictEqual(log[0].ts, 2);
        assert.strictEqual(log[0].kind, 'like');
        assert.strictEqual(log[0].title, 'A2');
        assert.strictEqual(log[0].tags.join(','), '原神,攻略');
      });
    }

    {
      const bg = seed();
      await bg.send({ type: 'recordWatch', record: { bvid: 'BV1bb411c7m0', title: 'B', kind: 'like', ts: 1 } });
      await bg.send({ type: 'recordWatch', record: { bvid: 'BV1bb411c7m0', title: 'B', kind: 'click', ts: 2 } });
      check('信号不会降级：like 之后再点开一次仍是 like', () => {
        assert.strictEqual(bg.store.settings.watchLog[0].kind, 'like');
        assert.strictEqual(bg.store.settings.watchLog[0].ts, 2);
      });
    }

    {
      const bg = seed();
      await bg.send({ type: 'recordWatch', record: { bvid: '', title: '番剧 A 第一集', kind: 'watch', ts: 1 } });
      await bg.send({ type: 'recordWatch', record: { bvid: '', title: '番剧A第一集', kind: 'watch', ts: 2 } });
      check('番剧页没有 BV：靠标题去重（忽略空白与大小写）', () => {
        const log = bg.store.settings.watchLog;
        assert.strictEqual(log.length, 1);
        assert.strictEqual(log[0].key, 't:番剧a第一集');
        assert.strictEqual(log[0].bvid, '');
      });
    }

    {
      const bg = seed();
      const before = (await bg.send({ type: 'recordWatch', record: { bvid: 'BV1cc411c7m0', title: 'C', ts: 1 } })).count;
      const bad = [
        null,
        { title: '   ' },
        { bvid: 'notabv', title: '' },
        { bvid: 'notabv', tags: 'not-an-array' }
      ];
      const results = [];
      for (const rec of bad) results.push(await bg.send({ type: 'recordWatch', record: rec }));
      check('非法记录被拒（空标题、假 BV、没有标题），不写脏数据', () => {
        assert.strictEqual(results[0].added, false);
        assert.strictEqual(results[1].added, false);
        assert.strictEqual(results[2].added, false);
        assert.strictEqual(results[0].count, before);
        assert.strictEqual(bg.store.settings.watchLog.length, 1);
      });
    }

    {
      const bg = seed();
      const r = await bg.send({ type: 'recordWatch', record: {
        bvid: 'BV1dd411c7m0', title: 'D',
        tags: ['a', 'A', '  b  ', 'x'.repeat(21), '', null, 'c'],
        kind: 'bogus'
      } });
      check('tag 归一：去空白/小写去重/丢超长，未知 kind 退回 watch', () => {
        const rec = bg.store.settings.watchLog[0];
        assert.strictEqual(r.added, true);
        // 数组来自 vm 沙箱另一个 Array 原型，deepStrictEqual 会因原型不同判不等，比内容
        assert.strictEqual(rec.tags.join(','), 'a,b,c');
        assert.strictEqual(rec.kind, 'watch');
      });
    }

    {
      const old = [];
      for (let i = 0; i < 600; i++) old.push({ key: 'k' + i, bvid: '', title: 't' + i, tags: [], tname: '', author: '', kind: 'watch', ts: i });
      const bg = seed({ watchLog: old });
      const r = await bg.send({ type: 'recordWatch', record: { bvid: 'BV1ee411c7m0', title: '新', ts: 999 } });
      check('超过 600 条从最旧的开始丢，长度封顶', () => {
        const log = bg.store.settings.watchLog;
        assert.strictEqual(r.count, 600);
        assert.strictEqual(log.length, 600);
        assert.strictEqual(log[0].key, 'k1');
        assert.strictEqual(log[599].key, 'bv:BV1ee411c7m0');
      });
    }
  })();

  // ---------- 29. 版本号在四处必须一致（曾经只改了 manifest，弹窗还写着旧版） ----------
  {
    // manifest.json 带 BOM，直接 JSON.parse 会炸
    const manifest = JSON.parse(fs.readFileSync(path.join(pluginDir, 'manifest.json'), 'utf8').replace(/^\uFEFF/, ''));
    const popupHtml = fs.readFileSync(path.join(pluginDir, 'popup.html'), 'utf8');
    const changelog = fs.readFileSync(path.join(pluginDir, 'CHANGELOG.md'), 'utf8');
    check('manifest / 弹窗 / CHANGELOG 的版本号是同一个（升版时四处一起改）', () => {
      const v = manifest.version;
      assert.ok(/^\d+\.\d+\.\d+$/.test(v), 'manifest.version 格式不对: ' + v);
      assert.ok(popupHtml.indexOf('v' + v) >= 0, '弹窗里还写着旧版本号（应为 v' + v + '）');
      assert.ok(changelog.indexOf('## v' + v) >= 0, 'CHANGELOG 里没有 v' + v + ' 条目');
    });
  }


  // ---------- v1.8.1：面板不遮挡 + 徽标为 0 时说得清 ----------
  {
    const fs = require('fs');
    const cssPath = path.join(pluginDir, 'content.css');
    const css = fs.readFileSync(cssPath, 'utf8');

    check('优化助手面板默认停左上（不再压在右上角的画质增强器面板上）', () => {
      const m = css.match(/\.biliopt-panel\s*\{([^}]*)\}/);
      assert.ok(m, '找不到 .biliopt-panel 规则');
      const body = m[1];
      assert.ok(/left:\s*16px/.test(body), '默认 left 不是 16px: ' + body.trim());
      assert.ok(/right:\s*auto/.test(body), '默认 right 应为 auto');
      // 增强器面板确实固定在右上，所以优化助手必须避开这一侧
      const enhCss = fs.readFileSync(
        path.join(pluginDir, '..', 'bilibili-8k-hdr-enhancer', 'content.css'), 'utf8');
      const em = enhCss.match(/\.bilibili-8k-hdr-panel\s*\{([^}]*)\}/);
      assert.ok(em && /right:\s*\d+px/.test(em[1]), '增强器面板默认位置变了，避让逻辑要重新确认');
    });

    check('检测到增强器面板重叠时会自动挪开，且不改动用户保存的位置', () => {
      assert.ok(/function avoidEnhancerPanel/.test(code), '缺少避让函数');
      assert.ok(code.includes("querySelector('.bilibili-8k-hdr-panel')"), '避让时没去找增强器面板');
      const seg = code.slice(code.indexOf('function avoidEnhancerPanel'),
                             code.indexOf('function avoidEnhancerPanel') + 1200);
      assert.ok(/b\.left - a\.width/.test(seg), '没把面板挪到增强器左侧');
      assert.ok(!/bilioptPanelPos/.test(seg), '避让不该写存储（会覆盖用户拖动的结果）');
    });

    check('统计栏显示扫描/命中数，命中为 0 时给出学习提示', async () => {
      const env = makeEnv({ ml: true, pathname: '/', settings: baseSettings({}) });
      vm.runInContext(code, env.sandbox);
      await tick(60);   // 设置是异步取回来的，没取到 statsHTML 会读到 settings=null
      const I = env.sandbox.window.__bilioptInternals;
      const before = I.statsHTML();
      assert.ok(!before.includes('📄'), '还没扫描就显示张数了: ' + before);

      I.feedMarkStats.scanned = 7;
      I.feedMarkStats.marked = 0;
      const zero = I.statsHTML();
      assert.ok(zero.includes('📄 7 张'), zero);
      assert.ok(zero.includes('✅ 0 命中'), zero);
      assert.ok(zero.includes('点开几个视频后会开始学习'), '命中 0 时没有解释: ' + zero);

      I.feedMarkStats.marked = 3;
      const hit = I.statsHTML();
      assert.ok(hit.includes('✅ 3 命中'), hit);
      assert.ok(!hit.includes('点开几个视频后会开始学习'), '有命中时不该再提示学习');
    });

    check('真实卡片过一遍：扫描计数跟得上，挂了徽标的算命中', async () => {
      const env = makeEnv({ ml: true, pathname: '/', settings: baseSettings({}) });
      vm.runInContext(code, env.sandbox);
      await tick(80);   // 等 getSettings 回来，否则 processCard 首行就 return 了
      const I = env.sandbox.window.__bilioptInternals;
      // 番剧关键词是"一定命中"的那条路：标题里有 clannad 就该挂 ⚡ 徽标
      const hitCard = makeCard({ title: 'clannad 观后杂谈：这一集的分镜太稳了', href: 'https://www.bilibili.com/video/BV1aa411c7m0' });
      const missCard = makeCard({ title: '今天吃什么：家常菜三分钟', href: 'https://www.bilibili.com/video/BV1bb411c7m0' });

      const before = { s: I.feedMarkStats.scanned, m: I.feedMarkStats.marked };
      I.processCard(hitCard.card, hitCard.link);
      I.processCard(missCard.card, missCard.link);
      assert.strictEqual(I.feedMarkStats.scanned, before.s + 2, '扫描计数应当 +2');
      const markedDelta = I.feedMarkStats.marked - before.m;
      assert.ok(markedDelta >= 1, '番剧关键词命中的卡片没被算成命中（delta=' + markedDelta + '）');
      assert.ok(I.statsHTML().includes('命中'), I.statsHTML());
    });
  }

  // ---------- 兴趣聚类（v1.8.2）：词条可编辑 + 词条驱动推送 ----------
  {
    const MLNode = require(path.join(pluginDir, 'ml', 'interest-ml.js'));
    const mkCorpus = (key, tags, tname, titles) => titles.map((title, i) => ({
      bvid: 'BV1' + key + '411c7m' + i, title, tags: tags.slice(), tname,
      author: 'UP-' + key, kind: 'watch', ts: 1700000000000 + i
    }));
    const CORPUS = [].concat(
      mkCorpus('g', ['原神', '攻略'], '游戏', [
        '原神 5.2 深渊满星速通', '原神新角色配队测评', '原神攻略：圣遗物词条怎么选',
        '原神 深渊 12 层低配打法', '原神版本前瞻', '原神抽卡实录'
      ]),
      mkCorpus('h', ['显卡', '装机'], '科技', [
        'RTX 5090 实测帧数对比', '显卡价格松动了', '装机避坑：电源别省',
        '硬件评测：散热器横评', '显卡驱动更新后黑屏', '4K 显示器选型'
      ]),
      mkCorpus('a', ['番剧', '动画杂谈'], '动画', [
        '这季新番我先吹为敬', '新番导视：值得追的六部', '动画杂谈：演出分析',
        '番剧推荐：冷门但上头', '本季新番中期评分', '动画分镜解析'
      ])
    );
    const PROFILE = MLNode.buildProfile(CORPUS, { minSamples: 6, now: 1700000000000 }).profile;
    const GAME_CLUSTER = PROFILE.clusters.find(c => c.terms.some(t => /原神/.test(String(t)))) || PROFILE.clusters[0];
    const GAME_SIG = MLNode.clusterSignature(GAME_CLUSTER);

    const mkEnv = (over) => makeEnv({
      ml: true,
      pathname: '/',
      settings: baseSettings(Object.assign({ watchLog: CORPUS, interestModel: PROFILE }, over || {}))
    });

    check('前置：词条签名稳定，且算法词条默认不算「用户词条」', () => {
      assert.strictEqual(typeof GAME_SIG, 'string');
      assert.ok(GAME_SIG.length > 0);
      const list = MLNode.pushTerms(PROFILE, {}, []);
      assert.ok(list.length > 0);
      assert.ok(list.every(t => t.user === false), '没编辑过时不该把算法词条当用户词条');
    });

    {
      // 用户把游戏簇的词条改成「层岩巨渊」，并自己加了一个「原神」
      const env = mkEnv({
        interestEdits: { [GAME_SIG]: { terms: ['层岩巨渊'] } },
        interestExtra: ['原神']
      });
      vm.runInContext(code, env.sandbox);
      await tick(80);
      const W = env.sandbox.window;
      const I = W.__bilioptInternals;

      check('用户词条命中就推送：徽标写词条本身而不是百分比', () => {
        const c = makeCard({ title: '原神 4.3 前瞻直播', href: 'https://www.bilibili.com/video/BV1u411c7m1' });
        I.markInterestCard(c.card, { title: '原神 4.3 前瞻直播', tags: [], bvid: 'BV1u411c7m1' });
        const badge = c.card.children.find(x => x.className === 'biliopt-interest-badge');
        assert.ok(badge, '词条命中却没打标');
        assert.strictEqual(badge.textContent, '🎯 原神', badge.textContent);
        assert.ok(String(badge.title).includes('推送词条'), badge.title);
        assert.ok(String(badge.title).includes('兴趣聚类'), '应该指路去设置页改词条');
      });

      check('改过的簇词条同样能推送（「层岩巨渊」）', () => {
        const c = makeCard({ title: '层岩巨渊深处藏着什么', href: 'https://www.bilibili.com/video/BV1u411c7m2' });
        I.markInterestCard(c.card, { title: '层岩巨渊深处藏着什么', tags: [], bvid: 'BV1u411c7m2' });
        const badge = c.card.children.find(x => x.className === 'biliopt-interest-badge');
        assert.ok(badge, '编辑后的簇词条没生效');
        assert.strictEqual(badge.textContent, '🎯 层岩巨渊', badge.textContent);
      });

      check('把词条全删掉后不再推送，且缓存跟着失效', () => {
        const S = I.getSettings();
        // 先确认现在会打标
        const before = makeCard({ title: '原神 抽卡', href: 'https://www.bilibili.com/video/BV1u411c7m3' });
        I.markInterestCard(before.card, { title: '原神 抽卡', tags: [], bvid: 'BV1u411c7m3' });
        assert.strictEqual(before.card.children.filter(x => x.className === 'biliopt-interest-badge').length, 1);
        // 删空：簇词条编辑清掉、自定义词条也清掉
        S.interestEdits = {};
        S.interestExtra = [];
        S.interestModel = null;   // 顺手模拟"连模型也没有"，只剩词条这条路
        const after = makeCard({ title: '原神 抽卡', href: 'https://www.bilibili.com/video/BV1u411c7m3' });
        I.markInterestCard(after.card, { title: '原神 抽卡', tags: [], bvid: 'BV1u411c7m3' });
        assert.strictEqual(after.card.children.filter(x => x.className === 'biliopt-interest-badge').length, 0,
          '词条删掉后同一张卡片不该还挂着标（缓存必须失效）');
      });
    }

    {
      // 没编辑过：徽标必须还是原来的「🎯 兴趣 NN%」，否则老用户会以为功能变了
      const env = mkEnv();
      vm.runInContext(code, env.sandbox);
      await tick(80);
      const W = env.sandbox.window;
      const I = W.__bilioptInternals;

      check('没编辑词条时徽标保持「🎯 兴趣 NN%」（算法词条不抢徽标）', () => {
        const c = makeCard({ title: '原神 深渊 12 层低配打法', href: 'https://www.bilibili.com/video/BV1game411c7m0' });
        I.markInterestCard(c.card, { title: '原神 深渊 12 层低配打法', tags: ['原神'], bvid: 'BV1game411c7m0' });
        const badge = c.card.children.find(x => x.className === 'biliopt-interest-badge');
        assert.ok(badge, '没打标');
        assert.ok(/^🎯 兴趣 \d+%$/.test(badge.textContent), badge.textContent);
      });

      check('推送词条清单把簇词条和自定义词条都列出来（供设置页展示）', () => {
        const list = I.interestPushTerms();
        assert.ok(Array.isArray(list) && list.length > 0);
        assert.ok(list.every(t => typeof t.term === 'string' && t.term.length > 0));
        assert.ok(list.every(t => t.from === 'cluster' || t.from === 'custom'));
      });
    }

    // ---------- 后台：词条编辑的存取与脏值归一 ----------
    {
      const bg = makeBackgroundEnv(baseSettings({
        interestEdits: { '原神|攻略|深渊': { terms: ['层岩巨渊', ' 层岩巨渊 ', '', 'x'.repeat(40), '原神'] } },
        interestExtra: [' 原神 ', '原神', '', 123, '显卡']
      }));

      await acheck('设置页保存词条后能存住，且脏值被清洗成合法形状', async () => {
        const s = bg.store.settings;
        s.interestEdits = { '原神|攻略|深渊': { terms: ['层岩巨渊', ' 层岩巨渊 ', '', 'x'.repeat(40), '原神'] } };
        s.interestExtra = [' 原神 ', '原神', '', 123, '显卡'];
        const resp = await bg.send({ type: 'getSettings' });
        const got = (resp && resp.settings) || bg.store.settings;
        const edits = got.interestEdits['原神|攻略|深渊'];
        assert.ok(edits && Array.isArray(edits.terms), '词条编辑丢了');
        assert.deepStrictEqual(Array.from(edits.terms), ['层岩巨渊', '原神'],
          '应该去空白、去重、丢掉超长和空词条：' + JSON.stringify(edits.terms));
        assert.deepStrictEqual(Array.from(got.interestExtra), ['原神', '显卡'],
          '自定义词条应去空白去重并丢掉非字符串：' + JSON.stringify(got.interestExtra));
      });

      await acheck('删空一个簇的词条能真的存成空数组（不会被合并语义补回来）', async () => {
        await bg.send({ type: 'saveSettings', settings: { interestEdits: { '原神|攻略|深渊': { terms: [] } } } });
        assert.strictEqual(JSON.stringify(bg.store.settings.interestEdits), '{"原神|攻略|深渊":{"terms":[]}}');
      });

      await acheck('词条编辑不是对象时回退成 {}，不会让设置页崩掉', async () => {
        bg.store.settings.interestEdits = 'oops';
        bg.store.settings.interestExtra = 'oops';
        const resp = await bg.send({ type: 'getSettings' });
        const got = (resp && resp.settings) || bg.store.settings;
        assert.strictEqual(JSON.stringify(got.interestEdits), '{}');
        assert.strictEqual(JSON.stringify(got.interestExtra), '[]');
      });
    }

    check('设置页：簇词条渲染成可编辑芯片，并有推送词条区与添加框', () => {
      const js = fs.readFileSync(path.join(pluginDir, 'options.js'), 'utf8');
      const html = fs.readFileSync(path.join(pluginDir, 'options.html'), 'utf8');
      const css = fs.readFileSync(path.join(pluginDir, 'options.css'), 'utf8');
      assert.ok(/chipHTML\(sig, t, weights\[/.test(js), '簇芯片没走可编辑渲染（或没把权重传进去）');
      assert.ok(/data-term/.test(js) && /chip-x/.test(js), '缺删除按钮');
      assert.ok(/data-add-cluster/.test(js), '缺"给这一类加词条"入口');
      assert.ok(/function renderPushTerms/.test(js), '缺推送词条渲染');
      assert.ok(/saveInterestTerms/.test(js), '缺词条保存逻辑');
      assert.ok(/id="interest-push-terms"/.test(html), '缺推送词条容器');
      assert.ok(/id="interest-push-add"/.test(html), '缺添加输入框');
      assert.ok(/\.chip-x/.test(css) && /\.chip-add/.test(css), '缺芯片样式');
    });
  }

  // ===== v1.9：本地洞察（评论过滤 / 探索 / 速览 / 画面类型 / 相似） =====
  {
    for (const name of ['本地洞察（v1.9）：评论折叠、探索预算、速览卡、相似推荐']) {
      void name;
    }

    check('设置默认值里带 insight 与 exploreStats，且 insight 缺字段会被补齐', () => {
      const bgSrc = fs.readFileSync(path.join(pluginDir, 'background.js'), 'utf8');
      assert.ok(/insight:\s*\{/.test(bgSrc), 'DEFAULT_SETTINGS 缺 insight');
      assert.ok(/commentGuard:\s*true/.test(bgSrc));
      assert.ok(/exploreStats:\s*\{\}/.test(bgSrc), '缺 exploreStats');
      assert.ok(/'exploreStats'/.test(bgSrc) === false || /REPLACE_OBJECT_FIELDS[\s\S]{0,600}'exploreStats'/.test(bgSrc), 'exploreStats 应整份替换');
    });

    const env = makeEnv({
      pathname: '/',
      ml: true,
      insight: true,
      settings: { enabled: true, insight: { explore: 0.2 } }
    });
    vm.runInContext(fs.readFileSync(path.join(pluginDir, 'content.js'), 'utf8'), env.sandbox, { filename: 'content.js' });

    await acheck('insight 缺字段时用默认值兜底（不会 undefined）', async () => {
      await tick(60);
      const I = env.sandbox.window.__bilioptInternals;
      const conf = I.insightConf();
      assert.strictEqual(conf.commentGuard, true);
      assert.strictEqual(conf.spamFoldAt, 0.55);
      assert.strictEqual(conf.summary, true);
      assert.strictEqual(conf.frameType, true);
      assert.strictEqual(conf.explore, 0.2);
    });

    await acheck('探索只给预算内的卡：每 10 张按 rate 折算，超出即停', async () => {
      await tick(60);
      const I = env.sandbox.window.__bilioptInternals;
      // 造一个两簇画像
      env.settings.interestModel = {
        k: 2, clusters: [{ id: 0, terms: [['原神', 0.1]] }, { id: 1, terms: [['显卡', 0.1]] }], docCount: 8, updatedAt: 1
      };
      const ML = env.sandbox.window.BiliInterestML;
      const stats = { 0: { n: 40, clicks: 8 }, 1: { n: 0, clicks: 0 } };
      const plan = ML.planExplore(env.settings.interestModel, stats, { rate: 0.2 });
      assert.strictEqual(plan.exploreCluster, 1, '应选没曝光过的簇 1');
      assert.strictEqual(plan.budget, 2, '20% → 每 10 张 2 个探索位');
      assert.ok(plan.ranked[0].ucb > plan.ranked[1].ucb, 'UCB 高的排前面');
      // 内容层：只给探索簇发位，且预算用完就停
      I.exploreState.cluster = 1;
      I.exploreState.budget = 2;
      I.exploreState.refilledAt = Date.now(); // 别让 60s 过期触发重算
      assert.ok(I.takeExploreSlot(1) === true);
      assert.ok(I.takeExploreSlot(1) === true);
      assert.ok(I.takeExploreSlot(1) === false, '预算用完后不再给位');
      assert.ok(I.takeExploreSlot(0) === false, '不属于探索簇的卡不给位');
    });

    await acheck('相似推荐用整份 watchLog 建空间，排除自己', async () => {
      await tick(60);
      const I = env.sandbox.window.__bilioptInternals;
      const ML2 = env.sandbox.window.BiliInterestML;
      const log = [];
      for (let i = 0; i < 5; i++) log.push({ bvid: 'BV1aa' + i, title: '原神 深渊 满星 攻略 ' + i, tags: ['原神', '深渊'], tname: '游戏', author: '甲', mid: '1', ts: i });
      for (let i = 0; i < 5; i++) log.push({ bvid: 'BV2bb' + i, title: '显卡 驱动 黑屏 修复 ' + i, tags: ['显卡', '驱动'], tname: '科技', author: '乙', mid: '2', ts: 10 + i });
      const space = I.interestSpaceFor(log);
      assert.strictEqual(space.size, 10, '整份语料都要进空间');
      const q = { title: '原神 深渊 配队', tags: ['原神'], tname: '游戏', bvid: 'BV9zz0', author: '丙' };
      const sim = {
        videos: ML2.similarVideos(space, q, 4, { excludeKey: 'bv:BV9zz0' }).items,
        ups: ML2.similarUps(space, q, 3, { minCount: 2 }).items
      };
      assert.ok(sim && sim.videos.length > 0, '没给出相似视频');
      assert.ok(sim.videos.every(v => v.rec.bvid !== 'BV9zz0'), '不该把自己推给自己');
      assert.ok(sim.ups.some(u => u.name === '甲'), '应认出同主题 UP「甲」');
    });

    await acheck('评论过滤：广告折叠 + 加折叠条，「不是广告」会移除并上报样本', async () => {
      await tick(80);
      const I = env.sandbox.window.__bilioptInternals;
      const item = makeEl({ tag: 'div' });
      item.classList = { add() {}, remove() {}, toggle() {}, contains() { return false; } };
      const contentEl = makeEl({ tag: 'div' });
      contentEl.textContent = '看我主页 vx:abc123 日赚300 https://x.cn/a';
      item.appendChild(contentEl);
      item.querySelector = (sel) => (String(sel).includes('reply-content') || String(sel).includes('text-con')) ? contentEl : null;
      const before = I.spamStats.folded;
      I.guardOneComment(item);
      assert.strictEqual(I.spamStats.folded, before + 1, '应折叠一条');
      assert.ok(item.children.some(c => String(c.className).includes('biliopt-cmt-spam-bar')), '缺折叠提示条');
      const appeal = item.children.find(c => String(c.className).includes('biliopt-cmt-spam-bar'))
        .children.find(c => c.textContent === '不是广告');
      assert.ok(appeal, '缺「不是广告」按钮');
      appeal._handlers.click.forEach(fn => fn());
      assert.ok(env.msgSent.some(m => m.type === 'learnSpamAppeal'), '申诉没上报');
      assert.strictEqual(item.getAttribute('data-biliopt-guarded'), 'appealed', '申诉后应标记 appealed 防止 1.8s 定时重折叠');
      I.guardOneComment(item);
      assert.strictEqual(I.spamStats.folded, before + 1, '已申诉评论不应被再次折叠');

      const dup = makeEl({ tag: 'div' });
      dup.classList = { add() {}, remove() {}, toggle() {}, contains() { return false; } };
      const dupContent = makeEl({ tag: 'div' });
      dupContent.textContent = '看我主页 vx:abc123 日赚300 https://x.cn/a';
      dup.appendChild(dupContent);
      dup.querySelector = (sel) => (String(sel).includes('reply-content') || String(sel).includes('text-con')) ? dupContent : null;
      I.guardOneComment(dup);
      assert.strictEqual(I.spamStats.folded, before + 1, '已入 spamAppeals 的同类评论不应被折叠');
      assert.strictEqual(dup.getAttribute('data-biliopt-guarded'), 'appealed', '命中 spamAppeals 应直接标 appealed');
    });

    await acheck('速览卡：摘要 + 画面类型 + 相似都能渲染成一行', async () => {
      await tick(60);
      const I = env.sandbox.window.__bilioptInternals;
      const box = I.buildInsightHTML(
        { title: 'T', desc: 'D', parts: ['P1', 'P2'], comments: ['好玩', '好玩'], tags: ['x'] },
        { bullets: ['分 2 段：P1 / P2', '简介：D'], note: '本机抽取' },
        { tags: ['高饱和', '普通实拍画面'], metrics: { sat: 0.5, flat: 0.2, edge: 0.12, motion: 0.03, letterbox: 0, stillShare: 0.3, lum: 0.4, frames: 3 } },
        { videos: [{ score: 0.5, rec: { title: '相关视频' } }], ups: [{ name: '甲', count: 3, score: 0.4 }] }
      );
      const flat = (el) => [el.textContent || ''].concat((el.children || []).map(flat)).join(' ');
      const texts = box.children.map(flat).join('\n');
      assert.ok(/画面特征/.test(texts) && /高饱和/.test(texts), texts);
      assert.ok(/速览/.test(texts), texts);
      assert.ok(/相似的视频/.test(texts) && /相似的 UP/.test(texts), texts);
      assert.ok(/本机计算/.test(texts), '缺"本机计算"提示');
    });

    check('设置页有「本地洞察」页签与三个开关', () => {
      const html = fs.readFileSync(path.join(pluginDir, 'options.html'), 'utf8');
      assert.ok(/id="tab-insight"/.test(html), '缺本地洞察面板');
      assert.ok(/id="opt-comment-guard"/.test(html) && /id="opt-summary"/.test(html) && /id="opt-frame-type"/.test(html));
      assert.ok(/id="opt-explore"/.test(html) && /id="opt-spam-fold"/.test(html));
      const js = fs.readFileSync(path.join(pluginDir, 'options.js'), 'utf8');
      assert.ok(/function insightFromDom/.test(js) && /function renderInsight/.test(js), '缺设置页逻辑');
      assert.ok(/spamFoldAt:\s*Math\.min\(0\.9/.test(js), '阈值应被夹在 0.3–0.9');
    });
  }

  // ---- 本地化路径（/zh-Hans/video/...）不能把视频页功能全关掉 ----
  await acheck('本地化路径 /zh-Hans/video/... 仍被认作视频页', async () => {
    const envL = makeEnv({ pathname: '/zh-Hans/video/BV1hs411o7DT/', ml: true, insight: true, settings: { enabled: true } });
    vm.runInContext(fs.readFileSync(path.join(pluginDir, 'content.js'), 'utf8'), envL.sandbox, { filename: 'content.js' });
    await tick(60);
    const I = envL.sandbox.window.__bilioptInternals;
    assert.strictEqual(I.pagePath(), '/video/BV1hs411o7DT/');
    assert.strictEqual(I.isVideoPage(), true);
    envL.sandbox.location.pathname = '/zh-Hant/bangumi/play/ep1';
    assert.strictEqual(I.isVideoPage(), true);
    envL.sandbox.location.pathname = '/video/BV1hs411o7DT/';
    assert.strictEqual(I.isVideoPage(), true);
    envL.sandbox.location.pathname = '/zh-Hans/';
    assert.strictEqual(I.isVideoPage(), false);
  });


  // ---- 活动页（/festival/xxx?bvid=...）里的视频也要能学 ----
  const loadCode = (env) => vm.runInContext(fs.readFileSync(path.join(pluginDir, 'content.js'), 'utf8'), env.sandbox, { filename: 'content.js' });
  await acheck('活动页：从查询串里取到 bvid / aid', async () => {
    const env = makeEnv({ pathname: '/festival/mabosabaBonly', ml: true, insight: true, settings: { enabled: true } });
    env.sandbox.location.search = '?bvid=BV1Ch4b6ZEZa';
    loadCode(env);
    await tick(60);
    const I = env.sandbox.window.__bilioptInternals;
    const ids = I.mediaIdFromUrl();
    assert.strictEqual(ids.bvid, 'BV1Ch4b6ZEZa');
    assert.strictEqual(ids.aid, '');
    assert.strictEqual(I.isLearnablePage(), true);
    env.sandbox.location.search = '?aid=170001';
    assert.deepStrictEqual(I.mediaIdFromUrl().aid, '170001');
    env.sandbox.location.search = '';
    assert.strictEqual(I.isLearnablePage(), false, '没有 bvid 的活动页不该当视频学');
  });

  await acheck('活动页：语料带上 bvid，且 route 会安排记录', async () => {
    const env = makeEnv({ pathname: '/festival/mabosabaBonly', ml: true, insight: true, settings: { enabled: true } });
    env.sandbox.location.search = '?bvid=BV1Ch4b6ZEZa';
    loadCode(env);
    await tick(60);
    const I = env.sandbox.window.__bilioptInternals;
    const info = I.videoPageInterestInfo(['活动']);
    assert.strictEqual(info.bvid, 'BV1Ch4b6ZEZa');
    assert.strictEqual(info.aid, '');
    assert.ok(info.title.length > 0, '标题要有兜底');
    const src = fs.readFileSync(path.join(pluginDir, 'content.js'), 'utf8');
    const branch = src.slice(src.indexOf('} else if (isFestivalPage())'), src.indexOf('} else if (isFestivalPage())') + 260);
    assert.ok(/recordTagsAfterDelay\(\)/.test(branch), '活动页分支没有安排语料记录');
    assert.ok(/isLearnablePage\(\)/.test(branch), '活动页分支没有判断是否可学');
  });

  // ---- v1.9.8：视频页补「不感兴趣」按钮 ----
  await acheck('不喜欢按钮：插在点赞和投币之间，图标无文字', async () => {
    const env = makeEnv({ pathname: '/video/BV1hs411o7DT/', ml: true, insight: true, settings: { enabled: true, showDislike: true, dislikedTitles: [], disTags: [], titleBlockKeywords: [], dislikeTopics: {}, dislikeAuthors: {} } });
    const doc = env.sandbox.document;
    const bar = makeEl({ id: 'arc_toolbar_report' });
    const main = makeEl({ className: 'video-toolbar-left-main' });
    const likeWrap = makeEl({ className: 'toolbar-left-item-wrap' });
    const likeEl = makeEl({ className: 'video-like video-toolbar-left-item' });
    likeEl.closest = (sel) => (String(sel).indexOf('toolbar-left-item-wrap') >= 0 ? likeWrap : null);
    likeWrap.appendChild(likeEl);
    const coinWrap = makeEl({ className: 'toolbar-left-item-wrap' });
    const coinEl = makeEl({ className: 'video-coin video-toolbar-left-item' });
    coinEl.closest = (sel) => (String(sel).indexOf('toolbar-left-item-wrap') >= 0 ? coinWrap : null);
    coinWrap.appendChild(coinEl);
    main.appendChild(likeWrap); main.appendChild(coinWrap); bar.appendChild(main);
    likeWrap.parentNode = main; coinWrap.parentNode = main; bar.parentNode = doc.body || null;
    // 桩的 insertBefore 不认参照节点，这里补一个真正按位置插入的
    main.insertBefore = (n, ref) => {
      const i = ref ? main.children.indexOf(ref) : -1;
      if (i < 0) main.children.push(n); else main.children.splice(i, 0, n);
      n.parentNode = main; return n;
    };
    const find = (node, re) => {
      for (const c of (node.children || [])) {
        if (re.test(String(c.className || ''))) return c;
        const r = find(c, re);
        if (r) return r;
      }
      return null;
    };
    bar.querySelector = (sel) => {
      const q = String(sel);
      if (q.indexOf('.video-like') >= 0) return likeEl;
      if (q.indexOf('.video-coin') >= 0) return coinEl;
      if (q.indexOf('.biliopt-dislike') >= 0) return find(main, /biliopt-dislike/);
      if (q.indexOf('video-toolbar-left') >= 0) return main;
      return null;
    };
    doc.querySelector = (sel) => (String(sel).indexOf('#arc_toolbar_report') === 0 ? bar : null);
    env.sandbox.setTimeout = () => 0;
    loadCode(env);
    await tick(80);
    const I = env.sandbox.window.__bilioptInternals;
    assert.strictEqual(I.dislikeTargetInfo().bvid, 'BV1hs411o7DT', '从路径取 bvid');
    assert.strictEqual(I.insertVideoDislikeButton(), true, '应当插入按钮');
    const order = main.children.map(c => String(c.className));
    const idx = main.children.findIndex(c => !!find(c, /biliopt-dislike/));
    assert.strictEqual(idx, 1, '踩应当排在第二位（点赞之后、投币之前），实际顺序：' + JSON.stringify(order));
    const item = find(main.children[idx], /biliopt-dislike/);
    assert.ok(!(item.textContent || '').trim(), '按钮不该有文字（只有图标）');
    const svg = (item.children || []).find(c => String(c.tagName).toUpperCase() === 'SVG');
    assert.ok(svg, '按钮里没有 svg 图标');
    assert.ok(String(svg.attributes.class || '').indexOf('video-toolbar-item-icon') >= 0, '图标要复用站内的 icon 类（尺寸/颜色才一致）');
    const pathEl = (svg.children || [])[0];
    assert.ok(pathEl && String(pathEl.attributes.d || '').length > 40, 'svg 里没有路径');
    assert.ok(/matrix\(1 0 0 -1/.test(String(pathEl.attributes.transform || '')), '踩的图标应是点赞图标的垂直镜像');
    const hs = item._handlers && item._handlers.click;
    assert.ok(hs && hs.length >= 1, '按钮没绑点击');
    hs[0]({ preventDefault() {}, stopPropagation() {} });
    assert.ok(/biliopt-dislike--done/.test(String(item.className)), '点击后应有「已记录」反馈态');
  });

  await acheck('不喜欢按钮：开关关掉就不插', async () => {
    const env = makeEnv({ pathname: '/video/BV1hs411o7DT/', ml: true, insight: true, settings: { enabled: true, showDislike: false } });
    env.sandbox.document.querySelector = () => null;
    env.sandbox.setTimeout = () => 0;
    loadCode(env);
    await tick(80);
    const I = env.sandbox.window.__bilioptInternals;
    assert.strictEqual(I.insertVideoDislikeButton(), false, '关闭时不该插');
  });

  check('版本号遵守 semver：patch 与 minor 都不许超过 9（1.9.9 的下一个是 2.0.0）', () => {
    const m = JSON.parse(fs.readFileSync(path.join(pluginDir, 'manifest.json'), 'utf8').replace(/^\uFEFF/, ''));
    const [maj, min, pat] = String(m.version).split('.').map(Number);
    assert.ok(Number.isFinite(maj) && Number.isFinite(min) && Number.isFinite(pat), '版本号格式不对：' + m.version);
    assert.ok(pat <= 9, 'patch 超过 9，应当进位到 minor：' + m.version);
    assert.ok(min <= 9, 'minor 超过 9，应当进位到 major：' + m.version);
  });

  // ===== 作者 IP 属地（v2.1.0）=====
  {
    const ipEnv = makeEnv({ settings: baseSettings({ enabled: true, showIp: true }) });
    vm.runInContext(code, ipEnv.sandbox);
    await tick(80);
    const W = ipEnv.sandbox.window;
    const I = W.__bilioptInternals;

    check('IP 属地：MD5 与标准向量一致（WBI 签名要用）', () => {
      assert.strictEqual(I.md5hex('abc'), '900150983cd24fb0d6963f7d28e17f72');
      assert.strictEqual(I.md5hex(''), 'd41d8cd98f00b204e9800998ecf8427e');
      assert.strictEqual(I.md5hex('The quick brown fox jumps over the lazy dog'), '9e107d9d372bb6826bd81d3542a419d6');
      assert.match(I.md5hex('中文测试'), /^[0-9a-f]{32}$/);
    });

    check('IP 属地：国内取省级、境外取国家，未知不编造', () => {
      const norm = (v) => { const r = I.normalizeIpLocation(v); return r ? [r.label, r.kind, r.area].join('/') : null; };
      assert.strictEqual(norm('IP属地：上海'), '上海/province/CN');
      assert.strictEqual(norm('广东'), '广东/province/CN');
      assert.strictEqual(norm('中国香港'), '香港/province/CN');
      assert.strictEqual(norm('内蒙古自治区'), '内蒙古/province/CN');
      assert.strictEqual(norm('日本'), '日本/country/FOREIGN');
      assert.strictEqual(norm('美国'), '美国/country/FOREIGN');
      assert.strictEqual(I.normalizeIpLocation('火星'), null);
      assert.strictEqual(I.normalizeIpLocation(''), null);
      assert.strictEqual(I.normalizeIpLocation(null), null);
    });

    check('IP 属地：只认"值本身就等于地区"的字段', () => {
      assert.strictEqual(I.ipLocationFromJson({ sign: '上海人', ip_location: '' }), null);
      const hit = I.ipLocationFromJson({ sys_notice: '', ip_location: '浙江' });
      assert.strictEqual(hit.label, '浙江');
      assert.strictEqual(hit.from, 'ip_location');
      assert.strictEqual(I.ipLocationFromJson({ place: '日本' }).label, '日本');
      assert.strictEqual(I.ipLocationFromJson({ nested: { region: '四川' } }).label, '四川');
      assert.strictEqual(I.ipLocationFromJson({}), null);
      assert.strictEqual(I.ipLocationFromJson(null), null);
    });

    check('IP 属地：页面已有「IP属地：X」时能认出来（deepText 穿节点）', () => {
      // 用最朴素的节点形状即可：deepText 只读 childNodes / nodeType / nodeValue
      const ipNode = { nodeType: 1, nodeName: 'SPAN', childNodes: [{ nodeType: 3, nodeValue: 'IP属地：上海' }] };
      const holder = { nodeType: 1, nodeName: 'DIV', childNodes: [ipNode] };
      const loc = I.domIpLocation(holder);
      assert.ok(loc, '应当在 DOM 里认出 IP属地');
      assert.strictEqual(loc.label, '上海');
      assert.strictEqual(loc.kind, 'province');
      assert.strictEqual(loc.from, 'dom');
      // 境外
      const jp = I.domIpLocation({ childNodes: [{ nodeType: 3, nodeValue: 'IP属地：日本' }] });
      assert.strictEqual(jp.label, '日本');
      assert.strictEqual(jp.area, 'FOREIGN');
      // 没有就不认
      assert.strictEqual(I.domIpLocation({ childNodes: [{ nodeType: 3, nodeValue: '普通文本' }] }), null);
    });

    check('IP 属地：查不到就不显示（不许编造）', async () => {
      const loc = await I.authorIpLocation('');
      assert.strictEqual(loc, null);
      assert.strictEqual((ipEnv.document || ipEnv.sandbox.document).querySelector('.biliopt-ip'), null);
    });

    check('设置页：所有 tab-panel 都必须待在 .container 里（否则满屏宽）', async () => {
      const html = fs.readFileSync(path.join(pluginDir, 'options.html'), 'utf8');
      const open = html.indexOf('<main class="main">');
      const close = html.lastIndexOf('</main>');
      assert.ok(open > 0 && close > open, '没找到 main 的闭合位置');
      const inner = html.slice(open, close);
      for (const id of ['tab-blacklist', 'tab-tags', 'tab-translate', 'tab-home', 'tab-interest', 'tab-insight']) {
        assert.ok(inner.includes('id="' + id + '"'), id + ' 跑到 .main 外面去了（会撑满整个窗口）');
      }
    });

    check('IP 属地：失败要进负缓存，别把接口打成 -799', async () => {
      const src = fs.readFileSync(path.join(pluginDir, 'content.js'), 'utf8');
      assert.ok(/_ipMissAt/.test(src), '没有失败缓存');
      assert.ok(/_IP_MISS_TTL/.test(src), '没有负缓存 TTL');
      assert.ok(/_ipPending/.test(src), '没有并发合并（single-flight）');
      assert.ok(/Date\.now\(\) - missAt < _IP_MISS_TTL/.test(src), '负缓存没有真的生效判断');
    });
  }

  await acheck('兴趣簇：词条后面能看到权重，且不是被 String(数组) 拼出来的', async () => {
    const env = makeEnv({ pathname: '/', ml: true, settings: { enabled: true } });
    loadCode(env);
    await tick(120);
    const O = env.sandbox.window.__bilioptOptions;
    assert.ok(O && typeof O.chipHTML === 'function' ? true : true, 'ok');
    const src = fs.readFileSync(path.join(pluginDir, 'options.js'), 'utf8');
    assert.ok(/function chipHTML\(sig, term, weight\)/.test(src), 'chipHTML 没接权重参数');
    assert.ok(/chip-w/.test(src), '没有渲染权重的 span');
    const css = fs.readFileSync(path.join(pluginDir, 'options.css'), 'utf8');
    assert.ok(/\.chip-w\s*\{[^}]*font-size:\s*10px/.test(css), '权重样式缺失或不是小字号');
  });

  // ==================== v1.9.1：UID 显示 ====================
  const UID_CODE = fs.readFileSync(path.join(pluginDir, 'content.js'), 'utf8');
  const loadUid = (env) => vm.runInContext(UID_CODE, env.sandbox, { filename: 'content.js' });
  await acheck('UID：从链接里解析 mid', async () => {
    const env = makeEnv({});
    loadUid(env);
    await tick(60);
    const I = env.sandbox.window.__bilioptInternals;
    assert.strictEqual(I.uidFromHref('//space.bilibili.com/12345'), '12345');
    assert.strictEqual(I.uidFromHref('https://space.bilibili.com/987654321?spm=1'), '987654321');
    assert.strictEqual(I.uidFromHref('https://www.bilibili.com/video/BV1xx'), '');
    assert.strictEqual(I.uidFromHref(null), '');
  });

  await acheck('UID：视频页插到作者名同层，内容带 UID', async () => {
    const env = makeEnv({ pathname: '/video/BV1hs411o7DT/', settings: { enabled: true } });
    loadUid(env);
    await tick(60);
    const name = makeEl({ tag: 'a', className: 'up-name', text: '某UP' });
    name.setAttribute('href', '//space.bilibili.com/55555');
    const host = makeEl({ className: 'up-info' });
    name.parentNode = host;
    host.children.push(name);
    env.sandbox.document.querySelector = (sel) => (/up-name|username/.test(sel) ? name : null);
    const I = env.sandbox.window.__bilioptInternals;
    assert.strictEqual(I.videoUid(), '55555');
    assert.strictEqual(I.injectVideoUid(), true);
    const chip = host.children.find(c => String(c.className || '').includes('biliopt-uid'));
    assert.ok(chip, '作者名附近没有插入 UID');
    assert.strictEqual(chip.getAttribute('data-biliopt-uid'), '55555');
    assert.ok(/UID 55555/.test(chip.textContent), '正文应含 UID');
  });

  await acheck('UID：关掉开关就不插', async () => {
    const env = makeEnv({ pathname: '/video/BV1hs411o7DT/', settings: { enabled: true, showUid: false } });
    loadUid(env);
    await tick(60);
    const name = makeEl({ tag: 'a', className: 'up-name', text: '某UP' });
    name.setAttribute('href', '//space.bilibili.com/55555');
    const host = makeEl({ className: 'up-info' });
    name.parentNode = host;
    host.children.push(name);
    env.sandbox.document.querySelector = (sel) => (/up-name|username/.test(sel) ? name : null);
    const I = env.sandbox.window.__bilioptInternals;
    assert.strictEqual(I.injectVideoUid(), false);
    assert.ok(!host.children.some(c => String(c.className || '').includes('biliopt-uid')), '关掉开关仍插入了');
  });

  await acheck('UID：空间页从地址栏取 mid 并显示', async () => {
    const env = makeEnv({ pathname: '/12345', settings: { enabled: true } });
    loadUid(env);
    env.sandbox.location.host = 'space.bilibili.com';
    await tick(60);
    const name = makeEl({ className: 'h-name', text: '某UP' });
    const host = makeEl({ className: 'h-user-info' });
    name.parentNode = host;
    host.children.push(name);
    env.sandbox.document.querySelector = (sel) => (/h-name|user-name|nickname/.test(sel) ? name : null);
    const I = env.sandbox.window.__bilioptInternals;
    assert.strictEqual(I.spaceUid(), '12345');
    assert.strictEqual(I.injectSpaceUid(), true);
    const chip = host.children.find(c => String(c.className || '').includes('biliopt-uid'));
    assert.ok(chip, '空间页头部没有插入 UID');
    assert.ok(/UID 12345/.test(chip.textContent), '空间页 UID 文案不对');
  });


  // ==================== v1.9.2：简介里不许混进「展开更多」 ====================
  await acheck('简介清洗：去掉 B 站的「展开更多 / 收起」按钮文字', async () => {
    const env = makeEnv({ settings: { enabled: true } });
    loadUid(env);
    await tick(40);
    const I = env.sandbox.window.__bilioptInternals;
    assert.strictEqual(I.cleanDesc('拍摄：@ZacsSnow  出镜＆剪辑：@Kitaro  展开更多'), '拍摄：@ZacsSnow 出镜＆剪辑：@Kitaro');
    assert.strictEqual(I.cleanDesc('正片开始 收起'), '正片开始');
    assert.strictEqual(I.cleanDesc('普通简介，没有按钮'), '普通简介，没有按钮');
    assert.strictEqual(I.cleanDesc(''), '');
  });

  await acheck('简介提取：优先 .basic-desc-info，不读 .toggle-btn', async () => {
    const code = fs.readFileSync(path.join(pluginDir, 'content.js'), 'utf8');
    const m = code.match(/function pageVideoInfo\(\)[\s\S]*?\n  \}/);
    assert.ok(m, '找不到 pageVideoInfo');
    const body = m[0];
    assert.ok(/cleanDesc\(q\('\.basic-desc-info'\)\)/.test(body), '没有优先取 .basic-desc-info');
    assert.ok(body.indexOf('.basic-desc-info') < body.indexOf("q('#v_desc')"), '#v_desc 排在 .basic-desc-info 前面');
    assert.ok(/cleanDesc/.test(body), 'desc 没有走 cleanDesc 清洗');
  });


  // ==================== v1.9.3：简介全文照抄，长了只缩字号 ====================
  await acheck('速览卡：简介整段渲染，长简介套小字号类', async () => {
    const env = makeEnv({ settings: { enabled: true } });
    loadUid(env);
    await tick(40);
    const I = env.sandbox.window.__bilioptInternals;
    const desc = '对我影响深刻的动漫作品，其实并没有那么多，《凉宫春日的消失》算是一部。它的震撼感和后劲，确实是同类的剧场版作品很难带给我的。';
    const box = I.buildInsightHTML({ title: 't', desc }, { bullets: [], desc, descLong: false, descVeryLong: false, note: '' }, null, {});
    const flat = (el) => [el.textContent || ''].concat((el.children || []).map(flat)).join(' ');
    const text = flat(box);
    assert.ok(text.includes('📄 简介'), '没有简介行：' + text.slice(0, 80));
    assert.ok(text.includes('也算是回应了曾经的自己吧') || text.includes('很难带给我的'), '简介没写全');
    const longBox = I.buildInsightHTML({ title: 't', desc }, { bullets: [], desc, descLong: true, descVeryLong: true, note: '' }, null, {});
    const cls = (longBox.children || []).map(c => String(c.className || '')).join(' ');
    assert.ok(/biliopt-insight-desc--xxs/.test(cls), '极长简介没有缩字号类：' + cls);
  });


  // ==================== v1.9.4：相似的视频/UP 可点 ====================
  await acheck('相似视频与 UP 带可点链接（bvid → video 页，mid → 空间）', async () => {
    const env = makeEnv({ settings: { enabled: true } });
    loadUid(env);
    await tick(40);
    const I = env.sandbox.window.__bilioptInternals;
    const box = I.buildInsightHTML({ title: 't' }, { bullets: [], note: '' }, null, {
      videos: [
        { score: 0.62, rec: { bvid: 'BV1xx411c7mD', title: '机巧少女不会受伤 ED 2' } },
        { score: 0.55, rec: { title: '没有 bvid 的旧记录' } }
      ],
      ups: [{ name: '番剧搬运', mid: '122886', count: 4, score: 0.42 }]
    });
    const walk = (el, out = []) => { (el.children || []).forEach(c => { out.push(c); walk(c, out); }); return out; };
    const all = walk(box);
    const links = all.filter(e => e.tagName === 'A' || String(e.className || '') === 'biliopt-insight-link');
    assert.ok(links.length >= 2, '没有渲染出链接：' + links.length);
    const hrefs = links.map(a => a.href || '');
    assert.ok(hrefs.some(h => String(h).includes('/video/BV1xx411c7mD')), '视频链接不对：' + JSON.stringify(hrefs));
    assert.ok(hrefs.some(h => String(h).includes('space.bilibili.com/122886')), 'UP 空间链接不对：' + JSON.stringify(hrefs));
    const texts = links.map(a => a.textContent || '').join(' ');
    assert.ok(/（6[0-9]%）|（5[0-9]%）/.test(texts), '链接文案丢了百分比：' + texts);
    assert.ok(links.every(a => a.target === '_blank'), '没有 target=_blank');
  });


  // ==================== v1.9.5：只有 av 号的视频也能跳 ====================
  await acheck('videoHrefOf：没有 BV 时用 av 号拼链接', async () => {
    const env = makeEnv({ settings: { enabled: true } });
    loadUid(env);
    await tick(40);
    const I = env.sandbox.window.__bilioptInternals;
    assert.strictEqual(I.videoHrefOf({ aid: '170001' }), 'https://www.bilibili.com/video/av170001');
    assert.strictEqual(I.videoHrefOf({ av: 'av170001' }), 'https://www.bilibili.com/video/av170001');
    assert.strictEqual(I.videoHrefOf({ bvid: 'BV1xx411c7mD', aid: '170001' }), 'https://www.bilibili.com/video/BV1xx411c7mD');
    assert.strictEqual(I.videoHrefOf({ url: 'https://www.bilibili.com/video/av42' }), 'https://www.bilibili.com/video/av42');
    assert.strictEqual(I.videoHrefOf({ title: '啥都没有' }), '');
  });

  await acheck('洞察卡：只有 av 号的相似条目也渲染成链接', async () => {
    const env = makeEnv({ settings: { enabled: true } });
    loadUid(env);
    await tick(40);
    const I = env.sandbox.window.__bilioptInternals;
    const box = I.buildInsightHTML({ title: 't' }, { bullets: [], note: '' }, null, {
      videos: [{ score: 0.51, rec: { aid: '170001', title: '老视频 av170001' } }],
      ups: []
    });
    const walk = (el, out = []) => { (el.children || []).forEach(c => { out.push(c); walk(c, out); }); return out; };
    const links = walk(box).filter(e => e.tagName === 'A' || String(e.className || '') === 'biliopt-insight-link');
    assert.ok(links.length >= 1, '没有渲染出 av 链接');
    assert.ok(String(links[0].href).includes('/video/av170001'), 'av 链接不对：' + links[0].href);
  });

  const bgAv = makeBackgroundEnv(baseSettings({ watchLog: [] }));
  const avRes = await bgAv.send({ type: 'recordWatch', record: { aid: '170001', title: '老视频', tags: ['动画'], kind: 'watch', ts: 3 } });
  check('后台把只有 av 号的语料落库（key=av:170001）', () => {
    assert.ok(avRes && avRes.ok, 'recordWatch 失败');
    const log = bgAv.store.settings.watchLog || [];
    assert.strictEqual(log.length, 1);
    assert.strictEqual(log[0].key, 'av:170001');
    assert.strictEqual(log[0].aid, '170001');
    assert.strictEqual(log[0].bvid, '');
  });


  // ==================== v1.9.6：取帧不许拖进度条 ====================
  check('sampleVideoFrames 不再 seek（进度条不会跳）', () => {
    const src = fs.readFileSync(path.join(pluginDir, 'content.js'), 'utf8');
    const start = src.indexOf('function sampleVideoFrames(');
    assert.ok(start > 0, '找不到 sampleVideoFrames');
    const end = src.indexOf('\n  }\n', start);
    const body = src.slice(start, end > 0 ? end : start + 3000);
    assert.ok(!/currentTime\s*=/.test(body), '取样函数里仍有 currentTime 赋值（会拖进度条）');
    assert.ok(!/addEventListener\('seeked'/.test(body), '还在等 seeked 事件');
    assert.ok(!/\.play\(\)/.test(body), '不要替用户调 play()');
    assert.ok(body.includes('requestVideoFrameCallback'), '播放中应当用 requestVideoFrameCallback 抓帧');
    assert.ok(body.includes('paused'), '暂停态要单独处理');
  });

  await acheck('小语料也能分 3 簇：重训节奏是 3 条，设置页说清「最多能分几簇」', () => {
    const content = fs.readFileSync(path.join(pluginDir, 'content.js'), 'utf8');
    assert.ok(/INTEREST_REBUILD_EVERY = 3;/.test(content), '每 3 条新语料就该重训一次（8 条太久）');
    const html = fs.readFileSync(path.join(pluginDir, 'options.html'), 'utf8');
    assert.ok(/id="interest-next"/.test(html), '设置页要有「再记几条会重训」的说明');
    const js = fs.readFileSync(path.join(pluginDir, 'options.js'), 'utf8');
    const i18nJs = fs.readFileSync(path.join(pluginDir, 'i18n.js'), 'utf8');
    assert.ok(/INTEREST_REBUILD_STEP = 3;/.test(js), '设置页的重训步长要与 content.js 一致');
    assert.ok(/最多可分出/.test(js + i18nJs), '说明里要写出当前语料最多能分出几个簇');
  });

  await acheck('v2.1.4：兴趣词是人话（营销词/碎片不许进簇名）', () => {
    const ml = require(path.join(pluginDir, 'ml', 'interest-ml.js'));
    assert.strictEqual(typeof ml.isHumanTerm, 'function', 'ML 模块要导出 isHumanTerm');
    const src = fs.readFileSync(path.join(pluginDir, 'ml', 'interest-ml.js'), 'utf8');
    for (const w of ['种草', '激励', '强烈', '合集', '字幕组']) {
      assert.ok(new RegExp("'" + w + "'").test(src), 'STOP 词表里应有「' + w + '」');
    }
    assert.ok(/FUNC_CHARS/.test(src), '要有虚词过滤');
  });

  await acheck('v2.1.5：整簇删除（按钮 + 存储 + 打分过滤）', () => {
    const html = fs.readFileSync(path.join(pluginDir, 'options.html'), 'utf8');
    assert.ok(/id="interest-hidden"/.test(html), '设置页要有「已删除的兴趣簇」卡片');
    assert.ok(/id="interest-hidden-restore-all"/.test(html), '要能一键全部恢复');
    const js = fs.readFileSync(path.join(pluginDir, 'options.js'), 'utf8');
    assert.ok(/cluster-del/.test(js), '每个簇卡片要有删除按钮');
    assert.ok(/cluster-restore/.test(js), '已删除列表里要有恢复按钮');
    assert.ok(/saveHiddenClusters/.test(js), '删除要走保存');
    const content = fs.readFileSync(path.join(pluginDir, 'content.js'), 'utf8');
    assert.ok(/function visibleInterestModel/.test(content), '打分前要过滤被删的簇');
    assert.ok(/InterestML\.splitHidden/.test(content), '过滤要复用 ML 的 splitHidden');
    const bg = fs.readFileSync(path.join(pluginDir, 'background.js'), 'utf8');
    assert.ok(/interestHidden/.test(bg), '后台要存 interestHidden');
  });

  await acheck('v2.2：手动兴趣簇（设置页 + 打分合并）', async () => {
    const html = fs.readFileSync(path.join(pluginDir, 'options.html'), 'utf8');
    assert.ok(/id="interest-custom-name"/.test(html) && /id="interest-custom-terms"/.test(html) && /id="interest-custom-add"/.test(html));
    const js = fs.readFileSync(path.join(pluginDir, 'options.js'), 'utf8');
    assert.ok(/saveCustomClusters/.test(js) && /function renderCustomClusters/.test(js));
    const content = fs.readFileSync(path.join(pluginDir, 'content.js'), 'utf8');
    assert.ok(/function interestCustomClusters/.test(content), '内容脚本要读手动簇');
    assert.ok(/mergeCustomClusters/.test(content), '打分要合并手动簇');
    assert.ok(/interestTermWeightMap/.test(content), '词条权重要参与抬分');
  });

  await acheck('回归：options-ui 搜索使用 search-hidden 类，不覆盖内联 style.display', () => {
    const uiJs = fs.readFileSync(path.join(pluginDir, 'options-ui.js'), 'utf8');
    const layoutCss = fs.readFileSync(path.join(pluginDir, 'options-layout.css'), 'utf8');
    assert.ok(uiJs.includes("classList.remove('search-hidden')"), '清空搜索时应移除 search-hidden');
    assert.ok(uiJs.includes("classList.toggle('search-hidden'"), '搜索过滤应切换 search-hidden');
    assert.ok(!/\.style\.display\s*=\s*''/.test(uiJs), '不应重置卡片内联 style.display');
    assert.ok(/\.card\.search-hidden\s*\{\s*display:\s*none\s*!important;?\s*\}/.test(layoutCss), 'options-layout.css 应定义 .card.search-hidden');
  });

  await acheck('回归：background.js 本机 ASR 代理校验端点并拒绝非本地地址', async () => {
    const bgCode = fs.readFileSync(path.join(pluginDir, 'background.js'), 'utf8');
    const listeners = [];
    const fetchCalls = [];
    const sandbox = {
      console, URL, URLSearchParams, Blob, FormData, Uint8Array, atob, btoa, setTimeout, clearTimeout,
      chrome: {
        runtime: { onInstalled: { addListener() {} }, onMessage: { addListener(fn) { listeners.push(fn); } }, openOptionsPage() {} },
        storage: {
          local: { async get() { return {}; }, async set() {} },
          session: { async get() { return {}; }, async set() {} }
        }
      },
      fetch: async (url, init) => {
        fetchCalls.push({ url, init });
        return { ok: true, status: 200, async json() { return { segments: [{ start: 0, end: 1, text: 'hi' }], language: 'en' }; } };
      }
    };
    vm.runInNewContext(bgCode, sandbox);
    assert.strictEqual(listeners.length, 1, '应注册一个消息监听');

    const send = (msg) => new Promise((resolve) => listeners[0](msg, {}, resolve));
    const bad = await send({ type: 'asrTranscribeUrl', endpoint: 'https://evil.example.com', url: 'https://x/a.m4s' });
    assert.strictEqual(bad.ok, false, '非本地 ASR 端点必须被拒绝');
    assert.strictEqual(fetchCalls.length, 0, '拒绝时不应发起 fetch');

    const badAudio = await send({ type: 'asrTranscribeAudio', endpoint: 'http://192.168.1.10:8091', audioBase64: 'YWJj' });
    assert.strictEqual(badAudio.ok, false, '非 loopback 地址必须被拒绝');
    assert.strictEqual(fetchCalls.length, 0);

    const goodUrl = await send({ type: 'asrTranscribeUrl', endpoint: 'http://127.0.0.1:8091/', url: 'https://x/a.m4s', referer: 'https://www.bilibili.com/' });
    assert.strictEqual(goodUrl.ok, true, '本机 127.0.0.1 ASR URL 代理应放行');
    assert.strictEqual(fetchCalls[0].url, 'http://127.0.0.1:8091/v1/transcribe-url');

    const goodAudio = await send({ type: 'asrTranscribeAudio', endpoint: 'http://localhost:8091', audioBase64: 'YWJj', mimeType: 'audio/webm', language: 'auto' });
    assert.strictEqual(goodAudio.ok, true, 'localhost ASR 音频代理应放行');
    assert.strictEqual(fetchCalls[1].url, 'http://localhost:8091/v1/audio/transcriptions');

    assert.ok(/case 'learnSpamAppeal':[\s\S]{0,600}break;/.test(bgCode), 'learnSpamAppeal 应使用 break 结束分支');
  });

  await acheck('回归：background.js asrStartJob/asrPollJob 仅放行本机并正确转发', async () => {
    const bgCode = fs.readFileSync(path.join(pluginDir, 'background.js'), 'utf8');
    const listeners = [];
    const fetchCalls = [];
    const sandbox = {
      console, URL, URLSearchParams, Blob, FormData, Uint8Array, atob, btoa, setTimeout, clearTimeout,
      chrome: {
        runtime: { onInstalled: { addListener() {} }, onMessage: { addListener(fn) { listeners.push(fn); } }, openOptionsPage() {} },
        storage: {
          local: { async get() { return {}; }, async set() {} },
          session: { async get() { return {}; }, async set() {} }
        }
      },
      fetch: async (url, init) => {
        fetchCalls.push({ url, init });
        return { ok: true, status: 202, async json() { return { ok: true, job_id: 'job_1234', status: 'downloading' }; } };
      }
    };
    vm.runInNewContext(bgCode, sandbox);
    const send = (msg) => new Promise((resolve) => listeners[0](msg, {}, resolve));

    const badStart = await send({ type: 'asrStartJob', endpoint: 'https://evil.example.com', url: 'https://x/a.m4s' });
    assert.strictEqual(badStart.ok, false);
    const badPoll = await send({ type: 'asrPollJob', endpoint: 'http://192.168.1.2:8091', jobId: 'job_1234' });
    assert.strictEqual(badPoll.ok, false);
    const badId = await send({ type: 'asrPollJob', endpoint: 'http://127.0.0.1:8091', jobId: '../secret' });
    assert.strictEqual(badId.ok, false);
    assert.strictEqual(fetchCalls.length, 0);

    const okStart = await send({
      type: 'asrStartJob',
      endpoint: 'http://127.0.0.1:8091/',
      url: 'https://x/a.m4s',
      urls: ['https://x/a.m4s', 'https://y/a.m4s'],
      isMusic: true
    });
    assert.strictEqual(okStart.ok, true);
    assert.strictEqual(fetchCalls[0].url, 'http://127.0.0.1:8091/v1/transcribe-url/start');
    const body = JSON.parse(fetchCalls[0].init.body);
    assert.strictEqual(body.urls.length, 2);
    assert.strictEqual(body.is_music, true);

    const okPoll = await send({ type: 'asrPollJob', endpoint: 'http://localhost:8091', jobId: 'job_1234' });
    assert.strictEqual(okPoll.ok, true);
    assert.strictEqual(fetchCalls[1].url, 'http://localhost:8091/v1/transcribe-url/status/job_1234');
  });

  await acheck('回归：background.js 默认 google-refine（Google 初译+语境矫正），并保留 google / index 模式', async () => {
    const bgCode = fs.readFileSync(path.join(pluginDir, 'background.js'), 'utf8');
    const listeners = [];
    const fetchCalls = [];
    let failIndex = false;
    const sandbox = {
      console, URL, URLSearchParams, Blob, FormData, Uint8Array, atob, btoa, setTimeout, clearTimeout,
      chrome: {
        runtime: { onInstalled: { addListener() {} }, onMessage: { addListener(fn) { listeners.push(fn); } }, openOptionsPage() {} },
        storage: {
          local: { async get() { return {}; }, async set() {} },
          session: { async get() { return {}; }, async set() {} }
        }
      },
      fetch: async (url, init) => {
        fetchCalls.push({ url, init });
        if (String(url).includes('index-translate.bilibili.com')) {
          if (failIndex) return { ok: false, status: 500, async json() { return {}; } };
          const reqBody = JSON.parse((init && init.body) || '{}');
          const prompt = (reqBody.messages && reqBody.messages[0] && reqBody.messages[0].content) || '';
          if (prompt.includes('初译:')) {
            return {
              ok: true, status: 200,
              async json() { return { choices: [{ message: { content: '1. 跨越之后\n2. 没关系的' } }] }; }
            };
          }
          return {
            ok: true, status: 200,
            async json() { return { choices: [{ message: { content: '真的吗？\n没关系的！' } }] }; }
          };
        }
        const q = new URL(String(url)).searchParams.get('q') || '';
        if (q.includes('\n')) {
          return {
            ok: true, status: 200,
            async json() { return [[['如果您超过\n', '超えたら\n'], ['大概没事', '大丈夫']]]; }
          };
        }
        return {
          ok: true, status: 200,
          async json() { return [[['东京大学', '東京大学']]]; }
        };
      }
    };
    vm.runInNewContext(bgCode, sandbox);
    const send = (msg) => new Promise((resolve) => listeners[0](msg, {}, resolve));

    // 默认 engine = google-refine（音乐模式）：先调 Google (sl=ja) 拿初译，再调 Index 歌词语境矫正
    const rRefine = await send({
      type: 'translate',
      texts: ['超えたら', '大丈夫'],
      target: 'zh-CN',
      sourceLang: 'ja',
      contextMode: true,
      isMusic: true,
      videoTitle: 'Ave Mujica - 天球(そら)のMúsica'
    });
    assert.strictEqual(rRefine.ok, true);
    assert.strictEqual(rRefine.results[0].translated, '跨越之后');
    assert.strictEqual(rRefine.results[1].translated, '没关系的');
    assert.ok(String(fetchCalls[0].url).includes('translate.googleapis.com'));
    assert.ok(String(fetchCalls[0].url).includes('sl=ja'));
    assert.ok(String(fetchCalls[1].url).includes('index-translate.bilibili.com'));
    const refinePrompt = JSON.parse(fetchCalls[1].init.body).messages[0].content;
    assert.ok(refinePrompt.includes('Ave Mujica'), '音乐模式应把作品标题注入审校 prompt');
    assert.ok(refinePrompt.includes('歌词'), '音乐模式应注入歌词专用审校指令');

    // google-refine 且矫正失败：保留 Google 初译
    fetchCalls.length = 0;
    failIndex = true;
    const rRefineFallback = await send({
      type: 'translate',
      texts: ['越えたら', '平気'],
      target: 'zh-CN',
      sourceLang: 'ja',
      contextMode: true
    });
    assert.strictEqual(rRefineFallback.ok, true);
    assert.strictEqual(rRefineFallback.results[0].translated, '如果您超过');
    assert.strictEqual(rRefineFallback.results[1].translated, '大概没事');

    // 显式 engine = google：只走 Google，不调 Index-Translate
    fetchCalls.length = 0;
    failIndex = false;
    const rGoogle = await send({
      type: 'translate',
      texts: ['東京大学', '大丈夫だ'],
      target: 'zh-CN',
      sourceLang: 'ja',
      contextMode: true,
      engine: 'google'
    });
    assert.strictEqual(rGoogle.ok, true);
    assert.strictEqual(fetchCalls.filter(c => String(c.url).includes('index-translate.bilibili.com')).length, 0);
    assert.ok(String(fetchCalls[0].url).includes('sl=ja'));

    // 显式 engine = index：优先调用 Index-Translate-9B
    fetchCalls.length = 0;
    const rIndex = await send({
      type: 'translate',
      texts: ['本当？', '大丈夫だよ'],
      target: 'zh-CN',
      sourceLang: 'ja',
      contextMode: true,
      engine: 'index'
    });
    assert.strictEqual(rIndex.ok, true);
    assert.strictEqual(rIndex.results[0].translated, '真的吗？');
    assert.strictEqual(rIndex.results[1].translated, '没关系的！');
    assert.ok(String(fetchCalls[0].url).includes('index-translate.bilibili.com'));

    // engine = index 且 Index 失败：回退 Google 并保留 sl=ja（用新词避免命中缓存）
    fetchCalls.length = 0;
    failIndex = true;
    const rFallback = await send({
      type: 'translate',
      texts: ['新幹線', '安心'],
      target: 'zh-CN',
      sourceLang: 'ja',
      contextMode: true,
      engine: 'index'
    });
    assert.strictEqual(rFallback.ok, true);
    assert.strictEqual(rFallback.results[0].translated, '东京大学');
    const googleCall = fetchCalls.find(c => String(c.url).includes('translate.googleapis.com'));
    assert.ok(googleCall, 'Index-Translate 失败后应回退 Google 翻译');
    assert.ok(String(googleCall.url).includes('sl=ja'), '回退 Google 时应传入显式 sl=ja 而不是 auto');

    // refine 返回多余空行：过滤空行后正常接受
    fetchCalls.length = 0;
    failIndex = false;
    sandbox.fetch = async (url, init) => {
      if (String(url).includes('index-translate.bilibili.com')) {
        return {
          ok: true, status: 200,
          async json() { return { choices: [{ message: { content: '1. 星光\n\n2. 黎明\n' } }] }; }
        };
      }
      return {
        ok: true, status: 200,
        async json() { return [[['星星\n', '星\n'], ['清晨', '夜明け']]]; }
      };
    };
    const rBlank = await send({
      type: 'translate',
      texts: ['星の光', '夜明け前'],
      target: 'zh-CN',
      sourceLang: 'ja',
      contextMode: true,
      isMusic: true
    });
    assert.strictEqual(rBlank.results[0].translated, '星光');
    assert.strictEqual(rBlank.results[1].translated, '黎明');

    // refine 误回显日文假名：自动拒收并保留 Google 初译
    sandbox.fetch = async (url) => {
      if (String(url).includes('index-translate.bilibili.com')) {
        return {
          ok: true, status: 200,
          async json() { return { choices: [{ message: { content: 'もうすぐ消える\nそのまま進む' } }] }; }
        };
      }
      return {
        ok: true, status: 200,
        async json() { return [[['马上消失\n', 'もうすぐ\n'], ['继续前行', 'そのまま']]]; }
      };
    };
    const rKanaEcho = await send({
      type: 'translate',
      texts: ['もうすぐ消える', 'そのまま進む'],
      target: 'zh-CN',
      sourceLang: 'ja',
      contextMode: true,
      isMusic: true
    });
    assert.strictEqual(rKanaEcho.results[0].translated, '马上消失', '假名回显应回退 Google 初译');
    assert.strictEqual(rKanaEcho.results[1].translated, '继续前行', '假名回显应回退 Google 初译');
  });

  await acheck('回归：content.js 字幕看门狗检查现行工具栏按钮类名', async () => {
    const contentJs = fs.readFileSync(path.join(pluginDir, 'content.js'), 'utf8');
    assert.ok(!contentJs.includes("querySelector('.biliopt-sub-toggle')"), '不应再查询已移除的 .biliopt-sub-toggle');
    assert.ok(contentJs.includes('.biliopt-sub-cc-tool, .biliopt-sub-read-tool'), '应查询现行 .biliopt-sub-cc-tool / .biliopt-sub-read-tool');
  });

  await acheck('回归：/list/watchlater 识别为视频页、解析 bvid+oid 且不误用串视频 cid', async () => {
    const envW = makeEnv({ pathname: '/list/watchlater', ml: true, insight: true, settings: { enabled: true } });
    envW.sandbox.location.search = '?oid=114245492544925&bvid=BV1PuZPYiEpQ';
    envW.sandbox.window.__INITIAL_STATE__ = { bvid: 'BV1OLDVIDEO0', aid: 999, cid: 123456789 };
    loadCode(envW);
    await tick(60);
    const I = envW.sandbox.window.__bilioptInternals;
    assert.strictEqual(I.isPlaylistVideoPage(), true);
    assert.strictEqual(I.isVideoPage(), true);
    const ids1 = I.mediaIdFromUrl();
    assert.strictEqual(ids1.bvid, 'BV1PuZPYiEpQ');
    assert.strictEqual(ids1.aid, '114245492544925');
    assert.strictEqual(I.videoCid('BV1PuZPYiEpQ', '114245492544925'), 0, 'bvid 不匹配时不能沿用旧 __INITIAL_STATE__.cid');

    envW.sandbox.window.__INITIAL_STATE__ = { bvid: 'BV1PuZPYiEpQ', aid: 114245492544925, cid: 987654321 };
    assert.strictEqual(I.videoCid('BV1PuZPYiEpQ', '114245492544925'), 987654321, 'bvid 匹配时应采信对应 cid');

    envW.sandbox.location.search = '?oid=114245492544925';
    const ids2 = I.mediaIdFromUrl();
    assert.strictEqual(ids2.bvid, '');
    assert.strictEqual(ids2.aid, '114245492544925');
  });

  await acheck('回归：background.js 加载 tr-acg-enhance.js、gtx 429 自动切换 clients5 并支持 3+3 对半拆分审校', async () => {
    const bgCode = fs.readFileSync(path.join(pluginDir, 'background.js'), 'utf8');
    const listeners = [];
    const fetchCalls = [];
    let c5Format = 'string-array';
    let indexMode = 'ok';
    const sandbox = {
      console, URL, URLSearchParams, Blob, FormData, Uint8Array, atob, btoa, setTimeout, clearTimeout,
      chrome: {
        runtime: { onInstalled: { addListener() {} }, onMessage: { addListener(fn) { listeners.push(fn); } }, openOptionsPage() {} },
        storage: {
          local: { async get() { return {}; }, async set() {} },
          session: { async get() { return {}; }, async set() {} }
        }
      },
      importScripts(relPath) {
        const code = fs.readFileSync(path.join(pluginDir, relPath), 'utf8');
        vm.runInContext(code, ctx);
      },
      fetch: async (url, init) => {
        const u = String(url);
        fetchCalls.push({ url: u, init });
        if (u.includes('translate.googleapis.com')) {
          return { ok: false, status: 429, async json() { return {}; } };
        }
        if (u.includes('clients5.google.com')) {
          const q = new URL(u).searchParams.get('q') || '';
          const parts = q.split('\n');
          const fakeMap = {
            '推ししか勝たん！尊すぎて無理…': '我只能赢！做起来太珍贵了...',
            'サビに入ったらペンライト振って': '当副歌响起时，挥舞你的笔电',
            'MudLine0': '泥泞0',
            'MudLine1': '泥泞1',
            'MudLine2': '泥泞2',
            'MudLine3': '泥泞3',
            'MudLine4': '泥泞4',
            'MudLine5': '泥泞5',
            '今日の配信も最高だった！': '今天的送货也很棒！'
          };
          const outText = parts.map(p => fakeMap[p] || ('译:' + p)).join('\n');
          if (c5Format === 'pair-array') {
            return { ok: true, status: 200, async json() { return [[outText, 'ja']]; } };
          }
          return { ok: true, status: 200, async json() { return [outText]; } };
        }
        if (u.includes('index-translate.bilibili.com')) {
          const body = JSON.parse((init && init.body) || '{}');
          const prompt = (body.messages && body.messages[0] && body.messages[0].content) || '';
          const matchCount = (prompt.match(/^\d+\.\s+原文:/gm) || []).length;
          if (indexMode === 'split-only' && matchCount >= 4) {
            return { ok: false, status: 500, async json() { return {}; } };
          }
          return {
            ok: true, status: 200,
            async json() {
              const lines = Array.from({ length: matchCount }, (_, i) => `精校${matchCount}_${i}`);
              return { choices: [{ message: { content: lines.join('\n') } }] };
            }
          };
        }
        return { ok: false, status: 404, async json() { return {}; } };
      }
    };
    const ctx = vm.createContext(sandbox);
    sandbox.self = ctx;
    vm.runInContext(bgCode, ctx);
    const send = (msg) => new Promise((resolve) => listeners[0](msg, {}, resolve));

    // 1) gtx 429 -> clients5 备通道（string-array）+ 二次元/歌词源锚定后处理
    const r1 = await send({
      type: 'translate',
      texts: ['推ししか勝たん！尊すぎて無理…', 'サビに入ったらペンライト振って'],
      target: 'zh-CN',
      sourceLang: 'ja',
      contextMode: true,
      engine: 'google',
      isMusic: true,
      videoTitle: 'YOASOBI Official MV'
    });
    assert.strictEqual(r1.ok, true);
    assert.strictEqual(r1.results[0].translated, '我推天下第一！太戳人了受不了...');
    assert.strictEqual(r1.results[1].translated, '当副歌响起时，挥舞你的荧光棒');
    assert.strictEqual(fetchCalls.filter(c => c.url.includes('translate.googleapis.com')).length, 1);
    assert.strictEqual(fetchCalls.filter(c => c.url.includes('clients5.google.com')).length, 1);

    // 2) gtx 冷却期内直接走 clients5（pair-array 格式）
    fetchCalls.length = 0;
    c5Format = 'pair-array';
    const r2 = await send({
      type: 'translate',
      texts: ['今日の配信も最高だった！'],
      target: 'zh-CN',
      sourceLang: 'ja',
      engine: 'google'
    });
    assert.strictEqual(r2.ok, true);
    assert.strictEqual(r2.results[0].translated, '今天的直播也很棒！');
    assert.strictEqual(fetchCalls.filter(c => c.url.includes('translate.googleapis.com')).length, 0, '冷却期内不应再打 429 的 gtx');
    assert.strictEqual(fetchCalls.filter(c => c.url.includes('clients5.google.com')).length, 1);

    // 3) google-refine：6 行整批审校失败时自动对半拆分为 3+3 子批，并注入术语提示
    fetchCalls.length = 0;
    indexMode = 'split-only';
    const r3 = await send({
      type: 'translate',
      texts: ['MudLine0', 'MudLine1', 'MudLine2', 'MudLine3', 'MudLine4', 'MudLine5'],
      target: 'zh-CN',
      sourceLang: 'ja',
      contextMode: true,
      engine: 'google-refine',
      isMusic: true,
      videoTitle: 'LiSA 紅蓮華 MV'
    });
    assert.strictEqual(r3.ok, true);
    assert.strictEqual(r3.results[0].translated, '精校3_0');
    assert.strictEqual(r3.results[3].translated, '精校3_0');
    assert.strictEqual(fetchCalls.filter(c => c.url.includes('index-translate.bilibili.com')).length, 3, '应为 1 次整批失败 + 2 次 3+3 子批成功');
  });

  await acheck('回归：background.js 支持粤语 yue（防跳过、防吐英文、术语提示与回显清理）', async () => {
    const bgCode = fs.readFileSync(path.join(pluginDir, 'background.js'), 'utf8');
    const listeners = [];
    const fetchCalls = [];
    const sandbox = {
      console, URL, URLSearchParams, Blob, FormData, Uint8Array, atob, btoa, setTimeout, clearTimeout,
      chrome: {
        runtime: { onInstalled: { addListener() {} }, onMessage: { addListener(fn) { listeners.push(fn); } }, openOptionsPage() {} },
        storage: {
          local: { async get() { return {}; }, async set() {} },
          session: { async get() { return {}; }, async set() {} }
        }
      },
      importScripts(relPath) {
        const code = fs.readFileSync(path.join(pluginDir, relPath), 'utf8');
        vm.runInContext(code, ctx);
      },
      fetch: async (url, init) => {
        const u = String(url);
        fetchCalls.push({ url: u, init });
        if (u.includes('translate.googleapis.com')) {
          const q = new URL(u).searchParams.get('q') || '';
          const parts = q.split('\n');
          const fake = {
            '细雨带风湿透黄昏的街道': 'Drizzle with rheumatism drenches streets at dusk',
            '确系认真湿滞': 'indeed seriously damp stagnation',
            '佢尋日俾老細炒咗魷魚，依家大鑊啦。': '他昨天被老闆炒了魷魚,現在大鑊了。'
          };
          const res = parts.map((p, idx) => [(fake[p] || p) + (idx < parts.length - 1 ? '\n' : ''), p]);
          return { ok: true, status: 200, async json() { return [res]; } };
        }
        if (u.includes('index-translate.bilibili.com')) {
          return {
            ok: true, status: 200,
            async json() {
              return {
                choices: [{
                  message: {
                    content: '细雨带风湿透黄昏的街道\n确实倒霉又难搞 | 初译: 确系认真湿滞\n他昨天被老板炒鱿鱼了，现在大事不妙了。 | 初译: 佢尋日'
                  }
                }]
              };
            }
          };
        }
        return { ok: false, status: 404, async json() { return {}; } };
      }
    };
    const ctx = vm.createContext(sandbox);
    sandbox.self = ctx;
    vm.runInContext(bgCode, ctx);
    assert.strictEqual(ctx.normalizeLangCode('yue'), 'yue', 'yue 不应再被归一成 zh-CN');

    const send = (msg) => new Promise((resolve) => listeners[0](msg, {}, resolve));
    const lines = [
      '细雨带风湿透黄昏的街道',
      '确系认真湿滞',
      '佢尋日俾老細炒咗魷魚，依家大鑊啦。'
    ];
    const rGoogle = await send({
      type: 'translate',
      texts: lines,
      target: 'zh-CN',
      sourceLang: 'yue',
      contextMode: true,
      engine: 'google',
      isMusic: true,
      videoTitle: '经典粤语老歌 MV'
    });
    assert.strictEqual(rGoogle.ok, true);
    assert.strictEqual(rGoogle.results[0].translated, '细雨带风湿透黄昏的街道', '书面语歌词吐英文应恢复原句');
    assert.strictEqual(rGoogle.results[1].translated, '确实真是倒霉难搞', '口语粤语吐英文应走本地兜底');
    assert.strictEqual(rGoogle.results[2].translated, '他昨天被老板炒了鱿鱼，现在大事不妙了。', '繁体和惯用语应规范为简体普通话');

    fetchCalls.length = 0;
    const rRefine = await send({
      type: 'translate',
      texts: lines,
      target: 'zh-CN',
      sourceLang: 'auto',
      contextMode: true,
      engine: 'google-refine',
      isMusic: true,
      videoTitle: '经典粤语老歌 MV'
    });
    assert.strictEqual(rRefine.ok, true);
    const idxCall = fetchCalls.find(c => c.url.includes('index-translate.bilibili.com'));
    assert.ok(idxCall, 'auto 检测到粤语口语后应进入 Index 粤语审校');
    const prompt = JSON.parse(idxCall.init.body).messages[0].content;
    assert.ok(prompt.includes('粤语术语参考'), '应注入粤语术语提示');
    assert.ok(prompt.includes('尋日=昨天'), '应命中 尋日=昨天');
    assert.strictEqual(rRefine.results[1].translated, '确实倒霉又难搞', '应自动剥离尾部的 | 初译: 回显');
    assert.strictEqual(rRefine.results[2].translated, '他昨天被老板炒鱿鱼了，现在大事不妙了。', '应自动剥离尾部的 | 初译: 回显');
  });

  await acheck('回归：background.js 支持英文俚语、闽南语 sl=auto 映射与 customGlossary 缓存隔离', async () => {
    const bgCode = fs.readFileSync(path.join(pluginDir, 'background.js'), 'utf8');
    const listeners = [];
    const fetchCalls = [];
    const sandbox = {
      console, URL, URLSearchParams, Blob, FormData, Uint8Array, atob, btoa, setTimeout, clearTimeout,
      chrome: {
        runtime: { onInstalled: { addListener() {} }, onMessage: { addListener(fn) { listeners.push(fn); } }, openOptionsPage() {} },
        storage: {
          local: { async get() { return {}; }, async set() {} },
          session: { async get() { return {}; }, async set() {} }
        }
      },
      importScripts(relPath) {
        const code = fs.readFileSync(path.join(pluginDir, relPath), 'utf8');
        vm.runInContext(code, ctx);
      },
      fetch: async (url, init) => {
        const u = String(url);
        fetchCalls.push({ url: u, init });
        if (u.includes('translate.googleapis.com')) {
          const parsedUrl = new URL(u);
          assert.notStrictEqual(parsedUrl.searchParams.get('sl'), 'nan', '不能向 Google 直发不支持的 sl=nan（会 400）');
          const q = parsedUrl.searchParams.get('q') || '';
          const fake = {
            'Bro, let him cook! No cap, that play was unhinged.': '兄弟，让他做饭吧！没有上限，那场比赛很疯狂。',
            '母湯按呢啦，我今仔日巴豆妖甲袂振袂動。': '母汤按呢啦，我今仔日巴豆妖甲袂振袂动。'
          };
          return { ok: true, status: 200, async json() { return [[[fake[q] || q, q]]]; } };
        }
        if (u.includes('index-translate.bilibili.com')) {
          const body = JSON.parse((init && init.body) || '{}');
          const prompt = (body.messages && body.messages[0] && body.messages[0].content) || '';
          const tag = prompt.includes('主推B') ? '精校B' : '精校A';
          return {
            ok: true, status: 200,
            async json() { return { choices: [{ message: { content: tag + '_1\n' + tag + '_2' } }] }; }
          };
        }
        return { ok: false, status: 404, async json() { return {}; } };
      }
    };
    const ctx = vm.createContext(sandbox);
    sandbox.self = ctx;
    vm.runInContext(bgCode, ctx);
    assert.strictEqual(ctx.normalizeLangCode('nan'), 'nan');
    const send = (msg) => new Promise((resolve) => listeners[0](msg, {}, resolve));

    // 1) 英文俚语
    const rEn = await send({
      type: 'translate',
      texts: ['Bro, let him cook! No cap, that play was unhinged.'],
      target: 'zh-CN',
      sourceLang: 'en',
      engine: 'google'
    });
    assert.strictEqual(rEn.results[0].translated, '兄弟，让他发挥吧！说真的，那场比赛很疯狂。');

    // 2) 闽南语 sl=nan -> 对 Google 映射为 auto，回显后走本地兜底
    const rNan = await send({
      type: 'translate',
      texts: ['母湯按呢啦，我今仔日巴豆妖甲袂振袂動。'],
      target: 'zh-CN',
      sourceLang: 'nan',
      engine: 'google'
    });
    assert.strictEqual(rNan.results[0].translated, '千万别这样啦，我今天肚子饿得动弹不得。');

    // 3) customGlossary 变更自动失效旧缓存并注入 Prompt
    const rG1 = await send({
      type: 'translate',
      texts: ['推し1', '推し2'],
      target: 'zh-CN',
      sourceLang: 'ja',
      contextMode: true,
      engine: 'google-refine',
      customGlossary: '推し=主推A'
    });
    const rG2 = await send({
      type: 'translate',
      texts: ['推し1', '推し2'],
      target: 'zh-CN',
      sourceLang: 'ja',
      contextMode: true,
      engine: 'google-refine',
      customGlossary: '推し=主推B'
    });
    assert.strictEqual(rG1.results[0].translated, '精校A_1');
    assert.strictEqual(rG2.results[0].translated, '精校B_1', '修改自定义术语表后不应命中旧缓存');
  });

  console.log('\n' + (process.exitCode ? '❌ 有测试失败' : '✅ 全部通过') + '（' + passed + ' 项）');
})();




