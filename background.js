/**
 * B站优化助手 - 后台 Service Worker
 * 作者：斧乃木余接
 * 功能：B站账号黑名单同步、AI翻译代理（带缓存）、默认设置管理、
 *       失效视频还原与补档查找
 */

// 语料校准的二次元 / 日语热歌 / 粤语翻译增强模块（Chrome MV3 Service Worker 通过 importScripts 加载；
// 裸 vm 测试环境未注入 importScripts 时自动降级为 null，不破坏旧测试）
try {
  if (typeof importScripts === 'function') importScripts('ml/tr-acg-enhance.js');
} catch (e) {
  console.warn('[B站优化助手] 加载 tr-acg-enhance.js 失败:', e && e.message);
}
try {
  if (typeof importScripts === 'function') importScripts('ml/tr-yue-enhance.js');
} catch (e) {
  console.warn('[B站优化助手] 加载 tr-yue-enhance.js 失败:', e && e.message);
}
function getAcgTr() {
  return (typeof self !== 'undefined' && self.__bilioptAcgTr)
    || (typeof globalThis !== 'undefined' && globalThis.__bilioptAcgTr)
    || null;
}
function getYueTr() {
  return (typeof self !== 'undefined' && self.__bilioptYueTr)
    || (typeof globalThis !== 'undefined' && globalThis.__bilioptYueTr)
    || null;
}

// ============ 默认设置 ============
const DEFAULT_SETTINGS = {
  enabled: true,
  // 黑名单
  syncBiliBlacklist: true,     // 自动同步B站账号黑名单
  localBlacklist: [],          // 本地黑名单 [{mid, name}]（导入+手动）
  biliBlacklist: [],           // B站账号黑名单（同步获取）[{mid, name}]
  lastBlacklistSync: 0,        // 上次同步时间戳（自动同步按间隔判断）
  // 标签偏好
  favTags: ['斧乃木余接'],     // 喜欢的标签
  favWeights: {},              // 喜欢标签的权重 {标签: 1-10}，越高首页越不容易把这类视频藏掉
  disTags: [],                 // 不喜欢的标签
  titleBlockKeywords: [],      // 屏蔽标题关键词（标题包含则隐藏）
  suggestedKeywords: [],       // 从"不感兴趣"分析出的建议词（仅建议，不自动屏蔽）
  dislikedTitles: [],          // 被点不感兴趣的视频标题记录（用于重叠关键词分析）
  dislikeSuppress: true,       // 点不感兴趣后自动隐藏同类视频
  dislikeTopics: {},           // 学到的主题词 {词: 命中次数}
  dislikeTags: {},             // 点过不感兴趣的视频自带标签 {标签: 次数}，只展示不抑制
  dislikeAuthors: {},          // 被不感兴趣的作者 {mid或昵称: 次数}
  recentActions: [],           // 最近的不感兴趣操作（最多 20 条，可撤销）
  videoTags: {},               // 视频真实 tag 缓存 {bvid: [tag]}
  useVideoTags: true,          // 点不感兴趣时是否按 bvid 拉一次官方 tag
  restoreInvalid: true,        // 失效视频信息还原（本地缓存 + BiliPlus 存档）
  autoFindBackup: true,        // 失效后自动搜同名补档/搬运，给出能播放入口
  learnedTags: {},             // 学习到的浏览标签 {tag: 次数}
  // ===== 兴趣聚类（无监督学习）=====
  // 语料由"看满 10 秒的视频 + 点开的卡片 + 点过不感兴趣的视频"组成，
  // 在内容脚本里做 TF-IDF + 球面 k-means，结果以纯 JSON 存回来。
  watchLog: [],                // [{bvid,title,tags,tname,author,kind,ts}]，按 bvid 去重，上限 600
  interestModel: null,         // 最近一次聚类画像（k / 簇原型 / 排序头）
  interestLearning: true,      // 用画像给首页卡片打「🎯 兴趣」标记
  interestMinScore: 0.45,      // 分数达到多少才标记
  showDislike: true,           // 视频页工具栏补「不感兴趣」按钮
  dislikeSyncServer: false,    // 实验：把「不喜欢」上报到 B 站账号（默认关，需登录）
  showIp: true,                // 作者名旁显示 IP 属地
  showUid: true,               // 视频页作者下方 / 空间页头部显示 UID
  // 用户对聚类词条的编辑（v1.8.2）：键是「簇签名」（原始 top-3 词拼起来），
  // 值和 extra 一起组成「推送词条」——命中词条的卡片直接打标，不再只看聚类分。
  interestEdits: {},
  interestHidden: [],         // 用户手动删掉的兴趣簇（按簇签名存，重训后仍认得）
  interestExtra: [],
  interestCustomClusters: [],
  // 本地洞察（v1.9）：评论过滤 / 探索策略 / 视频速览 / 画面类型
  insight: {
    commentGuard: true,      // 折叠疑似广告/刷屏评论
    spamFoldAt: 0.55,        // 折叠阈值（0.3–0.9）
    explore: 0.2,            // 探索比例（0–0.6），给"没曝光过的兴趣簇"留位置
    summary: true,           // 视频页速览卡
    frameType: true          // 画面类型分类（会抽 3 帧，肉眼无感但有 CPU 开销）
  },
  // 探索统计：{ [clusterId]: { n, clicks } }，UCB 用
  exploreStats: {},
  // 用户点过「不是广告」的评论原文（v1.9）：用来降低同类误判，最多存 100 条
  spamAppeals: [],
  // 主页优化
  homeOptimize: {
    animePriority: true,       // 动漫番剧优先（加标记）
    markFav: true,             // 喜欢标签卡片加标记
    markInterest: true,        // 兴趣聚类卡片加标记（🎯）
    hideBlack: true,           // 隐藏黑名单UP主内容
    hideDis: true,             // 隐藏不喜欢标签内容
    hideTitleBlock: true,      // 隐藏标题含屏蔽关键词的内容
    relatedFilter: false       // 视频页「相关推荐」也过滤（默认关：默认只动首页）
  },
  // 翻译
  // v3.3.0 字幕双轨：off | human | ai | both
  subtitleDualMode: 'off',
  subtitleAiSource: 'asr',
  subtitleAutoBilingual: true,
  asrUrl: 'http://127.0.0.1:8091',
  translate: {
    title: true,               // 翻译标题
    intro: true,               // 翻译简介
    comment: false,            // 翻译评论（默认关，点击按钮触发）
    danmaku: false,            // 翻译弹幕（默认关，性能考虑）
    target: 'zh-CN',           // 目标语言
    engine: 'google-refine',   // 翻译引擎：google-refine | google | index | auto
    customGlossary: ''         // 用户自定义术语表（每行 原文=译文）
  }
};

// 翻译缓存（内存+会话存储）
const translateCache = new Map();
const CACHE_KEY = 'biliOptTranslateCache';
// 串行化 + 合并写入：弹幕批量翻译时每条约一次 storage.session.set 会造成几十次序列化与覆盖
let cacheDirty = false;
let cacheFlushTimer = null;
let cacheFlushChain = Promise.resolve();

function flushTranslateCacheNow() {
  if (cacheFlushTimer) { clearTimeout(cacheFlushTimer); cacheFlushTimer = null; }
  if (!cacheDirty) return cacheFlushChain;
  cacheDirty = false;
  cacheFlushChain = cacheFlushChain.then(async () => {
    try {
      const entries = [...translateCache.entries()];
      const keep = entries.length > 3000 ? entries.slice(-2000) : entries;
      await chrome.storage.session.set({ [CACHE_KEY]: Object.fromEntries(keep) });
    } catch (e) { /* 会话存储写失败忽略 */ }
  });
  return cacheFlushChain;
}

function scheduleTranslateCacheFlush() {
  cacheDirty = true;
  if (cacheFlushTimer) return;
  cacheFlushTimer = setTimeout(() => {
    cacheFlushTimer = null;
    flushTranslateCacheNow();
  }, 300);
}


// ============ 初始化 ============
chrome.runtime.onInstalled.addListener(async () => {
  const { settings } = await chrome.storage.local.get('settings');
  if (!settings) {
    await chrome.storage.local.set({ settings: DEFAULT_SETTINGS });
  }
  try { await getSettings(); } catch (e) { /* 忽略启动补恢复异常 */ }
  // 恢复翻译缓存
  await ensureTranslateCache();
});

function isLocalAsrEndpoint(url) {
  return typeof url === 'string' && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(url);
}

