/**
 * i18n 回归测试（Node）
 * 用法：node tests/i18n-test.js [插件目录]
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const pluginDir = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve(__dirname, '..');
const i18nPath = path.join(pluginDir, 'i18n.js');
const i18nCode = fs.readFileSync(i18nPath, 'utf8');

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

function makeStorageMock(initial) {
  const store = Object.assign({}, initial || {});
  const listeners = [];
  return {
    store,
    listeners,
    chrome: {
      storage: {
        local: {
          get(keys, cb) {
            const list = Array.isArray(keys) ? keys : [keys];
            const out = {};
            list.forEach(k => { if (store[k] !== undefined) out[k] = store[k]; });
            if (typeof cb === 'function') cb(out);
            return Promise.resolve(out);
          },
          set(obj, cb) {
            const changes = {};
            Object.keys(obj).forEach(k => {
              changes[k] = { oldValue: store[k], newValue: obj[k] };
              store[k] = obj[k];
            });
            listeners.forEach(fn => fn(changes, 'local'));
            if (typeof cb === 'function') cb();
            return Promise.resolve();
          }
        },
        onChanged: {
          addListener(fn) { listeners.push(fn); }
        }
      }
    }
  };
}

function loadI18nInVm(opts) {
  opts = opts || {};
  const mock = makeStorageMock(opts.storage);
  const chromeObj = mock.chrome;
  if (opts.uiLang !== undefined) {
    chromeObj.i18n = { getUILanguage: () => opts.uiLang };
  }
  const sandbox = {
    chrome: chromeObj,
    navigator: opts.navLang !== undefined ? { language: opts.navLang } : {},
    Promise, Object, Array, String, RegExp, JSON, Math, Date, Number, Error
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(i18nCode, sandbox, { filename: 'i18n.js' });
  return { XI18N: sandbox.XI18N, store: mock.store, listeners: mock.listeners };
}

function extractPlaceholderSet(str) {
  const found = String(str).match(/\{\w+\}/g) || [];
  return [...new Set(found)].sort();
}

async function run() {
  console.log('i18n 回归测试：' + path.basename(pluginDir));

  const XI18N = require(i18nPath);

  await check('1. 导出契约完整（LANGS / DICTS / API 方法）', () => {
    assert.deepStrictEqual(XI18N.LANGS, ['zh-CN', 'zh-TW', 'en', 'ja']);
    assert.deepStrictEqual(XI18N.SETTING_VALUES, ['auto', 'zh-CN', 'zh-TW', 'en', 'ja']);
    assert.strictEqual(XI18N.STORAGE_KEY, 'uiLang');
    for (const fn of ['t', 'resolveLang', 'getLang', 'getSetting', 'setLang', 'init', 'onChange', 'applyDom', 'syncLangSelect', 'bindLangSelect', 'buildLangPills', 'detectBrowserLang']) {
      assert.strictEqual(typeof XI18N[fn], 'function', '缺少导出函数 ' + fn);
    }
    assert.ok(XI18N.DICTS && typeof XI18N.DICTS === 'object');
  });

  await check('2. 三套词典键集合完全一致且无空值/纯空白值', () => {
    const zhKeys = Object.keys(XI18N.DICTS['zh-CN']).sort();
    assert.ok(zhKeys.length > 100, '词条数量过少: ' + zhKeys.length);
    for (const lang of XI18N.LANGS) {
      const dict = XI18N.DICTS[lang];
      assert.ok(dict && typeof dict === 'object', '缺少词典 ' + lang);
      const keys = Object.keys(dict).sort();
      const missing = zhKeys.filter(k => !Object.prototype.hasOwnProperty.call(dict, k));
      const extra = keys.filter(k => !Object.prototype.hasOwnProperty.call(XI18N.DICTS['zh-CN'], k));
      assert.deepStrictEqual(missing, [], lang + ' 缺失键: ' + missing.join(', '));
      assert.deepStrictEqual(extra, [], lang + ' 多余键: ' + extra.join(', '));
      for (const k of keys) {
        assert.strictEqual(typeof dict[k], 'string', lang + '.' + k + ' 不是字符串');
        assert.ok(dict[k].trim().length > 0, lang + '.' + k + ' 为空');
      }
    }
  });

  await check('3. 每个词条的 {placeholder} 变量集合在四语间完全一致', () => {
    const zh = XI18N.DICTS['zh-CN'];
    for (const k of Object.keys(zh)) {
      const base = extractPlaceholderSet(zh[k]);
      for (const lang of ['zh-TW', 'en', 'ja']) {
        const cur = extractPlaceholderSet(XI18N.DICTS[lang][k]);
        assert.deepStrictEqual(cur, base, `占位符不一致 ${lang}.${k}: ${JSON.stringify(cur)} vs ${JSON.stringify(base)}`);
      }
    }
  });

  await check('4. t() 插值、zh-CN 回退与缺失键返回自身', async () => {
    const env = loadI18nInVm({ storage: { uiLang: 'en' } });
    await env.XI18N.init();
    assert.strictEqual(env.XI18N.getLang(), 'en');
    assert.strictEqual(env.XI18N.t('popup.hint.synced', { n: 42 }), '✅ Synced 42 blocked users');
    assert.strictEqual(env.XI18N.t('nonexistent.key.xyz'), 'nonexistent.key.xyz');
    env.XI18N.DICTS.en['__only_zh_test__'] = undefined;
    delete env.XI18N.DICTS.en['__only_zh_test__'];
    env.XI18N.DICTS['zh-CN']['__only_zh_test__'] = '仅中文';
    assert.strictEqual(env.XI18N.t('__only_zh_test__'), '仅中文');
  });

  await check('5. resolveLang() 语言映射规则（含 headless 默认 zh-CN）', () => {
    assert.strictEqual(loadI18nInVm({ uiLang: 'zh-CN' }).XI18N.resolveLang('auto'), 'zh-CN');
    assert.strictEqual(loadI18nInVm({ uiLang: 'zh-SG' }).XI18N.resolveLang('auto'), 'zh-CN');
    assert.strictEqual(loadI18nInVm({ uiLang: 'zh-TW' }).XI18N.resolveLang('auto'), 'zh-TW');
    assert.strictEqual(loadI18nInVm({ uiLang: 'zh-HK' }).XI18N.resolveLang('auto'), 'zh-TW');
    assert.strictEqual(loadI18nInVm({ uiLang: 'zh-Hant' }).XI18N.resolveLang('auto'), 'zh-TW');
    assert.strictEqual(loadI18nInVm({ uiLang: 'ja-JP' }).XI18N.resolveLang('auto'), 'ja');
    assert.strictEqual(loadI18nInVm({ uiLang: 'en-US' }).XI18N.resolveLang('auto'), 'en');
    assert.strictEqual(loadI18nInVm({ uiLang: 'fr-FR' }).XI18N.resolveLang('auto'), 'en');
    assert.strictEqual(loadI18nInVm({ uiLang: '', navLang: '' }).XI18N.resolveLang('auto'), 'zh-CN');
    assert.strictEqual(loadI18nInVm({ uiLang: 'en-US' }).XI18N.resolveLang('ja'), 'ja');
  });

  await check('6. setLang / init / onChange / storage.onChanged 同步且只绑一个监听', async () => {
    const env = loadI18nInVm({ storage: { uiLang: 'auto' }, uiLang: 'en-US' });
    const events = [];
    const unsub = env.XI18N.onChange((lang, raw) => events.push(lang + ':' + raw));
    const resolved = await env.XI18N.init();
    assert.strictEqual(resolved, 'en');
    assert.strictEqual(env.listeners.length, 1);
    await env.XI18N.init();
    assert.strictEqual(env.listeners.length, 1, '重复 init 不应重复绑定 onChanged');
    await env.XI18N.setLang('ja');
    assert.strictEqual(env.store.uiLang, 'ja');
    assert.strictEqual(env.XI18N.getLang(), 'ja');
    assert.ok(events.includes('ja:ja'));
    unsub();
    const countBefore = events.length;
    await env.XI18N.setLang('zh-CN');
    assert.strictEqual(events.length, countBefore, 'unsubscribe 后不应再触发回调');
  });

  await check('7. applyDom() 翻译 textContent/title/placeholder/aria-label 及 document.title', () => {
    const nodes = {
      '[data-i18n]': [
        { tagName: 'TITLE', textContent: '', getAttribute: () => 'opt.pageTitle' },
        { tagName: 'SPAN', textContent: '', getAttribute: () => 'lang.label' }
      ],
      '[data-i18n-title]': [{ title: '', getAttribute: () => 'panel.toggleTitle' }],
      '[data-i18n-placeholder]': [{ placeholder: '', getAttribute: () => 'opt.searchPlaceholder' }],
      '[data-i18n-aria-label]': [{ attrs: {}, getAttribute: () => 'lang.label', setAttribute(k, v) { this.attrs[k] = v; } }]
    };
    const doc = {
      documentElement: { lang: '' },
      title: '',
      querySelectorAll: sel => nodes[sel] || []
    };
    const sandbox = {
      document: doc,
      navigator: { language: 'en-US' },
      Promise, Object, Array, String, RegExp, JSON, Math, Date, Number, Error
    };
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(i18nCode, sandbox);
    sandbox.XI18N.applyDom(doc);
    assert.strictEqual(doc.documentElement.lang, 'en');
    assert.strictEqual(doc.title, 'Bilibili Optimizer - Settings');
    assert.strictEqual(nodes['[data-i18n]'][1].textContent, 'Language');
    assert.strictEqual(nodes['[data-i18n-title]'][0].title, 'Collapse / Expand');
    assert.strictEqual(nodes['[data-i18n-placeholder]'][0].placeholder, 'Search settings');
    assert.strictEqual(nodes['[data-i18n-aria-label]'][0].attrs['aria-label'], 'Language');
  });

  await check('8. popup.html 与 options.html 中所有 data-i18n* 键均存在于 DICTS["zh-CN"]', () => {
    const zh = XI18N.DICTS['zh-CN'];
    const attrRe = /data-i18n(?:-(?:title|placeholder|aria-label))?="([^"]+)"/g;
    for (const rel of ['popup.html', 'options.html', 'content.js']) {
      const src = fs.readFileSync(path.join(pluginDir, rel), 'utf8');
      let m;
      const missing = [];
      while ((m = attrRe.exec(src))) {
        if (!Object.prototype.hasOwnProperty.call(zh, m[1])) missing.push(m[1]);
      }
      assert.deepStrictEqual(missing, [], rel + ' 引用了未定义的 data-i18n 键: ' + missing.join(', '));
    }
  });

  await check('9. UI JS 文件中所有字面量 t/_t/XI18N.t 键均存在于 DICTS["zh-CN"]', () => {
    const zh = XI18N.DICTS['zh-CN'];
    const callRe = /\b(?:XI18N\.t|_t|t)\(\s*['"]([a-zA-Z0-9_.-]+)['"]/g;
    for (const rel of ['popup.js', 'options.js', 'options-ui.js', 'content.js', 'subtitle-dual.js']) {
      const src = fs.readFileSync(path.join(pluginDir, rel), 'utf8');
      let m;
      const missing = [];
      while ((m = callRe.exec(src))) {
        const key = m[1];
        if (key.indexOf('.') < 0) continue; // 忽略非点分词典键（如 DOM 选择器或普通变量调用）
        if (!Object.prototype.hasOwnProperty.call(zh, key)) missing.push(key);
      }
      assert.deepStrictEqual([...new Set(missing)], [], rel + ' 引用了未定义的翻译键: ' + [...new Set(missing)].join(', '));
    }
  });

  await check('10. _locales/{zh_CN,zh_TW,en,ja}/messages.json 合法、键一致且覆盖 manifest 所有 __MSG_*__', () => {
    const manifestRaw = fs.readFileSync(path.join(pluginDir, 'manifest.json'), 'utf8');
    const manifest = JSON.parse(manifestRaw);
    const msgRefs = [];
    JSON.stringify(manifest).replace(/__MSG_([A-Za-z0-9_]+)__/g, (_, k) => { msgRefs.push(k); });
    const uniqueRefs = [...new Set(msgRefs)];
    assert.ok(uniqueRefs.length >= 3, 'manifest 应至少引用 3 个 __MSG_*__');

    let baseKeys = null;
    for (const loc of ['zh_CN', 'zh_TW', 'en', 'ja']) {
      const p = path.join(pluginDir, '_locales', loc, 'messages.json');
      assert.ok(fs.existsSync(p), '缺少 ' + p);
      const obj = JSON.parse(fs.readFileSync(p, 'utf8'));
      const keys = Object.keys(obj).sort();
      if (!baseKeys) baseKeys = keys;
      assert.deepStrictEqual(keys, baseKeys, loc + ' messages.json 键不一致');
      for (const k of keys) {
        assert.ok(obj[k] && typeof obj[k].message === 'string' && obj[k].message.trim().length > 0, `${loc}.${k} message 为空`);
      }
      for (const ref of uniqueRefs) {
        assert.ok(Object.prototype.hasOwnProperty.call(obj, ref), `${loc} 缺少 manifest 引用的 ${ref}`);
      }
    }
  });

  await check('11. manifest.json 无 UTF-8 BOM，含 default_locale=zh_CN，且 i18n.js 排首位', () => {
    const buf = fs.readFileSync(path.join(pluginDir, 'manifest.json'));
    const hasBom = buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
    assert.strictEqual(hasBom, false, 'manifest.json 不得包含 UTF-8 BOM');
    const manifest = JSON.parse(buf.toString('utf8'));
    assert.strictEqual(manifest.default_locale, 'zh_CN');
    assert.strictEqual(manifest.content_scripts[0].js[0], 'i18n.js');
  });

  await check('12. i18n.js 不包含任何 .innerHTML', () => {
    assert.strictEqual(i18nCode.includes('.innerHTML'), false, 'i18n.js 禁止使用 .innerHTML');
  });

  console.log('\n' + (process.exitCode ? '❌ 有测试失败' : '✅ 全部通过') + '（' + passed + ' 项）');
}

run();