// ============ 消息处理 ============
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    try {
      switch (msg.type) {
        // ---- 翻译 ----
        case 'translate': {
          const texts = Array.isArray(msg.texts) ? msg.texts : [];
          const tl = msg.target || 'zh-CN';
          const sl = msg.sourceLang || 'auto';
          const contextMode = !!msg.contextMode;
          const videoTitle = String(msg.videoTitle || '').trim().slice(0, 120);
          const isMusic = !!msg.isMusic;
          const st = await getSettings();
          const engine = msg.engine || (st && st.translate && st.translate.engine) || 'google-refine';
          const customGlossary = (msg.customGlossary != null)
            ? String(msg.customGlossary)
            : String((st && st.translate && st.translate.customGlossary) || '');
          const results = await translateMany(texts, tl, { sourceLang: sl, contextMode, engine, videoTitle, isMusic, customGlossary });
          sendResponse({ ok: true, results });
          break;
        }
        // ---- 代拉 B 站字幕 JSON（避开 content script 对 hdslb.com 的 CORS 限制） ----
        case 'fetchSubtitleJson': {
          const rawUrl = String(msg.url || '').trim();
          const url = rawUrl.startsWith('//') ? ('https:' + rawUrl) : rawUrl;
          if (!/^https?:\/\/[a-z0-9.-]+\.(hdslb\.com|bilibili\.com|bilivideo\.com)\//i.test(url)) {
            sendResponse({ ok: false, error: 'invalid subtitle url' });
            break;
          }
          const resp = await fetch(url, { credentials: 'omit' });
          if (!resp.ok) throw new Error('HTTP ' + resp.status);
          const data = await resp.json();
          sendResponse({ ok: true, data });
          break;
        }
        // ---- 同步B站账号黑名单 ----
        case 'syncBiliBlacklist': {
          const list = await fetchBiliBlacklist();
          sendResponse({ ok: true, list });
          break;
        }
        // ---- 取视频真实 tag ----
        case 'fetchVideoTags': {
          const tags = await fetchVideoTags(msg.bvid);
          sendResponse({ ok: !!tags, tags: tags || [] });
          break;
        }
        // ---- 失效视频：缓存正常视频的元数据 ----
        case 'cacheVideoMeta': {
          const count = await cacheVideoMeta(msg.meta);
          sendResponse({ ok: true, count });
          break;
        }
        // ---- 失效视频：找存档 ----
        case 'recoverVideo': {
          const r = await recoverVideo({ bvid: msg.bvid, aid: msg.aid });
          sendResponse(r);
          break;
        }
        // ---- 失效视频：找能看的原视频 / 补档 ----
        case 'findBackup': {
          const r = await findBackup({
            bvid: msg.bvid, aid: msg.aid, title: msg.title,
            duration: msg.duration, ownerMid: msg.ownerMid
          });
          sendResponse(r);
          break;
        }
        // ---- 失效视频：缓存统计 / 清空 ----
        case 'invalidStats': {
          const map = await readVideoMeta();
          sendResponse({ ok: true, count: Object.keys(map).length });
          break;
        }
        case 'clearInvalidCache': {
          await chrome.storage.local.set({ [VIDEO_META_KEY]: {} });
          sendResponse({ ok: true });
          break;
        }
        // ---- 打开设置页 ----
        case 'openOptions': {
          chrome.runtime.openOptionsPage();
          sendResponse({ ok: true });
          break;
        }
        // ---- 获取设置 ----
        case 'getSettings': {
          const s = await getSettings();
          sendResponse({ ok: true, settings: s });
          break;
        }
        // ---- 保存设置 ----
        case 'saveSettings': {
          const base = await getSettings();
          const merged = mergeSettings(base, msg.settings);
          await chrome.storage.local.set({ settings: merged });
          sendResponse({ ok: true });
          break;
        }
        // ---- 兴趣聚类：记一条观看/点击语料 ----
        // 去重与上限放在这里做：内容脚本每次 sendMessage 只带一条，
        // 不用把整个 watchLog 读回来再写回去。
        case 'learnSpamAppeal': {
          // 用户说"这条不是广告"：把原文记下来，最多 100 条，供设置页查看/清空
          const text = msg && typeof msg.text === 'string' ? msg.text.trim().slice(0, 200) : '';
          if (!text) { sendResponse({ ok: false, error: 'empty' }); break; }
          const st = await getSettings();
          const list = Array.isArray(st.spamAppeals) ? st.spamAppeals.slice() : [];
          if (!list.includes(text)) list.push(text);
          await chrome.storage.local.set({ settings: Object.assign({}, st, { spamAppeals: list.slice(-100) }) });
          sendResponse({ ok: true, count: Math.min(100, list.length) });
          break;
        }
        // ---- 本机 ASR 代理（经 Service Worker 绕开 HTTPS 混合内容 / PNA 拦截） ----
        case 'asrStartJob': {
          const endpoint = String((msg && msg.endpoint) || '').trim().replace(/\/+$/, '');
          if (!isLocalAsrEndpoint(endpoint)) {
            sendResponse({ ok: false, error: 'invalid local asr endpoint' });
            break;
          }
          const payload = {
            url: msg.url,
            referer: msg.referer || 'https://www.bilibili.com/',
            language: msg.language || 'auto',
            is_music: !!msg.isMusic
          };
          if (Array.isArray(msg.urls) && msg.urls.length) payload.urls = msg.urls;
          let rsp = null;
          try {
            rsp = await fetch(endpoint + '/v1/transcribe-url/start', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload)
            });
          } catch (netErr) {
            sendResponse({ ok: false, networkError: true, error: (netErr && netErr.message) || String(netErr) });
            break;
          }
          const data = await rsp.json().catch(() => ({}));
          sendResponse({ ok: rsp.ok, status: rsp.status, data });
          break;
        }
        case 'asrPollJob': {
          const endpoint = String((msg && msg.endpoint) || '').trim().replace(/\/+$/, '');
          if (!isLocalAsrEndpoint(endpoint)) {
            sendResponse({ ok: false, error: 'invalid local asr endpoint' });
            break;
          }
          const jobId = String((msg && msg.jobId) || '').trim();
          if (!/^[a-zA-Z0-9_-]{4,64}$/.test(jobId)) {
            sendResponse({ ok: false, error: 'invalid job id' });
            break;
          }
          let rsp = null;
          try {
            rsp = await fetch(endpoint + '/v1/transcribe-url/status/' + encodeURIComponent(jobId), {
              method: 'GET'
            });
          } catch (netErr) {
            sendResponse({ ok: false, networkError: true, error: (netErr && netErr.message) || String(netErr) });
            break;
          }
          const data = await rsp.json().catch(() => ({}));
          sendResponse({ ok: rsp.ok, status: rsp.status, data });
          break;
        }
        case 'asrTranscribeUrl': {
          const endpoint = String((msg && msg.endpoint) || '').trim().replace(/\/+$/, '');
          if (!isLocalAsrEndpoint(endpoint)) {
            sendResponse({ ok: false, error: 'invalid local asr endpoint' });
            break;
          }
          const payload = {
            url: msg.url,
            referer: msg.referer || 'https://www.bilibili.com/',
            language: msg.language || 'auto',
            is_music: !!msg.isMusic
          };
          if (Array.isArray(msg.urls) && msg.urls.length) payload.urls = msg.urls;
          let rsp = null;
          try {
            rsp = await fetch(endpoint + '/v1/transcribe-url', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload)
            });
          } catch (netErr) {
            sendResponse({ ok: false, networkError: true, error: (netErr && netErr.message) || String(netErr) });
            break;
          }
          const data = await rsp.json().catch(() => ({}));
          sendResponse({ ok: rsp.ok, status: rsp.status, data });
          break;
        }
        case 'asrTranscribeAudio': {
          const endpoint = String((msg && msg.endpoint) || '').trim().replace(/\/+$/, '');
          if (!isLocalAsrEndpoint(endpoint)) {
            sendResponse({ ok: false, error: 'invalid local asr endpoint' });
            break;
          }
          const b64 = String((msg && msg.audioBase64) || '');
          if (!b64) {
            sendResponse({ ok: false, error: 'empty audio' });
            break;
          }
          const bin = atob(b64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          const blob = new Blob([bytes], { type: (msg && msg.mimeType) || 'audio/webm' });
          const fd = new FormData();
          fd.append('file', blob, 'chunk.webm');
          fd.append('language', (msg && msg.language) || 'auto');
          let rsp = null;
          try {
            rsp = await fetch(endpoint + '/v1/audio/transcriptions', { method: 'POST', body: fd });
          } catch (netErr) {
            sendResponse({ ok: false, networkError: true, error: (netErr && netErr.message) || String(netErr) });
            break;
          }
          const data = await rsp.json().catch(() => ({}));
          sendResponse({ ok: rsp.ok, status: rsp.status, data });
          break;
        }
  case 'recordWatch': {
          const base = await getSettings();
          const log = Array.isArray(base.watchLog) ? base.watchLog.slice() : [];
          const rec = normalizeWatchRecord(msg.record);
          let added = false;
          if (rec) {
            const idx = rec.key ? log.findIndex(r => r.key === rec.key) : -1;
            if (idx >= 0) {
              // 同一个视频又看了一次：刷新时间 + 把看过的最强信号留下，
              // 然后挪到队尾（数组顺序就是新旧顺序，超上限时从头部丢）
              const old = log[idx];
              log.splice(idx, 1);
              log.push(Object.assign({}, old, {
                ts: rec.ts,
                kind: strongerWatchKind(old.kind, rec.kind),
                title: rec.title || old.title,
                tname: rec.tname || old.tname,
                author: rec.author || old.author,
                tags: mergeWatchTags(old.tags, rec.tags)
              }));
            } else {
              log.push(rec);
            }
            added = true;
          }
          // 上限 600：超了丢最旧的
          while (log.length > WATCH_LOG_LIMIT) log.shift();
          await chrome.storage.local.set({ settings: Object.assign({}, base, { watchLog: log }) });
          sendResponse({ ok: true, added, count: log.length });
          break;
        }
        default:
          sendResponse({ ok: false, error: 'unknown type' });
      }
    } catch (e) {
      sendResponse({ ok: false, error: e.message });
    }
  })();
  return true; // 异步响应
});

// 合并设置：配置对象按一层深度合并，数组和标量整体替换。
// 只做浅合并的话，content.js 发来 { homeOptimize: { hideBlack } } 会把同级的
// animePriority / markFav 全部抹掉；只做深合并又会让数组（黑名单）变成合并而非替换。
//
// 例外：下面这几个字段是"整份词表/缓存"，不是配置树。
// 它们必须整份替换——合并语义会把已经删掉的词条重新并回来：
// 设置页清空时提交的是 {}，合并后等于没清空，刷新页面又原样出现；
// 删掉其中一个词条也一样，下一次写库就被旧值补回去。
const REPLACE_OBJECT_FIELDS = new Set([
  'dislikeTopics', 'dislikeAuthors', 'dislikeTags', 'learnedTags', 'videoTags',
  // 删过的词：设置页删/恢复时要能整份替换，合并写库会把刚删掉的墓碑又补回来
  'deletedDislikeWords',
  // 聚类画像整份换：合并会把上一版的簇原型留在里面，簇 id 就对不上了
  'interestModel',
  // 词条编辑按簇签名整份替换：合并语义下"把某个簇的词条删空"会被旧值补回来
  'interestEdits',
  'interestCustomClusters',
  'interestHidden',   // 整份替换：合并写库会把刚删掉的簇又补回来
  // 探索统计整份替换：合并语义下点击数会永远只增不减
  'exploreStats'
]);

function mergeSettings(base, patch) {
  if (!patch || typeof patch !== 'object') return base;
  const out = Object.assign({}, base);
  for (const [k, v] of Object.entries(patch)) {
    const old = out[k];
    const isPlainObject = v && typeof v === 'object' && !Array.isArray(v);
    const bothPlainObjects = isPlainObject && old && typeof old === 'object' && !Array.isArray(old);
    if (REPLACE_OBJECT_FIELDS.has(k)) {
      out[k] = isPlainObject ? Object.assign({}, v) : v;
    } else {
      out[k] = bothPlainObjects ? Object.assign({}, old, v) : v;
    }
  }
  return out;
}

// ============ 兴趣聚类的语料（v1.8.0） ============
// 内容脚本每看满一个视频、或点开一张卡片，就往这里塞一条语料。
// 后台只管去重和长度上限；真正的聚类在内容脚本里用 ml/interest-ml.js 算
// （纯 JS，不联网、不占后台 service worker 的时长）。
const WATCH_LOG_LIMIT = 600;
// 同一个视频被记多次时留下更强的那个信号：click < watch(看满10秒) < like
const WATCH_KIND_RANK = { click: 1, watch: 2, like: 3 };

function strongerWatchKind(a, b) {
  return (WATCH_KIND_RANK[b] || 0) > (WATCH_KIND_RANK[a] || 0) ? b : a;
}

// 标签合并：同一个视频的官方 tag 以先抓到的为主，后来又抓到新的就补在后面
function mergeWatchTags(a, b) {
  const out = [];
  const seen = new Set();
  for (const t of [...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])]) {
    const s = String(t == null ? '' : t).trim();
    if (!s || s.length > 20) continue;
    const k = s.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(s);
    if (out.length >= 12) break;
  }
  return out;
}

// 一条语料 {key,bvid,title,tags,tname,author,kind,ts}
// key 是去重身份：有 BV 号用 BV 号，番剧页这种没有 BV 的退化成标题
function normalizeWatchRecord(rec) {
  if (!rec || typeof rec !== 'object') return null;
  const bvid = String(rec.bvid || '').trim();
  const aid = String(rec.aid || rec.av || '').trim().replace(/^av/i, '');
  const title = String(rec.title || '').trim().slice(0, 120);
  const okBv = /^BV[0-9A-Za-z]+$/.test(bvid);
  const okAv = /^\d{1,15}$/.test(aid);
  if (!okBv && !okAv && !title) return null;
  return {
    key: okBv ? 'bv:' + bvid : (okAv ? 'av:' + aid : 't:' + title.toLowerCase().replace(/\s+/g, '')),
    bvid: okBv ? bvid : '',
    aid: okBv ? '' : (okAv ? aid : ''),
    title,
    tags: mergeWatchTags(rec.tags, null),
    tname: String(rec.tname || '').trim().slice(0, 40),
    author: String(rec.author || '').trim().slice(0, 60),
    kind: WATCH_KIND_RANK[rec.kind] ? rec.kind : 'watch',
    ts: Number(rec.ts) || Date.now()
  };
}

// ============ 最近操作 → 词表补回（v1.6.5） ============
// dislikeTags / dislikeTopics 以前有条数上限，塞满以后新记的词会被上限挤掉；
// 可「最近操作」里照样写着这次学到了哪些标签和主题。两边一对，就成了
// "最近操作里有这个标签，点过不感兴趣的视频标签里却没有"。
// 这里做一次性补回：最近 20 次操作里出现过、词表里已经不在的词，按当时记下的权重加回去。
// 只补一次（标记 dislikeBackfillV165），之后用户自己删掉的词不会再被加回来。
// v1.6.6 起词表本身不设上限，补回时不再做任何淘汰。

function wordKey(s) {
  return String(s == null ? '' : s).trim().toLowerCase();
}

// 词表里是否已经有这个词（忽略大小写和首尾空格），返回实际的键
function findWordKey(store, word) {
  const key = wordKey(word);
  if (!key || !store || typeof store !== 'object') return '';
  return Object.keys(store).find(k => wordKey(k) === key) || '';
}

function backfillDislikeStores(s) {
  if (!s || typeof s !== 'object' || s.dislikeBackfillV165 === true) return false;
  s.dislikeBackfillV165 = true;
  if (!s.dislikeTags || typeof s.dislikeTags !== 'object') s.dislikeTags = {};
  if (!s.dislikeTopics || typeof s.dislikeTopics !== 'object') s.dislikeTopics = {};
  // 用户删过的词不补（v1.7.0）
  const deleted = s.deletedDislikeWords && typeof s.deletedDislikeWords === 'object' ? s.deletedDislikeWords : {};
  const isDeleted = (w) => {
    const k = wordKey(w);
    return !!k && Object.keys(deleted).some(d => wordKey(d) === k);
  };
  const actions = Array.isArray(s.recentActions) ? s.recentActions : [];
  let tags = 0;
  let topics = 0;
  // 从旧到新处理，补回来的词在表里也按时间排
  for (const a of actions) {
    if (!a || a.kind !== 'dislike') continue;
    for (const [w, weight] of Object.entries(a.tags || {})) {
      const k = String(w == null ? '' : w).trim();
      if (!k || findWordKey(s.dislikeTags, k) || isDeleted(k)) continue;
      s.dislikeTags[k] = Math.max(1, Number(weight) || 1);
      tags++;
    }
    for (const [w, weight] of Object.entries(a.topics || {})) {
      const k = String(w == null ? '' : w).trim();
      if (k.length < 2 || k.length > 20 || findWordKey(s.dislikeTopics, k) || isDeleted(k)) continue;
      s.dislikeTopics[k] = Math.max(1, Number(weight) || 1);
      topics++;
    }
  }
  if (tags || topics) {
    console.log('[B站优化助手] 从最近操作补回词条：标签 +' + tags + '，主题 +' + topics);
  }
  return true;
}

async function getSettings() {
  const { settings } = await chrome.storage.local.get('settings');
  let s = settings || { ...DEFAULT_SETTINGS };
  // 迁移：确保默认喜欢标签包含"斧乃木余接"
  if (!s.favTags) s.favTags = [];
  if (typeof s.showDislike !== 'boolean') s.showDislike = true;
  if (typeof s.dislikeSyncServer !== 'boolean') s.dislikeSyncServer = false;
  if (typeof s.showIp !== 'boolean') s.showIp = true;
  if (!Array.isArray(s.biliBlacklist)) s.biliBlacklist = [];
  if (!Array.isArray(s.localBlacklist)) s.localBlacklist = [];
  if (!Array.isArray(s.titleBlockKeywords)) s.titleBlockKeywords = [];
  if (!Array.isArray(s.suggestedKeywords)) s.suggestedKeywords = [];
  if (!Array.isArray(s.dislikedTitles)) s.dislikedTitles = [];
  // 兴趣聚类的语料与画像：老版本没有这两个字段
  if (!Array.isArray(s.watchLog)) s.watchLog = [];
  if (typeof s.interestLearning !== 'boolean') s.interestLearning = true;
  if (typeof s.interestMinScore !== 'number' || !(s.interestMinScore >= 0 && s.interestMinScore <= 1)) s.interestMinScore = 0.45;
  if (typeof s.showUid !== 'boolean') s.showUid = true;
  // 本地洞察（v1.9）：缺字段的用默认值补齐，脏值就地收紧
  if (!s.insight || typeof s.insight !== 'object' || Array.isArray(s.insight)) s.insight = {};
  {
    const d = {
      commentGuard: true, spamFoldAt: 0.55, explore: 0.2, summary: true, frameType: true
    };
    const ins = s.insight;
    ins.commentGuard = typeof ins.commentGuard === 'boolean' ? ins.commentGuard : d.commentGuard;
    ins.summary = typeof ins.summary === 'boolean' ? ins.summary : d.summary;
    ins.frameType = typeof ins.frameType === 'boolean' ? ins.frameType : d.frameType;
    ins.spamFoldAt = (typeof ins.spamFoldAt === 'number' && ins.spamFoldAt >= 0.3 && ins.spamFoldAt <= 0.9) ? ins.spamFoldAt : d.spamFoldAt;
    ins.explore = (typeof ins.explore === 'number' && ins.explore >= 0 && ins.explore <= 0.6) ? ins.explore : d.explore;
  }
  if (!Array.isArray(s.spamAppeals)) s.spamAppeals = [];
  s.spamAppeals = s.spamAppeals
    .map(t => (typeof t === 'string' ? t.trim().slice(0, 200) : ''))
    .filter((t, i, arr) => t && arr.indexOf(t) === i)
    .slice(-100);
  if (!s.exploreStats || typeof s.exploreStats !== 'object' || Array.isArray(s.exploreStats)) s.exploreStats = {};
  {
    const cleaned = {};
    for (const [k, v] of Object.entries(s.exploreStats)) {
      if (!/^\d+$/.test(k) || !v || typeof v !== 'object') continue;
      const n = Number(v.n), clicks = Number(v.clicks);
      cleaned[k] = { n: Number.isFinite(n) && n >= 0 ? Math.min(1e6, Math.floor(n)) : 0,
        clicks: Number.isFinite(clicks) && clicks >= 0 ? Math.min(1e6, Math.floor(clicks)) : 0 };
    }
    s.exploreStats = cleaned;
  }
  // 词条编辑：老版本没有这两个字段；脏值（字符串/null/带空词条）就地清成合法形状
  if (!s.interestEdits || typeof s.interestEdits !== 'object' || Array.isArray(s.interestEdits)) s.interestEdits = {};
  if (!Array.isArray(s.interestExtra)) s.interestExtra = [];
  // 手动新建的兴趣簇（v2.2）：[{id,name,terms:[...]}]，最多 30 个、每簇 12 个词
  if (!Array.isArray(s.interestCustomClusters)) s.interestCustomClusters = [];
  s.interestCustomClusters = s.interestCustomClusters.slice(0, 30).map((c, i) => {
    if (!c || typeof c !== 'object') return null;
    const name = String(c.name || '').trim().slice(0, 24);
    const terms = (Array.isArray(c.terms) ? c.terms : [])
      .map(t => String(t || '').trim().slice(0, 24))
      .filter(Boolean).slice(0, 12);
    if (!name || !terms.length) return null;
    return { id: String(c.id || ('u' + (i + 1))).slice(0, 40), name, terms, createdAt: Number(c.createdAt) || 0 };
  }).filter(Boolean);
  s.interestExtra = s.interestExtra
    .map(t => (typeof t === 'string' ? t.trim() : ''))
    .filter((t, i, arr) => t && arr.indexOf(t) === i)
    .slice(0, 60);
  {
    const cleaned = {};
    for (const [sig, v] of Object.entries(s.interestEdits)) {
      if (!sig || !v || typeof v !== 'object') continue;
      if (!Array.isArray(v.terms)) continue;
      const terms = [];
      for (const t of v.terms) {
        const str = (typeof t === 'string') ? t.trim() : '';
        if (str && str.length <= 30 && !terms.includes(str)) terms.push(str);
      }
      cleaned[sig] = { terms: terms.slice(0, 40) };
    }
    s.interestEdits = cleaned;
  }
  // v2.1.5：被手动删掉的簇（签名列表）
  if (!Array.isArray(s.interestHidden)) s.interestHidden = [];
  s.interestHidden = s.interestHidden
    .map(h => (typeof h === 'string' ? h.trim().toLowerCase() : ''))
    .filter((h, i, arr) => h && h.length <= 120 && arr.indexOf(h) === i)
    .slice(0, 60);

  // 视频标签：老版本的存储里没有这个字段，读的时候补默认值
  if (!s.dislikeTags || typeof s.dislikeTags !== 'object' || Array.isArray(s.dislikeTags)) s.dislikeTags = {};
  // v1.6.5：把「最近操作」里出现、但被上限挤掉的词补回词表（只做一次）
  if (backfillDislikeStores(s)) {
    try { await chrome.storage.local.set({ settings: s }); } catch (e) { /* 写库失败就下次再补 */ }
  }
  // v2.0.0 的 YouTube 支持已取消：清掉可能残留的字段，免得白占存储
  if (s.youtube || s.ytBlacklist || s.ytMeta) {
    delete s.youtube;
    delete s.ytBlacklist;
    delete s.ytMeta;
    try { await chrome.storage.local.set({ settings: s }); } catch (e) { /* 写库失败下次再清 */ }
  }
  if (!s.favTags.includes('斧乃木余接')) {
    s.favTags.push('斧乃木余接');
    try { await chrome.storage.local.set({ settings: s }); } catch(e) {}
  }
  s = await maybeRecoverFromLocalBackup(s);
  return s;
}

let _recoveryPromise = null;

function _normRecKey(v) {
  return String(v == null ? '' : v).trim().toLowerCase();
}

function _unionStrArray(recArr, curArr) {
  const out = [];
  const seen = new Set();
  const push = (v) => {
    const str = String(v == null ? '' : v).trim();
    const k = _normRecKey(str);
    if (!str || seen.has(k)) return;
    seen.add(k);
    out.push(str);
  };
  (Array.isArray(recArr) ? recArr : []).forEach(push);
  (Array.isArray(curArr) ? curArr : []).forEach(push);
  return out;
}

function _mergeMaxNumMap(recObj, curObj) {
  const out = {};
  const add = (obj) => {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return;
    for (const [k, v] of Object.entries(obj)) {
      const n = Number(v) || 0;
      if (!Object.prototype.hasOwnProperty.call(out, k) || n > out[k]) {
        out[k] = n;
      }
    }
  };
  add(recObj);
  add(curObj);
  return out;
}

function mergeRecoveredSettings(cur, rec) {
  if (!rec || typeof rec !== 'object') return cur;
  const out = Object.assign({}, cur);
  const strFields = [
    'favTags', 'disTags', 'titleBlockKeywords', 'interestHidden',
    'interestExtra', 'suggestedKeywords', 'dislikedTitles', 'titleTypoIgnored'
  ];
  for (const k of strFields) {
    out[k] = _unionStrArray(rec[k], cur[k]);
  }
  const numMapFields = [
    'favWeights', 'dislikeTopics', 'dislikeTags', 'dislikeAuthors',
    'learnedTags', 'deletedDislikeWords'
  ];
  for (const k of numMapFields) {
    out[k] = _mergeMaxNumMap(rec[k], cur[k]);
  }
  // interestEdits：保留双方非空 terms
  const mergedEdits = Object.assign({}, (rec.interestEdits && typeof rec.interestEdits === 'object') ? rec.interestEdits : {});
  if (cur.interestEdits && typeof cur.interestEdits === 'object') {
    for (const [sig, val] of Object.entries(cur.interestEdits)) {
      if (!mergedEdits[sig] || (val && Array.isArray(val.terms) && val.terms.length > 0)) {
        mergedEdits[sig] = val;
      }
    }
  }
  out.interestEdits = mergedEdits;
  // 手动兴趣簇：按 id 或规范化 name 去重
  const clusters = [];
  const cSeen = new Set();
  const addCluster = (c) => {
    if (!c || typeof c !== 'object') return;
    const idKey = c.id ? ('id:' + _normRecKey(c.id)) : '';
    const nmKey = c.name ? ('nm:' + _normRecKey(c.name)) : '';
    if (!idKey && !nmKey) return;
    if ((idKey && cSeen.has(idKey)) || (nmKey && cSeen.has(nmKey))) return;
    if (idKey) cSeen.add(idKey);
    if (nmKey) cSeen.add(nmKey);
    clusters.push(c);
  };
  (Array.isArray(rec.interestCustomClusters) ? rec.interestCustomClusters : []).forEach(addCluster);
  (Array.isArray(cur.interestCustomClusters) ? cur.interestCustomClusters : []).forEach(addCluster);
  out.interestCustomClusters = clusters.slice(0, 30);
  // 观看语料：按 bvid || key || title 去重，保留较新的 ts
  const wMap = new Map();
  const addWatch = (item) => {
    if (!item || typeof item !== 'object') return;
    const wk = String(item.bvid || item.key || item.title || '').trim();
    if (!wk) return;
    const prev = wMap.get(wk);
    if (!prev || (Number(item.ts) || 0) >= (Number(prev.ts) || 0)) {
      wMap.set(wk, item);
    }
  };
  (Array.isArray(rec.watchLog) ? rec.watchLog : []).forEach(addWatch);
  (Array.isArray(cur.watchLog) ? cur.watchLog : []).forEach(addWatch);
  out.watchLog = Array.from(wMap.values())
    .sort((a, b) => (Number(a.ts) || 0) - (Number(b.ts) || 0))
    .slice(-600);
  // 最近操作：去重保留最多 20 条
  const actMap = new Map();
  const addAct = (a) => {
    if (!a || typeof a !== 'object') return;
    const ak = String(a.id || ((Number(a.ts) || 0) + '|' + (a.title || ''))).trim();
    if (!ak) return;
    actMap.set(ak, a);
  };
  (Array.isArray(rec.recentActions) ? rec.recentActions : []).forEach(addAct);
  (Array.isArray(cur.recentActions) ? cur.recentActions : []).forEach(addAct);
  out.recentActions = Array.from(actMap.values())
    .sort((a, b) => (Number(a.ts) || 0) - (Number(b.ts) || 0))
    .slice(-20);
  // 黑名单：按 mid|name 去重
  for (const bk of ['biliBlacklist', 'localBlacklist']) {
    const blOut = [];
    const blSeen = new Set();
    const pushBl = (u) => {
      if (!u || typeof u !== 'object') return;
      const key = String(u.mid || '') + '|' + String(u.name || '');
      if (key === '|' || blSeen.has(key)) return;
      blSeen.add(key);
      blOut.push(u);
    };
    (Array.isArray(rec[bk]) ? rec[bk] : []).forEach(pushBl);
    (Array.isArray(cur[bk]) ? cur[bk] : []).forEach(pushBl);
    out[bk] = blOut;
  }
  if (rec.homeOptimize && typeof rec.homeOptimize === 'object') {
    out.homeOptimize = Object.assign({}, rec.homeOptimize, cur.homeOptimize || {});
  }
  if (rec.insight && typeof rec.insight === 'object') {
    out.insight = Object.assign({}, rec.insight, cur.insight || {});
  }
  out._recoveredDefault20261229 = true;
  return out;
}

async function maybeRecoverFromLocalBackup(s) {
  if (!s || s._recoveredDefault20261229 === true) return s;
  if (typeof fetch !== 'function' || typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.getURL) {
    return s;
  }
  if (_recoveryPromise) return _recoveryPromise;
  _recoveryPromise = (async () => {
    try {
      const url = chrome.runtime.getURL('recovery/settings-recovery.json');
      const resp = await fetch(url);
      if (!resp || !resp.ok) return s;
      const rec = await resp.json();
      if (!rec || typeof rec !== 'object') return s;
      const merged = mergeRecoveredSettings(s, rec);
      await chrome.storage.local.set({ settings: merged });
      console.log(
        '[B站优化助手] 已从 Default 配置一次性合并恢复：喜欢标签 ' + merged.favTags.length +
        ' · 权重 ' + Object.keys(merged.favWeights).length +
        ' · 不喜欢 ' + merged.disTags.length +
        ' · 屏蔽词 ' + merged.titleBlockKeywords.length +
        ' · 主题词 ' + Object.keys(merged.dislikeTopics).length +
        ' · 学习标签 ' + Object.keys(merged.learnedTags).length +
        ' · 语料 ' + merged.watchLog.length +
        ' · 手动簇 ' + merged.interestCustomClusters.length +
        ' · 黑名单 ' + merged.biliBlacklist.length
      );
      return merged;
    } catch (e) {
      return s;
    } finally {
      _recoveryPromise = null;
    }
  })();
  return _recoveryPromise;
}

// ============ 翻译 ============
// 会话缓存懒加载：SW 被回收唤醒后不会触发 onInstalled，必须在使用时补一次
let cacheLoaded = false;
async function ensureTranslateCache() {
  if (cacheLoaded) return;
  cacheLoaded = true;
  try {
    const c = await chrome.storage.session.get(CACHE_KEY);
    if (c[CACHE_KEY]) {
      for (const [k, v] of Object.entries(c[CACHE_KEY])) translateCache.set(k, v);
    }
  } catch (e) { /* session storage 不可用时忽略 */ }
}

// 规范化语言标签（兼容 Whisper / B 站轨道代码）
function normalizeLangCode(code) {
  const raw = String(code == null ? '' : code).trim().toLowerCase();
  if (!raw || raw === 'auto') return 'auto';
  const stripped = raw.replace(/^ai-/, '');
  if (stripped === 'jp' || stripped.startsWith('ja')) return 'ja';
  if (stripped === 'kor' || stripped.startsWith('ko')) return 'ko';
  if (stripped === 'eng' || stripped.startsWith('en')) return 'en';
  if (stripped === 'fra' || stripped.startsWith('fr')) return 'fr';
  if (stripped === 'spa' || stripped.startsWith('es')) return 'es';
  if (stripped === 'deu' || stripped.startsWith('de')) return 'de';
  if (stripped === 'rus' || stripped.startsWith('ru')) return 'ru';
  if (stripped === 'yue' || stripped === 'cantonese') return 'yue';
  if (stripped === 'nan' || stripped === 'minnan' || stripped === 'hokkien' || stripped === 'zh-tw-nan') return 'nan';
  if (stripped === 'zh-tw' || stripped === 'zh-hk' || stripped === 'zh-hant') return 'zh-TW';
  if (stripped === 'zh' || stripped === 'zh-cn' || stripped === 'zh-hans' || stripped === 'cmn') return 'zh-CN';
  return stripped;
}

const INDEX_TR_URL = 'https://index-translate.bilibili.com/v1/chat/completions';
const INDEX_TR_BATCH = 10;
const INDEX_TR_MAX_CHARS = 3500;

async function fetchWithTimeout(url, init, timeoutMs) {
  if (typeof AbortController === 'undefined' || !timeoutMs) {
    return fetch(url, init);
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => { try { ctrl.abort(); } catch (e) {} }, timeoutMs);
  try {
    return await fetch(url, Object.assign({}, init || {}, { signal: ctrl.signal }));
  } finally {
    clearTimeout(timer);
  }
}

function tooMuchKanaForChinese(lines, target) {
  if (!/^zh/i.test(String(target || 'zh-CN'))) return false;
  if (!Array.isArray(lines) || !lines.length) return false;
  let kanaLines = 0;
  for (const ln of lines) {
    if (/[\u3040-\u309f\u30a0-\u30ff]/.test(String(ln || ''))) kanaLines++;
  }
  return kanaLines > Math.floor(lines.length * 0.5);
}
function tooMuchEnglishForChinese(originals, lines, target) {
  if (!/^zh/i.test(String(target || 'zh-CN'))) return false;
  if (!Array.isArray(originals) || !Array.isArray(lines) || !lines.length) return false;
  const yue = getYueTr();
  if (!yue || typeof yue.isBrokenEnglishSpitout !== 'function') return false;
  let bad = 0;
  for (let i = 0; i < lines.length; i++) {
    if (yue.isBrokenEnglishSpitout(originals[i], lines[i])) bad++;
  }
  return bad > 0 && bad >= Math.ceil(lines.length * 0.3);
}
function resolveEffectiveSourceLang(texts, sourceLang) {
  const sl = normalizeLangCode(sourceLang || 'auto');
  if (sl === 'yue' || sl === 'nan') return sl;
  if (sl === 'auto' || /^zh/i.test(sl)) {
    const yue = getYueTr();
    if (yue && typeof yue.hasCantoneseCues === 'function' && yue.hasCantoneseCues(texts, sl)) {
      return 'yue';
    }
    const acg = getAcgTr();
    if (acg && typeof acg.hasHokkienCues === 'function' && acg.hasHokkienCues(texts, sl)) {
      return 'nan';
    }
  }
  return sl;
}
function customGlossaryTag(text) {
  const s = String(text || '').trim();
  if (!s) return '';
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return 'cg' + s.length + ':' + (h >>> 0).toString(36) + '|';
}
const INDEX_LANG_NAMES = {
  'zh-CN': '简体中文',
  'zh-TW': '繁体中文',
  zh: '中文',
  yue: '粤语',
  nan: '闽南语/台语',
  en: '英文',
  ja: '日文',
  ko: '韩文',
  fr: '法文',
  es: '西班牙文',
  de: '德文',
  ru: '俄文'
};

function setTranslateCache(key, value) {
  if (!value) return;
  translateCache.set(key, value);
  if (translateCache.size > 5000) {
    const keys = [...translateCache.keys()];
    for (let i = 0; i < keys.length / 2; i++) translateCache.delete(keys[i]);
  }
  scheduleTranslateCacheFlush();
}

const GOOGLE_TR_BATCH = 10;
const GOOGLE_TR_MAX_ENCODED = 1400;
let googleGtxCooldownUntil = 0;

function parseClients5Response(json, expectedLines) {
  if (!Array.isArray(json) || !json.length) return '';
  if (typeof json[0] === 'string') {
    if (expectedLines > 1 && json.length === expectedLines) return json.join('\n');
    return json.join('');
  }
  if (Array.isArray(json[0])) {
    const parts = json.map(row => (Array.isArray(row) && row[0] != null) ? String(row[0]) : '');
    if (expectedLines > 1 && parts.length === expectedLines) return parts.join('\n');
    return parts.join('');
  }
  return '';
}

function applyAcgPostProcess(original, translated, target, sourceLang, meta) {
  const m = meta || {};
  const sl = normalizeLangCode(sourceLang || 'auto');
  const yue = getYueTr();
  if (yue && typeof yue.postProcessCantoneseTranslation === 'function'
    && (sl === 'yue' || (yue.isCantoneseText && yue.isCantoneseText(original) && (sl === 'auto' || /^zh/i.test(sl))))) {
    return yue.postProcessCantoneseTranslation(original, translated, {
      target: target || 'zh-CN',
      sourceLang: 'yue',
      isMusic: !!m.isMusic,
      videoTitle: m.videoTitle || ''
    });
  }
  const acg = getAcgTr();
  if (!acg || typeof acg.postProcessGoogleTranslation !== 'function') return translated;
  const domain = acg.detectDomain ? acg.detectDomain([original], { isMusic: !!m.isMusic, videoTitle: m.videoTitle }) : 'general';
  return acg.postProcessGoogleTranslation(original, translated, {
    target: target || 'zh-CN',
    sourceLang: sl,
    isMusic: !!m.isMusic,
    videoTitle: m.videoTitle || '',
    domain
  });
}

// Google Translate 双通道容灾：主通道 translate.googleapis.com (gtx) 遇 429/403 自动冷却 60s 并切换 clients5 (dict-chrome-ex)
// 注意：Google 不支持 sl=nan（会返回 HTTP 400），自动降级为 sl=auto 交给本地闽南语增强与 Index 审校处理
async function fetchGoogleTranslateRaw(joinedText, tgt, sl, expectedLines) {
  const googleSl = (sl === 'nan') ? 'auto' : sl;
  const encoded = encodeURIComponent(joinedText);
  const now = Date.now();
  if (now >= googleGtxCooldownUntil) {
    try {
      const gtxUrl = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl='
        + encodeURIComponent(googleSl) + '&tl='
        + encodeURIComponent(tgt) + '&dt=t&q=' + encoded;
      const resp = await fetchWithTimeout(gtxUrl, undefined, 10000);
      if (resp.ok) {
        const json = await resp.json();
        const full = (json && Array.isArray(json[0]) ? json[0] : []).map(seg => (seg && seg[0]) || '').join('');
        if (full && full.trim()) return full;
      } else if (resp.status === 429 || resp.status === 403) {
        googleGtxCooldownUntil = Date.now() + 60000;
      }
    } catch (e) {
      /* 主通道异常时继续尝试备通道 */
    }
  }
  try {
    const c5Url = 'https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl='
      + encodeURIComponent(googleSl) + '&tl='
      + encodeURIComponent(tgt) + '&q=' + encoded;
    const resp2 = await fetchWithTimeout(c5Url, undefined, 10000);
    if (!resp2.ok) return '';
    const json2 = await resp2.json();
    return parseClients5Response(json2, expectedLines || 1);
  } catch (e) {
    console.warn('[B站优化助手] Google 备通道翻译失败:', e.message);
    return '';
  }
}

function getCachedTranslation(engine, tgt, sl, trimmed) {
  const key = engine + '|' + tgt + '|' + sl + '|' + trimmed;
  if (translateCache.has(key)) return translateCache.get(key);
  if (engine === 'google') {
    const oldKey = tgt + '|' + sl + '|' + trimmed;
    if (translateCache.has(oldKey)) return translateCache.get(oldKey);
    if (sl === 'auto') {
      const legacyKey = tgt + '|' + trimmed;
      if (translateCache.has(legacyKey)) return translateCache.get(legacyKey);
    }
  }
  return null;
}

// 按行数与 URL 编码长度切分 Google 批量块
function chunkForGoogleBatch(texts) {
  const chunks = [];
  let cur = [];
  let curEncodedLen = 0;
  for (const raw of texts) {
    const s = String(raw == null ? '' : raw).replace(/\r?\n/g, ' ').trim();
    const encLen = encodeURIComponent(s + '\n').length;
    if (cur.length > 0 && (cur.length >= GOOGLE_TR_BATCH || curEncodedLen + encLen > GOOGLE_TR_MAX_ENCODED)) {
      chunks.push(cur);
      cur = [];
      curEncodedLen = 0;
    }
    cur.push(raw);
    curEncodedLen += encLen;
  }
  if (cur.length) chunks.push(cur);
  return chunks;
}

// Google Translate 上下文多行批量翻译（免密钥，双通道容灾 + 二次元/歌词/粤语源锚定后处理）
async function translateBatchViaGoogle(texts, target, sourceLang, meta) {
  const list = Array.isArray(texts) ? texts : [];
  if (!list.length) return [];
  const tgt = target || 'zh-CN';
  const sl = resolveEffectiveSourceLang(list, sourceLang || 'auto');
  const sanitized = list.map(s => String(s == null ? '' : s).replace(/\r?\n/g, ' ').trim());
  const joined = sanitized.join('\n');
  const encoded = encodeURIComponent(joined);
  if (encoded.length > GOOGLE_TR_MAX_ENCODED + 200) return null;

  try {
    const full = await fetchGoogleTranslateRaw(joined, tgt, sl, sanitized.length);
    if (!full || !full.trim()) return null;
    const lines = full.replace(/\r\n/g, '\n').replace(/^\n+|\n+$/g, '').split('\n').map(l => l.trim());
    if (lines.length !== sanitized.length) return null;
    if (lines.some(l => !l)) return null;
    return lines.map((tr, idx) => applyAcgPostProcess(sanitized[idx], tr, tgt, sl, meta));
  } catch (e) {
    console.warn('[B站优化助手] Google 批量翻译失败:', e.message);
    return null;
  }
}

async function callIndexChatWithRetry(prompt) {
  const body = JSON.stringify({
    model: 'Index-Translate-9B',
    messages: [{ role: 'user', content: prompt }],
    temperature: 0.1,
    stream: false
  });
  const init = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Origin': 'https://index-translate.bilibili.com',
      'Referer': 'https://index-translate.bilibili.com/'
    },
    body
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    const resp = await fetchWithTimeout(INDEX_TR_URL, init, 15000);
    if (resp && resp.ok) return resp;
    const st = resp ? resp.status : 0;
    if ((st === 412 || st === 429) && attempt === 0) {
      await new Promise(r => setTimeout(r, 700));
      continue;
    }
    return null;
  }
  return null;
}

// B 站自研 Index-Translate-9B 上下文批量逐行翻译（免密钥）
async function translateBatchViaIndex(texts, target, sourceLang, meta) {
  const list = Array.isArray(texts) ? texts : [];
  if (!list.length) return [];
  const totalChars = list.reduce((sum, s) => sum + String(s || '').length, 0);
  if (totalChars > INDEX_TR_MAX_CHARS) return null;

  const m = meta || {};
  const tgtName = INDEX_LANG_NAMES[target] || target || '简体中文';
  const sl = resolveEffectiveSourceLang(list, sourceLang);
  const srcHint = (sl !== 'auto' && INDEX_LANG_NAMES[sl]) ? ('从' + INDEX_LANG_NAMES[sl]) : '';
  const titleHint = m.videoTitle ? `作品/视频标题：「${m.videoTitle}」。` : '';
  const isYue = sl === 'yue';
  const isNan = sl === 'nan';
  const lyricHint = m.isMusic
    ? (isYue
      ? `这是一首粤语歌曲歌词，请保留书面语歌词的优雅原意，同时把口语粤语自然译为${tgtName}，严禁把中文歌词误译成英文。`
      : (isNan
        ? `这是一首闽南语/台语歌曲歌词，请保留乡土真挚情感与韵律，把台闽俗字自然译为${tgtName}。`
        : `这是一首二次元/音乐作品歌词，请遵循以下通用规则：`
          + `1) 跨行连读：若某行以助词或倒装结尾（如 にも/とは/を/て/の）或从半句开始，务必结合相邻行按完整句意理解后再逐行输出；`
          + `2) 语境优先与清浊音容错：若直译与整首歌意境严重违和，需考虑演唱中常见的清浊音偏移、吞音或近音误听（例如 z/s 偏移、省略音节），结合上下句意境自然翻译；`
          + `3) 凝练歌词感：每行译文须简短有节奏、贴近官方 MV 字幕长度，严禁把短歌词扩写成长篇解释，禁止使用“如果您”等生硬商务敬语。`))
    : '';
  const yue = getYueTr();
  const acg = getAcgTr();
  const promptMeta = Object.assign({}, m, { sourceLang: sl });
  const extraHint = (isYue && yue && typeof yue.buildPromptEnhancement === 'function')
    ? yue.buildPromptEnhancement(list, promptMeta, 'direct')
    : ((acg && typeof acg.buildPromptEnhancement === 'function') ? acg.buildPromptEnhancement(list, promptMeta, 'direct') : '');
  const sanitized = list.map(s => String(s == null ? '' : s).replace(/\r?\n/g, ' ').trim());
  const prompt = `${titleHint}${lyricHint}${extraHint ? ('\n' + extraHint + '\n') : ''}请结合上下文，将下面 ${sanitized.length} 行视频字幕${srcHint}逐行翻译成自然流畅的${tgtName}。严格保持行数不变（必须输出恰好 ${sanitized.length} 行）、顺序不变、不要合并或拆分、不要编号、不要解释、不要保留原文，只输出译文：\n\n`
    + sanitized.join('\n');

  try {
    const resp = await callIndexChatWithRetry(prompt);
    if (!resp) return null;
    const json = await resp.json();
    const content = json && json.choices && json.choices[0] && json.choices[0].message && json.choices[0].message.content;
    if (typeof content !== 'string' || !content.trim()) return null;
    const lines = content.replace(/\r\n/g, '\n').split('\n').map(stripLeadingIndex).filter(Boolean);
    if (lines.length !== sanitized.length) return null;
    if (tooMuchKanaForChinese(lines, target)) return null;
    if (isYue && tooMuchEnglishForChinese(sanitized, lines, target)) return null;
    return lines;
  } catch (e) {
    console.warn('[B站优化助手] Index-Translate 批量翻译失败:', e.message);
    return null;
  }
}

function stripLeadingIndex(line) {
  return String(line || '')
    .replace(/\s*\|\s*(?:初译|原译|译文|Google初译)\s*[:：].*$/i, '')
    .replace(/^\s*(?:\[\d+\]|\d+[.、)）])\s*/, '')
    .replace(/^\s*(?:矫正后|译文|翻译)\s*[:：]\s*/, '')
    .trim();
}

// 以 Google 初译为底稿，结合整批上下文用 Index-Translate-9B 矫正代词、断句、敬语及轻微同音识别误差
async function refineTranslationsViaIndex(originals, googleDrafts, target, sourceLang, meta) {
  const origList = Array.isArray(originals) ? originals : [];
  const draftList = Array.isArray(googleDrafts) ? googleDrafts : [];
  if (!origList.length || origList.length !== draftList.length) return null;
  const pairs = origList.map((o, i) => {
    const src = String(o == null ? '' : o).replace(/\r?\n/g, ' ').trim();
    const dr = String(draftList[i] == null ? '' : draftList[i]).replace(/\r?\n/g, ' ').trim();
    return `${i + 1}. 原文: ${src} | 初译: ${dr}`;
  });
  const payloadText = pairs.join('\n');
  if (payloadText.length > INDEX_TR_MAX_CHARS) return null;

  const m = meta || {};
  const tgtName = INDEX_LANG_NAMES[target] || target || '简体中文';
  const sl = resolveEffectiveSourceLang(origList, sourceLang);
  const srcHint = (sl !== 'auto' && INDEX_LANG_NAMES[sl]) ? `（源语言：${INDEX_LANG_NAMES[sl]}）` : '';
  const titleHint = m.videoTitle ? `作品/视频标题：「${m.videoTitle}」。` : '';
  const isYue = sl === 'yue';
  const isNan = sl === 'nan';
  const lyricHint = m.isMusic
    ? (isYue
      ? `这是一首粤语歌曲歌词，请保留书面语歌词的优雅原意，同时把口语粤语自然译为${tgtName}，严禁输出英文。`
      : (isNan
        ? `这是一首闽南语/台语歌曲歌词，请保留真挚情感与歌词韵律，把台闽俗字自然译为${tgtName}。`
        : `这是一首二次元/日语歌曲歌词，请遵循以下通用规则：`
          + `1) 跨行连读：若某行以助词或倒装结尾（如 にも/とは/を/て/の）或从半句开始，务必先结合相邻行理解完整句意，再严格保持 ${origList.length} 行逐行输出；`
          + `2) 不要被 Google 生硬初译锚定：若初译明显违和或突兀，需主动检查演唱中常见的清浊音偏移、吞音或同音听写误差（如清浊辅音互换、音节脱落），按全曲语境自然矫正；`
          + `3) 凝练歌词感：每行保持官方 MV 字幕般简练、抒情、有韵律的长度，不要把短歌词扩写成长句解释，严禁使用“如果您”等生硬商务敬语。`))
    : '';
  const yue = getYueTr();
  const acg = getAcgTr();
  const promptMeta = Object.assign({}, m, { sourceLang: sl });
  const extraHint = (isYue && yue && typeof yue.buildPromptEnhancement === 'function')
    ? yue.buildPromptEnhancement(origList, promptMeta, 'refine')
    : ((acg && typeof acg.buildPromptEnhancement === 'function') ? acg.buildPromptEnhancement(origList, promptMeta, 'refine') : '');
  const prompt = `你是专业视频字幕审校。${titleHint}${lyricHint}${extraHint ? ('\n' + extraHint + '\n') : ''}下面给出 ${origList.length} 行字幕的原文和 Google 翻译初稿${srcHint}。`
    + `请结合整批上下文，将每行初稿矫正为自然、准确、通顺的${tgtName}字幕：`
    + `修正机翻生硬的代词/敬语（如“如果您”）、修正被断句割裂的语序，并根据语境修正明显的语音识别轻微同音错字。`
    + `严格输出恰好 ${origList.length} 行，顺序不变，不要编号，不要“原文/初译”字样，不要解释，只输出矫正后的译文：\n\n`
    + payloadText;

  try {
    const resp = await callIndexChatWithRetry(prompt);
    if (!resp) return null;
    const json = await resp.json();
    const content = json && json.choices && json.choices[0] && json.choices[0].message && json.choices[0].message.content;
    if (typeof content !== 'string' || !content.trim()) return null;
    const lines = content.replace(/\r\n/g, '\n').split('\n').map(stripLeadingIndex).filter(Boolean);
    if (lines.length !== origList.length) return null;
    if (tooMuchKanaForChinese(lines, target)) return null;
    if (isYue && tooMuchEnglishForChinese(origList, lines, target)) return null;
    return lines;
  } catch (e) {
    console.warn('[B站优化助手] 语境矫正失败，保留 Google 初译:', e.message);
    return null;
  }
}

// 并发翻译：弹幕一批可能有几十条，串行 await 会拖到十几秒
const TRANSLATE_CONCURRENCY = 4;
async function translateMany(texts, target, opts) {
  await ensureTranslateCache();
  const options = opts || {};
  const list = Array.isArray(texts) ? texts : [];
  const results = new Array(list.length);
  const keyToIndices = new Map();
  const uniqueTexts = [];
  const tgt = target || 'zh-CN';
  const sl = resolveEffectiveSourceLang(list, options.sourceLang || 'auto');
  const contextMode = !!options.contextMode;
  const meta = {
    videoTitle: String(options.videoTitle || '').trim().slice(0, 120),
    isMusic: !!options.isMusic,
    customGlossary: String(options.customGlossary || '')
  };
  const rawEngine = String(options.engine || 'google-refine').toLowerCase();
  const engine = (rawEngine === 'google' || rawEngine === 'index' || rawEngine === 'auto') ? rawEngine : 'google-refine';
  const modeTag = ((meta.isMusic && (engine === 'google-refine' || engine === 'index')) ? 'music|' : '')
    + customGlossaryTag(meta.customGlossary);

  for (let i = 0; i < list.length; i++) {
    const raw = list[i] == null ? '' : String(list[i]);
    const trimmed = raw.trim();
    if (!trimmed || /^[\d\s.,!?;:'"()\-~…]+$/.test(trimmed)) {
      results[i] = { original: raw, translated: raw };
      continue;
    }
    const cached = modeTag
      ? (translateCache.has(modeTag + engine + '|' + tgt + '|' + sl + '|' + trimmed)
        ? translateCache.get(modeTag + engine + '|' + tgt + '|' + sl + '|' + trimmed)
        : null)
      : getCachedTranslation(engine, tgt, sl, trimmed);
    if (cached != null) {
      results[i] = { original: raw, translated: cached };
      continue;
    }
    const cacheKey = modeTag + engine + '|' + tgt + '|' + sl + '|' + trimmed;
    if (!keyToIndices.has(cacheKey)) {
      keyToIndices.set(cacheKey, []);
      uniqueTexts.push(raw);
    }
    keyToIndices.get(cacheKey).push(i);
  }

  const applyResult = (text, translated) => {
    const cacheKey = modeTag + engine + '|' + tgt + '|' + sl + '|' + text.trim();
    const idxs = keyToIndices.get(cacheKey) || [];
    for (const idx of idxs) {
      results[idx] = { original: list[idx], translated };
    }
  };

  let fallbackTexts = uniqueTexts;
  if (contextMode && uniqueTexts.length >= 2) {
    fallbackTexts = [];
    if (engine === 'google-refine') {
      // 1) 先全部走 Google Translate（双通道 + 二次元/歌词源锚定后处理）拿到稳定初译
      const draftMap = new Map();
      const gChunks = chunkForGoogleBatch(uniqueTexts);
      for (const chunk of gChunks) {
        const batchOut = await translateBatchViaGoogle(chunk, tgt, sl, meta);
        if (batchOut && batchOut.length === chunk.length) {
          for (let k = 0; k < chunk.length; k++) {
            draftMap.set(chunk[k], batchOut[k]);
          }
        } else {
          for (const item of chunk) {
            draftMap.set(item, await translateText(item, tgt, sl, meta));
          }
        }
      }
      // 2) 再分批（最多 10 行）结合上下文与动态术语表矫正；整批失败且 >=4 行时对半拆分重试一次
      for (let i = 0; i < uniqueTexts.length; i += INDEX_TR_BATCH) {
        const chunk = uniqueTexts.slice(i, i + INDEX_TR_BATCH);
        const drafts = chunk.map(t => draftMap.get(t) || t);
        let finalLines = await refineTranslationsViaIndex(chunk, drafts, tgt, sl, meta);
        if ((!finalLines || finalLines.length !== chunk.length) && chunk.length >= 4) {
          const mid = Math.ceil(chunk.length / 2);
          const left = await refineTranslationsViaIndex(chunk.slice(0, mid), drafts.slice(0, mid), tgt, sl, meta);
          const right = await refineTranslationsViaIndex(chunk.slice(mid), drafts.slice(mid), tgt, sl, meta);
          finalLines = (left && left.length === mid ? left : drafts.slice(0, mid))
            .concat(right && right.length === chunk.length - mid ? right : drafts.slice(mid));
        }
        if (!finalLines || finalLines.length !== chunk.length) finalLines = drafts;
        for (let k = 0; k < chunk.length; k++) {
          const text = chunk[k];
          const translated = finalLines[k];
          setTranslateCache(modeTag + engine + '|' + tgt + '|' + sl + '|' + text.trim(), translated);
          applyResult(text, translated);
        }
      }
    } else if (engine === 'index') {
      for (let i = 0; i < uniqueTexts.length; i += INDEX_TR_BATCH) {
        const chunk = uniqueTexts.slice(i, i + INDEX_TR_BATCH);
        const batchOut = await translateBatchViaIndex(chunk, tgt, sl, meta);
        if (batchOut && batchOut.length === chunk.length) {
          for (let k = 0; k < chunk.length; k++) {
            const text = chunk[k];
            const translated = batchOut[k];
            setTranslateCache(modeTag + engine + '|' + tgt + '|' + sl + '|' + text.trim(), translated);
            applyResult(text, translated);
          }
        } else {
          fallbackTexts.push(...chunk);
        }
      }
    } else {
      const chunks = chunkForGoogleBatch(uniqueTexts);
      for (const chunk of chunks) {
        let batchOut = await translateBatchViaGoogle(chunk, tgt, sl, meta);
        if ((!batchOut || batchOut.length !== chunk.length) && engine === 'auto') {
          batchOut = await translateBatchViaIndex(chunk, tgt, sl, meta);
        }
        if (batchOut && batchOut.length === chunk.length) {
          for (let k = 0; k < chunk.length; k++) {
            const text = chunk[k];
            const translated = batchOut[k];
            setTranslateCache(modeTag + engine + '|' + tgt + '|' + sl + '|' + text.trim(), translated);
            applyResult(text, translated);
          }
        } else {
          fallbackTexts.push(...chunk);
        }
      }
    }
  }

  let cursor = 0;
  const worker = async () => {
    while (cursor < fallbackTexts.length) {
      const text = fallbackTexts[cursor++];
      let translated = null;
      if (engine === 'index') {
        const one = await translateBatchViaIndex([text], tgt, sl, meta);
        if (one && one[0]) {
          translated = one[0];
          setTranslateCache(modeTag + engine + '|' + tgt + '|' + sl + '|' + text.trim(), translated);
        }
      }
      if (!translated) {
        translated = await translateText(text, tgt, sl, meta);
      }
      applyResult(text, translated);
    }
  };

  const n = Math.min(TRANSLATE_CONCURRENCY, Math.max(1, fallbackTexts.length));
  if (fallbackTexts.length > 0) await Promise.all(Array.from({ length: n }, worker));
  await flushTranslateCacheNow();
  return results;
}

async function translateText(text, target, sourceLang, meta) {
  if (!text || !text.trim()) return text;
  await ensureTranslateCache();
  const trimmed = text.trim();
  if (trimmed.length > 2000) return text; // 过长跳过

  const tgt = target || 'zh-CN';
  const sl = resolveEffectiveSourceLang([trimmed], sourceLang || 'auto');

  // 缓存命中
  const cached = getCachedTranslation('google', tgt, sl, trimmed);
  if (cached != null) return cached;

  // 仅当源语言未知或明确为普通话中文时，才用汉字比例跳过翻译；
  // 明确指定非普通话源语言（如 ja / ko / en / yue / nan）时，纯汉字日文/粤语/闽南语也必须进入翻译增强管线！
  const hasKanaOrHangul = /[\u3040-\u30ff\uac00-\ud7af\u1100-\u11ff]/.test(trimmed);
  const yue = getYueTr();
  const acg = getAcgTr();
  const isYue = sl === 'yue' || !!(yue && yue.isCantoneseText && yue.isCantoneseText(trimmed));
  const isNan = sl === 'nan' || !!(acg && acg.isHokkienText && acg.isHokkienText(trimmed));
  const cnRatio = (trimmed.match(/[\u4e00-\u9fff]/g) || []).length / trimmed.length;
  const targetIsChinese = /^zh/i.test(tgt);
  const sourceMayBeChinese = sl === 'auto' || /^zh/i.test(sl);
  if (sourceMayBeChinese && !hasKanaOrHangul && !isYue && !isNan && cnRatio > 0.5 && targetIsChinese) return text;

  try {
    const raw = await fetchGoogleTranslateRaw(trimmed, tgt, sl, 1);
    if (!raw || !raw.trim()) {
      if (isYue && yue && yue.translateCantoneseLocal) {
        const localTr = yue.translateCantoneseLocal(trimmed);
        setTranslateCache('google|' + tgt + '|' + sl + '|' + trimmed, localTr);
        return localTr;
      }
      return text;
    }
    const translated = applyAcgPostProcess(trimmed, raw.trim(), tgt, sl, meta);

    // 写入缓存
    setTranslateCache('google|' + tgt + '|' + sl + '|' + trimmed, translated);

    return translated;
  } catch (e) {
    console.warn('[B站优化助手] 翻译失败:', e.message);
    return text;
  }
}

// ============ 视频真实 tag ============
// 点「不感兴趣」时按 bvid 拉一次官方 tag。
// 主接口是 /x/tag/archive/tags（返回该视频被标注的所有 tag），
// 它偶尔会因地区/风控返回非 0，此时退回 /x/web-interface/view 拿分区名兜底。
// 结果由 content.js 缓存（videoTags），同一个视频只会请求一次。
async function fetchVideoTags(bvid) {
  if (!bvid || !/^BV[0-9A-Za-z]+$/.test(bvid)) return null;
  try {
    const resp = await fetch(
      'https://api.bilibili.com/x/tag/archive/tags?bvid=' + encodeURIComponent(bvid),
      { credentials: 'include' }
    );
    const json = await resp.json();
    if (json.code === 0 && Array.isArray(json.data)) {
      const tags = json.data
        .map(t => (t && (t.tag_name || t.tagName)) || '')
        .map(s => String(s).trim())
        .filter(s => s && s.length <= 20);
      if (tags.length) return tags.slice(0, 12);
    }
  } catch (e) { /* 落到下面的兜底 */ }

  try {
    const resp2 = await fetch(
      'https://api.bilibili.com/x/web-interface/view?bvid=' + encodeURIComponent(bvid),
      { credentials: 'include' }
    );
    const json2 = await resp2.json();
    if (json2.code === 0 && json2.data) {
      const out = [];
      if (json2.data.tname) out.push(String(json2.data.tname).trim());
      // 简介里的 #话题# 也是官方标注，作为弱信号补充
      const desc = String(json2.data.desc || '');
      (desc.match(/#([^#\s]{2,12})#/g) || []).slice(0, 4).forEach(h => {
        const t = h.replace(/#/g, '').trim();
        if (t && !out.includes(t)) out.push(t);
      });
      return out.filter(Boolean).slice(0, 12);
    }
  } catch (e) { /* ignore */ }
  return null;
}

// ============ B站账号黑名单同步 ============
async function fetchBiliBlacklist() {
  // 1. 获取当前登录用户 mid
  const navResp = await fetch('https://api.bilibili.com/x/web-interface/nav', { credentials: 'include' });
  const navJson = await navResp.json();
  if (navJson.code !== 0 || !navJson.data || navJson.data.isLogin !== true) {
    throw new Error('未登录B站，无法同步黑名单');
  }
  const mid = navJson.data.mid;

  // 2. 分页拉取黑名单
  const list = [];
  let pn = 1;
  const ps = 50;
  for (let i = 0; i < 20; i++) { // 最多1000人
    const resp = await fetch(
      `https://api.bilibili.com/x/relation/blacks?vmid=${mid}&pn=${pn}&ps=${ps}`,
      { credentials: 'include' }
    );
    const json = await resp.json();
    if (json.code !== 0) {
      if (list.length === 0) throw new Error('获取黑名单失败: code ' + json.code);
      break;
    }
    const items = (json.data && json.data.list) || [];
    list.push(...items.map(u => ({ mid: u.mid, name: u.uname })));
    const total = (json.data && json.data.total) || 0;
    if (list.length >= total || items.length < ps) break;
    pn++;
  }
  return list;
}

// ============ 失效视频信息还原 ============
// 只存元数据（标题/封面/UP主/发布时间），用于视频失效后还原展示。
// 注意：B站 删除稿件时视频文件也一起没了，这里无法恢复播放，只能找回"它是什么"。
const VIDEO_META_KEY = 'videoMeta';
const VIDEO_META_LIMIT = 2000;

async function readVideoMeta() {
  const got = await chrome.storage.local.get(VIDEO_META_KEY);
  const map = got && got[VIDEO_META_KEY];
  return map && typeof map === 'object' && !Array.isArray(map) ? map : {};
}

function normalizeMeta(data) {
  if (!data || typeof data !== 'object') return null;
  const bvid = String(data.bvid || '').trim();
  const aid = Number(data.aid) || 0;
  // 老视频（av 号时代）BiliPlus 不一定给得出 BV，只要 aid 有效也收
  if (!/^BV[0-9A-Za-z]+$/.test(bvid) && !aid) return null;
  const owner = data.owner && typeof data.owner === 'object' ? data.owner.name : data.owner;
  return {
    bvid: /^BV[0-9A-Za-z]+$/.test(bvid) ? bvid : '',
    aid,
    title: String(data.title || '').slice(0, 200),
    pic: String(data.pic || ''),
    owner: String(owner || '').slice(0, 80),
    ownerMid: Number(data.ownerMid) || (data.owner && data.owner.mid) || 0,
    pubdate: Number(data.pubdate) || 0,
    desc: String(data.desc || '').slice(0, 300),
    tname: String(data.tname || '').slice(0, 40),
    // 时长（秒）：找补档时用来排除"标题相似但明显不是同一个视频"的结果
    duration: Number(data.duration) || 0,
    savedAt: Date.now()
  };
}

async function cacheVideoMeta(meta) {
  const m = normalizeMeta(meta);
  if (!m || !m.bvid) return 0;
  const map = await readVideoMeta();
  map[m.bvid] = m;
  const keys = Object.keys(map);
  if (keys.length > VIDEO_META_LIMIT) {
    // 按最后写入时间淘汰最旧的，保证存储不会无限增长
    keys.sort((a, b) => (Number(map[a].savedAt) || 0) - (Number(map[b].savedAt) || 0));
    keys.slice(0, keys.length - VIDEO_META_LIMIT).forEach(k => delete map[k]);
  }
  await chrome.storage.local.set({ [VIDEO_META_KEY]: map });
  return Object.keys(map).length;
}

// BiliPlus 收录了不少已删除稿件的元数据，作为本地缓存没命中时的兜底
function metaFromBiliplus(j, bvid) {
  if (!j || typeof j !== 'object' || !j.title) return null;
  return normalizeMeta({
    bvid,
    aid: j.aid || j.id,
    title: j.title,
    pic: j.pic,
    owner: j.author,
    ownerMid: j.mid,
    pubdate: j.created,
    desc: j.description,
    tname: j.typename
  });
}

async function fetchBiliplusMeta(idOrAid) {
  const id = String(idOrAid || '').trim();
  if (!id) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6000);
  try {
    const res = await fetch('https://www.biliplus.com/api/view?id=' + encodeURIComponent(id), {
      signal: ctrl.signal,
      cache: 'no-store'
    });
    if (!res.ok) return null;
    const j = await res.json();
    // BiliPlus 不返回 BV 时（老的 av 号视频），用我们自己的 BV（如果有）
    return metaFromBiliplus(j, /^BV[0-9A-Za-z]+$/.test(id) ? id : '');
  } catch (e) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function recoverVideo(ident) {
  const bvid = ident && ident.bvid ? String(ident.bvid).trim() : '';
  const aid = Number(ident && ident.aid) || 0;
  const hasBv = /^BV[0-9A-Za-z]+$/.test(bvid);
  if (!hasBv && !aid) return { ok: false, meta: null, source: '' };

  // 1. 本地缓存（用户之前打开过这个视频）
  const map = await readVideoMeta();
  if (hasBv && map[bvid]) return { ok: true, meta: map[bvid], source: 'cache' };
  if (aid) {
    const hit = Object.keys(map).map(k => map[k]).find(v => Number(v.aid) === aid);
    if (hit) return { ok: true, meta: hit, source: 'cache' };
  }
  // 2. BiliPlus 存档（BV 或 av 号都能查）
  const bp = await fetchBiliplusMeta(hasBv ? bvid : String(aid));
  if (bp) {
    if (bp.bvid) {
      try { await cacheVideoMeta(bp); } catch (e) { /* 缓存失败不影响返回 */ }
    }
    return { ok: true, meta: bp, source: 'biliplus' };
  }
  return { ok: false, meta: null, source: '' };
}

// ============ 补档查找：让失效视频重新能看 ============
// 稿件被删除后 B站 的源文件就没了，能"再看"只有两条路：
//   1) 原视频其实还活着 —— 收藏夹/历史里的"已失效"有时只是列表状态过期；
//   2) 别人补档/搬运了同一条视频。
// 两条都不靠猜：先问 view 接口原视频状态，再按标题搜候选，
// 候选必须标题高度相似、且时长对得上（有缓存时长时）才算数，
// 阈值偏保守——宁可不给按钮，也不把人带到不相干的视频上。
const SEARCH_API = 'https://api.bilibili.com/x/web-interface/wbi/search/type?search_type=video&keyword=';
const BACKUP_CACHE_TTL = 12 * 60 * 60 * 1000;
const BACKUP_CACHE_MAX = 200;
const backupCache = new Map();

// 搜索接口会把命中的关键词包成 <em class="keyword">，先剥干净
function decodeHtmlEntities(s) {
  return String(s == null ? '' : s)
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (m, d) => String.fromCharCode(Number(d)));
}

function cleanSearchTitle(raw) {
  return decodeHtmlEntities(String(raw == null ? '' : raw).replace(/<[^>]*>/g, '')).trim();
}

function normalizeVideoTitle(raw) {
  return cleanSearchTitle(raw)
    .toLowerCase()
    .replace(/[\s\u3000]+/g, '')
    .replace(/[【】\[\]（）()《》〈〉<>「」『』"'“”‘’`~!@#$%^&*_=+|\\/:;,\-?、，。！？；：·…—～]/g, '');
}

// "8:07" / "1:02:03" → 秒
function parseDurationText(text) {
  const m = String(text == null ? '' : text).trim().match(/^(\d{1,3}):([0-5]?\d)(?::([0-5]?\d))?$/);
  if (!m) return 0;
  return m[3]
    ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])
    : Number(m[1]) * 60 + Number(m[2]);
}

function bigramCounts(s) {
  const out = new Map();
  for (let i = 0; i < s.length - 1; i++) {
    const g = s.slice(i, i + 2);
    out.set(g, (out.get(g) || 0) + 1);
  }
  return out;
}

// Dice 系数，比编辑距离更适合中文标题：词序略有变化也不至于判成 0
function diceCoefficient(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const A = bigramCounts(a);
  const B = bigramCounts(b);
  let inter = 0;
  for (const [g, n] of A) {
    const m = B.get(g);
    if (m) inter += Math.min(n, m);
  }
  return (2 * inter) / (a.length - 1 + b.length - 1);
}

// 搜索关键词：去掉【4K】【补档】这类标注，否则把范围缩得太死搜不到
function searchKeywordFor(title) {
  let t = cleanSearchTitle(title);
  t = t.replace(/[【\[（(][^】\]）)]{0,14}[】\]）)]/g, (m) => (
    /4k|1080|720|60帧|高清|超清|补档|搬运|合集|完整|修复|中字|字幕|转载/i.test(m) ? ' ' : m
  ));
  // 标题尾部散落的画质标注也去掉（"第一集 4K" 这种没加括号的）
  t = t.replace(/\s*(?:\b4k\b|\b8k\b|\b1080p\b|\b720p\b|60帧|高清|超清|蓝光|修复版|完整版)\s*/gi, ' ');
  t = t.replace(/[|｜/／]+/g, ' ').replace(/\s+/g, ' ').trim();
  return t.slice(0, 50);
}

function scoreBackupCandidate(orig, cand) {
  const a = normalizeVideoTitle(orig.title);
  const b = normalizeVideoTitle(cand.title);
  const sim = diceCoefficient(a, b);
  const origDur = Number(orig.duration) || 0;
  const candDur = Number(cand.duration) || 0;
  const durDiff = (origDur && candDur) ? Math.abs(origDur - candDur) : -1;
  const sameAuthor = !!(orig.ownerMid && cand.mid && Number(orig.ownerMid) === Number(cand.mid));
  let score = sim;
  if (durDiff >= 0) {
    score += durDiff <= 3 ? 0.22 : durDiff <= 5 ? 0.14 : durDiff <= 15 ? 0 : -0.3;
  }
  if (sameAuthor) score += 0.06;
  if (cand.bvid && orig.bvid && cand.bvid === orig.bvid) score -= 2;
  return { score, sim, durDiff, sameAuthor };
}

function isAcceptableBackup(orig, cand, m) {
  if (cand.bvid && orig.bvid && cand.bvid === orig.bvid) return false;
  if (m.durDiff >= 0) {
    if (m.durDiff > 5) return m.sim >= 0.97;   // 被重新剪过的补档，只有标题几乎一模一样才认
    return m.sim >= 0.7;
  }
  // 没有缓存时长：只认几乎一样的标题，或同 UP 的高度相似标题
  if (m.sim >= 0.95) return true;
  return m.sim >= 0.88 && m.sameAuthor;
}

function pickBackupCandidate(orig, list) {
  let best = null;
  for (const cand of list || []) {
    if (!cand || !cand.bvid) continue;
    const m = scoreBackupCandidate(orig, cand);
    if (!isAcceptableBackup(orig, cand, m)) continue;
    if (!best || m.score > best.score) best = { cand, m };
  }
  return best;
}

function cacheBackup(key, result) {
  if (backupCache.size >= BACKUP_CACHE_MAX) {
    const oldest = backupCache.keys().next().value;
    if (oldest !== undefined) backupCache.delete(oldest);
  }
  backupCache.set(key, { at: Date.now(), result });
}

// 搜索页（SSR）解析：后台 fetch 搜索接口时浏览器不会带 Referer，
// B站 会返回 200 + 空结果；搜索页 HTML 反而一直有货，所以两条路都走。
function parseSearchPage(html) {
  const text = String(html == null ? '' : html);
  const out = [];
  // 每张卡片都以 class="bili-video-card" 开头（__skeleton/__wrap 之类不会误伤）
  for (const raw of text.split('class="bili-video-card"').slice(1)) {
    const block = raw.slice(0, 9000);
    const bv = block.match(/\/video\/(BV[0-9A-Za-z]+)\//);
    if (!bv) continue;
    const t = block.match(/class="bili-video-card__info--tit"[^>]*title="([^"]*)"/) ||
              block.match(/class="bili-video-card__info--tit"[^>]*>([\s\S]*?)<\/h3>/);
    if (!t) continue;
    const title = cleanSearchTitle(t[1]);
    if (!title) continue;
    const d = block.match(/bili-video-card__stats__duration"[^>]*>([^<]+)</);
    const a = block.match(/class="bili-video-card__info--author"[^>]*>([^<]*)</);
    const mid = block.match(/space\.bilibili\.com\/(\d+)/);
    out.push({
      bvid: bv[1],
      title,
      author: a ? cleanSearchTitle(a[1]) : '',
      mid: mid ? Number(mid[1]) : 0,
      duration: parseDurationText(d ? d[1].trim() : ''),
      pubdate: 0
    });
    if (out.length >= 30) break;
  }
  return out;
}

async function searchVideosFromPage(keyword, page) {
  try {
    const url = 'https://search.bilibili.com/all?keyword=' + encodeURIComponent(keyword) +
      (Number(page) > 1 ? '&page=' + Number(page) : '');
    const resp = await fetch(url);
    if (!resp.ok) return [];
    return parseSearchPage(await resp.text());
  } catch (e) {
    return [];
  }
}

async function searchVideos(keyword, page) {
  const fromApi = await searchVideosFromApi(keyword, page);
  if (fromApi.length) return fromApi;
  return searchVideosFromPage(keyword, page);
}

async function searchVideosFromApi(keyword, page) {
  try {
    const url = SEARCH_API + encodeURIComponent(keyword) + '&page=' + (Number(page) || 1);
    // 这里不能带 Cookie：带登录态时该接口会要求 WBI 签名，反而返回空结果；
    // 扩展后台跨域请求默认不带 Cookie，正好是稳定的匿名搜索。
    const resp = await fetch(url);
    if (!resp.ok) return [];
    const j = await resp.json();
    if (!j || j.code !== 0 || !j.data || !Array.isArray(j.data.result)) return [];
    return j.data.result
      .filter(r => r && r.type === 'video' && r.bvid)
      .map(r => ({
        bvid: String(r.bvid),
        title: cleanSearchTitle(r.title),
        author: cleanSearchTitle(r.author),
        mid: Number(r.mid) || 0,
        duration: parseDurationText(r.duration),
        pubdate: Number(r.pubdate) || 0
      }));
  } catch (e) {
    return [];
  }
}

async function findBackup(ident) {
  const bvid = ident && ident.bvid ? String(ident.bvid).trim() : '';
  const aid = Number(ident && ident.aid) || 0;
  const title = ident && ident.title ? String(ident.title) : '';
  const duration = Number(ident && ident.duration) || 0;
  const ownerMid = Number(ident && ident.ownerMid) || 0;
  const key = bvid || (aid ? 'av' + aid : '');
  if (!key) return { ok: false, kind: 'none' };

  const hit = backupCache.get(key);
  if (hit && Date.now() - hit.at < BACKUP_CACHE_TTL) return hit.result;

  // 1. 原视频现在能不能看（收藏夹的"失效"不一定是真的失效）
  try {
    const viewUrl = /^BV[0-9A-Za-z]+$/.test(bvid)
      ? 'https://api.bilibili.com/x/web-interface/view?bvid=' + encodeURIComponent(bvid)
      : 'https://api.bilibili.com/x/web-interface/view?aid=' + aid;
    const resp = await fetch(viewUrl, { credentials: 'include' });
    const j = await resp.json();
    if (j && j.code === 0 && j.data && j.data.bvid) {
      const result = {
        ok: true, kind: 'original',
        bvid: String(j.data.bvid),
        title: String(j.data.title || title),
        duration: Number(j.data.duration) || duration
      };
      cacheBackup(key, result);
      return result;
    }
  } catch (e) { /* 网络失败就继续找补档 */ }

  // 2. 按标题搜同名补档
  const keyword = searchKeywordFor(title);
  if (!keyword) {
    const r = { ok: false, kind: 'none' };
    cacheBackup(key, r);
    return r;
  }
  const orig = { bvid: /^BV[0-9A-Za-z]+$/.test(bvid) ? bvid : '', title, duration, ownerMid };
  let best = null;
  for (const page of [1, 2]) {
    const list = await searchVideos(keyword, page);
    if (!list.length) break;
    const pick = pickBackupCandidate(orig, list);
    if (pick && (!best || pick.m.score > best.m.score)) best = pick;
    if (best && best.m.score >= 0.95) break;
  }
  const result = best
    ? {
        ok: true, kind: 'backup',
        bvid: best.cand.bvid,
        title: best.cand.title,
        author: best.cand.author,
        duration: best.cand.duration,
        score: Math.round(best.m.score * 100) / 100,
        match: best.m.durDiff >= 0 ? '标题+时长' : (best.m.sameAuthor ? '标题+UP' : '标题')
      }
    : { ok: false, kind: 'none' };
  cacheBackup(key, result);
  return result;
}


