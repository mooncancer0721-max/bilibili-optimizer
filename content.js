/**
 * B站优化助手 - 内容脚本
 * 作者：斧乃木余接
 * 功能：
 *  - 主页推荐流：黑名单UP主隐藏、不喜欢标签隐藏、动漫/番剧优先标记、学习标签推荐标记
 *  - 视频页：浏览标签学习、标题/简介翻译、评论翻译、弹幕翻译
 */
(function () {
  'use strict';

  // 兜底：捕获所有未处理的 Promise rejection（扩展重载后旧脚本常见）
  self.addEventListener('unhandledrejection', function(e) {
    if (e.reason && (e.reason.message === 'runtime unavailable' || String(e.reason).includes('Cannot read properties of undefined'))) {
      e.preventDefault();
    }
  });

  // ============ 全局状态 ============
  // B站黑名单自动同步间隔（避免每次开页面都打接口）
  const AUTO_BLACKLIST_SYNC_INTERVAL = 6 * 60 * 60 * 1000;
  // 安全发送：扩展重载后旧 content script 仍在页面时 chrome.runtime 可能为 undefined
  function safeSendMessage(msg) {
    try {
      if (!chrome || !chrome.runtime || !chrome.runtime.sendMessage) return Promise.reject(new Error('runtime unavailable'));
      return chrome.runtime.sendMessage(msg);
    } catch (e) { return Promise.reject(e); }
  }
  const I18N = globalThis.XI18N;
  const _t = (key, params) => (I18N && I18N.t ? I18N.t(key, params) : key);

  let settings = null;
  let blacklist = { mids: new Set(), names: new Set() };
  let lastSubStatusInfo = null;
  let i18nRefreshBound = false;
  // SPA导航清理引用
  let tagLearnInterval = null;
  let commentObserver = null;
  let danmakuObserver = null;
  let danmakuPollTimer = null;

  function refreshLocaleUI() {
    if (floatPanel && I18N && I18N.applyDom) I18N.applyDom(floatPanel);
    if (floatPanel) updatePanelStats();
    if (floatPanel && lastSubStatusInfo) updatePanelSubStatus(lastSubStatusInfo);
    if (videoTagEl && I18N && I18N.applyDom) I18N.applyDom(videoTagEl);
    if (contextLostNotified) {
      markPanelStale();
      const banner = document.getElementById('biliopt-reload-banner');
      if (banner) banner.textContent = _t('banner.reload');
    }
    try {
      const SD = window.BiliOptSubtitleDual;
      if (SD && typeof SD.refreshLocale === 'function') SD.refreshLocale();
    } catch (e) {}
  }

  // ============ 初始化 ============
  async function init() {
    try {
      if (I18N && I18N.init) {
        try { await I18N.init(); } catch (e) {}
      }
      if (!i18nRefreshBound && I18N && I18N.onChange) {
        i18nRefreshBound = true;
        I18N.onChange(refreshLocaleUI);
      }
      if (!chrome || !chrome.runtime || !chrome.runtime.sendMessage) {
        reportContextLost();
        return;
      }
      const resp = await chrome.runtime.sendMessage({ type: 'getSettings' });
      if (resp && resp.ok) {
        settings = resp.settings;
        // 清理disTags中被误加入的UI文本（如"不感兴趣"）
        if (Array.isArray(settings.disTags)) {
          const before = settings.disTags.length;
          settings.disTags = settings.disTags.filter(t => !UI_TEXT_BLOCKLIST.some(ui => t === ui || (t && t.startsWith(ui))));
          if (settings.disTags.length !== before) {
            console.log('[B站优化助手] 清理误加入的UI标签:', before - settings.disTags.length, '个');
            safeSendMessage({ type: 'saveSettings', settings: { disTags: settings.disTags } }).catch(() => {});
          }
        }
        // 清理历史学习库里的噪声标签；再把大小写不同、看起来一样的标签合并、权重封顶 10
        const removedNoise = cleanLearnedTags();
        const mergedLearned = normalizeLearnedTags();
        if (removedNoise > 0 || mergedLearned) {
          console.log('[B站优化助手] 整理学习标签: 清理噪声', removedNoise, '条；合并同名后',
            Object.keys(settings.learnedTags).length, '条');
          safeSendMessage({ type: 'saveSettings', settings: { learnedTags: settings.learnedTags } }).catch(() => {});
        }
        // 确保新字段存在
        if (!Array.isArray(settings.watchLog)) settings.watchLog = [];
        if (typeof settings.interestLearning !== 'boolean') settings.interestLearning = true;
        if (typeof settings.interestMinScore !== 'number') settings.interestMinScore = 0.45;
        if (!Array.isArray(settings.dislikedTitles)) settings.dislikedTitles = [];
        if (typeof settings.showDislike !== 'boolean') settings.showDislike = true;
        if (typeof settings.dislikeSyncServer !== 'boolean') settings.dislikeSyncServer = false;
        if (typeof settings.showIp !== 'boolean') settings.showIp = true;
        if (!Array.isArray(settings.titleBlockKeywords)) settings.titleBlockKeywords = [];
        if (!Array.isArray(settings.favTags)) settings.favTags = [];
        if (!settings.favWeights || typeof settings.favWeights !== 'object') settings.favWeights = {};
        if (!Array.isArray(settings.suggestedKeywords)) settings.suggestedKeywords = [];
        if (!settings.dislikeTopics || typeof settings.dislikeTopics !== 'object') settings.dislikeTopics = {};
        if (!settings.dislikeAuthors || typeof settings.dislikeAuthors !== 'object') settings.dislikeAuthors = {};
        if (typeof settings.dislikeSuppress !== 'boolean') settings.dislikeSuppress = true;
        if (!Array.isArray(settings.recentActions)) settings.recentActions = [];
        if (!settings.videoTags || typeof settings.videoTags !== 'object') settings.videoTags = {};
        if (!settings.dislikeTags || typeof settings.dislikeTags !== 'object') settings.dislikeTags = {};
        if (typeof settings.useVideoTags !== 'boolean') settings.useVideoTags = true;
        if (typeof settings.restoreInvalid !== 'boolean') settings.restoreInvalid = true;
        if (typeof settings.autoFindBackup !== 'boolean') settings.autoFindBackup = true;

        // 清理"和兴趣冲突"的不感兴趣词条（v1.5.4）：
        // 旧版一次点击就会把整个分区/角色的 tag 学进 dislikeTopics，
        // 用户喜欢的番、游戏、UP 反而被隐藏。这些词不静默删除，也不默认当喜欢，
        // 而是挪进「建议屏蔽」，由用户在设置页逐条决定。
        const pruned = pruneDislikeConflicts();
        if (pruned.removed.length) {
          console.log('[B站优化助手] 清理与兴趣冲突的不感兴趣词条:', pruned.removed.length, '个 →', pruned.removed.join('、'));
          if (pruned.suggested.length) {
            console.log('[B站优化助手] 其中', pruned.suggested.length, '个已放入「建议屏蔽」，可在设置页手动选择');
          }
          safeSendMessage({
            type: 'saveSettings',
            settings: { dislikeTopics: settings.dislikeTopics, suggestedKeywords: settings.suggestedKeywords }
          }).catch(() => {});
        }

        buildBlacklist();
        // 设置页改动实时生效，不用刷新页面
        bindSettingsSync();
        initGlobalClickLearn();
        bindDislikeCapture();
        loadedVersion = panelVersion();
        pushBootLog();
        watchExtensionContext();
        console.log('[B站优化助手] 已加载 v' + loadedVersion + ' (build 2026-11-15)');
        const ho0 = settings.homeOptimize || {};
        console.log('[B站优化助手] 当前标题屏蔽词:', JSON.stringify(settings.titleBlockKeywords));
        console.log('[B站优化助手] 主页过滤开关:', JSON.stringify({
          hideBlack: !!ho0.hideBlack, hideDis: !!ho0.hideDis, hideTitleBlock: !!ho0.hideTitleBlock
        }));
        if ((settings.titleBlockKeywords || []).length && !ho0.hideTitleBlock) {
          console.warn('[B站优化助手] 注意：已填屏蔽词，但「隐藏标题含屏蔽关键词的内容」开关是关闭的');
        }
        if (settings.syncBiliBlacklist) {
          // 注意：不能用 !settings.biliBlacklist 判断（空数组是 truthy，
          // 之前加了默认值 [] 之后这个条件永远为假，"自动同步"就失效了）
          const lastSync = Number(settings.lastBlacklistSync) || 0;
          if (Date.now() - lastSync > AUTO_BLACKLIST_SYNC_INTERVAL) {
            syncBiliBlacklist();
          }
        }
        route();
        createFloatingPanel();
        // 语料攒够了但还没有画像（第一次装 / 刚升级）：延迟算一次，
        // 别和首屏渲染抢主线程
        if (interestCollecting()) {
          const log = Array.isArray(settings.watchLog) ? settings.watchLog : [];
          if (log.length >= INTEREST_MIN_SAMPLES && !settings.interestModel) {
            scheduleInterestRebuild(6000);
          }
        }
      }
    } catch (e) {
      console.warn('[B站优化助手] 初始化失败:', e.message);
    }
  }

  // ============ 浮动控制面板 ============
  let floatPanel = null;
  let panelCollapsed = false;

  function createFloatingPanel() {
    if (floatPanel) return;
    if (!chrome || !chrome.runtime) return; // 扩展上下文失效时跳过
    const panel = document.createElement('div');
    panel.className = 'biliopt-panel';
    panel.innerHTML = buildPanelHTML();
    const langHost = panel.querySelector('#biliopt-lang-slot');
    if (langHost && I18N && typeof I18N.buildLangPills === 'function') {
      const pills = I18N.buildLangPills('biliopt-lang-pills');
      if (pills) langHost.appendChild(pills);
    }
    if (I18N && I18N.applyDom) I18N.applyDom(panel);
    document.body.appendChild(panel);
    floatPanel = panel;

    // 折叠/展开
    panel.querySelector('.biliopt-panel-toggle').addEventListener('click', () => {
      panelCollapsed = !panelCollapsed;
      panel.classList.toggle('collapsed', panelCollapsed);
      panel.querySelector('.biliopt-panel-toggle').textContent = panelCollapsed ? '+' : '—';
      try { chrome.storage.local.set({ bilioptPanelCollapsed: panelCollapsed }); } catch(e) {}
    });

    // 恢复折叠状态
    try {
      chrome.storage.local.get('bilioptPanelCollapsed', (r) => {
        if (r && r.bilioptPanelCollapsed) {
          panelCollapsed = true;
          panel.classList.add('collapsed');
          panel.querySelector('.biliopt-panel-toggle').textContent = '+';
        }
      });
    } catch(e) {}

    // 绑定开关
    bindPanelSwitch('sw-enabled', 'enabled', null, (v) => {
      // 总开关：重新路由
      setTimeout(() => { if (v) route(); }, 100);
    });
    bindPanelSwitch('sw-tr-title', 'translate.title');
    bindPanelSwitch('sw-tr-comment', 'translate.comment');
    bindPanelSwitch('sw-tr-danmaku', 'translate.danmaku');
    bindPanelSwitch('sw-anime', 'homeOptimize.animePriority');
    bindPanelSwitch('sw-hide-black', 'homeOptimize.hideBlack');
    bindPanelSwitch('sw-related', 'homeOptimize.relatedFilter', () => {
      // 关掉时要先把之前隐藏的恢复回来，否则视频页上被藏掉的卡片不会自己回来
      unhideAllCards();
      setTimeout(processFeed, 200);
      setTimeout(processFeed, 1200);
    });

    // 打开设置页
    panel.querySelector('.biliopt-open-options').addEventListener('click', () => {
      safeSendMessage({ type: 'openOptions' }).catch(() => {});
    });

    // 人工读取B站视频字幕 / 本地导入字幕
    const subReadBtn = panel.querySelector('#biliopt-sub-read');
    const subImportBtn = panel.querySelector('#biliopt-sub-import');
    const subFileInput = panel.querySelector('#biliopt-sub-file');
    if (subReadBtn) {
      subReadBtn.addEventListener('click', () => {
        initSubtitleDual();
        const SD = window.BiliOptSubtitleDual;
        if (SD && SD.manualRead) SD.manualRead();
      });
    }
    if (subImportBtn && subFileInput) {
      subImportBtn.addEventListener('click', () => subFileInput.click());
      subFileInput.addEventListener('change', () => {
        const file = subFileInput.files && subFileInput.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          initSubtitleDual();
          const SD = window.BiliOptSubtitleDual;
          if (SD && SD.loadLocalSubtitle) SD.loadLocalSubtitle(String(reader.result || ''), file.name);
        };
        reader.readAsText(file, 'utf-8');
        subFileInput.value = '';
      });
    }

    // 同步黑名单
    panel.querySelector('#biliopt-sync').addEventListener('click', async () => {
      const btn = panel.querySelector('#biliopt-sync');
      btn.textContent = _t('panel.btn.syncing');
      btn.disabled = true;
      try {
        await syncBiliBlacklist();
        btn.textContent = _t('panel.btn.syncDone');
        updatePanelStats();
        setTimeout(() => { btn.textContent = _t('panel.btn.sync'); btn.disabled = false; }, 2000);
      } catch (e) {
        btn.textContent = _t('panel.btn.syncFail');
        setTimeout(() => { btn.textContent = _t('panel.btn.sync'); btn.disabled = false; }, 2000);
      }
    });

    // 拖动功能
    enablePanelDrag(panel);

    updatePanelStats();
    // 面板 HTML 里用的是 buildPanelHTML() 时的快照，
    // settings 可能在面板创建前后已经变过（异步加载/设置页改动），统一回填一次
    syncPanelFromSettings();
  }

  // 面板拖动
  // 默认停左上：画质增强器面板固定在右上角，两个都默认靠右会叠在一起，
  // 用户看到的就是"优化助手盖住了增强器"。存过位置就按存的来。
  function enablePanelDrag(panel) {
    const header = panel.querySelector('.biliopt-panel-header');
    let isDragging = false;
    let startX, startY, startLeft, startTop;

    // 恢复位置
    try {
      chrome.storage.local.get('bilioptPanelPos', (r) => {
        if (r && r.bilioptPanelPos) {
          panel.style.left = r.bilioptPanelPos.left + 'px';
          panel.style.top = r.bilioptPanelPos.top + 'px';
          panel.style.right = 'auto';
          setTimeout(() => avoidEnhancerPanel(panel), 400);
        }
      });
    } catch(e) {}

    // 与画质增强器面板避让：两个扩展同时开时，右上角只能站一个。
    // 只挪不写存储 —— 用户自己拖过的位置不该被我们覆盖，
    // 没装增强器时他还能回到当初选的地方。
    function avoidEnhancerPanel(node) {
      const other = document.querySelector('.bilibili-8k-hdr-panel');
      if (!other || !node.isConnected) return;
      const a = node.getBoundingClientRect();
      const b = other.getBoundingClientRect();
      const overlap = !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
      if (!overlap) return;
      node.style.right = 'auto';
      node.style.left = Math.max(8, Math.round(b.left - a.width - 12)) + 'px';
      node.style.top = Math.max(8, Math.round(Math.min(b.top, window.innerHeight - a.height - 8))) + 'px';
      console.log('[B站优化助手] 面板已自动避开画质增强器面板');
    }
    setTimeout(() => avoidEnhancerPanel(panel), 1500);
    setTimeout(() => avoidEnhancerPanel(panel), 3500);

    header.addEventListener('mousedown', (e) => {
      // 点击按钮不触发拖动
      if (e.target.closest('button')) return;
      isDragging = true;
      startX = e.clientX;
      startY = e.clientY;
      const rect = panel.getBoundingClientRect();
      startLeft = rect.left;
      startTop = rect.top;
      panel.style.right = 'auto';
      panel.style.left = startLeft + 'px';
      panel.style.top = startTop + 'px';
      e.preventDefault();
    });

    document.addEventListener('mousemove', (e) => {
      if (!isDragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      let newLeft = startLeft + dx;
      let newTop = startTop + dy;
      // 边界限制
      const maxLeft = window.innerWidth - panel.offsetWidth;
      const maxTop = window.innerHeight - 40;
      newLeft = Math.max(0, Math.min(newLeft, maxLeft));
      newTop = Math.max(0, Math.min(newTop, maxTop));
      panel.style.left = newLeft + 'px';
      panel.style.top = newTop + 'px';
    });

    document.addEventListener('mouseup', () => {
      if (!isDragging) return;
      isDragging = false;
      try {
        chrome.storage.local.set({
          bilioptPanelPos: { left: parseInt(panel.style.left), top: parseInt(panel.style.top) }
        });
      } catch(e) {}
    });
  }

  function panelVersion() {
    try { return chrome.runtime.getManifest().version; } catch (e) { return '?'; }
  }

  function panelIconURL() {
    try {
      return (typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.getURL === 'function')
        ? chrome.runtime.getURL('icons/icon48.png')
        : '';
    } catch (e) { return ''; }
  }

  function buildPanelHTML() {
    const s = settings || {};
    const tr = s.translate || {};
    const ho = s.homeOptimize || {};
    const blackCount = (s.localBlacklist || []).length + (s.biliBlacklist || []).length;
    const tagCount = Object.keys(s.learnedTags || {}).length;
    const iconUrl = panelIconURL();
    return `
      <div class="biliopt-panel-header">
        <span class="biliopt-panel-title">${iconUrl ? `<img class="biliopt-panel-icon" src="${iconUrl}" alt="">` : ''}<span data-i18n="common.extName">B站优化助手</span><em class="biliopt-panel-ver">v${panelVersion()}</em></span>
        <button class="biliopt-panel-toggle" data-i18n-title="panel.toggleTitle" title="折叠/展开">—</button>
      </div>
      <div class="biliopt-panel-body">
        <div class="biliopt-row">
          <span data-i18n="panel.sw.enabled">总开关</span>
          <label class="biliopt-switch">
            <input type="checkbox" id="sw-enabled" ${s.enabled ? 'checked' : ''}>
            <span class="biliopt-slider"></span>
          </label>
        </div>
        <div class="biliopt-row">
          <span data-i18n="panel.sw.trTitle">翻译标题</span>
          <label class="biliopt-switch">
            <input type="checkbox" id="sw-tr-title" ${tr.title ? 'checked' : ''}>
            <span class="biliopt-slider"></span>
          </label>
        </div>
        <div class="biliopt-row">
          <span data-i18n="panel.sw.trComment">翻译评论</span>
          <label class="biliopt-switch">
            <input type="checkbox" id="sw-tr-comment" ${tr.comment ? 'checked' : ''}>
            <span class="biliopt-slider"></span>
          </label>
        </div>
        <div class="biliopt-row">
          <span data-i18n="panel.sw.trDanmaku">翻译弹幕</span>
          <label class="biliopt-switch">
            <input type="checkbox" id="sw-tr-danmaku" ${tr.danmaku ? 'checked' : ''}>
            <span class="biliopt-slider"></span>
          </label>
        </div>
        <div class="biliopt-row">
          <span data-i18n="panel.sw.anime">动漫优先</span>
          <label class="biliopt-switch">
            <input type="checkbox" id="sw-anime" ${ho.animePriority ? 'checked' : ''}>
            <span class="biliopt-slider"></span>
          </label>
        </div>
        <div class="biliopt-row">
          <span data-i18n="panel.sw.hideBlack">隐藏黑名单</span>
          <label class="biliopt-switch">
            <input type="checkbox" id="sw-hide-black" ${ho.hideBlack ? 'checked' : ''}>
            <span class="biliopt-slider"></span>
          </label>
        </div>
        <div class="biliopt-row" data-i18n-title="panel.sw.relatedTip" title="关闭时只过滤首页推荐流，视频页右侧的相关推荐保持原样">
          <span data-i18n="panel.sw.related">相关推荐也过滤</span>
          <label class="biliopt-switch">
            <input type="checkbox" id="sw-related" ${ho.relatedFilter ? 'checked' : ''}>
            <span class="biliopt-slider"></span>
          </label>
        </div>
        <div class="biliopt-lang-row" id="biliopt-lang-slot">
          <span data-i18n="lang.label">界面语言</span>
        </div>
        <div class="biliopt-sub-panel-box">
          <div class="biliopt-sub-panel-actions">
            <button type="button" id="biliopt-sub-read" data-i18n="panel.sub.read" data-i18n-title="panel.sub.readTip" title="读取 B 站 CC 字幕或音轨，非中文自动双语显示">📖 人工读视频</button>
            <button type="button" id="biliopt-sub-import" data-i18n="panel.sub.import" data-i18n-title="panel.sub.importTip" title="导入本地 .srt / .vtt / .ass / .bcc 字幕">📂 导入字幕</button>
            <input type="file" id="biliopt-sub-file" accept=".srt,.vtt,.ass,.ssa,.bcc,.json,.lrc" style="display:none">
          </div>
          <div class="biliopt-sub-panel-status" id="biliopt-sub-status" data-i18n="panel.sub.statusIdle">字幕：待命</div>
        </div>
        <div class="biliopt-stats">
          <span>${_t('panel.stats.black', { n: blackCount })}</span>
          <span>${_t('panel.stats.tags', { n: tagCount })}</span>
        </div>
        <button class="biliopt-sync-btn" id="biliopt-sync" data-i18n="panel.btn.sync">🔄 同步黑名单</button>
        <button class="biliopt-open-options" data-i18n="panel.btn.options">⚙ 打开完整设置</button>
      </div>
    `;
  }

  function bindPanelSwitch(id, path, callback) {
    const el = floatPanel.querySelector('#' + id);
    if (!el) return;
    el.addEventListener('change', async () => {
      const v = el.checked;
      // 写入 settings 对象
      const parts = path.split('.');
      let obj = settings;
      for (let i = 0; i < parts.length - 1; i++) {
        if (!obj[parts[i]]) obj[parts[i]] = {};
        obj = obj[parts[i]];
      }
      obj[parts[parts.length - 1]] = v;
      try {
        // 只提交受影响的那一支，而不是整个 settings：
        // 提交整对象时，如果设置页正好也在保存，两边会互相覆盖（后写的整个对象赢），
        // 把对方刚改的字段一起抹掉。
        await safeSendMessage({ type: 'saveSettings', settings: buildSavePatch(path) });
      } catch(e) {}
      if (callback) callback(v);
      updatePanelStats();
    });
  }

  // background 的 saveSettings 是浅合并（{...旧, ...新}），
  // 只提交叶子字段会把整个子对象覆盖成只剩那一个字段。
  // 所以这里按"最外层分支"整份提交。
  function buildSavePatch(path) {
    if (!settings) return {};
    const top = String(path).split('.')[0];
    const val = settings[top];
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      return { [top]: Object.assign({}, val) };
    }
    return { [top]: val };
  }

  // 把 settings 的当前值回写到悬浮面板的开关上
  function syncPanelFromSettings() {
    if (!floatPanel || !settings) return;
    const tr = settings.translate || {};
    const ho = settings.homeOptimize || {};
    const map = {
      'sw-enabled': !!settings.enabled,
      'sw-tr-title': !!tr.title,
      'sw-tr-comment': !!tr.comment,
      'sw-tr-danmaku': !!tr.danmaku,
      'sw-anime': !!ho.animePriority,
      'sw-hide-black': !!ho.hideBlack,
      'sw-related': !!ho.relatedFilter
    };
    Object.keys(map).forEach((id) => {
      const el = floatPanel.querySelector('#' + id);
      if (el && el.checked !== map[id]) el.checked = map[id];
    });
  }

  // 本页扫描/命中计数：徽标为 0 时，用户分不清"没匹配到"和"功能根本没跑"
  const feedMarkStats = { scanned: 0, marked: 0 };

  // 统计栏 HTML 单独拆出来：没有面板的场合（单测、无 DOM）也能直接验内容
  function statsHTML() {
    const blackCount = (settings.localBlacklist || []).length + (settings.biliBlacklist || []).length;
    const tagCount = Object.keys(settings.learnedTags || {}).length;
    const scanned = feedMarkStats.scanned;
    const marked = feedMarkStats.marked;
    const hint = (scanned > 0 && marked === 0)
      ? `<span class="biliopt-stats-hint" title="${escapeHtml(_t('panel.stats.learnHintTip'))}">${escapeHtml(_t('panel.stats.learnHint'))}</span>`
      : '';
    return `<span>${escapeHtml(_t('panel.stats.black', { n: blackCount }))}</span><span>${escapeHtml(_t('panel.stats.tags', { n: tagCount }))}</span>` +
      (scanned > 0 ? `<span>${escapeHtml(_t('panel.stats.scanned', { n: scanned }))}</span><span>${escapeHtml(_t('panel.stats.marked', { n: marked }))}</span>` : '') + hint;
  }

  function updatePanelStats() {
    if (!floatPanel || !settings) return;
    const stats = floatPanel.querySelector('.biliopt-stats');
    if (stats) stats.innerHTML = statsHTML();
  }

  function buildBlacklist() {
    blacklist.mids.clear();
    blacklist.names.clear();
    const lists = [settings.localBlacklist || [], settings.biliBlacklist || []];
    for (const list of lists) {
      for (const u of list) {
        if (u && u.mid) blacklist.mids.add(String(u.mid));
        if (u && u.name) blacklist.names.add(u.name.trim());
      }
    }
  }

  // 设置变更实时生效（设置页保存后无需刷新页面）
  let settingsSyncBound = false;
  function bindSettingsSync() {
    if (settingsSyncBound) return;
    if (!chrome.storage || !chrome.storage.onChanged) return;
    settingsSyncBound = true;
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes.settings) return;
      const next = changes.settings.newValue;
      if (!next || typeof next !== 'object') return;
      const prev = settings || {};
      // 只关心会影响过滤结果的字段，避免浏览学习写库时反复重排页面
      const pick = s => JSON.stringify({
        enabled: s.enabled,
        showUid: s.showUid,
        showIp: s.showIp,
        homeOptimize: s.homeOptimize || {},
        titleBlockKeywords: s.titleBlockKeywords || [],
        disTags: s.disTags || [],
        favTags: s.favTags || [],
        favWeights: s.favWeights || {},
        learnedTags: s.learnedTags || {},
        dislikeSuppress: s.dislikeSuppress,
        dislikeTopics: s.dislikeTopics || {},
        dislikeAuthors: s.dislikeAuthors || {},
        biliBlacklist: (s.biliBlacklist || []).map(u => u && u.mid),
        localBlacklist: s.localBlacklist || [],
        // 词条编辑/推送词条变了必须重跑：否则改完词条要刷新页面才看得到效果
        interestEdits: s.interestEdits || {},
        interestExtra: s.interestExtra || [],
        interestMinScore: s.interestMinScore,
        interestModel: s.interestModel ? s.interestModel.updatedAt : null,
        insight: JSON.stringify(s.insight || {})
      });
      const changed = pick(prev) !== pick(next);
      settings = next;
      if (!Array.isArray(settings.titleBlockKeywords)) settings.titleBlockKeywords = [];
      if (!Array.isArray(settings.suggestedKeywords)) settings.suggestedKeywords = [];
      if (!Array.isArray(settings.dislikedTitles)) settings.dislikedTitles = [];
      buildBlacklist();
      if (!floatPanel) createFloatingPanel();
      updatePanelStats();
      // 设置页改完开关后，悬浮面板上的开关也要跟着变，
      // 否则会看到"设置页已关闭、面板还亮着"，以为没生效
      syncPanelFromSettings();
      renderUid();
      if (settings.showIp === false) document.querySelectorAll('.biliopt-ip').forEach(el => el.remove());
      else renderAuthorIp();
      if (!changed) return;
      refreshExplorePlan();
      if (isVideoPage()) { insightSig = ''; scheduleInsightCard(); }
      if (inFilterScope()) {
        // 先把之前隐藏的卡片恢复，再按新规则重新判定
        unhideAllCards();
        processFeed();
        setTimeout(processFeed, 800);
      }
      console.log('[B站优化助手] 设置已更新，标题屏蔽词:', JSON.stringify(settings.titleBlockKeywords));
    });
  }

  async function syncBiliBlacklist() {
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'syncBiliBlacklist' });
      if (resp && resp.ok) {
        settings.biliBlacklist = resp.list;
        settings.lastBlacklistSync = Date.now();
        await chrome.runtime.sendMessage({
          type: 'saveSettings',
          settings: { biliBlacklist: resp.list, lastBlacklistSync: settings.lastBlacklistSync }
        });
        buildBlacklist();
        if (isHome()) processFeed();
        console.log('[B站优化助手] 已同步B站账号黑名单', resp.list.length, '人');
      } else {
        console.warn('[B站优化助手] 同步黑名单失败:', resp && resp.error);
      }
    } catch (e) { /* 忽略 */ }
  }

  // ============ 页面路由 ============
  function isHome() {
    const p = location.pathname;
    return p === '/' || p === '/index.html' || p === '/popular' || p.startsWith('/index/');
  }
  // B 站会把人带到 /zh-Hans/video/... 这类带语言前缀的地址，判断页面类型前必须先剥掉，
  // 否则视频页的所有功能（标签、翻译、洞察卡、评论过滤）都会静默不生效。
  const LOCALE_PREFIX = /^\/(zh-Hans|zh-Hant|zh-CN|zh-TW|en-US|ja-JP|ko-KR)(?=\/)/i;
  function pagePath() {
    return String(location.pathname || '').replace(LOCALE_PREFIX, '');
  }
  function isPlaylistVideoPage() {
    return pagePath().startsWith('/list/');
  }
  function isVideoPage() {
    const p = pagePath();
    return p.startsWith('/video/') || p.startsWith('/bangumi/play/') || p.startsWith('/bangumi/media/') || isPlaylistVideoPage();
  }
  function isBangumiPage() {
    return pagePath().startsWith('/bangumi/');
  }
  function isFestivalPage() {
    return pagePath().startsWith('/festival/');
  }

  // 活动页（/festival/xxx?bvid=BV...）和稍后再看/播单页（/list/watchlater?oid=...&bvid=BV...）
  // 视频 ID 在查询串里，需要同时提取 bvid 与 aid（兼容 oid=）。
  function mediaIdFromUrl() {
    const path = pagePath();
    const query = String(location.search || '');
    const fromPath = path.match(/\/(?:video|bangumi\/play)\/(BV[0-9A-Za-z]+|av\d+)/i);
    const bvQuery = query.match(/[?&](?:bvid|bvid2)=(BV[0-9A-Za-z]+)/i);
    const aidQuery = query.match(/[?&](?:aid|avid|oid)=(\d{1,15})/i);
    let bvid = '';
    let aid = '';
    if (fromPath) {
      const raw = fromPath[1];
      if (/^BV/i.test(raw)) bvid = raw; else aid = raw.replace(/^av/i, '');
    }
    if (!bvid && bvQuery) bvid = bvQuery[1];
    if (!aid && aidQuery) aid = aidQuery[1];
    return { bvid, aid };
  }

  // 一个页面值不值得当成「看过一个视频」来学习：普通视频页、番剧页、带 bvid 的活动页。
  function isLearnablePage() {
    if (isVideoPage()) return true;
    if (!isFestivalPage()) return false;
    const { bvid, aid } = mediaIdFromUrl();
    return !!(bvid || aid);
  }

  // ============ v3.0.9：UP 主悬浮小窗里的「他的视频」空了就自己补一份 ============
  // 背景：B站浮层偶尔只渲染出头部（控制台里它自己在抛 reading 'style'），
  // 视频区留白。这里在浮层出现 800ms 后检查一次，确实一条视频链接都没有，
  // 就用 WBI 签名拉取他的投稿，渲染成同样大小的小卡；只补空，不覆盖站内结果。
  const POPUP_CANDIDATE = '[class*="popover"], [class*="user-profile"], [class*="hover-card"]';
  const popupBusy = new WeakSet();      // 正在请求中的根，避免重复发请求
  const popupWatch = new WeakSet();     // 已经挂了守护 observer 的根
  const popupCache = new Map();         // mid -> { at, list }，5 分钟内复用，避免每次重开都打接口
  const POPUP_CACHE_MS = 5 * 60 * 1000;

  function popupMid(root) {
    const a = root.querySelector('a[href*="space.bilibili.com/"]');
    const m = a && String(a.getAttribute('href') || '').match(/space\.bilibili\.com\/(\d+)/);
    return m ? m[1] : '';
  }

  async function wbiSigned(apiPath, params) {
    const key = await wbiKey();
    if (!key) return null;
    const q = Object.keys(params).sort().map(k => encodeURIComponent(k) + '=' + encodeURIComponent(params[k])).join('&');
    const wts = Math.floor(Date.now() / 1000);
    const qs = q + '&wts=' + wts;
    const url = 'https://api.bilibili.com' + apiPath + '?' + qs + '&w_rid=' + md5hex(qs + key);
    const r = await fetch(url, { credentials: 'include' });
    if (!r.ok) return null;
    try { return await r.json(); } catch (e) { return null; }
  }

  function popupVideoRow(v) {
    const row = document.createElement('a');
    row.className = 'biliopt-popup-video';
    row.href = 'https://www.bilibili.com/video/' + (v.bvid || ('av' + v.aid));
    row.title = v.title || '';
    const img = document.createElement('img');
    img.src = String(v.pic || '').replace(/^http:/, 'https:');
    img.alt = '';
    img.loading = 'lazy';
    const meta = document.createElement('span');
    meta.className = 'biliopt-popup-video-meta';
    const tit = document.createElement('span');
    tit.className = 'biliopt-popup-video-tit';
    tit.textContent = v.title || '';
    const dur = document.createElement('span');
    dur.className = 'biliopt-popup-video-dur';
    dur.textContent = v.length || '';
    meta.appendChild(tit); meta.appendChild(dur);
    row.appendChild(img); row.appendChild(meta);
    return row;
  }

  // v3.1.0：把兜底的每一步都写进浮层里（不靠控制台），用户截一张图就能定位
  function popupNote(root, text) {
    let note = root.querySelector('.biliopt-popup-note');
    if (!note) {
      note = document.createElement('div');
      note.className = 'biliopt-popup-note';
      note.setAttribute('data-biliopt-ignore', '1');
      root.appendChild(note);
    }
    note.textContent = text;
    return note;
  }

  // 把缓存里的投稿渲染进 root；B站 重渲染会吃掉我们塞的节点，靠它反复补回
  function renderPopupList(root, list) {
    if (!root || !root.isConnected) return;
    if (root.querySelector('.biliopt-popup-videos')) return;
    if (root.querySelector('a[href*="/video/"]')) return;
    if (!list || !list.length) return;
    const box = document.createElement('div');
    box.className = 'biliopt-popup-videos';
    box.setAttribute('data-biliopt-ignore', '1');
    const head = document.createElement('div');
    head.className = 'biliopt-popup-videos-head';
    head.textContent = _t('popupCard.head');
    box.appendChild(head);
    list.slice(0, 4).forEach(v => box.appendChild(popupVideoRow(v)));
    const stale = root.querySelector('.biliopt-popup-note');
    if (stale) stale.remove();
    root.appendChild(box);
    watchPopupRoot(root);
  }

  // 守护：节点被 B站 的 Vue 重渲染清掉后，自动补回
  function watchPopupRoot(root) {
    if (!root || popupWatch.has(root)) return;
    popupWatch.add(root);
    let t = 0;
    const mo = new MutationObserver(() => {
      clearTimeout(t);
      t = setTimeout(() => {
        if (!root.isConnected) { try { mo.disconnect(); } catch (e) {} return; }
        if (root.querySelector('.biliopt-popup-videos')) return;
        const mid = popupMid(root);
        const hit = mid && popupCache.get(mid);
        if (hit && Date.now() - hit.at < POPUP_CACHE_MS) renderPopupList(root, hit.list);
      }, 120);
    });
    try { mo.observe(root, { childList: true, subtree: true }); } catch (e) {}
  }

  async function fillPopupVideos(root, midHint) {
    if (!settings || !settings.enabled) return;
    if (!root || !root.isConnected) return;
    if (root.querySelector('.biliopt-popup-videos')) return;
    if (root.querySelector('a[href*="/video/"]')) return; // 站内自己渲染出来了，别插手
    const mid = midHint || popupMid(root);
    if (!mid) return;
    const hit = popupCache.get(mid);
    if (hit && Date.now() - hit.at < POPUP_CACHE_MS) { renderPopupList(root, hit.list); return; }
    if (popupBusy.has(root)) return;
    popupBusy.add(root);
    const log = (m) => console.log('[B站优化助手][popup] ' + m);
    popupNote(root, _t('popupCard.searching', { mid }));
    let j = null;
    try {
      const key = await wbiKey();
      if (!key) { popupBusy.delete(root); popupNote(root, _t('popupCard.noWbi')); log('no-wbi-key'); return; }
      j = await wbiSigned('/x/space/wbi/arc/search', { mid: mid, ps: 4, pn: 1, order: 'pubdate', platform: 'web' });
      log('resp ' + JSON.stringify({ code: j && j.code, msg: j && j.message, n: ((j && j.data && j.data.list && j.data.list.vlist) || []).length }));
    } catch (e) {
      popupBusy.delete(root); popupNote(root, _t('popupCard.reqError', { msg: String((e && e.message) || e).slice(0, 40) })); return;
    }
    if (!j || (typeof j.code === 'number' && j.code !== 0)) {
      popupBusy.delete(root); popupNote(root, _t('popupCard.apiError', { detail: j ? (j.code + ' ' + (j.message || '')) : _t('popupCard.emptyResp') })); return;
    }
    const list = (j.data && j.data.list && j.data.list.vlist) || [];
    if (!list.length) { popupBusy.delete(root); popupNote(root, _t('popupCard.emptyList')); return; }
    if (root.querySelector('a[href*="/video/"]')) { const n = root.querySelector('.biliopt-popup-note'); if (n) n.remove(); return; }
    popupCache.set(mid, { at: Date.now(), list: list.slice(0, 4) });
    popupBusy.delete(root);
    renderPopupList(root, list);
  }

  // 从任意节点往上找"浮层根"：脱离文档流且层级够高的最高祖先。
  // 不依赖类名——B站 换皮 / shadow DOM 都能认出来。
  function floatingRootOf(el) {
    let root = null, n = el, hops = 0;
    while (n && n !== document.body && hops < 12) {
      let cs = null;
      try { cs = window.getComputedStyle(n); } catch (e) { cs = null; }
      if (cs) {
        const z = parseInt(cs.zIndex, 10) || 0;
        if ((cs.position === 'fixed' || cs.position === 'absolute') && z >= 50) root = n;
      }
      n = n.parentElement; hops++;
    }
    if (root) return root;
    // 兜底：锚点自己就是一个块（没有定位祖先），用它的 6 层祖先里包住头像+文字的那层
    let up = el, k = 0;
    while (up && up.parentElement && up.parentElement !== document.body && k < 6) { up = up.parentElement; k++; }
    return up && up !== document.body ? up : null;
  }

  function spaceMidOf(a) {
    try {
      const m = String((a && a.getAttribute && a.getAttribute('href')) || '').match(/space\.bilibili\.com\/(\d+)/);
      return m ? m[1] : '';
    } catch (e) { return ''; }
  }

  function popupRootFromAnchor(a) {
    try {
      const scope = (a.getRootNode && a.getRootNode()) || document;
      const root = floatingRootOf(a);
      if (!root) return null;
      if (scope && scope !== document && scope.host && !root.getRootNode) return root;
      return root;
    } catch (e) { return null; }
  }

  let _floatCache = { at: 0, list: [] };
  function visibleFloatLayers() {
    const now = Date.now();
    if (now - _floatCache.at < 600) return _floatCache.list;
    const out = [];
    let all = [];
    try { all = Array.prototype.slice.call(document.querySelectorAll('div, section, aside, ul')); } catch (e) { all = []; }
    for (const el of all) {
      let cs = null;
      try { cs = window.getComputedStyle(el); } catch (e) { continue; }
      if (!cs || (cs.position !== 'fixed' && cs.position !== 'absolute')) continue;
      if ((parseInt(cs.zIndex, 10) || 0) < 50) continue;
      if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) < 0.05) continue;
      const r = el.getBoundingClientRect();
      if (!r || r.width < 160 || r.height < 90 || r.width > 900 || r.height > 1100) continue;
      if (!r.top && !r.left && !r.width) continue;
      // 绝不往任何扩展界面里塞：我们自己的面板、HDR 增强器的面板/浮层、以及任何带扩展标记的容器
      try {
        if (el.closest && el.closest('.biliopt-panel, .biliopt-card, [data-biliopt-ignore], [class*="biliopt"],' +
            ' .bilibili-8k-hdr-panel, .bilibili-8k-hdr-canvas, #bili8k-options-overlay, [class*="bili8k"], [id*="bili8k"],' +
            ' [class*="8k-hdr"], .floating-picker-btn, .dv-toast')) continue;
        const cn = String(el.className || '');
        if (cn.indexOf('biliopt') >= 0 || cn.indexOf('8k-hdr') >= 0 || cn.indexOf('bili8k') >= 0) continue;
      } catch (e) { continue; }
      // 只认「B站自己的」浮层：里面有 B站 头像图或 UP 空间链接，否则就是别的扩展塞进来的框
      let looksBili = false;
      try {
        looksBili = !!(el.querySelector('img[src*="hdslb.com"], img[src*="biliimg.com"], a[href*="space.bilibili.com/"]'));
      } catch (e) { looksBili = false; }
      if (!looksBili) continue;
      out.push(el);
    }
    _floatCache = { at: now, list: out };
    return out;
  }

  function watchPopups() {
    if (watchPopups.started) return;
    watchPopups.started = true;
    const seen = new WeakSet();
    const handleAnchor = (a) => {
      if (!a || seen.has(a)) return;
      seen.add(a);
      const root = popupRootFromAnchor(a);
      if (!root) return;
      // 别把站内常驻头部/侧栏当成小窗
      try {
        if (root.matches && root.matches('header, #biliMainHeader, .bili-header, nav')) return;
        if (root.closest && root.closest('header, #biliMainHeader, .bili-header')) return;
        const r = root.getBoundingClientRect();
        if (!r || r.width < 160 || r.height < 90 || r.width > 900 || r.height > 1100) return;
      } catch (e) { return; }
      const mid = spaceMidOf(a);
      setTimeout(() => {
        const targets = [];
        try { if (!(root.closest && root.closest('[class*="biliopt"], [data-biliopt-ignore]'))) targets.push(root); } catch (e) {}
        try { visibleFloatLayers().forEach(el => { if (targets.indexOf(el) < 0) targets.push(el); }); } catch (e) {}
        targets.forEach(el => { fillPopupVideos(el, mid); });
      }, 800);
    };
    // 1) 主路径：任何指向 UP 空间的链接被 hover / 进入视口，都当作小窗入口
    const onOver = (e) => {
      let path = [];
      try { path = (e && e.composedPath && e.composedPath()) || []; } catch (err) { path = []; }
      let a = null;
      for (const n of path) {
        if (n && n.tagName === 'A' && /space\.bilibili\.com\//.test(String(n.getAttribute('href') || ''))) { a = n; break; }
      }
      if (!a) {
        const t = e && e.target;
        a = t && t.closest && t.closest('a[href*="space.bilibili.com/"]');
      }
      if (a) handleAnchor(a);
    };
    document.addEventListener('mouseover', onOver, true);
    // 有些卡片是「点一下头像」才出现，不跟随 hover —— 点击后再扫一次
    const onClick = (e) => {
      let a = null;
      try {
        const path = (e && e.composedPath && e.composedPath()) || [];
        for (const n of path) {
          if (n && n.tagName === 'A' && /space\.bilibili\.com\//.test(String(n.getAttribute('href') || ''))) { a = n; break; }
        }
      } catch (err) {}
      if (!a) {
        const t2 = e && e.target;
        a = t2 && t2.closest && t2.closest('a[href*="space.bilibili.com/"]');
      }
      if (!a) return;
      const mid = spaceMidOf(a);
      [500, 1200].forEach(ms => setTimeout(() => {
        try { visibleFloatLayers().forEach(el => fillPopupVideos(el, mid)); } catch (err) {}
      }, ms));
    };
    document.addEventListener('click', onClick, true);
    // 2) 兜底：DOM 变化后扫一遍指向 UP 空间的链接（覆盖键盘/脚本触发的浮层）
    const scan = () => {
      let list = [];
      try { list = Array.prototype.slice.call(document.querySelectorAll('a[href*="space.bilibili.com/"]')); } catch (e) { return; }
      list.forEach(handleAnchor);
    };
    const mo = new MutationObserver(() => debounce(scan, 300));
    try { mo.observe(document.body, { childList: true, subtree: true }); } catch (e) {}
    setTimeout(scan, 1500);
  }

  // ============ UID 显示（视频页作者下方 / 空间页头部） ============
  // 需求：视频页右上角作者名下面写 UID，点进用户空间页也要能看到自己的 UID。
  // v3.0.7：锚点必须在推荐流/详情区里，浮层（UP 悬浮小窗）里的同名节点一律跳过。
  // 往 Vue 托管的浮层里插节点会让 B 站组件报 "Cannot read properties of undefined (reading 'style')"，
  // 连带它自己的视频列表也渲染不出来。
  function pickAnchor(selector) {
    let list = [];
    try { list = Array.prototype.slice.call(document.querySelectorAll(selector)); } catch (e) { return null; }
    if (!list.length) {
      try { return document.querySelector(selector) || null; } catch (e) { return null; }
    }
    for (const el of list) {
      if (inHoverPanel(el) || inFloatingLayer(el)) continue;
      return el;
    }
    // 整页只有浮层里那一个（或在测试夹具里判定不准）时，宁可照旧插入，也不让功能整体失效
    return list[0];
  }

  function uidFromHref(href) {
    const m = String(href || '').match(/space\.bilibili\.com\/(\d+)/);
    return m ? m[1] : '';
  }

  function videoUid() {
    const name = pickAnchor('#v_upinfo .up-name, .up-info .up-name, .up-name, .username, [class*="up-name"]');
    if (name) {
      const own = uidFromHref(name.getAttribute && name.getAttribute('href'));
      if (own) return own;
      const link = name.closest ? name.closest('a') : null;
      if (link) {
        const v = uidFromHref(link.getAttribute && link.getAttribute('href'));
        if (v) return v;
      }
      const near = name.parentNode && name.parentNode.querySelector ? name.parentNode.querySelector('a[href*="space.bilibili.com"]') : null;
      if (near) return uidFromHref(near.getAttribute('href'));
    }
    const any = document.querySelector('#v_upinfo a[href*="space.bilibili.com"], a[href*="space.bilibili.com"]');
    return any ? uidFromHref(any.getAttribute('href')) : '';
  }

  function spaceUid() {
    if (location.host !== 'space.bilibili.com') return '';
    const m = String(location.pathname || '').match(/^\/(\d+)/);
    return m ? m[1] : '';
  }

  function makeUidChip(uid) {
    const chip = document.createElement('span');
    chip.className = 'biliopt-uid';
    chip.setAttribute('data-biliopt-uid', uid);
    chip.title = _t('uid.tip', { uid });
    chip.textContent = _t('uid.label', { uid });
    chip.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(uid);
        chip.textContent = _t('uid.copied', { uid });
        setTimeout(() => { chip.textContent = _t('uid.label', { uid }); }, 1200);
      } catch (err) { /* 复制失败就保持原样 */ }
    });
    return chip;
  }

  function injectVideoUid() {
    if (!settings || !settings.enabled || settings.showUid === false) return false;
    if (!isVideoPage()) return false;
    const uid = videoUid();
    if (!uid) return false;
    const name = pickAnchor('#v_upinfo .up-name, .up-info .up-name, .up-name, .username, [class*="up-name"]');
    if (!name) return false;
    // 作者名在一条 flex 横排里（.up-detail-top），直接插进去会把名字挤掉；
    // 插到这一行之后的块级容器（.up-detail）里，才是真的"作者下方"。
    const row = (name.closest && name.closest('.up-detail-top')) || name.parentNode;
    const host = (row && row.parentNode) || name.parentNode;
    if (!host || !host.insertBefore) return false;
    if (host.querySelector && host.querySelector('.biliopt-uid')) {
      const old = host.querySelector('.biliopt-uid');
      if (old.getAttribute('data-biliopt-uid') === uid) return true;
      old.remove();
    }
    host.insertBefore(makeUidChip(uid), (row && row.nextSibling) || null);
    return true;
  }

  function injectSpaceUid() {
    if (!settings || !settings.enabled || settings.showUid === false) return false;
    const uid = spaceUid();
    if (!uid) return false;
    const target = document.querySelector('#h-name, .h-name, .user-name, .nickname, .h-user-info .nickname');
    const host = target ? target.parentNode : document.querySelector('#h-inner, .h-user-info, #navigator');
    if (!host) return false;
    if (host.querySelector && host.querySelector('.biliopt-uid')) {
      const old = host.querySelector('.biliopt-uid');
      if (old.getAttribute('data-biliopt-uid') === uid) return true;
      old.remove();
    }
    const chip = makeUidChip(uid);
    chip.className = 'biliopt-uid biliopt-uid--inline';
    if (target && target.parentNode) target.parentNode.insertBefore(chip, target.nextSibling || null);
    else host.insertBefore(chip, host.firstChild || null);
    return true;
  }

  function renderUid() {
    if (!settings || !settings.enabled) return;
    if (settings.showUid === false) {
      document.querySelectorAll('.biliopt-uid').forEach(el => el.remove());
      return;
    }
    injectVideoUid();
    injectSpaceUid();
  }

  function scheduleUid() {
    [600, 1600, 3200, 6000].forEach(ms => setTimeout(renderUid, ms));
    [1000, 2200, 4000, 7000].forEach(ms => setTimeout(() => { renderAuthorIp(); }, ms));
  }

  // ============ 作者 IP 属地（v2.1.0） ============
  // B 站只把 IP 属地渲染成文本（评论区「IP属地：上海」/ 空间页头部），API 里没有独立字段，
  // 而且是登录态才给。所以这里做三件事：
  //   1) 优先从页面里已有的「IP属地：X」文本里取（最可靠，且和用户看到的一致）；
  //   2) 取不到就拿 UP 的 mid 去调 x/space/wbi/acc/info（WBI 签名，带登录 cookie），
  //      在返回的 JSON 里找"值本身就是一个省级行政区/国家"的字段——不猜字段名，只认值；
  //   3) 都没有就不显示，绝不编造一个地区。
  const IP_PROVINCES = ['北京','上海','天津','重庆','河北','山西','辽宁','吉林','黑龙江','江苏','浙江','安徽','福建','江西','山东','河南','湖北','湖南','广东','海南','四川','贵州','云南','陕西','甘肃','青海','台湾','内蒙古','广西','西藏','宁夏','新疆','香港','澳门'];
  const IP_COUNTRIES = ['中国','日本','美国','韩国','英国','法国','德国','意大利','西班牙','葡萄牙','荷兰','比利时','瑞士','瑞典','挪威','丹麦','芬兰','冰岛','爱尔兰','奥地利','波兰','捷克','匈牙利','罗马尼亚','希腊','土耳其','俄罗斯','乌克兰','白俄罗斯','哈萨克斯坦','印度','巴基斯坦','孟加拉国','斯里兰卡','尼泊尔','泰国','越南','老挝','柬埔寨','缅甸','马来西亚','新加坡','印度尼西亚','菲律宾','文莱','澳大利亚','新西兰','加拿大','墨西哥','巴西','阿根廷','智利','秘鲁','哥伦比亚','委内瑞拉','古巴','埃及','南非','尼日利亚','肯尼亚','摩洛哥','阿尔及利亚','突尼斯','埃塞俄比亚','加纳','以色列','沙特阿拉伯','阿联酋','卡塔尔','科威特','伊朗','伊拉克','叙利亚','约旦','黎巴嫩','蒙古','朝鲜','缅甸联邦','柬埔寨王国'];

  function ipTextOf(raw) {
    let t = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!t) return '';
    t = t.replace(/^IP属地[:：]?\s*/i, '').replace(/^IP[:：]\s*/i, '');
    t = t.replace(/[（(].*?[）)]/g, '').trim();
    t = t.replace(/^(中国)?(内地|大陆)$/, '中国');
    t = t.replace(/^中国[·・ ]?/, '');
    return t.trim();
  }

  function normalizeIpLocation(raw, strict) {
    const t = ipTextOf(raw);
    if (!t) return null;
    // strict=true：只认"整个值就是地区名"（用于扫描未知字段，避免昵称里的"上海人"被当地址）
    const eq = (name) => (strict ? t === name : (t === name || t.indexOf(name) === 0));
    const prov = IP_PROVINCES.find(eq);
    if (prov) return { label: prov, kind: 'province', area: 'CN' };
    const cny = IP_COUNTRIES.find(eq);
    if (cny) return { label: cny === '中国' ? '中国' : cny, kind: 'country', area: cny === '中国' ? 'CN' : 'FOREIGN' };
    // 「XX省XX市」「XX国」这类非标准写法：截到省/国后缀
    const m = t.match(/^(.{2,10}?)(省|市|自治区|特别行政区|国)$/);
    if (m) {
      const core = m[1] + (m[2] === '省' || m[2] === '市' ? '' : m[2]);
      const p2 = IP_PROVINCES.find(p => core.indexOf(p) === 0);
      if (p2) return { label: p2, kind: 'province', area: 'CN' };
      if (m[2] === '国') return { label: core, kind: 'country', area: 'FOREIGN' };
    }
    return null;
  }

  function md5hex(str) {
    const R = (n, c) => (n << c) | (n >>> (32 - c));
    const AU = (x, y) => {
      const l = (x & 0xFFFF) + (y & 0xFFFF);
      const m = (x >> 16) + (y >> 16) + (l >> 16);
      return (m << 16) | (l & 0xFFFF);
    };
    const CMN = (q, a, b, x, s2, t) => AU(R(AU(AU(a, q), AU(x, t)), s2), b);
    const FF = (a, b, c, d, x, s2, t) => CMN((b & c) | (~b & d), a, b, x, s2, t);
    const GG = (a, b, c, d, x, s2, t) => CMN((b & d) | (c & ~d), a, b, x, s2, t);
    const HH = (a, b, c, d, x, s2, t) => CMN(b ^ c ^ d, a, b, x, s2, t);
    const II = (a, b, c, d, x, s2, t) => CMN(c ^ (b | ~d), a, b, x, s2, t);
    const bytes = [];
    for (let i = 0; i < str.length; i++) {
      const code = str.charCodeAt(i);
      if (code < 0x80) bytes.push(code);
      else if (code < 0x800) bytes.push(0xC0 | (code >> 6), 0x80 | (code & 63));
      else if (code < 0xD800 || code >= 0xE000) bytes.push(0xE0 | (code >> 12), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
      else { const n = ((code - 0xD800) * 0x400) + (str.charCodeAt(i + 1) - 0xDC00) + 0x10000; i++; bytes.push(0xF0 | (n >> 18), 0x80 | ((n >> 12) & 63), 0x80 | ((n >> 6) & 63), 0x80 | (n & 63)); }
    }
    const words = [];
    const nb = bytes.length * 8;
    for (let i = 0; i < bytes.length * 8; i += 8) words[i >> 5] |= (bytes[i / 8] & 0xFF) << (i % 32);
    words[nb >> 5] |= 0x80 << (nb % 32);
    words[(((nb + 64) >>> 9) << 4) + 14] = nb;
    let a = 1732584193, b = -271733879, c = -1732584194, d = 271733878;
    for (let i = 0; i < words.length; i += 16) {
      const oa = a, ob = b, oc = c, od = d;
      a = FF(a, b, c, d, words[i] | 0, 7, -680876936); d = FF(d, a, b, c, words[i + 1] | 0, 12, -389564586);
      c = FF(c, d, a, b, words[i + 2] | 0, 17, 606105819); b = FF(b, c, d, a, words[i + 3] | 0, 22, -1044525330);
      a = FF(a, b, c, d, words[i + 4] | 0, 7, -176418897); d = FF(d, a, b, c, words[i + 5] | 0, 12, 1200080426);
      c = FF(c, d, a, b, words[i + 6] | 0, 17, -1473231341); b = FF(b, c, d, a, words[i + 7] | 0, 22, -45705983);
      a = FF(a, b, c, d, words[i + 8] | 0, 7, 1770035416); d = FF(d, a, b, c, words[i + 9] | 0, 12, -1958414417);
      c = FF(c, d, a, b, words[i + 10] | 0, 17, -42063); b = FF(b, c, d, a, words[i + 11] | 0, 22, -1990404162);
      a = FF(a, b, c, d, words[i + 12] | 0, 7, 1804603682); d = FF(d, a, b, c, words[i + 13] | 0, 12, -40341101);
      c = FF(c, d, a, b, words[i + 14] | 0, 17, -1502002290); b = FF(b, c, d, a, words[i + 15] | 0, 22, 1236535329);
      a = GG(a, b, c, d, words[i + 1] | 0, 5, -165796510); d = GG(d, a, b, c, words[i + 6] | 0, 9, -1069501632);
      c = GG(c, d, a, b, words[i + 11] | 0, 14, 643717713); b = GG(b, c, d, a, words[i] | 0, 20, -373897302);
      a = GG(a, b, c, d, words[i + 5] | 0, 5, -701558691); d = GG(d, a, b, c, words[i + 10] | 0, 9, 38016083);
      c = GG(c, d, a, b, words[i + 15] | 0, 14, -660478335); b = GG(b, c, d, a, words[i + 4] | 0, 20, -405537848);
      a = GG(a, b, c, d, words[i + 9] | 0, 5, 568446438); d = GG(d, a, b, c, words[i + 14] | 0, 9, -1019803690);
      c = GG(c, d, a, b, words[i + 3] | 0, 14, -187363961); b = GG(b, c, d, a, words[i + 8] | 0, 20, 1163531501);
      a = GG(a, b, c, d, words[i + 13] | 0, 5, -1444681467); d = GG(d, a, b, c, words[i + 2] | 0, 9, -51403784);
      c = GG(c, d, a, b, words[i + 7] | 0, 14, 1735328473); b = GG(b, c, d, a, words[i + 12] | 0, 20, -1926607734);
      a = HH(a, b, c, d, words[i + 5] | 0, 4, -378558); d = HH(d, a, b, c, words[i + 8] | 0, 11, -2022574463);
      c = HH(c, d, a, b, words[i + 11] | 0, 16, 1839030562); b = HH(b, c, d, a, words[i + 14] | 0, 23, -35309556);
      a = HH(a, b, c, d, words[i + 1] | 0, 4, -1530992060); d = HH(d, a, b, c, words[i + 4] | 0, 11, 1272893353);
      c = HH(c, d, a, b, words[i + 7] | 0, 16, -155497632); b = HH(b, c, d, a, words[i + 10] | 0, 23, -1094730640);
      a = HH(a, b, c, d, words[i + 13] | 0, 4, 681279174); d = HH(d, a, b, c, words[i] | 0, 11, -358537222);
      c = HH(c, d, a, b, words[i + 3] | 0, 16, -722521979); b = HH(b, c, d, a, words[i + 6] | 0, 23, 76029189);
      a = HH(a, b, c, d, words[i + 9] | 0, 4, -640364487); d = HH(d, a, b, c, words[i + 12] | 0, 11, -421815835);
      c = HH(c, d, a, b, words[i + 15] | 0, 16, 530742520); b = HH(b, c, d, a, words[i + 2] | 0, 23, -995338651);
      a = II(a, b, c, d, words[i] | 0, 6, -198630844); d = II(d, a, b, c, words[i + 7] | 0, 10, 1126891415);
      c = II(c, d, a, b, words[i + 14] | 0, 15, -1416354905); b = II(b, c, d, a, words[i + 5] | 0, 21, -57434055);
      a = II(a, b, c, d, words[i + 12] | 0, 6, 1700485571); d = II(d, a, b, c, words[i + 3] | 0, 10, -1894986606);
      c = II(c, d, a, b, words[i + 10] | 0, 15, -1051523); b = II(b, c, d, a, words[i + 1] | 0, 21, -2054922799);
      a = II(a, b, c, d, words[i + 8] | 0, 6, 1873313359); d = II(d, a, b, c, words[i + 15] | 0, 10, -30611744);
      c = II(c, d, a, b, words[i + 6] | 0, 15, -1560198380); b = II(b, c, d, a, words[i + 13] | 0, 21, 1309151649);
      a = II(a, b, c, d, words[i + 4] | 0, 6, -145523070); d = II(d, a, b, c, words[i + 11] | 0, 10, -1120210379);
      c = II(c, d, a, b, words[i + 2] | 0, 15, 718787259); b = II(b, c, d, a, words[i + 9] | 0, 21, -343485551);
      a = AU(a, oa); b = AU(b, ob); c = AU(c, oc); d = AU(d, od);
    }
    const hex = (n) => { let out = ''; for (let i = 0; i < 4; i++) out += ('0' + ((n >> (i * 8)) & 255).toString(16)).slice(-2); return out; };
    return hex(a) + hex(b) + hex(c) + hex(d);
  }

  let _wbiCache = { key: '', at: 0 };
  async function wbiKey() {
    if (_wbiCache.key && Date.now() - _wbiCache.at < 10 * 60 * 1000) return _wbiCache.key;
    const r = await fetch('https://api.bilibili.com/x/web-interface/nav', { credentials: 'include' });
    const j = await r.json();
    const img = j && j.data && j.data.wbi_img;
    // B站 现在（含未登录 -101）把第二个字段叫 sub_url，旧版叫 sub_key_url；两种都认。
    const sub = img && (img.sub_key_url || img.sub_url);
    if (!img || !img.img_url || !sub) return '';
    const pick = (u) => String(u).split('/').pop().split('.')[0];
    const raw = pick(img.img_url) + pick(sub);
    const MIXIN = [46,47,18,2,53,8,23,32,15,50,10,31,58,3,45,35,27,43,5,49,33,9,42,19,29,28,14,39,12,38,41,13,37,48,7,16,24,55,40,61,26,17,0,1,60,51,30,4,22,25,54,21,56,59,6,63,57,62,11,36,20,34,44,52];
    const key = MIXIN.map(i => raw[i] || '').join('').slice(0, 32);
    _wbiCache = { key, at: Date.now() };
    return key;
  }

  const ipDebug = [];

  async function ipFromSpaceApi(mid) {
    // 1) WBI 签名端点：未登录拿不到 wbi_img.sub_key_url，会直接走到下面的兜底
    try {
      const key = await wbiKey();
      if (key) {
        const qs = 'mid=' + encodeURIComponent(mid) + '&wts=' + Math.floor(Date.now() / 1000);
        const url = 'https://api.bilibili.com/x/space/wbi/acc/info?' + qs + '&w_rid=' + md5hex(qs + key);
        const j = await (await fetch(url, { credentials: 'include' })).json();
        if (j && j.code === 0 && j.data) {
          const hit = ipLocationFromJson(j.data);
          if (hit) return hit;
          ipDebug.push({ mid, src: 'wbi', code: 0, note: '接口成功但没有属地字段' });
        } else {
          ipDebug.push({ mid, src: 'wbi', code: j && j.code, msg: (j && j.message) || '' });
        }
      } else {
        ipDebug.push({ mid, src: 'wbi', code: 'no-key', note: '未登录，取不到 wbi 子密钥' });
      }
    } catch (e) { ipDebug.push({ mid, src: 'wbi', code: 'throw', msg: String((e && e.message) || e) }); }
    // 2) 老端点：部分登录态下直接给 ip_location
    try {
      const j2 = await (await fetch('https://api.bilibili.com/x/space/acc/info?mid=' + encodeURIComponent(mid), { credentials: 'include' })).json();
      if (j2 && j2.code === 0 && j2.data) {
        const hit2 = ipLocationFromJson(j2.data);
        if (hit2) return hit2;
        ipDebug.push({ mid, src: 'acc', code: 0, note: '接口成功但没有属地字段' });
      } else {
        ipDebug.push({ mid, src: 'acc', code: j2 && j2.code, msg: (j2 && j2.message) || '' });
      }
    } catch (e) { ipDebug.push({ mid, src: 'acc', code: 'throw', msg: String((e && e.message) || e) }); }
    return null;
  }

  function ipLocationFromJson(node, depth) {
    if (!node || typeof node !== 'object' || (depth || 0) > 4) return null;
    const keys = Object.keys(node);
    // 先看字段名像 IP/属地的
    for (const k of keys) {
      if (!/ip|属地|location|region|place/i.test(k)) continue;
      const v = node[k];
      if (typeof v !== 'string' || !v.trim()) continue;
      const definite = /ip|属地/i.test(k);
      const hit = normalizeIpLocation(v, !definite);
      if (hit) return Object.assign({ from: k }, hit);
    }
    for (const k of keys) {
      const v = node[k];
      if (typeof v === 'string') {
        if (v.length > 12) continue;
        const hit = normalizeIpLocation(v, true);
        if (hit) return Object.assign({ from: k }, hit);
      } else if (v && typeof v === 'object') {
        const hit = ipLocationFromJson(v, (depth || 0) + 1);
        if (hit) return hit;
      }
    }
    return null;
  }

  function domIpLocation(scope) {
    const root = scope || document.body;
    if (!root) return null;
    const text = deepText(root, 0, []).join(' ');
    const m = text.match(/IP属地[:：]?\s*([^\s|｜，,。]{2,12})/);
    if (!m) return null;
    const hit = normalizeIpLocation(m[1]);
    return hit ? Object.assign({ from: 'dom' }, hit) : null;
  }

  const _ipCache = new Map();      // 成功的属地，永久缓存
  const _ipMissAt = new Map();     // 失败的 mid -> 时间戳（10 分钟内不再打接口，避免 -799 限流）
  const _ipPending = new Map();    // 同一 mid 的并发查询合并成一次
  const _IP_MISS_TTL = 10 * 60 * 1000;
  const ipLogged = new Set();

  function logIpMiss(mid) {
    if (!mid || ipLogged.has(mid)) return;
    ipLogged.add(mid);
    const tail = ipDebug.filter(d => String(d.mid) === String(mid)).pop();
    const why = tail ? (tail.src + '=' + tail.code + (tail.msg ? ' ' + tail.msg : '')) : '未调用接口';
    console.log('[B站优化助手] IP 属地未取到：页面没有「IP属地」文本，接口 ' + why + '（B 站只在有数据时返回，没有就不编）');
  }

  async function authorIpLocation(mid) {
    if (!mid) return null;
    if (_ipCache.has(mid)) return _ipCache.get(mid);
    const missAt = _ipMissAt.get(mid);
    if (missAt && Date.now() - missAt < _IP_MISS_TTL) return null;
    const scope = document.querySelector('#v_upinfo, .up-detail, .up-info, #h-inner, .h-user-info, #navigator') || document.body;
    const fromDom = domIpLocation(scope);
    if (fromDom) { ipDebug.push({ mid, src: 'dom', code: 0, label: fromDom.label }); _ipCache.set(mid, fromDom); return fromDom; }
    if (_ipPending.has(mid)) return _ipPending.get(mid);
    const job = (async () => {
      let hit = null;
      try { hit = await ipFromSpaceApi(mid); } catch (e) { hit = null; }
      if (hit) { _ipCache.set(mid, hit); _ipMissAt.delete(mid); }
      else { _ipMissAt.set(mid, Date.now()); logIpMiss(mid); }
      _ipPending.delete(mid);
      return hit;
    })();
    _ipPending.set(mid, job);
    return job;
  }

  function makeIpChip(hit) {
    const chip = document.createElement('span');
    chip.className = 'biliopt-ip';
    chip.setAttribute('data-biliopt-ip', hit.label);
    const kind = hit.kind === 'province' ? _t('ip.kind.province') : _t('ip.kind.country');
    chip.title = _t('ip.tip', { label: hit.label, kind, from: hit.from || _t('ip.from.page') });
    chip.textContent = _t('ip.label', { label: hit.label });
    return chip;
  }

  async function renderAuthorIp() {
    if (!settings || !settings.enabled || settings.showIp === false) {
      document.querySelectorAll('.biliopt-ip').forEach(el => el.remove());
      return;
    }
    const mid = videoUid() || spaceUid();
    if (!mid) return;
    const hit = await authorIpLocation(mid);
    if (!hit) return;
    const uidChip = document.querySelector('.biliopt-uid');
    if (document.querySelector('.biliopt-ip')) {
      const old = document.querySelector('.biliopt-ip');
      if (old.getAttribute('data-biliopt-ip') === hit.label) return;
      old.remove();
    }
    const chip = makeIpChip(hit);
    if (uidChip && uidChip.parentNode) uidChip.parentNode.insertBefore(chip, uidChip.nextSibling || null);
    else {
      const name = pickAnchor('#v_upinfo .up-name, .up-name, #h-name, .h-name, .nickname');
      const host = name && name.parentNode;
      if (host && host.insertBefore) host.insertBefore(chip, name.nextSibling || null);
    }
  }

  // ============ 视频页「不感兴趣」按钮（v1.9.8） ============
  // B 站已经把视频页的「踩 / 不感兴趣」收起（工具栏里只剩赞、币、藏、分享）。
  // 这里在工具栏补一个我们自己的按钮，点了走本地学习：记标题、学主题词、压 UP——
  // 效果是「之后的推荐里少见到这类内容」，不改 B 站服务端（那需要它自己的反馈接口）。
  function dislikeTargetInfo() {
    const q = (sel) => {
      const el = document.querySelector(sel);
      return el ? (el.textContent || '').replace(/\s+/g, ' ').trim() : '';
    };
    // 标题要剔掉我们自己插进去的按钮文字（「🌐 译」这类），否则会跟着标题一起被记进不喜欢列表
    const titleOf = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return '';
      let raw = '';
      if (typeof el.cloneNode === 'function') {
        const clone = el.cloneNode(true);
        const ours = clone.querySelectorAll ? clone.querySelectorAll('[class*="biliopt-"]') : [];
        for (let i = 0; i < ours.length; i++) ours[i].remove();
        raw = clone.textContent || '';
      } else {
        raw = el.textContent || '';
      }
      return raw.replace(/\s+/g, ' ').trim();
    };
    const ids = mediaIdFromUrl();
    const title = titleOf('h1.video-title') || titleOf('#viewbox_report h1') || titleOf('h1[title]') || String(document.title || '').split('_')[0];
    const tags = (typeof getVideoTags === 'function') ? getVideoTags() : [];
    const author = q('.up-name') || q('.username') || q('#v_upinfo .username');
    const tname = q('.video-tag') || q('.tag-area .tag') || '';
    return { title: title.slice(0, 120), bvid: ids.bvid, aid: ids.aid, tags, tname, authorName: author };
  }

  // ---- 实验：把「不喜欢」上报到 B 站账号（默认关闭，见设置页开关）----
  // 说明：这是网页端「不感兴趣」用的反馈接口，需要登录态 cookie 里的 bili_jct（CSRF token）。
  // 成功时会减少账号维度的相似推荐（手机端也按账号生效），失败一律只记在本地，不影响使用。
  const DISLIKE_SYNC_URL = 'https://api.bilibili.com/x/web-interface/feedback/dislike';

  function biliCsrfToken() {
    const m = String((document && document.cookie) || '').match(/(?:^|;\s*)bili_jct=([^;]+)/);
    return m ? decodeURIComponent(m[1]) : '';
  }

  const dislikeAidCache = new Map();
  async function aidOf(info) {
    if (info && info.aid) return Number(info.aid) || 0;
    const bv = info && info.bvid;
    if (!bv) return 0;
    if (dislikeAidCache.has(bv)) return dislikeAidCache.get(bv);
    try {
      const r = await fetch('https://api.bilibili.com/x/web-interface/view?bvid=' + encodeURIComponent(bv), { credentials: 'include' });
      const j = await r.json();
      const aid = (j && j.data && j.data.aid) || 0;
      if (aid) dislikeAidCache.set(bv, aid);
      return Number(aid) || 0;
    } catch (e) {
      return 0;
    }
  }

  // B站 上报「不感兴趣」要求带页面上下文里的 track_id；它只存在于页面 HTML 的内联 script 里，
  // 内容脚本拿不到 window.__INITIAL_STATE__（隔离世界），所以从 DOM 文本里抓一次并缓存。
  let dislikeTrackIdCache = null;
  function biliTrackId() {
    if (dislikeTrackIdCache !== null) return dislikeTrackIdCache;
    dislikeTrackIdCache = '';
    try {
      const html = document.documentElement ? document.documentElement.innerHTML : '';
      const m = html.match(/["']?(?:track_?id)["']?\s*[:=]\s*["']([0-9a-f]{8,})["']/i);
      if (m) dislikeTrackIdCache = m[1];
    } catch (e) { /* 忽略 */ }
    return dislikeTrackIdCache;
  }

  async function pushDislikeToServer(info) {
    const csrf = biliCsrfToken();
    if (!csrf) return { ok: false, code: -1, msg: _t('dislike.notLoggedIn') };
    const aid = await aidOf(info || {});
    if (!aid) return { ok: false, code: -1, msg: _t('dislike.noAid') };
    // 不用 URLSearchParams：部分注入环境（含扩展测试沙箱）没有这个构造器
    const fields = {
      app_id: '100',
      platform: '5',
      spmid: '333.1007.0.0',
      from_spmid: '',
      goto: 'av',
      id: String(aid),
      mid: '0',
      track_id: biliTrackId(),
      feedback_page: '1',
      reason_id: '1',
      csrf: csrf
    };
    const body = Object.keys(fields).map((k) => encodeURIComponent(k) + '=' + encodeURIComponent(fields[k])).join('&');
    try {
      const r = await fetch(DISLIKE_SYNC_URL, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body
      });
      const j = await r.json().catch(() => ({}));
      const code = Number(j.code);
      return { ok: code === 0, code, msg: j.message || j.msg || ('HTTP ' + r.status) };
    } catch (e) {
      return { ok: false, code: -1, msg: (e && e.message) || _t('dislike.netErr') };
    }
  }

  // 与站内「点赞」同一套图形，垂直镜像后就是「踩」——大小、粗细、圆角都跟原生一致
  const DISLIKE_PATH = 'M9.77234 30.8573V11.7471H7.54573C5.50932 11.7471 3.85742 13.3931 3.85742 15.425V27.1794C3.85742 29.2112 5.50932 30.8573 7.54573 30.8573H9.77234ZM11.9902 30.8573V11.7054C14.9897 10.627 16.6942 7.8853 17.1055 3.33591C17.2666 1.55463 18.9633 0.814421 20.5803 1.59505C22.1847 2.36964 23.243 4.32583 23.243 6.93947C23.243 8.50265 23.0478 10.1054 22.6582 11.7471H29.7324C31.7739 11.7471 33.4289 13.402 33.4289 15.4435C33.4289 15.7416 33.3928 16.0386 33.3215 16.328L30.9883 25.7957C30.2558 28.7683 27.5894 30.8573 24.528 30.8573H11.9911H11.9902Z';

  function dislikeButtonNode() {
    const NS = 'http://www.w3.org/2000/svg';
    const el = (tag, cls) => { const n = document.createElement(tag); if (cls) n.className = cls; return n; };
    const svgEl = (tag) => (document.createElementNS ? document.createElementNS(NS, tag) : document.createElement(tag));
    const wrap = el('div', 'toolbar-left-item-wrap');
    const item = el('div', 'video-toolbar-left-item biliopt-dislike');
    item.setAttribute('title', _t('dislike.btnTip'));
    item.setAttribute('aria-label', _t('dislike.btnLabel'));
    const svg = svgEl('svg');
    svg.setAttribute('width', '36');
    svg.setAttribute('height', '36');
    svg.setAttribute('viewBox', '0 0 36 36');
    svg.setAttribute('class', 'video-toolbar-item-icon biliopt-dislike-icon');
    const path = svgEl('path');
    path.setAttribute('fill-rule', 'evenodd');
    path.setAttribute('clip-rule', 'evenodd');
    path.setAttribute('fill', 'currentColor');
    path.setAttribute('d', DISLIKE_PATH);
    // 绕图形自身中线镜像（图形实际占 0.81~30.86，中线 15.84），这样翻转后仍在原位置
    path.setAttribute('transform', 'matrix(1 0 0 -1 0 31.671)');
    svg.appendChild(path);
    item.appendChild(svg);
    wrap.appendChild(item);
    item.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const info = dislikeTargetInfo();
      if (!info.title) { if (typeof showToast === 'function') showToast(_t('dislike.noTitle')); return; }
      const learned = learnDislike(info) || [];
      item.classList.add('biliopt-dislike--done');
      setTimeout(() => item.classList.remove('biliopt-dislike--done'), 1600);
      console.log('[B站优化助手] 不喜欢已记录:', info.title, '| 学到主题词:', learned.join(', ') || '（无）');

      // 设置里打开「同步到 B 站账号」时才上报；失败只提示，不影响本地记录
      if (settings.dislikeSyncServer === true) {
        pushDislikeToServer(info).then((r) => {
          if (r && r.ok) {
            item.setAttribute('title', _t('dislike.syncOkTip'));
            if (typeof showToast === 'function') showToast(_t('dislike.syncOk'));
            console.log('[B站优化助手] 不喜欢已同步到账号');
          } else {
            const why = ((r && r.code) || '') + ' ' + ((r && r.msg) || _t('common.unknownReason'));
            item.setAttribute('title', _t('dislike.syncFailTip', { why }));
            if (typeof showToast === 'function') showToast(_t('dislike.syncFail', { why }));
            console.log('[B站优化助手] 账号同步失败:', r);
          }
        }).catch((e) => console.log('[B站优化助手] 账号同步异常:', e && e.message));
      }
    });
    return wrap;
  }

  function insertVideoDislikeButton() {
    if (!settings || settings.enabled === false) return false;
    if (settings.showDislike === false) return false;
    if (!isVideoPage()) return false;
    const bar = document.querySelector('#arc_toolbar_report');
    if (!bar) return false;
    const wrap = bar.querySelector('.biliopt-dislike') && bar.querySelector('.biliopt-dislike').parentNode;
    const coin = bar.querySelector('.video-coin');
    const coinWrap = coin && (coin.closest ? coin.closest('.toolbar-left-item-wrap') : null);
    if (wrap) {
      // 已经插过：确保它还在「点赞」和「投币」之间
      if (coinWrap && wrap.nextSibling !== coinWrap) coinWrap.parentNode.insertBefore(wrap, coinWrap);
      return true;
    }
    const node = dislikeButtonNode();
    if (coinWrap && coinWrap.parentNode) {
      coinWrap.parentNode.insertBefore(node, coinWrap);
      return true;
    }
    const like = bar.querySelector('.video-like');
    const likeWrap = like && (like.closest ? like.closest('.toolbar-left-item-wrap') : null);
    if (likeWrap && likeWrap.parentNode) { likeWrap.parentNode.insertBefore(node, likeWrap.nextSibling); return true; }
    return false;
  }

  function scheduleDislikeButton() {
    [800, 1800, 3200, 6000].forEach(ms => setTimeout(() => {
      if (!insertVideoDislikeButton() && settings && settings.showDislike === false) {
        const old = document.querySelector('.biliopt-dislike');
        if (old) old.remove();
      }
      // 「读视频」跟随视频操作栏一起补位（分享右侧）；工具栏异步重绘时也能补回来
      try {
        const SD = window.BiliOptSubtitleDual;
        if (SD && typeof SD.ensureReadToolbar === 'function') SD.ensureReadToolbar();
      } catch (e) {}
    }, ms));
  }

  function route() {
    if (!settings.enabled) return;
    if (!isVideoPage()) { removeVideoTags(); removeInvalidCard(); }
    scheduleUid();
    scheduleDislikeButton();
    if (isHome()) initFeedWatcher();
    else if (isVideoPage()) {
      initVideoPage();
      // 打开了"相关推荐也过滤"时，视频页右栏也要过一遍。
      // B站右栏是异步渲染的，隔两档时间各扫一次比较稳
      if (settings.homeOptimize && settings.homeOptimize.relatedFilter) {
        setTimeout(processFeed, 800);
        setTimeout(processFeed, 2500);
      }
    } else if (isListPage()) {
      initListRestore();
    } else if (isFestivalPage()) {
      initFestivalLearn();
      // 活动页里的视频也要进语料：看满 10 秒记一次，和普通视频页同一套逻辑
      if (isLearnablePage()) recordTagsAfterDelay();
    }
  }

  // ============ 主页推荐流 ============
  let feedProcessed = new WeakSet();
  const hiddenCards = new Set();   // 记录被隐藏的卡片，设置改动时可恢复
  let feedObserver = null;
  let feedIntervalId = null;
  let feedClicksBound = false;
  let feedStarted = false;
  // 最近停留过的卡片 + 最近一次「不感兴趣」的目标，用于兜底定位和防重复学习
  let lastHoverCard = null;
  // 悬停时缓存卡片标题：点完图标后 B站 会把卡片换成「已不感兴趣」外壳，
  // 再去点弹层里的「内容不感兴趣」就取不到标题了（v1.5.2 兜底）
  let lastHoverInfo = null;
  // pointerdown / click 双阶段捕获，避免同一个手势学两次
  let gestureEl = null;
  let gestureAt = 0;
  const lastDislike = { title: '', at: 0 };

  function initFeedWatcher() {
    if (feedStarted) return;
    feedStarted = true;
    setTimeout(processFeed, 400);
    setTimeout(processFeed, 1200); // 二次兜底，处理延迟加载的卡片
    // 观察器 / 定时器 / 点击监听全局只建一次：
    // SPA 回到主页时 feedStarted 会被重置并再次调用本函数，若每次都新建，
    // 点击监听会越叠越多，同一个视频的标签权重就会被重复累加。
    if (!feedObserver) {
      feedObserver = new MutationObserver(() => debounce(processFeed, 300));
    }
    try { feedObserver.observe(document.body, { childList: true, subtree: true }); } catch (e) {}
    // 定时兜底：每3秒检查一次新卡片（应对虚拟滚动和React批量更新）
    if (!feedIntervalId) {
      feedIntervalId = setInterval(() => { if (settings && settings.enabled && isHome()) processFeed(); }, 3000);
    }
    if (!feedClicksBound) {
      feedClicksBound = true;
      bindFeedClicks();
    }
  }

  // 主页点击视频学习标签（点击即感兴趣）
  function bindFeedClicks() {
    document.addEventListener('click', (e) => {
      if (!settings || !settings.enabled) return;
      const link = e.target.closest('a[href*="/video/"]');
      if (!link) return;
      const card = findCardUnit(link);
      if (!card) return;
      const info = extractCardInfo(card);
      if (info && info.title) learnFromClick(info);
    }, true);
  }

  // ============ 「不感兴趣」点击捕获（全站） ============
  // v1.5.1：以前只在首页绑定，结果在视频页右栏、搜索页、热门页点「不感兴趣」
  // 完全没反应；首页的识别也只看 class。现在所有页面都绑一次，识别条件放宽到
  // class / aria-label / title / 文字，卡片定位和标题提取也都有兜底，
  // 每次捕获结果写进 storage.dislikeDebug，方便事后排查。
  const DISLIKE_DEBUG_LIMIT = 8;
  const CLICK_TRACE_LIMIT = 12;
  let dislikeCaptureBound = false;
  let contextLostNotified = false;
  let loadedVersion = '?';

  function bindDislikeCapture() {
    if (dislikeCaptureBound) return;
    dislikeCaptureBound = true;

    // 记录鼠标最近停留的卡片：B站部分菜单是挂到 body 上的（portal），
    // 点菜单里的「不感兴趣」时沿 DOM 上溯找不到卡片，用这里兜底。
    // 同时缓存标题快照——点完图标后卡片会被换成「已不感兴趣」外壳。
    document.addEventListener('mouseover', (e) => {
      const t = e.target;
      if (!t || !t.closest) return;
      const c = t.closest(DISLIKE_CARD_SELECTOR);
      if (!c) return;
      lastHoverCard = c;
      if (!lastHoverInfo || lastHoverInfo.el !== c) {
        const snap = extractCardInfo(c);
        lastHoverInfo = {
          el: c,
          title: (snap && snap.title) || '',
          bvid: (snap && snap.bvid) || '',
          at: Date.now()
        };
      }
    }, true);

    // 有些弹层在 pointerdown/mousedown 就执行动作并把节点删掉，等不到 click；
    // 两个阶段都捕获，同一个手势只处理一次。
    document.addEventListener('pointerdown', (e) => {
      if (e && e.button !== undefined && e.button !== 0) return;
      const hit = detectDislikeTarget(e && e.target);
      if (!hit) return;
      gestureEl = hit.el;
      gestureAt = Date.now();
      runDislikeCapture(hit, e);
    }, true);

    document.addEventListener('click', (e) => {
      if (!settings || !settings.enabled) return;
      const hit = detectDislikeTarget(e.target);
      if (!hit) { maybeLogUnrecognizedDislike(e); return; }
      if (sameElement(gestureEl, hit.el) && Date.now() - gestureAt < 1500) return;
      runDislikeCapture(hit, e);
    }, true);
  }

  // 点了带「不感兴趣」文字的元素却没匹配到入口时打一条日志，
  // 方便从控制台直接看出是选择器没覆盖到，而不是"什么都没发生"
  let lastUnrecognizedLog = 0;
  function maybeLogUnrecognizedDislike(e) {
    const now = Date.now();
    if (now - lastUnrecognizedLog < 2000) return;
    const t = e && e.target;
    if (!t) return;
    const txt = String(t.textContent || '').replace(/\s+/g, '');
    if (!txt || txt.length > 30 || !txt.includes('不感兴趣')) return;
    lastUnrecognizedLog = now;
    console.log('[B站优化助手] 看到「不感兴趣」文字但没匹配到入口:', describeEl(t));
  }

  function sameElement(a, b) {
    if (!a || !b) return false;
    if (a === b) return true;
    try {
      return (typeof a.contains === 'function' && a.contains(b)) ||
             (typeof b.contains === 'function' && b.contains(a));
    } catch (e) { return false; }
  }

  function runDislikeCapture(hit, e) {
    if (!settings || !settings.enabled) return;
    try {
      traceClick(e, hit);
      handleDislikeClick(hit, e);
    } catch (err) {
      pushDislikeDebug({ ok: false, reason: 'exception', err: String((err && err.message) || err) });
      console.warn('[B站优化助手] 不感兴趣处理异常:', err);
    }
  }

  // 识别「不感兴趣」入口。
  // 关键约束（v1.5.8）：点封面/标题是"打开视频"，绝不能学成不感兴趣；
  // 点完 B站 弹的确认条（不感兴趣 / 将减少此类内容推荐 / 撤销）也不是一次新操作，
  // 点里面的「撤销」应当撤销上一次学习——旧代码把整条确认条都当成图标入口，
  // 结果点一下确认条/撤销，就把"最近停留的那张卡片"当成新不感兴趣学进去。
  function isVisibleEl(el) {
    try {
      const r = el && el.getBoundingClientRect ? el.getBoundingClientRect() : null;
      return !!(r && r.width > 1 && r.height > 1);
    } catch (e) { return false; }
  }

  function detectDislikeTarget(target) {
    if (!target || !target.closest) return null;
    // 1) 点在视频链接上（封面/标题）= 打开视频
    if (target.closest('a[href*="/video/"]')) return null;

    // 2) 卡片右下角的「⋯（不感兴趣）」图标
    const icon = target.closest('.bili-video-card__info--no-interest');
    if (icon) return isVisibleEl(icon) ? { el: icon, kind: 'icon' } : null;

    // 3) 点完之后的确认条：本身不是新操作；点「撤销」要撤销上一次
    const toast = target.closest(
      '.bili-video-card__no-interest, .bili-video-card__no-interest--inner, ' +
      '.bili-video-card__no-interest--left, .bili-video-card__no-interest--right'
    );
    if (toast) {
      const undo = target.closest('.bili-video-card__no-interest--right') ||
        (String(target.textContent || '').replace(/\s+/g, '') === '撤销' ? target : null);
      return { el: toast, kind: undo ? 'undo' : 'toast' };
    }

    // 4) 文字按钮（视频页相关推荐、搜索页等）
    const el = target.closest('button, a, div, span, li, p');
    if (!el) return null;
    const text = (el.textContent || '').replace(/\s+/g, '');
    if (text === '内容不感兴趣' || text === '不感兴趣') {
      return { el, kind: 'text' };
    }
    return null;
  }

  function handleDislikeClick(hit) {
    // 点 B站 确认条里的「撤销」：撤销上一次学习，而不是再学一遍
    if (hit.kind === 'undo') {
      undoLastDislike();
      return;
    }
    // 确认条本身（"不感兴趣 / 将减少此类内容推荐"）只是提示，不是新操作
    if (hit.kind === 'toast') return;

    // 卡片定位：图标/文字入口优先用它所在的卡片；
    // 只有 portal 到 body 上的文字入口才退回"最近停留的卡片"。
    // 不再按屏幕距离猜卡片——猜错会把这卡片的不感兴趣记到旁边那张上。
    let card = findCardUnit(hit.el);
    const fromPanel = isDislikePanel(hit.el);
    if (!card && (hit.kind === 'text' || fromPanel) && lastHoverCard && lastHoverCard.isConnected) {
      card = lastHoverCard;
    }
    if (!card && (hit.kind === 'text' || fromPanel)) {
      card = findCardByProximity(hit.el);
    }
    let info = card ? extractCardInfo(card) : null;
    const now = Date.now();

    // 点的是弹层里的「内容不感兴趣」时，卡片已经被换成「已不感兴趣」外壳，
    // 标题/链接都没了，退回鼠标停留卡片时缓存的快照。
    if ((!info || !info.title || looksLikeStats(info.title)) && fromPanel &&
        lastHoverInfo && lastHoverInfo.title && now - lastHoverInfo.at < 120000) {
      info = {
        title: lastHoverInfo.title,
        bvid: lastHoverInfo.bvid,
        authorName: '', authorMid: '', angle: '', tname: '',
        url: lastHoverInfo.bvid ? 'https://www.bilibili.com/video/' + lastHoverInfo.bvid : ''
      };
      card = lastHoverInfo.el || card;
    }

    if (!info || !info.title || looksLikeStats(info.title)) {
      pushDislikeDebug({
        ok: false,
        reason: card ? 'no-title' : 'no-card',
        kind: hit.kind,
        el: describeEl(hit.el)
      });
      console.log('[B站优化助手] 捕获了不感兴趣点击，但没认出卡片标题，已跳过:', describeEl(hit.el));
      showToast(_t('dislike.noCardTitle'));
      return;
    }
    // 同一条视频短时间内只学一次：
    //   图标按钮 → 弹层「内容不感兴趣」→ 确认条文字，一次操作会派发多次点击
    const dedupeWindow = fromPanel ? 30000 : 5000;
    if (lastDislike.title === info.title && now - lastDislike.at < dedupeWindow) return;
    lastDislike.title = info.title;
    lastDislike.at = now;
    console.log('[B站优化助手] 捕获不感兴趣:', info.title, hit.kind === 'icon' ? '(图标按钮)' : '(文字按钮)');

    const before = Array.isArray(settings.dislikedTitles) ? settings.dislikedTitles.length : 0;
    learnDislike(info);
    const after = Array.isArray(settings.dislikedTitles) ? settings.dislikedTitles.length : 0;
    pushDislikeDebug({
      ok: after > before,
      reason: after > before ? 'learned' : 'blocked',
      kind: hit.kind,
      title: String(info.title).slice(0, 60),
      bvid: info.bvid || ''
    });

    // 只在本页确实要过滤推荐时才重扫
    if (isHome()) {
      setTimeout(processFeed, 100);
      setTimeout(processFeed, 800); // 二次兜底，处理B站新加载的推荐
    }
  }

  // 卡片定位兜底：向上找"只包含一个视频链接"的最近祖先
  function findCardByProximity(el) {
    let n = el;
    for (let i = 0; i < 12 && n && n !== document.body; i++) {
      if (n.querySelectorAll) {
        const links = n.querySelectorAll('a[href*="/video/"]');
        if (links.length === 1) return n;
        if (links.length > 1) return null;
      }
      n = n.parentElement;
    }
    return null;
  }

  // 是否是「不感兴趣」弹层（B站把它 portal 到 body 上，不在卡片里）
  function isDislikePanel(el) {
    let n = el;
    for (let i = 0; i < 6 && n && n !== document.body; i++) {
      const cls = (n.className && typeof n.className === 'string') ? n.className : '';
      if (/no-interest-panel|dislike-panel|nointerest-panel/i.test(cls)) return true;
      n = n.parentElement;
    }
    return false;
  }

  // 最后兜底：按屏幕距离找最近的卡片（弹层离卡片很近）
  // v1.5.8 起不再用于不感兴趣：按距离猜会把 A 卡片的不感兴趣记到 B 卡片上。
  // 保留函数只是为了老版本调试脚本还能调用，逻辑里已无引用。
  function findNearestCard(el) {
    try {
      if (!el || !el.getBoundingClientRect) return null;
      const r = el.getBoundingClientRect();
      if (!r || !r.width || !r.height) return null;
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      let best = null;
      let bestD = 900;
      const list = document.querySelectorAll(DISLIKE_CARD_SELECTOR) || [];
      for (const c of list) {
        const cr = c.getBoundingClientRect();
        if (!cr || !cr.width || !cr.height) continue;
        const d = Math.hypot(cr.left + cr.width / 2 - cx, cr.top + cr.height / 2 - cy);
        if (d < bestD) { bestD = d; best = c; }
      }
      return best;
    } catch (e) { return null; }
  }

  function describeEl(el) {
    if (!el) return '';
    const cls = (el.className && typeof el.className === 'string') ? el.className.slice(0, 60) : el.tagName;
    const text = (el.textContent || '').replace(/\s+/g, '').slice(0, 30);
    return cls + ' | ' + text;
  }

  // 诊断：只记录"卡片区域内、又不是点视频本身"的点击，正常浏览不会写
  function traceClick(e, hit) {
    const t = e.target;
    if (!t || !t.closest) return;
    if (t.closest('a[href*="/video/"]')) return;
    if (!t.closest(DISLIKE_CARD_SELECTOR)) return;
    const path = (e.composedPath ? e.composedPath() : []).slice(0, 3)
      .map(n => (n && n.tagName)
        ? n.tagName.toLowerCase() + (typeof n.className === 'string' && n.className ? '.' + n.className.split(/\s+/).slice(0, 2).join('.') : '')
        : '?')
      .join(' > ');
    pushDebug('clickTrace', CLICK_TRACE_LIMIT, {
      hit: !!hit,
      kind: hit ? hit.kind : '',
      el: describeEl(t),
      path
    });
  }

  function pushDislikeDebug(entry) {
    pushDebug('dislikeDebug', DISLIKE_DEBUG_LIMIT, entry);
  }

  function pushDebug(key, limit, entry) {
    try {
      chrome.storage.local.get(key, (r) => {
        const list = (r && Array.isArray(r[key])) ? r[key] : [];
        list.push(Object.assign({ t: Date.now(), page: location.pathname }, entry));
        chrome.storage.local.set({ [key]: list.slice(-limit) });
      });
    } catch (err) { /* 扩展上下文失效时忽略 */ }
  }

  // 记录每次页面加载时实际生效的版本，事后能确认"这一页跑的是哪个版本"
  function pushBootLog() {
    try {
      pushDebug('bootLog', 12, {
        ver: loadedVersion,
        href: location.pathname + String(location.search || '').slice(0, 30)
      });
    } catch (e) {}
  }

  // 扩展被重新加载后，已经打开的页面里旧的 content script 会失去 chrome.runtime，
  // 这时点「不感兴趣」既不会报错也不会保存，用户只会觉得"没反应"。
  // 每 5 秒检查一次，失效时说明"是哪一页、跑了多久"，并给出可点击的刷新提示条。
  function watchExtensionContext() {
    try {
      const timer = setInterval(() => {
        let alive = false;
        try { alive = !!(chrome && chrome.runtime && chrome.runtime.id); } catch (e) { alive = false; }
        if (alive || contextLostNotified) return;
        try { clearInterval(timer); } catch (e) {}
        reportContextLost();
      }, 5000);
    } catch (e) { /* 无法定时检查时忽略 */ }
  }

  // 当前文档是什么时候加载的（用 performance.now 反推，bfcache 恢复的页面也能看出来）
  function pageLoadedAtMs() {
    try {
      const elapsed = (typeof performance !== 'undefined' && performance.now) ? performance.now() : 0;
      const at = Date.now() - Math.round(elapsed);
      // performance.now 不是"从页面开始计时"的实现（比如测试桩）时，宁可说未知
      return at > 1e12 ? at : 0;
    } catch (e) { return 0; }
  }

  function reportContextLost() {
    if (contextLostNotified) return;
    contextLostNotified = true;
    const at = pageLoadedAtMs();
    const age = at ? Math.max(0, Math.round((Date.now() - at) / 1000)) : null;
    const where = location.pathname + String(location.search || '').slice(0, 40);
    let when = '未知';
    try { if (at) when = new Date(at).toLocaleTimeString('zh-CN', { hour12: false }); } catch (e) {}
    const detail = '本页 ' + where + '，页面加载于 ' + when + (age === null ? '' : '，已运行 ' + age + ' 秒');
    const msg = '[B站优化助手] 扩展上下文已失效（' + detail + '）。' +
      '这说明扩展是在这一页加载之后被重新加载的，本页的旧脚本已经存不了任何设置；' +
      '刷新本页即可恢复。注意：每次重载扩展后，所有当时开着的 B站 标签页都要各自刷新一次。';
    try { console.warn(msg); } catch (e) {}
    markPanelStale();
    showReloadBanner();
  }

  // 面板上标注"需刷新"，避免把旧面板的版本号当成扩展当前的版本
  function markPanelStale() {
    try {
      const verEl = document.querySelector('.biliopt-panel-ver');
      if (!verEl) return;
      verEl.textContent = _t('panel.staleVer', { ver: loadedVersion });
      verEl.style.color = '#ff5252';
    } catch (e) {}
  }

  // 20 秒的刷新提示条：比 2.4 秒的 toast 更难错过，点一下直接刷新
  function showReloadBanner() {
    try {
      if (document.getElementById('biliopt-reload-banner')) return;
      const bar = document.createElement('div');
      bar.id = 'biliopt-reload-banner';
      bar.textContent = _t('banner.reload');
      bar.style.cssText = 'position:fixed;left:50%;top:16px;transform:translateX(-50%);' +
        'z-index:2147483647;background:#ff5252;color:#fff;font-size:14px;line-height:1.4;' +
        'padding:10px 16px;border-radius:8px;cursor:pointer;user-select:none;' +
        'box-shadow:0 6px 20px rgba(0,0,0,.3);';
      bar.addEventListener('click', () => { try { location.reload(); } catch (e) {} });
      (document.body || document.documentElement).appendChild(bar);
      bar._hideTimer = setTimeout(() => { try { bar.remove(); } catch (e) {} }, 20000);
    } catch (e) { /* 页面 DOM 不可用时忽略 */ }
  }

  // 非主页（搜索页/空间页/番剧页）点击视频也算兴趣，补上主页之外的学习入口
  let globalClickLearnBound = false;
  function initGlobalClickLearn() {
    if (globalClickLearnBound) return;
    globalClickLearnBound = true;
    document.addEventListener('click', (e) => {
      if (!settings || !settings.enabled || isHome()) return;
      const link = e.target.closest('a[href*="/video/"], a[href*="/bangumi/play/"]');
      if (!link) return;
      const raw = (link.getAttribute('title') || link.textContent || '').trim().replace(/\s+/g, ' ');
      if (!raw || raw.length > 80) return;
      learnFromClick({ title: raw, angle: '' });
      // 番剧名本身就是长期兴趣标签，权重+3
      const href = link.getAttribute('href') || '';
      if (/\/bangumi\/(play|media)\//.test(href)) {
        const name = raw.replace(/[《》【】「」\s]/g, '').slice(0, 20);
        if (name.length >= 2) {
          addLearnedCount(name, 3);
          cleanLearnedTags();
          safeSendMessage({ type: 'saveSettings', settings: { learnedTags: settings.learnedTags } }).catch(() => {});
          console.log('[B站优化助手] 已学习番剧标签:', name);
        }
      }
    }, true);
  }

  // 学习库不设上限：只过滤噪声，学到的有效标签全部保留
  const LEARN_NOISE_EXACT = new Set([
    'cc', '转转', '更多', '展开', '收起', '推荐', '热门', '排行榜', '广告',
    '登录', '注册', '下载', '返回', '上一页', '下一页', '播放量', '时长',
    '投稿', '创作中心', '个人中心',
    // UI 文案 / 统计栏用语（这里独立成表，不依赖后面才定义的常量）
    '不感兴趣', '点赞', '投币', '收藏', '分享', '稍后再看', '举报', '播放',
    '弹幕', '评论', '转发', '关注', '粉丝', '分钟', '小时', '秒', '首页'
  ].map(x => String(x).toLowerCase()));
  const LEARN_SHORT_OK = new Set(['mv', 'amv', 'mad', 'op', 'ed', 'cg', 'ai', '3d', '2d',
    'mmd', 'vrc', 'acg', 'dj', 'ps', 'ns', 'rpg', 'fps', 'pc']);
  const LEARN_NOISE_PATTERNS = [
    /^发现《/, /强烈推荐/, /^更多/, /^查看/, /^点击/, /^展开/, /^收起/,
    /^登录/, /^注册/, /^下载/, /^打开/, /^播放/, /^暂停/, /^收藏/, /^点赞/,
    /^投币/, /^分享/, /^关注/, /^评论/, /^弹幕/, /^发送/, /^举报/, /^设置/,
    /^反馈/, /^投稿/, /P\d+$/i, /^\d+$/, /^[\s\p{P}\p{S}]+$/u
  ];

  function isNoiseLearnedTag(raw) {
    const t = String(raw == null ? '' : raw).trim();
    if (t.length < 2 || t.length > 20) return true;
    const lower = t.toLowerCase();
    if (LEARN_NOISE_EXACT.has(lower)) return true;
    // 1~2 个纯字母/数字的短串，除白名单外都当噪声（如 cc、p1）
    if (/^[a-z0-9]{1,2}$/i.test(t) && !LEARN_SHORT_OK.has(lower)) return true;
    if (LEARN_NOISE_PATTERNS.some(re => re.test(t))) return true;
    return false;
  }

  function cleanLearnedTags() {
    if (!settings.learnedTags || typeof settings.learnedTags !== 'object') {
      settings.learnedTags = {};
      return 0;
    }
    let removed = 0;
    Object.keys(settings.learnedTags).forEach(k => {
      if (isNoiseLearnedTag(k)) {
        delete settings.learnedTags[k];
        removed++;
      }
    });
    return removed;
  }

  // ============ 学习次数（v1.6.1） ============
  // 这里的数字表示"学过多少次"，不是权重，也不封顶：
  //   - 大小写不同、看起来一样的标签合并成一条，次数相加；
  //   - 学再多次也只累加，不设上限（之前误按权重封顶 10，已改回）。
  function learnedTagKey(raw) {
    return String(raw == null ? '' : raw).trim().toLowerCase();
  }

  // 找到已有的同名标签（大小写不敏感），没有就返回标准化后的新名字
  function learnedKeyFor(name) {
    const key = learnedTagKey(name);
    if (!key) return null;
    const tags = settings.learnedTags || {};
    for (const k of Object.keys(tags)) {
      if (learnedTagKey(k) === key) return k;
    }
    return String(name).trim().slice(0, 20);
  }

  function addLearnedCount(name, weight) {
    if (!settings.learnedTags || typeof settings.learnedTags !== 'object') settings.learnedTags = {};
    const key = learnedKeyFor(name);
    if (!key) return;
    const cur = Number(settings.learnedTags[key]) || 0;
    settings.learnedTags[key] = cur + (Number(weight) || 0);
  }

  // 合并"看起来完全一样"的标签（大小写/首尾空格不同），次数相加（无上限）；返回是否有变化
  function normalizeLearnedTags() {
    if (!settings.learnedTags || typeof settings.learnedTags !== 'object') {
      settings.learnedTags = {};
      return false;
    }
    const merged = new Map();   // key -> { name, count, best }
    for (const [k, v] of Object.entries(settings.learnedTags)) {
      const key = learnedTagKey(k);
      if (!key) continue;
      const name = String(k).trim().slice(0, 20);
      const count = Math.max(0, Math.round(Number(v) || 0));
      const hit = merged.get(key);
      if (hit) {
        // 显示名用次数更多的那种写法（mygo 4 > MyGO 3 就显示 mygo）
        if (count > hit.best) { hit.name = name; hit.best = count; }
        hit.count += count;
      } else {
        merged.set(key, { name, count, best: count });
      }
    }
    const out = {};
    for (const { name, count } of merged.values()) out[name] = count;
    const changed = JSON.stringify(out) !== JSON.stringify(settings.learnedTags);
    settings.learnedTags = out;
    return changed;
  }

  // 点击学习：从主页点击的视频标题中提取标签关键词
  // 点击学习：记录用户点击视频的动漫标签和分区名（用于兴趣分析和不喜欢标签的智能过滤）
  function learnFromClick(info) {
    // 探索位被点开 = 该簇的一次正反馈（UCB 的 clicks）
    try {
      const b = document.querySelector('.biliopt-explore-badge');
      if (b && b.dataset && b.dataset.cluster != null) noteExplore('click', b.dataset.cluster);
    } catch (e) { /* 上报失败不影响学习 */ }
    try {
      if (!settings.learnedTags) settings.learnedTags = {};
      // 1. 记录动漫相关标签（权重+2）
      const text = (info.title + ' ' + (info.angle || '')).toLowerCase();
      const hits = ANIME_KEYWORDS.filter(k => text.includes(k.toLowerCase()));
      hits.forEach(tag => {
        addLearnedCount(tag, 2);
      });
      // 2. 记录分区名（权重+1，用于判断不喜欢标签是否在观看历史中高频出现）
      if (info.tname && info.tname.trim()) {
        addLearnedCount(info.tname.trim(), 1);
      }
      // 3. 限制学习库规模（保留高频）
      cleanLearnedTags();
      safeSendMessage({ type: 'saveSettings', settings: { learnedTags: settings.learnedTags } }).catch(() => {});
      // 4. 兴趣聚类的弱正样本：点开一张卡片说明至少有点兴趣
      rememberInterested(info, 'click');
    } catch(e) {}
  }

  // ============ 真实 tag（B站接口） ============
  // 从标题猜主题词终归是猜。B站每期视频自带官方 tag，点"不感兴趣"时拉一次，
  // 学到的词准得多（"原神"就是"原神"，不用从标题里找括号）。
  // 只对当前这条视频请求一次，结果缓存起来，重复点不会重复请求。
  const VIDEO_TAG_CACHE_LIMIT = 300;

  function cachedTagsFor(info) {
    if (!info || !info.bvid) return null;
    const cache = settings.videoTags || {};
    const tags = cache[info.bvid];
    return Array.isArray(tags) && tags.length ? tags : null;
  }

  function rememberTags(bvid, tags) {
    if (!bvid || !tags || !tags.length) return;
    if (!settings.videoTags || typeof settings.videoTags !== 'object') settings.videoTags = {};
    settings.videoTags[bvid] = tags.slice(0, 12);
    const keys = Object.keys(settings.videoTags);
    if (keys.length > VIDEO_TAG_CACHE_LIMIT) {
      keys.slice(0, keys.length - VIDEO_TAG_CACHE_LIMIT).forEach(k => { delete settings.videoTags[k]; });
    }
  }

  function fetchTagsFor(bvid) {
    return safeSendMessage({ type: 'fetchVideoTags', bvid })
      .then((resp) => {
        if (!resp || !resp.ok || !Array.isArray(resp.tags)) return null;
        const tags = resp.tags.map(t => String(t == null ? '' : t).trim()).filter(Boolean).slice(0, 12);
        if (!tags.length) return null;
        rememberTags(bvid, tags);
        safeSendMessage({ type: 'saveSettings', settings: { videoTags: settings.videoTags } }).catch(() => {});
        return tags;
      })
      .catch(() => null);
  }

  // 不感兴趣学习：
  //  1) 学"主题词"，用来自动减少同类推荐（dislikeTopics / dislikeAuthors）
  //  2) 记录被不感兴趣的标题，积累后分析共同词，作为"建议屏蔽词"（不自动生效）
  // ============ 视频自带标签记录（v2.0.0） ============
  // 「不感兴趣学习」里除了从标题猜出来的主题词，还要能看到这条视频真正的标签：
  //   - B站：/x/tag/archive/tags 拿到的官方 tag（点不感兴趣时顺带请求一次）；
  //   - 标题里的 #话题#（B站的话题标签也是这个写法）。
  // 这些词只用于展示，不参与"同类抑制"（抑制仍然只认 dislikeTopics / dislikeAuthors），
  // 所以喜欢侧的词也照样记录——用户需要看到"我点不感兴趣的视频都带了什么标签"。
  // 标签记录不设上限（v1.6.6）。之前 120 → 400 条的条数上限都试过：
  // 表一满，新标签就会被挤掉，而「最近操作」里还写着它，
  // 表现就是"最近操作有、这个列表里没有"。现在只追加，永不淘汰。

  function extractHashtags(text) {
    const out = [];
    const s = String(text == null ? '' : text);
    const re = /#([\u4e00-\u9fa5A-Za-z0-9_\-]{2,20})#?/g;
    let m;
    while ((m = re.exec(s))) {
      const t = m[1].trim();
      if (t && !out.includes(t)) out.push(t);
      if (out.length >= 8) break;
    }
    return out;
  }

  // ============ 删掉的词不再自动学回来（v1.7.0） ============
  // 用户在设置页点 ✕ 删掉的词，会记进 deletedDislikeWords（词 -> 删除时间）。
  // 之后点「不感兴趣」时，同名标签/主题词不会再被自动加回两个列表——
  // 以前删了「司凤」，下次碰到带这个 tag 的视频又会被记回来，看着像"删不掉"。
  // 想反悔：设置页「已删除，不再自动学习」里点「恢复」，或在标签上点「＋」。
  function deletedWordKey(raw) {
    return String(raw == null ? '' : raw).trim().toLowerCase();
  }

  function isDeletedWord(word) {
    const key = deletedWordKey(word);
    if (!key) return false;
    const map = settings.deletedDislikeWords || {};
    return Object.keys(map).some(k => deletedWordKey(k) === key);
  }

  function markWordDeleted(word) {
    const name = String(word == null ? '' : word).trim();
    if (!name) return false;
    if (!settings.deletedDislikeWords || typeof settings.deletedDislikeWords !== 'object') {
      settings.deletedDislikeWords = {};
    }
    const key = deletedWordKey(name);
    const existing = Object.keys(settings.deletedDislikeWords).find(k => deletedWordKey(k) === key);
    settings.deletedDislikeWords[existing || name] = Date.now();
    return true;
  }

  function restoreDeletedWord(word) {
    const key = deletedWordKey(word);
    if (!key || !settings.deletedDislikeWords) return false;
    let hit = false;
    Object.keys(settings.deletedDislikeWords).forEach(k => {
      if (deletedWordKey(k) === key) { delete settings.deletedDislikeWords[k]; hit = true; }
    });
    return hit;
  }

  // 记录一条视频的标签。同一个标签（大小写不同也算）合并成一条、次数累加。
  // skip：这次操作里已经记过的标签，异步补拉 tag 时不要重复计数。
  function recordDislikeTags(tags, delta, skip) {
    if (!settings.dislikeTags || typeof settings.dislikeTags !== 'object') settings.dislikeTags = {};
    const skipKeys = new Set(Object.keys(skip || {}).map(k => k.toLowerCase()));
    const added = {};
    for (const raw of (tags || [])) {
      const t = String(raw == null ? '' : raw).trim().replace(/^#|#$/g, '');
      if (!t || t.length > 20) continue;
      if (!isUsableTag(t)) continue;
      if (skipKeys.has(t.toLowerCase())) continue;
      // 用户删过的词不再自动加回来（v1.7.0）
      if (isDeletedWord(t)) continue;
      const key = Object.keys(settings.dislikeTags).find(k => k.toLowerCase() === t.toLowerCase()) || t;
      settings.dislikeTags[key] = (Number(settings.dislikeTags[key]) || 0) + 1;
      added[key] = (added[key] || 0) + 1;
    }
    // 这里以前会按 400 条上限淘汰旧标签（同分留新的）。v1.6.6 起不设上限：
    // 宁可多存几百个词，也不要让刚记的标签在列表里消失。
    if (delta && typeof delta === 'object') {
      Object.entries(added).forEach(([k, w]) => { delta[k] = (delta[k] || 0) + w; });
    }
    return added;
  }

  function learnDislike(info) {
    if (!Array.isArray(settings.disTags)) settings.disTags = [];
    if (!Array.isArray(settings.titleBlockKeywords)) settings.titleBlockKeywords = [];
    if (!Array.isArray(settings.dislikedTitles)) settings.dislikedTitles = [];
    if (!Array.isArray(settings.suggestedKeywords)) settings.suggestedKeywords = [];
    if (!settings.dislikeTopics || typeof settings.dislikeTopics !== 'object') settings.dislikeTopics = {};
    if (!settings.dislikeAuthors || typeof settings.dislikeAuthors !== 'object') settings.dislikeAuthors = {};

    const title = (info.title || '').trim();
    // 标题为空或是UI文本时不记录
    if (!title || UI_TEXT_BLOCKLIST.some(ui => title === ui || title.startsWith(ui))) {
      showToast(_t('dislike.invalidTitle'));
      return [];
    }

    // 1. 记录标题（去重，最多保留20条）
    if (!settings.dislikedTitles.includes(title)) {
      settings.dislikedTitles.push(title);
      if (settings.dislikedTitles.length > 20) {
        settings.dislikedTitles = settings.dislikedTitles.slice(-20);
      }
    }

    // 2. 学主题词（同类推荐抑制依据）
    //    有 bvid 时再去拉一次真实 tag，回来后再补一轮学习——这条路径学到的词比从标题猜的准
    const res = learnDislikeTopics(title, info, cachedTagsFor(info));
    const learnedTopics = res.learned;
    const suggestedTopics = res.suggested || [];
    // 这次真的会隐藏同类吗？词条要够两次，而且不能是兴趣词
    const suppressActive = learnedTopics.some(k =>
      !isLikedTopic(k) && (settings.dislikeTopics[k] || 0) >= MIN_SUPPRESS_WEIGHT);
    const suggestNote = suggestedTopics.length
      ? _t('dislike.toast.overlap', { topics: suggestedTopics.slice(0, 2).join(_t('opt.recent.sep')) })
      : '';
    const learnedToast = (learnedTopics.length
      ? (suppressActive
          ? _t('dislike.toast.reduced', { topics: learnedTopics.slice(0, 3).join(_t('opt.recent.sep')) })
          : _t('dislike.toast.recordedOnce'))
      : '') + suggestNote;
    if (learnedTopics.length) {
      console.log('[B站优化助手] 不感兴趣学习到主题:', learnedTopics.join('、'));
    }
    if (suggestedTopics.length) {
      console.log('[B站优化助手] 与喜好重叠，只作建议（次数超过喜欢侧后自动生效）:', suggestedTopics.join('、'));
    }

    // 记录这次操作，供设置页撤销
    const action = pushRecentAction({
      kind: 'dislike',
      title: title,
      bvid: (info && info.bvid) || '',
      topics: res.delta.topics,
      authors: res.delta.authors,
      tags: res.delta.tags,
      fromTags: !!cachedTagsFor(info)
    });

    const persist = (extra) => {
      safeSendMessage({
        type: 'saveSettings',
        settings: Object.assign({
          dislikedTitles: settings.dislikedTitles,
          dislikeTopics: settings.dislikeTopics,
          dislikeTags: settings.dislikeTags,
          dislikeAuthors: settings.dislikeAuthors,
          suggestedKeywords: settings.suggestedKeywords,
          recentActions: settings.recentActions
        }, extra || {})
      }).catch(() => {});
    };

    // 1.5 异步补一次真实 tag（只在还没缓存过、且开关打开时）
    if (settings.useVideoTags !== false && info && info.bvid && !cachedTagsFor(info)) {
      fetchTagsFor(info.bvid).then((tags) => {
        if (!tags || !tags.length) return;
        const r2 = learnDislikeTopics(title, null, tags, { skipTags: action.tags });
        if (!r2.learned.length && !(r2.suggested || []).length) return;
        attachTagsToRecentAction(title, r2.delta);
        persist();
        if (r2.learned.length) {
          console.log('[B站优化助手] 用真实 tag 加深学习:', r2.learned.join('、'));
        }
        if ((r2.suggested || []).length) {
          console.log('[B站优化助手] 与喜好重叠，转为建议屏蔽:', r2.suggested.join('、'));
        }
      }).catch(() => {});
    }

    // 3. 积累不足3条时不做共同词分析，只给反馈
    if (settings.dislikedTitles.length < 3) {
      persist();
      showToast(learnedToast || _t('dislike.toast.countProgress', { n: settings.dislikedTitles.length }));
      return [];
    }

    // 4. 分析所有被不感兴趣标题的共同重叠关键词
    const commonKeywords = findCommonKeywords(settings.dislikedTitles);
    if (commonKeywords.length === 0) {
      persist();
      showToast(learnedToast || _t('dislike.toast.countTotal', { n: settings.dislikedTitles.length }));
      return [];
    }

    // 5. 只写入"建议词"，不写进 titleBlockKeywords
    const newKeywords = commonKeywords.filter(k =>
      !settings.suggestedKeywords.includes(k) && !settings.titleBlockKeywords.includes(k)
    );
    if (newKeywords.length > 0) {
      // 建议屏蔽词不设上限（v1.6.6）：只去重追加，不再截成 40 条
      settings.suggestedKeywords = [...new Set([...settings.suggestedKeywords, ...newKeywords])];
      persist({ suggestedKeywords: settings.suggestedKeywords });
      console.log('[B站优化助手] 重叠关键词分析(仅建议):', newKeywords, '| 被拉黑标题数:', settings.dislikedTitles.length);
      showToast(_t('dislike.toast.suggest', { kws: newKeywords.join(_t('opt.recent.sep')) }));
      return newKeywords;
    }

    persist();
    showToast(learnedToast || _t('dislike.toast.countTotal', { n: settings.dislikedTitles.length }));
    return [];
  }

  // ============ 不感兴趣 → 同类推荐抑制 ============
  // 只在标题上匹配；分区/UP 名太宽泛，容易误杀
  //
  // 两条保护（v1.5.4）：
  //   1) 兴趣保护：同一个词如果已经在「喜欢」侧积累权重（点了同类视频/收藏），
  //      说明这是兴趣词，不再拿来抑制。实测 4 次不感兴趣学出 28 个词，其中
  //      BanG Dream!（喜欢 27）、蔚蓝档案（喜欢 53）、无职转生（喜欢 18）全在里面，
  //      结果把用户真正爱看的内容一起隐藏了。
  //   2) 次数门槛：同一个词至少被不感兴趣两次（权重 4）才真的隐藏同类，
  //      单次点击只记录，不误杀整片分区。
  const LIKE_PROTECT_WEIGHT = 3;
  const MIN_SUPPRESS_WEIGHT = 4;

  const TOPIC_STOPWORDS = new Set([
    '视频', '合集', '全集', '完整版', '完整', '高清', '超清', '蓝光', '免费', '在线',
    '最新', '更新', '官方', '正版', '中文字幕', '字幕', '字幕组', '解说', '剪辑', '搬运',
    '预告', '花絮', '片段', '混剪', '盘点', '推荐', '排行', '十大', '必看', '年度',
    '第一季', '第二季', '第三季', '第四季', '大结局', '未删减', '抢先看', '会员版',
    '教程', '测评', '评测', '开箱', '攻略', '实况', '录播', '回放', '直播',
    '游戏', '动漫', '动画', '电影', '音乐', '综艺', '娱乐', '搞笑', '生活',
    '科技', '数码', '美食', '旅游', '体育', '财经', '时尚', '汽车', '日常', '记录',
    // 疑问/功能词：从两条标题里"共同出现"提取时最容易误学（实测学到过「为什么」）
    '为什么', '怎么', '如何', '什么', '这个', '那个', '可以', '没有', '就是', '不是',
    '这样', '那样', '一些', '已经', '还是', '你们', '我们', '他们', '自己', '真的',
    'vlog', 'the', 'and', 'for', 'with', 'this', 'that',
    // 英文标题里的固定套话：点两次「不感兴趣」就会凑够抑制权重，
    // 这些词一旦进词表会把一大片不相关的视频藏掉，直接当停用词
    'official', 'video', 'music', 'trailer', 'teaser', 'live', 'full', 'hd', 'uhd',
    'lyrics', 'audio', 'feat', 'ft', 'remix', 'cover', 'reaction', 'shorts',
    'subscribe', 'channel', 'episode', 'season', 'part', 'clip', 'mv', 'pv',
    '4k', '8k', '1080p', '720p', '2160p', '60fps', '120fps', 'hdr'
  ]);

  // 这个主题词是不是"用户喜欢的东西"：喜欢侧够高，而且仍然多于不感兴趣侧。
  // 只看 `like >= 3` 是不行的：视频页停留 10 秒就按 tag +3 记一次，
  // 被动看过一条就会被当成"喜欢"，之后再怎么点不感兴趣都进不了屏蔽（v1.6.3）。
  // 现在要求喜欢次数仍然压过不感兴趣次数，明确点得够多就会反过来生效。
  function isLikedTopic(k) {
    const like = (settings.learnedTags || {})[k] || 0;
    const dis = (settings.dislikeTopics || {})[k] || 0;
    return like >= LIKE_PROTECT_WEIGHT && like > dis;
  }

  // 把词放进「建议屏蔽」（设置页可逐条采纳/删除）。已存在返回 false。
  function addSuggestion(k) {
    if (!Array.isArray(settings.suggestedKeywords)) settings.suggestedKeywords = [];
    if (settings.suggestedKeywords.includes(k)) return false;
    // 删掉的词别再以"建议屏蔽词"的形式冒出来（v1.7.0）
    if (isDeletedWord(k)) return false;
    // v1.6.6 起不设上限（之前截成 40 条，词表一满新建议就进不来）
    settings.suggestedKeywords.push(k);
    return true;
  }

  // 清理历史数据：和兴趣冲突的词移到「建议屏蔽」由用户决定（不自动屏蔽）；
  // 停用词这类垃圾词直接删掉，不当建议。
  function pruneDislikeConflicts() {
    const topics = settings.dislikeTopics || {};
    const removed = [];
    const suggested = [];
    // 最近真的点过「不感兴趣」的词不能删：它们是"攒够次数就反过来生效"的证据，
    // 每次刷新都清掉的话，兴趣词永远到不了门槛（v1.6.3）
    const clicked = new Set();
    (settings.recentActions || []).forEach(a => {
      Object.keys((a && a.topics) || {}).forEach(k => clicked.add(k));
    });
    for (const k of Object.keys(topics)) {
      if (!isLikedTopic(k) && !isWeakTopic(k)) continue;
      if (clicked.has(k) && !isWeakTopic(k)) continue;
      delete topics[k];
      removed.push(k);
      if (!isWeakTopic(k) && addSuggestion(k)) suggested.push(k);
    }
    return { removed, suggested };
  }

  // 弱主题：集数、纯数字这类词在任何标题里都可能出现，不能拿来抑制
  function isWeakTopic(k) {
    const s = String(k || '').trim();
    if (!s) return true;
    if (/^第[一二三四五六七八九十百0-9]{1,3}[集期话回季章节]/.test(s)) return true;
    if (/^[0-9]+$/.test(s)) return true;
    if (TOPIC_STOPWORDS.has(s.toLowerCase())) return true;
    // "Official Video" / "Music Video"：整个括号都是套话时也算弱主题
    const words = s.toLowerCase().split(/[\s_\-/]+/).filter(Boolean);
    if (words.length > 1 && words.every(w => TOPIC_STOPWORDS.has(w))) return true;
    return false;
  }

  // 从单个标题里抽"高置信度"的主题（括号里的专名、英文型号）
  function extractStrongTopics(title) {
    const text = String(title || '');
    const out = new Set();
    let m;
    // 【原神】《三体》[Vlog]（合集）
    const bracketRe = /[【\[《（(]([^【】\[\]《》（）()]{2,14})[】\]》）)]/g;
    while ((m = bracketRe.exec(text))) {
      const t = m[1].trim();
      if (t.length >= 2 && t.length <= 14 && !isWeakTopic(t)) {
        out.add(t);
      }
    }
    // 英文/型号词：RTX4090、iPhone15、Galaxy
    (text.match(/[A-Za-z][A-Za-z0-9-]{3,18}/g) || []).forEach(w => {
      if (!isWeakTopic(w)) out.add(w);
    });
    return [...out].slice(0, 6);
  }

  // 从多条标题里找共同片段（出现于 ≥2 条，且过半），用于"两条同题材才生效"的稳妥抑制
  function commonTopics(titles) {
    const list = (titles || [])
      .map(t => String(t || '').replace(/[^\u4e00-\u9fa5A-Za-z0-9]/g, ''))
      .filter(t => t.length >= 3);
    if (list.length < 2) return [];

    const counts = new Map();
    for (const title of list) {
      const frags = new Set();
      for (let len = 3; len <= 5; len++) {
        for (let i = 0; i + len <= title.length; i++) {
          const frag = title.substring(i, i + len);
          if (!/[\u4e00-\u9fa5]/.test(frag)) continue;
          if (TOPIC_STOPWORDS.has(frag) || isWeakTopic(frag) || isNoiseLearnedTag(frag)) continue;
          frags.add(frag);
        }
      }
      for (const f of frags) counts.set(f, (counts.get(f) || 0) + 1);
    }

    const minTitles = Math.max(2, Math.ceil(list.length * 0.5));
    const sorted = [...counts.entries()]
      .filter(([, c]) => c >= minTitles)
      .sort((a, b) => b[0].length - a[0].length || b[1] - a[1]);

    const picked = [];
    for (const [frag] of sorted) {
      if (picked.some(p => p.includes(frag))) continue;  // 被更长的词包含
      picked.push(frag);
      if (picked.length >= 6) break;
    }
    return picked;
  }

  // 学习主题词。返回 { learned: [...], delta: { topics:{}, authors:{}, tags:{} } }
  // delta 是"这次到底加了哪些词、各加了多少"，撤销时要按它相减。
  // extraTags：来自 B站 API 的真实 tag（比从标题猜的准得多），权重更高。
  function learnDislikeTopics(title, info, extraTags, opts) {
    const learned = [];
    const suggested = [];
    const delta = { topics: {}, authors: {}, tags: {} };
    const add = (kw, weight) => {
      const k = String(kw || '').trim();
      if (k.length < 2 || k.length > 20) return;
      if (isWeakTopic(k)) return;
      if (learned.includes(k)) return;   // 同一个词不重复加权
      // 用户删过的词不再自动学回来（v1.7.0）
      if (isDeletedWord(k)) return;

      // 先记证据，再看要不要真的生效：
      // 兴趣词以前是"直接丢掉"，导致同一个词点多少次都停在建议列表里，
      // 永远学不会（v1.6.3）。现在照常累计不感兴趣次数，只有次数还低于
      // 喜欢侧时才不屏蔽——攒过兴趣次数后自动反过来生效。
      const like = Number((settings.learnedTags || {})[k]) || 0;
      settings.dislikeTopics[k] = (settings.dislikeTopics[k] || 0) + weight;
      delta.topics[k] = (delta.topics[k] || 0) + weight;
      if (like >= LIKE_PROTECT_WEIGHT && like > settings.dislikeTopics[k]) {
        // 喜欢侧还压着：不自动屏蔽、也不默认当成喜欢，只放进建议列表
        if (addSuggestion(k)) suggested.push(k);
        return;
      }
      learned.push(k);
    };

    // 1. 真实 tag 优先：一条就够，权重 2
    if (Array.isArray(extraTags)) {
      extraTags.forEach(t => {
        const tag = String(t || '').trim();
        if (tag.length < 2 || tag.length > 12) return;
        if (!isUsableTag(tag)) return;
        add(tag, 2);
      });
    }
    // 1.5 把这条视频的标签单独记一份（只展示，不参与抑制）。
    //     B站取官方 tag；没有官方 tag 时靠标题里的 #话题#。
    recordDislikeTags(extraTags || [], delta.tags, opts && opts.skipTags);
    // 官方 tag 和标题话题可能重名（如 tag「原神」+ #原神#），同一次操作只记一次
    recordDislikeTags(extractHashtags(title), delta.tags,
      Object.assign({}, (opts && opts.skipTags) || {}, delta.tags));

    // 2. 标题里的高置信度主题（括号专名、英文型号），权重 1
    extractStrongTopics(title).forEach(k => add(k, 1));
    // 3. 共同片段：只有在积累到第 2 条同类标题后才会产生
    commonTopics(settings.dislikedTitles).forEach(k => add(k, 1));

    // 同一 UP 被不感兴趣 2 次 → 减少其内容
    const authorKey = info && (info.authorMid || info.authorName);
    if (authorKey) {
      settings.dislikeAuthors[authorKey] = (settings.dislikeAuthors[authorKey] || 0) + 1;
      delta.authors[authorKey] = (delta.authors[authorKey] || 0) + 1;
    }

    // 词表不再做上限淘汰（v1.6.6）：不感兴趣词/UP 记录有几个存几个
    return { learned, suggested, delta };
  }

  // ============ 最近操作记录（可撤销） ============
  const RECENT_ACTION_LIMIT = 20;

  function pushRecentAction(action) {
    if (!Array.isArray(settings.recentActions)) settings.recentActions = [];
    action.id = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
    action.ts = Date.now();
    settings.recentActions.push(action);
    if (settings.recentActions.length > RECENT_ACTION_LIMIT) {
      settings.recentActions = settings.recentActions.slice(-RECENT_ACTION_LIMIT);
    }
    return action;
  }

  // 把 tags 的学习结果挂到最近一条同标题的记录上（B站接口是异步回来的）。
  // 注意要"累加"而不是覆盖：同一个词可能在第一次学习和 tag 学习里各加了权重，
  // 覆盖会让撤销时少减一次，留下残留。
  function attachTagsToRecentAction(title, delta) {
    if (!Array.isArray(settings.recentActions)) return;
    for (let i = settings.recentActions.length - 1; i >= 0; i--) {
      const a = settings.recentActions[i];
      if (a && a.kind === 'dislike' && a.title === title) {
        if (!a.topics || typeof a.topics !== 'object') a.topics = {};
        Object.entries(delta.topics || {}).forEach(([k, w]) => {
          a.topics[k] = (a.topics[k] || 0) + w;
        });
        if (!a.tags || typeof a.tags !== 'object') a.tags = {};
        Object.entries(delta.tags || {}).forEach(([k, w]) => {
          a.tags[k] = (a.tags[k] || 0) + w;
        });
        a.fromTags = true;
        return;
      }
    }
  }

  // 把一次记录加过的权重按原样减回去（减到 0 就删掉）
  function subtractAction(action) {
    if (!action) return;
    Object.entries(action.topics || {}).forEach(([k, w]) => {
      const next = (Number(settings.dislikeTopics[k]) || 0) - Number(w || 0);
      if (next > 0) settings.dislikeTopics[k] = next; else delete settings.dislikeTopics[k];
    });
    Object.entries(action.authors || {}).forEach(([k, w]) => {
      const next = (Number(settings.dislikeAuthors[k]) || 0) - Number(w || 0);
      if (next > 0) settings.dislikeAuthors[k] = next; else delete settings.dislikeAuthors[k];
    });
    Object.entries(action.tags || {}).forEach(([k, w]) => {
      const next = (Number(settings.dislikeTags[k]) || 0) - Number(w || 0);
      if (next > 0) settings.dislikeTags[k] = next; else delete settings.dislikeTags[k];
    });
    if (action.title && Array.isArray(settings.dislikedTitles)) {
      const i = settings.dislikedTitles.indexOf(action.title);
      if (i >= 0) settings.dislikedTitles.splice(i, 1);
    }
  }

  function persistDislikeState() {
    safeSendMessage({
      type: 'saveSettings',
      settings: {
        dislikeTopics: settings.dislikeTopics,
        dislikeTags: settings.dislikeTags,
        dislikeAuthors: settings.dislikeAuthors,
        recentActions: settings.recentActions,
        dislikedTitles: settings.dislikedTitles
      }
    }).catch(() => {});
  }

  // 点 B站 确认条上的「撤销」：撤销最近一次学习（不连带清别的记录）
  function undoLastDislike() {
    if (!Array.isArray(settings.recentActions)) settings.recentActions = [];
    for (let i = settings.recentActions.length - 1; i >= 0; i--) {
      const a = settings.recentActions[i];
      if (!a || a.kind !== 'dislike') continue;
      subtractAction(a);
      settings.recentActions.splice(i, 1);
      lastDislike.title = '';
      lastDislike.at = 0;
      persistDislikeState();
      showToast(_t('dislike.toast.undone'));
      pushDislikeDebug({ ok: true, reason: 'undo', kind: 'undo', title: String(a.title || '').slice(0, 60) });
      return true;
    }
    return false;
  }

  // 词表上限已全部取消（v1.6.6）：不感兴趣词、UP 记录、视频标签都只追加不淘汰。
  // 之前这里会把主题词截到 300 条、UP 记录截到 60 条，表一满新词就被挤掉，
  // 于是「最近操作」里列着的词在词表里找不着。

  // 命中的主题词（null = 不抑制）
  function matchSuppressedTopic(info) {
    if (!settings.dislikeSuppress) return null;
    const topics = settings.dislikeTopics || {};
    const keys = Object.keys(topics);
    if (!keys.length) return null;
    const title = normalizeForMatch(info.title);
    if (!title) return null;
    for (const k of keys) {
      if ((topics[k] || 0) < MIN_SUPPRESS_WEIGHT) continue;  // 单次点击只记录，不隐藏同类
      if (isLikedTopic(k)) continue;                        // 兴趣词不抑制
      const nk = normalizeForMatch(k);
      if (nk.length >= 2 && title.includes(nk)) return k;
    }
    return null;
  }

  function matchSuppressedAuthor(info) {
    if (!settings.dislikeSuppress) return false;
    const authors = settings.dislikeAuthors || {};
    const key = info.authorMid || info.authorName;
    return !!(key && (authors[key] || 0) >= 2);
  }

  // 从多个标题中提取共同重叠关键词（滑动窗口+频率统计）
  function findCommonKeywords(titles) {
    if (!titles || titles.length < 3) return [];

    // 清理标题：去除标点符号和特殊字符
    const cleanTitles = titles.map(t =>
      (t || '').replace(/[【】\[\]（）()《》""''""''，。！？、；：…—\s,.!?;:~·\-_|/\\]/g, '')
    ).filter(t => t.length >= 3);

    if (cleanTitles.length < 3) return [];

    // 提取所有3-5字片段，统计在多少个不同标题中出现
    const fragCount = {};  // {片段: 出现的标题数}
    const minLen = 3;
    const maxLen = 5;

    for (const title of cleanTitles) {
      const titleFrags = new Set();  // 每个标题内去重
      for (let len = minLen; len <= maxLen; len++) {
        for (let i = 0; i + len <= title.length; i++) {
          const frag = title.substring(i, i + len);
          // 必须包含中文，不是纯数字，不是UI文本
          if (/[一-龥]/.test(frag)
              && !/^\d+$/.test(frag)
              && !UI_TEXT_BLOCKLIST.some(ui => frag === ui || frag.startsWith(ui))) {
            titleFrags.add(frag);
          }
        }
      }
      // 统计该片段出现在多少个不同标题中
      for (const frag of titleFrags) {
        fragCount[frag] = (fragCount[frag] || 0) + 1;
      }
    }

    // 筛选：出现在>=60%的标题中（至少2个），且不是更长关键词的子串
    const threshold = Math.max(2, Math.ceil(cleanTitles.length * 0.6));
    let candidates = Object.entries(fragCount)
      .filter(([_, count]) => count >= threshold)
      .map(([frag, count]) => ({ frag, count, len: frag.length }))
      .sort((a, b) => b.len - a.len || b.count - a.count);  // 优先长词、高频

    // 移除是更长关键词子串的短词（避免重复，如"司凤版"已包含"司凤"）
    const result = [];
    for (const c of candidates) {
      // 检查是否是已选更长词的子串
      const isSubstring = result.some(r => r.len > c.len && r.frag.includes(c.frag));
      if (!isSubstring) {
        result.push(c);
      }
      if (result.length >= 5) break;  // 最多返回5个关键词
    }

    return result.map(r => r.frag);
  }

  // 临时提示（toast）
  function showToast(msg) {
    const existing = document.getElementById('biliopt-toast');
    if (existing) existing.remove();
    const toast = document.createElement('div');
    toast.id = 'biliopt-toast';
    toast.textContent = msg;
    toast.style.cssText = 'position:fixed;top:80px;left:50%;transform:translateX(-50%);' +
      'background:rgba(0,0,0,0.8);color:#fff;padding:10px 20px;border-radius:8px;' +
      'font-size:14px;z-index:999999;pointer-events:none;transition:opacity 0.3s;';
    document.body.appendChild(toast);
    setTimeout(() => { toast.style.opacity = '0'; }, 2000);
    setTimeout(() => { toast.remove(); }, 2400);
  }

  // 卡片容器类名
  const CARD_CLASS_SELECTOR = '.feed-card, .bili-video-card, .video-page-card, .recommended-swipe-card, .bili-grid-card, .card-box, [class*="video-card"], [class*="video-item"], [class*="feed-card"]';

  // 「不感兴趣」点击时用来定位卡片的容器。
  // 不能直接用 CARD_CLASS_SELECTOR：里面带 [class*="video-card"]，会把
  // .bili-video-card__info 这类内部元素也当成卡片，取到的"卡片"里没有标题。
  // UP 主头像悬浮小窗（含"他的视频"列表）不是推荐流，绝不能当成卡片过滤/打标。
  // B站这套浮层里也有一堆 a[href*="/video/"]，processFeed 按链接枚举时会顺手处理掉。
  // B站的浮层统一走 v-popover / popper，UP 主悬浮小窗、登录面板都是这套；
  // 这些容器里的 a[href*="/video/"] 属于浮层内容，不是推荐流。
  const HOVER_PANEL_SELECTOR = '[class*="user-profile"], [class*="hover-card"], [class*="avatar-card"], ' +
    '.bili-user-profile, .v-popover, .v-popover-wrap, .v-popover-content, [class*="popover"], ' +
    '[data-popper-placement], [data-biliopt-ignore]';

  function inHoverPanel(el) {
    try {
      return !!(el && el.closest && el.closest(HOVER_PANEL_SELECTOR));
    } catch (e) {
      return false;
    }
  }

  // v3.0.6：挂在 body 上的浮层（B站的 popover / popper）不是推荐流。
  // 用“直挂 body + fixed/absolute + z-index≥100”判定，不依赖具体类名。
  function inFloatingLayer(el) {
    try {
      if (typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') return false;
      let n = el, hops = 0;
      while (n && n !== document.body && hops < 12) {
        if (n.parentElement === document.body) {
          const cs = window.getComputedStyle(n);
          const z = parseInt(cs && cs.zIndex, 10) || 0;
          if (cs && (cs.position === 'fixed' || cs.position === 'absolute') && z >= 100) return true;
        }
        n = n.parentElement; hops++;
      }
    } catch (e) { /* 忽略 */ }
    return false;
  }

  const DISLIKE_CARD_SELECTOR = '.bili-video-card, .feed-card, .bili-grid-card, ' +
    '.video-page-card, .video-page-card-small, .card-box, [class*="video-item"]';

  // 统计元素内出现的不同视频ID数量（判断容器是不是"一个视频"）
  function countVideoIds(el) {
    const ids = new Set();
    el.querySelectorAll('a[href*="/video/"]').forEach(a => {
      const m = (a.getAttribute('href') || '').match(/\/video\/(BV[0-9A-Za-z]+|av\d+)/i);
      if (m) ids.add(m[1].toLowerCase());
    });
    return ids;
  }

  // 从任意节点向上找"恰好只含这一个视频"的最外层卡片容器
  function findCardUnit(anchor) {
    if (!anchor) return null;
    let unit = null;
    let el = anchor;
    for (let i = 0; i < 10 && el && el.parentElement && el.parentElement !== document.body; i++) {
      el = el.parentElement;
      if (!el.matches || !el.matches(CARD_CLASS_SELECTOR)) continue;
      const ids = countVideoIds(el);
      if (ids.size > 1) break;       // 再往上就是列表/多视频容器，停止
      if (ids.size === 1) unit = el; // 记录最外层单视频容器
    }
    return unit || (anchor.closest ? anchor.closest(CARD_CLASS_SELECTOR) : null);
  }

  // 本页是否在过滤范围内。
  // 默认只处理首页推荐流；视频页右栏的「相关推荐」要不要一起过滤由设置决定
  // （homeOptimize.relatedFilter，默认关）。以前任何页面调 processFeed 都会全页生效，
  // 在视频页/搜索页误触发时会连带隐藏掉一堆本来不该动的东西。
  function inFilterScope() {
    if (isHome()) return true;
    const ho = (settings && settings.homeOptimize) || {};
    return !!ho.relatedFilter;
  }

  // 选择器自检：连续扫很多次都认不出卡片，说明 B 站改了 class 名
  const feedScanStats = { scans: 0, found: 0, warned: false, lastPanelSync: 0 };

  // 增量处理：链接元素 → 它所属卡片的映射缓存。
  // 每次扫描都要为每个链接向上找卡片（最多 10 层 parent + matches + 统计视频数），
  // 主页滚动后页面里可能有几百个链接，这个开销比"判断要不要隐藏"本身大得多。
  // 缓存后，已经解过的链接只做一次 Map 命中；React 换掉节点时是新的元素，自然会重新解析。
  // 用 WeakMap，节点被回收时缓存自动消失，不需要手动清理。
  const linkUnitCache = new WeakMap();

  function resolveUnit(link) {
    const cached = linkUnitCache.get(link);
    if (cached && cached.isConnected) return cached;
    const unit = findCardUnit(link);
    if (unit) linkUnitCache.set(link, unit);
    return unit;
  }

  function processFeed() {
    if (!settings || !settings.enabled) return;
    if (!inFilterScope()) return;
    // 页签在后台时没必要扫描（B站也会停止渲染）
    if (document.hidden) return;
    // 以视频链接为入口枚举：一个视频 = 一个卡片，不会因容器嵌套误删其他视频
    const seen = new Set();
    let found = 0;
    document.querySelectorAll('a[href*="/video/"]').forEach(link => {
      if (inHoverPanel(link) || inFloatingLayer(link)) return;   // 浮层/悬浮小窗里的视频列表不参与过滤
      const m = (link.getAttribute('href') || '').match(/\/video\/(BV[0-9A-Za-z]+|av\d+)/i);
      if (!m) return;
      const id = m[1].toLowerCase();
      if (seen.has(id)) return;
      seen.add(id);
      const unit = resolveUnit(link);
      if (!unit) return;
      found++;
      processCard(unit, link);
    });
    // 清理已脱离DOM的隐藏记录，避免长时间浏览积累引用
    pruneHiddenCards();

    feedScanStats.scans++;
    feedScanStats.found += found;
    // 面板统计别每次扫描都重写 DOM（MutationObserver 触发很频繁）
    if (Date.now() - feedScanStats.lastPanelSync > 800) {
      feedScanStats.lastPanelSync = Date.now();
      updatePanelStats();
    }
    if (!feedScanStats.warned && feedScanStats.scans >= 10 && feedScanStats.found === 0) {
      const ho = settings.homeOptimize || {};
      const anyRuleOn = ho.hideBlack || ho.hideDis || ho.hideTitleBlock || settings.dislikeSuppress;
      if (anyRuleOn) {
        feedScanStats.warned = true;
        console.warn('[B站优化助手] 已扫描 ' + feedScanStats.scans + ' 次，一张视频卡片都没识别出来。' +
          '如果页面上确实有推荐卡片，说明 B 站改了卡片结构，需要更新 CARD_CLASS_SELECTOR。');
      }
    }
  }

  function processCard(card, link) {
    if (!settings || !settings.enabled) return;
    if (!card || !card.isConnected) return;
    // v3.0.8：浮层（UP 主悬浮小窗）里的卡片连打标都不做。
    // 往它的 Vue 节点里插 .biliopt-video-tag 会挤掉封面容器，缩图就空白了。
    if (inHoverPanel(card) || inFloatingLayer(card)) return;
    if (card.getAttribute('data-biliopt-hidden')) {
      // 已被隐藏但 B 站重新渲染把 display 冲掉了 → 重新压回去
      if (card.style.display !== 'none') {
        card.style.display = 'none';
        hiddenCards.add(card);
      }
      return;
    }
    if (feedProcessed.has(card)) return;

    const info = extractCardInfo(card, link);
    if (!info) return;
    const hasTitle = !!(info.title && info.title.trim());
    // 没有标题的卡片先不标记为已处理，等标题加载后再判定
    if (!hasTitle && !info.authorName) return;
    feedProcessed.add(card);

    const ho = settings.homeOptimize || {};
    // 这张卡片命中的喜欢标签及最高权重（权重 ≥4 时连视频真实 tag 也算）
    const fav = hasTitle ? favMatchWeight(info) : { weight: 0, tags: [], viaVideoTags: [] };

    // 1. 黑名单UP主 → 隐藏（不需要标题）
    if (ho.hideBlack && isBlacklisted(info)) {
      hideCard(card, 'black', info.authorName || info.authorMid || '');
      console.log('[B站优化助手] 隐藏(黑名单):', info.title || info.authorName || '(无标题)');
      return;
    }
    // 2. 不喜欢标签 → 隐藏（匹配标题+分区+UP主名）
    //    智能过滤：与喜欢标签冲突不屏蔽；在观看历史中高频出现不屏蔽
    if (hasTitle && ho.hideDis) {
      const matchedDis = matchTagsDetail(info, settings.disTags);
      if (matchedDis.length > 0 && shouldBlockDisTags(info, matchedDis)) {
        hideCard(card, 'dis', matchedDis.join('、'));
        console.log('[B站优化助手] 隐藏(不喜欢标签):', info.title, '| 匹配:', matchedDis);
        return;
      }
    }
    // 3. 点过「不感兴趣」的同类内容 → 隐藏
    //    主题词来自标题括号专名/英文词，以及两条以上标题的共同片段。
    //    和喜欢标签撞车时比权重（v1.6.9）：以前只要命中任何一个喜欢标签就一律保留，
    //    结果「生活记录 ×14」这种点过很多次的词，碰上 ×4 的喜欢标签就再也藏不掉。
    //    现在只有不感兴趣词权重**严格大于**喜欢权重时才隐藏；相等也保留，避免误杀。
    if (hasTitle && settings.dislikeSuppress) {
      const topic = matchSuppressedTopic(info);
      if (topic) {
        const topicWeight = Number((settings.dislikeTopics || {})[topic]) || 0;
        const favWeight = Number(fav.weight) || 0;
        if (topicWeight > favWeight) {
          hideCard(card, 'suppress', topic);
          console.log('[B站优化助手] 隐藏(不感兴趣同类):', info.title, '| 主题:', topic,
            '| 权重', topicWeight, '>', favWeight);
          return;
        }
        if (favWeight > 0) {
          console.log('[B站优化助手] 保留(喜欢权重更高):', info.title, '| 主题:', topic,
            '| 权重', topicWeight, '≤', favWeight);
        }
      }
      if (matchSuppressedAuthor(info) && fav.tags.length === 0) {
        hideCard(card, 'suppress', 'UP:' + (info.authorName || info.authorMid));
        console.log('[B站优化助手] 隐藏(不感兴趣UP):', info.title);
        return;
      }
    }
    // 4. 标题屏蔽关键词 → 隐藏（仅匹配标题）
    //    喜欢权重 ≥7 时保留：权重调高后，这类视频会更多地出现在首页
    if (hasTitle && ho.hideTitleBlock) {
      const kwHit = matchTitleKeywords(info, settings.titleBlockKeywords);
      if (kwHit && fav.weight < 7) {
        hideCard(card, 'titleblock', kwHit.raw);
        console.log('[B站优化助手] 隐藏(标题关键词:"' + kwHit.raw + '")', info.title);
        return;
      }
      if (kwHit && fav.weight >= 7) {
        console.log('[B站优化助手] 保留(喜欢权重 ' + fav.weight + ' ≥7，覆盖标题屏蔽):', info.title, '| 命中:', kwHit.raw);
      }
    }
    // 5. 动漫/番剧优先 + 喜欢标签 + 学习标签 → 标记
    if (hasTitle && !card.querySelector('.biliopt-badge')) {
      const isAnime = ho.animePriority && isAnimeCard(info);
      const favHit = ho.markFav && fav.tags.length > 0;
      const learnedHit = ho.markFav && matchLearnedTags(info);
      if (isAnime || favHit || learnedHit) {
        markCard(card, isAnime, favHit || learnedHit, fav.weight);
      }
    }
    // 6. 兴趣聚类 → 标记
    //    只加「🎯 兴趣 NN%」，不隐藏任何卡片：聚类是给用户看的画像，
    //    藏东西的事交给前面几步有明确词表的规则，误杀代价低得多。
    if (hasTitle && ho.markInterest !== false && interestAvailable()) {
      markInterestCard(card, info);
    }

    // 7. 探索：低分但属于"欠曝光的兴趣簇"时，给一个探索位（不隐藏任何东西）
    if (hasTitle && insightConf().explore > 0 && interestAvailable()) {
      const scored = interestScoreFor(info);
      if (scored && Number.isFinite(scored.cluster) && scored.cluster >= 0) {
        const lowish = typeof scored.score === 'number' ? scored.score < (settings.interestMinScore || 0.45) : false;
        if (lowish) markExploreCard(card, scored.score, scored.cluster);
      }
    }

    // 统计：识别成功即算扫描到；有没有挂上徽标决定"命中"
    feedMarkStats.scanned++;
    if (card.querySelector('.biliopt-badge, .biliopt-interest-badge')) feedMarkStats.marked++;
  }

  // UI文本黑名单：这些不是视频标题，提取到了也要丢弃
  const UI_TEXT_BLOCKLIST = ['不感兴趣', '点赞', '投币', '收藏', '分享', '稍后再看', '举报', '播放', '弹幕', '评论'];

  // 统计栏/单位类噪声词：这些不是内容标签，若被当成标签会命中几乎所有视频
  const MATCH_NOISE = ['播放', '弹幕', '收藏', '点赞', '投币', '转发', '评论', '关注', '粉丝',
    '分钟', '小时', '秒', '稍后再看', '不感兴趣', '分享', '举报', '首页'];

  // 判断取到的"标题"其实是播放量/时长之类的统计文本（如 "26.9万54405:32"）
  function looksLikeStats(t) {
    const s = String(t || '').trim();
    if (!s) return true;
    if (/^[\d.]+[万亿]?\d*[:：]?\d*$/.test(s)) return true;
    if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(s)) return true;
    if (/^[\d.]+[万亿]?\s*\d{1,2}:\d{2}(:\d{2})?$/.test(s)) return true;
    return false;
  }

  function extractCardInfo(card, anchorLink) {
    // 只匹配B站视频卡片的真实标题元素，避免宽泛选择器匹配到"不感兴趣"按钮等UI元素
    const titEl = card.querySelector(
      '.bili-video-card__info--tit, a.bili-video-card__info--tit, [class*="info--tit"]'
    );
    let title = titEl ? titEl.textContent.trim() : '';
    // 回退：直接用当前视频链接的 title 属性 / 链接文字（最可靠，且不会串到别的视频）
    if (!title && anchorLink) {
      title = (anchorLink.getAttribute('title') || anchorLink.textContent || '').trim();
    }
    // 回退：从卡片的 title 属性或 aria-label 获取（仅当主选择器没找到时）
    if (!title) {
      const titleAttr = card.getAttribute('title') || card.getAttribute('aria-label') || '';
      if (titleAttr) title = titleAttr.trim();
    }
    // 回退：从卡片内第一个带title属性的视频链接获取
    if (!title) {
      const firstLink = card.querySelector('a[href*="/video/"][title]');
      if (firstLink) title = firstLink.getAttribute('title').trim();
    }
    // 回退：卡片里任意视频链接的 title / 文字（部分页面没有 info--tit 类）
    if (!title) {
      const anyLink = card.querySelector('a[href*="/video/"]');
      if (anyLink) {
        const rawTitle = (anyLink.getAttribute('title') || anyLink.textContent || '').trim();
        if (rawTitle && !looksLikeStats(rawTitle)) title = rawTitle;
      }
    }
    // 过滤UI文本：如果提取到的是按钮文字，视为无标题
    if (title && UI_TEXT_BLOCKLIST.some(ui => title === ui || title.startsWith(ui))) {
      title = '';
    }

    const authorEl = card.querySelector(
      '.bili-video-card__info--owner, .bili-video-card__info--author a, a.bili-video-card__info--author, .up-name a, [class*="info--owner"], [class*="author"] a'
    );
    let authorName = '';
    let authorMid = '';
    if (authorEl) {
      authorName = authorEl.textContent.trim();
      const href = authorEl.href || '';
      const m = href.match(/space\.bilibili\.com\/(\d+)/);
      if (m) authorMid = m[1];
    }

    // 新版首页把「番剧/独家」角标换到别的容器里了，多认几个类名
    const angleEl = card.querySelector(
      '.bili-video-card__stats--angle, [class*="angle"], [class*="badge"], [class*="corner"]'
    );
    const angle = angleEl ? angleEl.textContent.trim() : '';

    // 分区标签（B站卡片底部的分区名，如"游戏""动画""知识"）
    const tnameEl = card.querySelector(
      '.bili-video-card__info--tname, [class*="tname"]'
    );
    let tname = tnameEl ? tnameEl.textContent.trim() : '';
    // 分区名里混进播放量/时长时丢掉，避免把"播放""分钟"当标签匹配
    if (/\d/.test(tname) || tname.length > 12) tname = '';

    const linkEl = card.querySelector('a[href*="/video/"]');
    const url = linkEl ? linkEl.href : '';
    // bvid 用于按需拉取官方 tag（见 fetchTagsFor）
    const bvMatch = String(url || '').match(/\/video\/(BV[0-9A-Za-z]+)/i);

    const avMatch = String(url || '').match(/\/video\/av(\d+)/i) || (typeof location !== 'undefined' ? String(location.href).match(/\/video\/av(\d+)/i) : null);
    return { title, authorName, authorMid, angle, tname, url, bvid: bvMatch ? bvMatch[1] : '', aid: avMatch ? avMatch[1] : '' };
  }

  // 归一化昵称：去掉首尾空白、零宽字符，统一大小写
  function normalizeName(s) {
    return String(s == null ? '' : s)
      .replace(/[\u200b-\u200f\u202a-\u202e\ufeff]/g, '')
      .trim()
      .toLowerCase();
  }

  function isBlacklisted(info) {
    if (info.authorMid && blacklist.mids.has(String(info.authorMid))) return true;
    if (!info.authorName) return false;
    const name = normalizeName(info.authorName);
    if (!name) return false;
    if (blacklist.names.has(info.authorName.trim())) return true;
    // 只做精确匹配（归一化后）。
    // 旧版还做了"昵称是作者名子串"的宽松匹配（长度≥3 即命中），
    // 结果黑名单里的「小电视」会把「小电视研究所」「小电视观察室」一起藏掉，
    // 误伤面比收益大得多。B站接口同步下来的黑名单本身带 mid，精确匹配足够。
    for (const n of blacklist.names) {
      if (normalizeName(n) === name) return true;
    }
    return false;
  }

  const ANIME_KEYWORDS = [
    // === 通用ACG ===
    '动画', '番剧', '动漫', '漫画', '漫改', '新番', '剧场版', '二次元', '补番', '追番', '完结番',
    '一月新番', '四月新番', '七月新番', '十月新番', '国创', '国漫', '国产动画',
    // === 二游 ===
    '原神', '崩坏', '崩铁', '星穹铁道', '绝区零', '明日方舟', '蔚蓝档案', '碧蓝档案',
    '公主连结', '命运冠位指定', '阴阳师', '无期迷途', '深空之眼', '战双帕弥什', '鸣潮', '幻塔',
    '白夜极光', '第七史诗', '碧蓝航线', '少女前线', '云图计划', '重返未来', '赛马娘', '偶像大师',
    '世界计划', 'bangdream', '邦邦', 'lovelive', '虹咲',
    // === 热门番剧 ===
    '鬼灭', '进击的巨人', '咒术回战', '间谍过家家', '电锯人', '链锯人', '葬送的芙莉莲', '芙莉莲',
    '药屋少女', '迷宫饭', '我推的孩子', '推子', '孤独摇滚', '波奇', '莉可丽丝', '街角魔族',
    '异世界', '转生', '史莱姆', '骨王', 'overlord', '从零开始', '命运石之门', '石头门',
    '化物语', '物语系列', '忍野忍', '斧乃木', '战场原', '魔法少女小圆', '圆神', '晓美焰',
    'clannad', 'key社', '京阿尼', '京都动画', '型月', 'fate', '远坂凛', '空之境界', '两仪式',
    '月姬', '魔法使之夜', '败犬女主', '八奈见', '杏菜',
    // === 番剧类型 ===
    '日常番', '搞笑番', '治愈番', '热血番', '恋爱番', '校园番', '机战番', '悬疑番', '奇幻番',
    '百合番', '运动番', '音乐番', '偶像番', '异世界番', '转生番', '漫改番', '轻改番', '原创番',
    '泡面番',
    // === ACG周边 ===
    '手办', '景品', '粘土人', '寿屋', '拼装模型', '高达', 'gunpla', 'cosplay', '漫展', 'comicup',
    'bilibiliworld', '声优', '配音', '早见沙织', '花泽香菜', '水濑祈', '小仓唯', '东山奈央',
    '佐仓绫音', '钉宫理惠', '能登麻美子', '坂本真绫', '梶裕贵', '神谷浩史', '宫野真守', '松冈祯丞',
    // === 音声/Vocaloid ===
    'niconico', '唱见', '舞见', 'mikumikudance', '初音', 'miku', 'vocaloid', '术力口',
    '洛天依', '天依', '乐正绫', '言和',
    // === Galgame ===
    'galgame', '视觉小说', '文字冒险',
    // === 游戏（ACG向）===
    '任天堂', 'switch', '塞尔达', '宝可梦', '口袋妖怪', '皮卡丘', 'playstation', 'xbox', 'steam', '独立游戏'
  ];
  function isAnimeCard(info) {
    // 只匹配标题+分区角标+分区名，不匹配 URL（避免 BV/AV 等ID误匹配）
    const text = (info.title + ' ' + info.angle + ' ' + (info.tname || '')).toLowerCase();
    // 关键词至少3个字符，避免2字母缩写误匹配
    const hit = ANIME_KEYWORDS.find(k => k.length >= 3 && text.includes(k.toLowerCase()));
    if (hit) {
      console.log('[B站优化助手] 番剧优先匹配:', hit, '| 标题:', info.title);
    }
    return !!hit;
  }

  // 标签是否可用：过滤空值、单字符、纯数字、统计栏噪声词
  function isUsableTag(t) {
    const kw = String(t == null ? '' : t).trim().toLowerCase();
    if (kw.length < 2) return false;
    if (/^\d+$/.test(kw)) return false;
    if (MATCH_NOISE.includes(kw)) return false;
    return true;
  }

  function matchTags(info, tags) {
    if (!Array.isArray(tags) || !tags.length) return false;
    // 匹配范围：标题 + 分区角标 + 分区标签 + UP主名（四重匹配，不含URL）
    const text = ((info.title || '') + ' ' + (info.angle || '') + ' ' + (info.tname || '') + ' ' + (info.authorName || '')).toLowerCase();
    // 关键词至少2个字符，避免单字符高频词（如"的""了"）误杀
    return tags.some(t => isUsableTag(t) && text.includes(String(t).trim().toLowerCase()));
  }

  // 返回匹配到的具体标签列表（用于智能过滤判断）
  function matchTagsDetail(info, tags) {
    if (!Array.isArray(tags) || !tags.length) return [];
    const text = ((info.title || '') + ' ' + (info.angle || '') + ' ' + (info.tname || '') + ' ' + (info.authorName || '')).toLowerCase();
    const matched = [];
    for (const t of tags) {
      if (!isUsableTag(t)) continue;
      if (text.includes(String(t).trim().toLowerCase())) matched.push(t);
    }
    return matched;
  }

  // ============ 喜欢标签权重（v1.6.0） ============
  // 每个「喜欢的标签」有 1-10 的权重，权重越高，首页上这类视频越容易被认出来并保留：
  //   - 权重 ≥ 4：视频真实 tag 命中也算（不只标题/分区/UP主名），标记与保护都生效；
  //   - 权重 ≥ 7：即使标题命中「屏蔽关键词」也保留（喜欢优先，覆盖这条自动过滤）；
  //   - 权重 1-3：只按标题/分区/UP主名匹配，且不覆盖屏蔽词。
  // 这样把某个喜欢标签的权重调高，首页上含该标签的视频会"略微变多"（少被隐藏、多被打标）。
  const FAV_WEIGHT_DEFAULT = 4;
  const FAV_WEIGHT_MAX = 10;

  function favWeightOf(tag) {
    const key = String(tag == null ? '' : tag).trim().toLowerCase();
    if (!key) return 0;
    const map = (settings && settings.favWeights) || {};
    for (const [k, v] of Object.entries(map)) {
      if (String(k).trim().toLowerCase() !== key) continue;
      const n = Math.round(Number(v));
      return Number.isFinite(n) && n > 0 ? Math.min(FAV_WEIGHT_MAX, Math.max(1, n)) : FAV_WEIGHT_DEFAULT;
    }
    return FAV_WEIGHT_DEFAULT;
  }

  // 这张卡片命中哪些喜欢标签、其中最高的权重是多少
  function favMatchWeight(info) {
    const tags = (settings && Array.isArray(settings.favTags)) ? settings.favTags : [];
    if (!tags.length || !info) return { weight: 0, tags: [], viaVideoTags: [] };
    const matched = new Set(matchTagsDetail(info, tags));
    // 权重 ≥4 的标签，额外认视频真实 tag（仅限已经缓存过 tag 的视频）
    const viaVideoTags = [];
    const cache = settings.videoTags || {};
    const vt = info.bvid ? cache[info.bvid] : null;
    if (Array.isArray(vt) && vt.length) {
      const text = vt.join(' ').toLowerCase();
      tags.forEach(t => {
        if (!isUsableTag(t) || matched.has(t)) return;
        if (favWeightOf(t) < 4) return;
        if (text.includes(String(t).trim().toLowerCase())) {
          matched.add(t);
          viaVideoTags.push(t);
        }
      });
    }
    let weight = 0;
    matched.forEach(t => { weight = Math.max(weight, favWeightOf(t)); });
    return { weight, tags: [...matched], viaVideoTags };
  }

  // 智能判断：不喜欢标签是否应该屏蔽
  // 规则1：如果匹配到的不喜欢标签同时也是喜欢标签 → 不屏蔽
  // 规则2：如果匹配到的不喜欢标签在用户观看历史中高频出现（>=3次）→ 不屏蔽
  // 规则3：如果视频同时匹配喜欢标签 → 不屏蔽（用户兴趣优先）
  function shouldBlockDisTags(info, matchedDis) {    if (!matchedDis || matchedDis.length === 0) return false;

    // 规则1：不喜欢标签与喜欢标签冲突 → 不屏蔽该标签
    const favTags = settings.favTags || [];
    const conflictTags = matchedDis.filter(t => favTags.some(f => f.toLowerCase() === t.toLowerCase()));
    if (conflictTags.length > 0) {
      console.log('[B站优化助手] 不屏蔽(与喜欢标签冲突):', conflictTags, '| 标题:', info.title);
      return false;
    }

    // 规则2：不喜欢标签在观看历史中高频出现 → 不屏蔽（说明用户其实常看这类内容）
    const learnedTags = settings.learnedTags || {};
    const highFreqTags = matchedDis.filter(t => {
      const freq = learnedTags[t] || learnedTags[t.toLowerCase()] || 0;
      return freq >= 3;
    });
    if (highFreqTags.length > 0) {
      console.log('[B站优化助手] 不屏蔽(观看历史高频):', highFreqTags, '| 标题:', info.title);
      return false;
    }

    // 规则3：视频同时匹配喜欢标签 → 不屏蔽（用户兴趣优先）
    if (favTags.length > 0 && matchTags(info, favTags)) {
      console.log('[B站优化助手] 不屏蔽(视频含喜欢标签):', info.title);
      return false;
    }

    return true;
  }

  // 统一大小写/全半角/空格/零宽字符，避免"原 神""ＯＮＥ"这类写法匹配不到
  function normalizeForMatch(s) {
    return String(s == null ? '' : s)
      .normalize('NFKC')
      .replace(/[\u200b-\u200f\u2060\ufeff]/g, '')
      .replace(/\s+/g, '')
      .toLowerCase();
  }

  // 清理关键词两侧的引号/括号（用户从别处复制常带这些）
  function cleanKeyword(k) {
    return normalizeForMatch(k).replace(/^["'“”‘’「」『』【】\[\]()（）《》<>]+|["'“”‘’「」『』【】\[\]()（）《》<>]+$/g, '');
  }

  // 命中返回 {raw, kw}，未命中返回 null
  function matchTitleKeywords(info, keywords) {
    if (!Array.isArray(keywords) || !keywords.length) return null;
    const title = normalizeForMatch(info.title);
    if (!title) return null;
    for (const raw of keywords) {
      const kw = cleanKeyword(raw);
      if (!kw) continue;
      // 单个英文字母/数字过于宽泛（会命中几乎全部标题），跳过
      if (kw.length === 1 && /[a-z0-9]/.test(kw)) continue;
      if (title.includes(kw)) return { raw: String(raw).trim(), kw };
    }
    return null;
  }

  function matchLearnedTags(info) {
    if (!settings.learnedTags) return false;
    const learned = Object.entries(settings.learnedTags)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(e => e[0]);
    return matchTags(info, learned);
  }

  // ============ 兴趣聚类（机器学习，v1.8.0） ============
  // 语料：看满 10 秒的视频（强信号）、点开的卡片（弱信号）、点过「不感兴趣」的视频（负样本）。
  // 模型全在本地算，不联网、不上传任何东西：
  //   文本 → 中文 2/3-gram + 英文词 + 官方 tag + 分区
  //   → TF-IDF（L2 归一化）→ 球面 k-means（cosine，k-means++ 初始化，多次重启取最优）
  //   → 轮廓系数自动选 k → c-TF-IDF 给每个簇起名
  //   → 逻辑回归排序头（正样本=看/点，负样本=不感兴趣）与聚类分数融合
  // 画像（簇原型词 + 排序头权重）以纯 JSON 存进 settings.interestModel，
  // 首页每张卡片用 scoreVideo() 打一次分，超过阈值就挂「🎯 兴趣」标记。
  const InterestML = (typeof self !== 'undefined' && self.BiliInterestML) ? self.BiliInterestML : null;
  // 本地洞察（v1.9）：评论过滤 / 视频速览 / 画面类型。缺失时下面每个入口都要是 no-op
  const Insight = (typeof self !== 'undefined' && self.BiliInsight) ? self.BiliInsight : null;
  // 少于这个条数不聚类：k 选不出来，硬凑就是「一条视频一个簇」
  const INTEREST_MIN_SAMPLES = 6;
  // 攒这么多条新语料再重算一次画像（重算是几百条文本的 k-means，别每条都算）
  // 每 3 条新语料就重训一次：8 条太久，用户会觉得「簇一直不变」
  const INTEREST_REBUILD_EVERY = 3;
  let interestDirty = 0;
  let interestRebuildTimer = null;
  let interestRebuilding = false;
  const interestScoreCache = new Map();

  // 「能不能算分」和「要不要继续采集」是两件事：
  // 采集关掉之后，用户手里已有的模型仍然该继续给卡片打分（否则设置页那个开关
  // 看起来只是关了个标记，其实是把整个功能都关了）。
  function interestAvailable() {
    return !!InterestML;
  }

  function interestCollecting() {
    return !!(InterestML && settings && settings.interestLearning !== false);
  }

  // 记一条语料。去重和长度上限在后台做（见 background.js 的 recordWatch）
  function rememberInterested(info, kind) {
    if (!InterestML || !settings || !info) return;
    // 采集开关关掉就彻底不写：调用方（点开视频、看满 10 秒）不会各自判断这个开关，
    // 漏在这里等于关不掉。
    if (!interestCollecting()) return;
    const bvid = String(info.bvid || '').trim();
    const title = String(info.title || '').trim();
    if (!bvid && !title) return;
    const tags = cachedTagsFor(info) || (Array.isArray(info.tags) ? info.tags : []);
    const aid = String(info.aid || info.av || '').trim().replace(/^av/i, '');
    const payload = {
      bvid, aid: /^\d+$/.test(aid) ? aid : '', title,
      tags: tags.slice(0, 12),
      tname: info.tname || '',
      author: info.authorName || '',
      kind: kind || 'watch'
    };
    safeSendMessage({ type: 'recordWatch', record: payload }).then(r => {
      if (!r || !r.ok) return;
      // 语料变了，之前算的分数就不作数了
      interestDirty++;
      interestScoreCache.clear();
      if (interestDirty >= INTEREST_REBUILD_EVERY) scheduleInterestRebuild(4000);
    }).catch(() => {});
  }

  function scheduleInterestRebuild(delay) {
    if (interestRebuildTimer) clearTimeout(interestRebuildTimer);
    interestRebuildTimer = setTimeout(() => {
      interestRebuildTimer = null;
      rebuildInterestProfile().catch(e => console.warn('[B站优化助手] 兴趣聚类失败:', e && e.message));
    }, delay);
  }

  // 把 settings.recentActions 里的「不感兴趣」记录变成负样本
  function dislikeSamplesFor(s) {
    const out = [];
    for (const a of (Array.isArray(s.recentActions) ? s.recentActions : [])) {
      if (!a || a.kind !== 'dislike' || !a.title) continue;
      out.push({
        title: String(a.title).slice(0, 120),
        tags: Object.keys(a.tags || {}).slice(0, 8),
        tname: '',
        author: '',
        kind: 'dislike'
      });
    }
    return out.slice(-120);
  }

  // 重算画像并写库。手动（设置页按钮 / 控制台）和自动触发都走这里。
  async function rebuildInterestProfile() {
    if (!InterestML) return { ok: false, error: 'ML 模块未加载' };
    if (interestRebuilding) return { ok: false, error: '正在重算' };
    interestRebuilding = true;
    try {
      // 以库里的语料为准：别的标签页可能刚记了新样本
      const resp = await safeSendMessage({ type: 'getSettings' });
      const s = (resp && resp.ok && resp.settings) || settings;
      const log = Array.isArray(s.watchLog) ? s.watchLog : [];
      // 训练流程整段在 ML 模块里，设置页点「立即重新训练」走的是同一个函数，
      // 两边算出来的簇和打分才对得上。
      const built = InterestML.buildProfile(log, {
        negatives: dislikeSamplesFor(s),
        minSamples: INTEREST_MIN_SAMPLES,
        now: Date.now()
      });
      if (!built.ok) {
        if (built.error === 'need>=' + INTEREST_MIN_SAMPLES) {
          return { ok: false, error: '语料不足（' + built.samples + '/' + INTEREST_MIN_SAMPLES + '）' };
        }
        return { ok: false, error: built.error || '聚类失败' };
      }
      const profile = built.profile;
      settings.interestModel = profile;
      settings.watchLog = log;
      await safeSendMessage({ type: 'saveSettings', settings: { interestModel: profile } });
      interestDirty = 0;
      interestScoreCache.clear();
      // 重算完把页面上已有卡片重新判定一遍（清标记后重扫）
      document.querySelectorAll('.biliopt-interest-badge').forEach(b => b.remove());
      feedProcessed = new WeakSet();
      processFeed();
      console.log('[B站优化助手] 兴趣聚类完成：' + profile.k + ' 个簇，语料 ' + built.samples +
        ' 条，轮廓系数 ' + profile.silhouette +
        (profile.ranker ? '，排序头样本 ' + profile.rankerSamples : '，排序头未训练'));
      return { ok: true, profile };
    } finally {
      interestRebuilding = false;
    }
  }

  // 「推送词条」= 各簇（用户编辑后）的词条 + 用户自己加的词条。
  // 词条一旦变化就清空打分缓存——不清的话刚删掉的词条还会继续命中旧缓存。
  let interestTermsKey = '';
  function splitHiddenClusters(model) {
    const hidden = Array.isArray(settings.interestHidden) ? settings.interestHidden : [];
    if (!InterestML || !InterestML.splitHidden) return { profile: model, dropped: [] };
    return InterestML.splitHidden(model, hidden);
  }

  function interestPushTerms() {
    if (!InterestML || !settings) return [];
    let list = [];
    try {
      // 被删掉的簇不参与推送：先按签名过滤，再取词条
      list = InterestML.pushTerms(visibleInterestModel(settings.interestModel), settings.interestEdits, settings.interestExtra);
    } catch (e) {
      list = [];
    }
    const key = list.map(t => t.term).join('\u0001');
    if (key !== interestTermsKey) {
      interestTermsKey = key;
      interestScoreCache.clear();
    }
    return list;
  }

  // 给一张卡片打分（按 bvid/标题缓存，避免滚动一次算几百遍）
  // 用户在设置页删掉的簇：按签名过滤，打分与徽标都不再考虑它
  // ---- 手动添加的兴趣簇（v2.2） ----
  // 用户自己写的簇没有语料统计，权重靠行为学：watch/click/like 抬、dislike 压
  function interestCustomClusters() {
    if (!InterestML || !settings || !InterestML.normalizeCustomClusters) return [];
    return InterestML.normalizeCustomClusters(settings.interestCustomClusters);
  }
  function interestCustomTerms() {
    const out = [];
    interestCustomClusters().forEach(c => c.terms.forEach(t => out.push(t)));
    return out;
  }
  let interestStatsKey = '';
  let interestStatsCache = null;
  function interestTermStats() {
    if (!InterestML || !settings || !InterestML.collectTermStats) return null;
    const extras = interestCustomTerms();
    const key = [extras.join(','), (settings.watchLog || []).length, (settings.recentActions || []).length].join('|');
    if (key === interestStatsKey) return interestStatsCache;
    let stats = null;
    try {
      stats = InterestML.collectTermStats(settings.watchLog || [], dislikeSamplesFor(settings), extras);
    } catch (e) {
      stats = null;
    }
    interestStatsKey = key;
    interestStatsCache = stats;
    return stats;
  }
  function interestTermWeightMap() {
    const stats = interestTermStats();
    if (!stats || !InterestML.learnedTermWeights) return null;
    const all = [];
    interestCustomClusters().forEach(c => c.terms.forEach(t => all.push(t)));
    interestPushTerms().forEach(t => all.push(t.term));
    return InterestML.learnedTermWeights(all, stats);
  }

  function visibleInterestModel(model) {
    const customs = interestCustomClusters();
    let base = model;
    if (customs.length && InterestML && InterestML.mergeCustomClusters) {
      try {
        base = InterestML.mergeCustomClusters(model || { clusters: [], k: 0, docCount: 0 }, customs, interestTermStats());
      } catch (e) {
        base = model;
      }
    }
    if (!base || !base.clusters || !base.clusters.length) return base;
    const hidden = Array.isArray(settings.interestHidden) ? settings.interestHidden : [];
    if (!hidden.length || !InterestML.splitHidden) return base;
    try {
      const r = InterestML.splitHidden(base, hidden);
      return r.profile;
    } catch (e) { return base; }
  }

  function interestScoreFor(info) {
    if (!interestAvailable()) return null;
    const model = visibleInterestModel(settings.interestModel);
    const terms = interestPushTerms();
    // 没有聚类模型、但用户自己加了推送词条：照样按词条推送
    if ((!model || !model.clusters || !model.clusters.length) && !terms.length) return null;
    const key = info.bvid || ('t:' + String(info.title || '').slice(0, 60));
    if (interestScoreCache.has(key)) return interestScoreCache.get(key);
    let res = null;
    try {
      res = InterestML.scoreVideo(model && model.clusters && model.clusters.length ? model : null, {
        title: info.title || '',
        // 官方 tag 最准，但只有进过视频页才有；首页卡片能拿到的就是 info.tags，
        // 不回退的话「有标签的同主题视频」会被当成无标签，分数被人为压低。
        tags: cachedTagsFor(info) || (Array.isArray(info.tags) ? info.tags : []),
        tname: info.tname || '',
        author: info.authorName || ''
      });
    } catch (e) {
      res = null;
    }
    if (!res) res = { score: 0, cluster: -1, cosine: 0, coverage: 0, ranker: 0.5, terms: [] };
    // 只有"用户动过"的词条参与抬分与词条徽标：
    // 算法自己猜的词条本来就体现在簇相似度里，再给一次下限会把所有卡片的分数都推到 0.55。
    const userTerms = terms.filter(t => t && t.user);
    const wmap = interestTermWeightMap();
    try {
      res = InterestML.boostByTerms(res, {
        title: info.title || '',
        tags: cachedTagsFor(info) || (Array.isArray(info.tags) ? info.tags : []),
        tname: info.tname || ''
      }, userTerms, { weights: wmap });
    } catch (e) { /* 词条匹配失败不影响聚类分 */ }
    if (interestScoreCache.size > 2000) interestScoreCache.clear();
    interestScoreCache.set(key, res);
    return res;
  }

  // 命中阈值就在卡片上挂「🎯 兴趣 NN%」，鼠标悬停给出簇名与命中词
  function markInterestCard(card, info) {
    if (!card || card.querySelector('.biliopt-interest-badge')) return;
    const res = interestScoreFor(info);
    if (!res || !(res.score > 0)) return;
    const min = Number(settings.interestMinScore);
    const threshold = Number.isFinite(min) ? min : 0.45;
    if (res.score < threshold) return;
    const cluster = (settings.interestModel.clusters || []).find(c => c.id === res.cluster);
    const badge = document.createElement('span');
    badge.className = 'biliopt-interest-badge';
    const pushHits = Array.isArray(res.termHits) ? res.termHits : [];
    // 命中你编辑过的词条时不再显示百分比：这时候判断依据是"你在等这个词"，
    // 聚类余弦只是个参考，混在一起看反而糊涂
    badge.textContent = pushHits.length
      ? '🎯 ' + pushHits[0] + (pushHits.length > 1 ? ' +' + (pushHits.length - 1) : '')
      : _t('badge.interest', { pct: Math.round(res.score * 100) });
    const terms = (cluster && cluster.terms || []).slice(0, 3).join(' · ');
    const hits = (res.terms || []).slice(0, 3).map(t => t[0]).join(' · ');
    badge.title = (pushHits.length ? _t('badge.interestTip.push', { terms: pushHits.join(' · ') }) + '\n' : '') +
      _t('badge.interestTip.cluster', { terms: terms || _t('badge.interestTip.unnamed') }) +
      (hits ? '\n' + _t('badge.interestTip.hits', { terms: hits }) : '') +
      '\n' + _t('badge.interestTip.meta', { cosine: res.cosine, coverage: res.coverage }) +
      (res.ranker !== 0.5 ? _t('badge.interestTip.ranker', { ranker: res.ranker }) : '') +
      (pushHits.length ? '\n' + _t('badge.interestTip.editHint') : '');
    card.style.position = card.style.position || 'relative';
    card.appendChild(badge);
  }

  function hideCard(unit, reason, keyword) {
    if (!unit || !unit.isConnected) return;
    if (inHoverPanel(unit)) return;   // 悬浮小窗里的条目永不被隐藏
    if (unit.getAttribute('data-biliopt-hidden')) return;
    // 二次校验：只隐藏"恰好一个视频"的容器，避免误删整个列表
    const ids = countVideoIds(unit);
    if (ids.size > 1) {
      console.warn('[B站优化助手] 跳过隐藏：容器包含多个视频', unit.className);
      return;
    }
    unit.setAttribute('data-biliopt-hidden', reason);
    if (keyword) unit.setAttribute('data-biliopt-keyword', keyword);
    // 用 display:none 而不是 remove()：布局同样不留空白，且设置改动后可以恢复
    unit.style.display = 'none';
    hiddenCards.add(unit);
  }

  function unhideAllCards() {
    hiddenCards.forEach(el => {
      if (!el.isConnected) return;
      el.style.display = '';
      el.removeAttribute('data-biliopt-hidden');
      el.removeAttribute('data-biliopt-keyword');
    });
    hiddenCards.clear();
    // 旧的「⚡番剧优先 / ❤为你推荐」标记也要清掉：规则变了（比如删掉了喜欢标签），
    // 标记必须跟着重新判定，否则会一直挂在卡片上。
    document.querySelectorAll('.biliopt-badge').forEach(b => b.remove());
    document.querySelectorAll('.biliopt-interest-badge').forEach(b => b.remove());
    feedProcessed = new WeakSet();
  }

  function pruneHiddenCards() {
    if (hiddenCards.size < 50) return;
    for (const el of hiddenCards) {
      if (!el.isConnected) hiddenCards.delete(el);
    }
  }

  // ============ 控制台调试入口 ============
  // __bilioptDebug()：列出当前被隐藏的卡片、隐藏原因、命中的关键词
  window.__bilioptDebug = function () {
    const rows = [];
    document.querySelectorAll('[data-biliopt-hidden]').forEach(el => {
      const t = el.querySelector('.bili-video-card__info--tit, [class*="info--tit"]');
      rows.push({
        原因: el.getAttribute('data-biliopt-hidden'),
        命中词: el.getAttribute('data-biliopt-keyword') || '',
        标题: t ? t.textContent.trim() : '',
        浮层: inFloatingLayer(el) ? '是' : '否',
        容器: (el.parentElement && el.parentElement.className || '').toString().slice(0, 40)
      });
    });
    console.log('[B站优化助手] 当前屏蔽词:', (settings && settings.titleBlockKeywords) || []);
    console.log('[B站优化助手] 主页开关:', (settings && settings.homeOptimize) || {});
    console.table(rows);
    return rows;
  };
  // __bilioptPopupAudit()：专查 UPD 主的悬浮小窗/浮层里有没有被我们藏掉的视频
  window.__bilioptPopupAudit = function () {
    const out = [];
    document.querySelectorAll('[data-biliopt-hidden]').forEach(el => {
      const chain = [];
      let n = el, hops = 0;
      while (n && hops < 6) { chain.push(n.tagName + '.' + String(n.className || '').split(/\s+/)[0]); n = n.parentElement; hops++; }
      out.push({ 原因: el.getAttribute('data-biliopt-hidden'), 浮层: inFloatingLayer(el) ? '是' : '否', 链路: chain.join(' < ') });
    });
    console.table(out);
    return out;
  };
  // __bilioptTest('标题')：干跑匹配，返回命中的关键词（null=不屏蔽）
  window.__bilioptTest = function (title) {
    return matchTitleKeywords({ title: title }, (settings && settings.titleBlockKeywords) || []);
  };
  // __bilioptLearn('标题', 'BV号')：模拟一次「不感兴趣」，返回学习后的主题词表
  window.__bilioptLearn = function (title, bvid) {
    const m = String(bvid || title || '').match(/BV[0-9A-Za-z]+/);
    learnDislike({
      title: String(title || ''), angle: '', tname: '', authorName: '', authorMid: '',
      bvid: m ? m[0] : ''
    });
    return (settings && settings.dislikeTopics) || {};
  };
  // __bilioptTopics()：查看当前用于抑制同类推荐的词
  window.__bilioptTopics = function () {
    return (settings && settings.dislikeTopics) || {};
  };
  // __bilioptCheck('标题')：查询这条标题会不会被"不感兴趣"规则隐藏（null=不会）
  window.__bilioptCheck = function (title) {
    return matchSuppressedTopic({ title: String(title || ''), authorName: '', authorMid: '' });
  };
  // __bilioptBlacklist('UP主名')：查询这个昵称会不会被黑名单命中（true=隐藏）
  window.__bilioptBlacklist = function (name) {
    return isBlacklisted({ authorName: String(name || ''), authorMid: '' });
  };
  // __bilioptScope()：当前页面在不在过滤范围内
  window.__bilioptScope = function () {
    return { home: isHome(), inScope: inFilterScope(), url: location.href };
  };
  // __bilioptDislikeTags()：查看"点过不感兴趣的视频标签"记录
  window.__bilioptDislikeTags = function () {
    return (settings && settings.dislikeTags) || {};
  };
  // __bilioptInterest()：查看当前兴趣画像（簇名、占比、轮廓系数、排序头）
  window.__bilioptInterest = function () {
    const m = (settings && settings.interestModel) || null;
    if (!m) return null;
    return {
      k: m.k, docCount: m.docCount, watchCount: m.watchCount || 0,
      silhouette: m.silhouette, ranker: !!m.ranker, rankerSamples: m.rankerSamples || 0,
      updatedAt: m.updatedAt,
      clusters: (m.clusters || []).map(c => ({
        id: c.id, size: c.size, share: c.share,
        terms: (c.terms || []).slice(0, 6), examples: c.examples
      }))
    };
  };
  // __bilioptRebuildInterest()：立刻重算画像（返回 Promise）
  window.__bilioptRebuildInterest = function () {
    return rebuildInterestProfile();
  };
  // __bilioptInterestScore('标题', ['tag'])：试算一条视频的兴趣分
  window.__bilioptInterestScore = function (title, tags) {
    return interestScoreFor({
      title: String(title || ''), tags: Array.isArray(tags) ? tags : [],
      tname: '', authorName: ''
    });
  };
  // 自动化测试用的内部入口
  window.__bilioptInternals = {
    isBlacklisted, inFilterScope, buildSavePatch, syncPanelFromSettings,
    processFeed, unhideAllCards, getSettings: () => settings,
    invalidReasonText, recoverLinks, renderInvalidCard, removeInvalidCard,
    extractVideoId, applyRestoredInfo, applyBackupLink, formatDurationText,
    favWeightOf, favMatchWeight, FAV_WEIGHT_DEFAULT, FAV_WEIGHT_MAX,
    detectDislikeTarget, looksLikeStats, findCardByProximity,
    reportContextLost, pageLoadedAtMs,
    learnDislikeTopics, matchSuppressedTopic, isLikedTopic, pruneDislikeConflicts,
    addSuggestion, MIN_SUPPRESS_WEIGHT, LIKE_PROTECT_WEIGHT,
    normalizeLearnedTags, addLearnedCount,
    recordDislikeTags, extractHashtags, learnDislike, subtractAction,
    isDeletedWord, markWordDeleted, restoreDeletedWord,
    // 兴趣聚类
    visibleInterestModel, splitHiddenClusters, interestPushTerms, mediaIdFromUrl, isLearnablePage, isPlaylistVideoPage, videoCid, dislikeTargetInfo, insertVideoDislikeButton, scheduleDislikeButton, pushDislikeToServer, biliCsrfToken, aidOf, interestScoreFor, markInterestCard, rebuildInterestProfile, rememberInterested,
    videoPageInterestInfo, dislikeSamplesFor, INTEREST_MIN_SAMPLES,
    // 面板统计（v1.8.1）：扫描/命中计数，徽标为 0 时要能说清原因
    feedMarkStats, updatePanelStats, statsHTML, processCard, markCard,
    // UID 显示（v1.9.1）
    uidFromHref, videoUid, spaceUid, injectVideoUid, injectSpaceUid, renderUid, scheduleUid,
    normalizeIpLocation, ipTextOf, md5hex, ipLocationFromJson, domIpLocation, authorIpLocation, renderAuthorIp, ipDebug, ipFromSpaceApi
  };

  function markCard(card, isAnime, isFav, favWeight) {
    if (card.querySelector('.biliopt-badge')) return;
    const badge = document.createElement('span');
    badge.className = 'biliopt-badge';
    badge.textContent = isAnime ? _t('badge.anime') : _t('badge.fav');
    if (isFav && favWeight) badge.title = _t('badge.favTip', { w: favWeight });
    card.style.position = card.style.position || 'relative';
    card.appendChild(badge);
  }

  // ============ 视频页 ============
  let videoPageInit = false;
  function initVideoPage() {
    if (videoPageInit) return;
    videoPageInit = true;

    recordTagsAfterDelay();
    scheduleVideoTags();
    checkVideoAvailability();
    if (settings.translate.title || settings.translate.intro) scheduleMetaTranslate();
    // v1.9：视频页速览 / 画面类型 / 相似，以及评论过滤
    scheduleInsightCard();
    if (insightConf().commentGuard) initCommentGuard();
    if (settings.translate.comment) initCommentTranslate();
    if (settings.translate.danmaku) initDanmakuTranslate();

    // v3.3.0 字幕双轨（人工 CC / AI 译文）
    try { initSubtitleDual(); } catch (e) { /* 字幕双轨失败不影响其它功能 */ }
  }


  // ============ v3.3.0 / v3.6.0 字幕双轨 & 人工读取B站视频 ============
  // 人工轨：B 站 CC（/x/player/wbi/v2 → /x/player/v2）；无 CC 时直读音轨 ASR；非中文自动翻译为中文双语显示。
  let subtitleDualInited = '';

  function updatePanelSubStatus(info) {
    lastSubStatusInfo = info || null;
    try {
      const el = floatPanel && floatPanel.querySelector('#biliopt-sub-status');
      if (!el || !info) return;
      if (info.loading || info.asrRunning || info.translating) {
        el.textContent = _t('panel.sub.statusLoading', { text: info.statusText || _t('panel.sub.loadingDefault') });
      } else if (info.error) {
        el.textContent = _t('panel.sub.statusError', { err: info.error });
      } else if (info.count > 0) {
        const langTag = info.lang === 'non-zh' ? _t('panel.sub.langNonZh') : _t('panel.sub.langZh');
        el.textContent = _t('panel.sub.statusReady', { lang: langTag, count: info.count });
      } else {
        el.textContent = _t('panel.sub.statusMode', { mode: info.mode === 'off' ? _t('panel.sub.modeOff') : _t('panel.sub.modeWaiting') });
      }
    } catch (e) {}
  }

  function isSubtitleVideoPath() {
    const p = pagePath();
    return /^\/(?:video\/(?:BV[0-9A-Za-z]+|av\d+)|bangumi\/play\/|list\/)/i.test(p)
      || (isFestivalPage() && !!(mediaIdFromUrl().bvid || mediaIdFromUrl().aid));
  }

  // v3.4.4 字幕模块独立看门狗
  (function subtitleWatchdog() {
    var tries = 0;
    function tick() {
      tries++;
      try {
        if (!isSubtitleVideoPath()) return;
        if (document.querySelector('.biliopt-sub-cc-tool, .biliopt-sub-read-tool')) return;
        initSubtitleDual();
        if (!document.querySelector('.biliopt-sub-cc-tool, .biliopt-sub-read-tool')) {
          document.documentElement.dataset.bilioptSd =
            (document.documentElement.dataset.bilioptSd || 'called') + '|no-btn@' + tries;
        }
      } catch (e) {
        document.documentElement.dataset.bilioptSd = 'watchdog-error:' + (e && e.message);
      }
    }
    setTimeout(tick, 1200);
    var iv = setInterval(function () { tick(); if (tries > 20) clearInterval(iv); }, 2500);
  })();

  // v3.4.3 自检锚点
  try {
    document.documentElement.dataset.bilioptVer = (chrome.runtime.getManifest && chrome.runtime.getManifest().version) || '?';
  } catch (e) {}

  function videoCid(expectedBvid, expectedAid) {
    const expBv = String(expectedBvid || '').trim().toLowerCase();
    const expAid = String(expectedAid || '').trim();
    const onPlaylist = isPlaylistVideoPage();
    try {
      const st = window.__INITIAL_STATE__;
      if (st) {
        const stBv = String(st.bvid || (st.videoData && st.videoData.bvid) || '').trim().toLowerCase();
        const stAid = String(st.aid || (st.videoData && st.videoData.aid) || '').trim();
        const cid = Number(st.cid || (st.videoData && st.videoData.cid) || 0);
        const bvConflict = !!(expBv && stBv && expBv !== stBv);
        const aidConflict = !!(expAid && stAid && expAid !== stAid);
        const matchesExpected = !!(expBv && stBv && expBv === stBv) || !!(expAid && stAid && expAid === stAid);
        if (cid > 100 && !bvConflict && !aidConflict && (!onPlaylist || matchesExpected)) {
          return cid;
        }
      }
    } catch (e) { /* ignore */ }
    if (!onPlaylist) {
      const el = document.querySelector('#bilibili-player');
      const c = el && el.getAttribute && el.getAttribute('data-cid');
      if (c && Number(c) > 100) return Number(c);
      try {
        const html = document.documentElement ? document.documentElement.innerHTML : '';
        const mc = html.match(/"cid"\s*:\s*(\d{5,15})/);
        if (mc) return Number(mc[1]);
      } catch (e) { /* ignore */ }
    }
    if (onPlaylist) return 0;
    const m = String(location.search || '').match(/[?&]p=(\d+)/);
    return m ? Number(m[1]) : 0;
  }

  async function resolveVideoIds(bvidArg, aidArg, cidArg) {
    const ids = mediaIdFromUrl();
    let bvid = bvidArg || ids.bvid || '';
    let aid = aidArg || ids.aid || '';
    let cid = Number(cidArg) || videoCid(bvid, aid);
    if (isPlaylistVideoPage() && !cidArg && cid <= 100) cid = 0;
    const pMatch = String(location.search || '').match(/[?&]p=(\d+)/);
    const pageNum = pMatch ? Math.max(1, Number(pMatch[1])) : 1;

    // 番剧页从 ep_id 查真实 bvid + cid
    if (!bvid && !aid && isBangumiPage()) {
      const epMatch = pagePath().match(/\/bangumi\/play\/ep(\d+)/i);
      if (epMatch) {
        try {
          const r = await fetch('https://api.bilibili.com/pgc/view/web/season?ep_id=' + epMatch[1], { credentials: 'include' });
          const j = await r.json();
          const eps = (j && j.result && j.result.episodes) || [];
          const hit = eps.find(e => String(e.id) === epMatch[1]) || eps[0];
          if (hit) {
            if (hit.bvid) bvid = hit.bvid;
            if (hit.aid) aid = String(hit.aid);
            if (hit.cid) cid = Number(hit.cid);
          }
        } catch (e) { /* ignore */ }
      }
    }

    if ((bvid || aid) && cid <= 100) {
      try {
        const q = bvid ? ('bvid=' + encodeURIComponent(bvid)) : ('aid=' + encodeURIComponent(aid));
        const r = await fetch('https://api.bilibili.com/x/player/pagelist?' + q, { credentials: 'include' });
        const j = await r.json();
        if (j && j.code === 0 && Array.isArray(j.data) && j.data.length) {
          const item = j.data[pageNum - 1] || j.data[0];
          if (item && item.cid) cid = Number(item.cid);
        }
      } catch (e) { /* ignore */ }
    }

    if ((bvid || aid) && cid <= 100) {
      try {
        const q = bvid ? ('bvid=' + encodeURIComponent(bvid)) : ('aid=' + encodeURIComponent(aid));
        const r = await fetch('https://api.bilibili.com/x/web-interface/view?' + q, { credentials: 'include' });
        const j = await r.json();
        if (j && j.code === 0 && j.data) {
          if (!bvid && j.data.bvid) bvid = j.data.bvid;
          if (!aid && j.data.aid) aid = String(j.data.aid);
          const pages = j.data.pages || [];
          const pItem = pages[pageNum - 1] || pages[0];
          cid = Number((pItem && pItem.cid) || j.data.cid || cid);
        }
      } catch (e) { /* ignore */ }
    }
    return { bvid, aid, cid };
  }

  function initSubtitleDual() {
    const SD = window.BiliOptSubtitleDual;
    if (!SD) { try { document.documentElement.dataset.bilioptSd = 'module-missing'; } catch (e) {} return; }
    const ids = mediaIdFromUrl();
    const bvid = ids.bvid;
    const aid = ids.aid;
    if (!bvid && !aid && !isBangumiPage()) return;
    const cid = videoCid(bvid, aid);
    const key = (bvid || ('av' + aid) || pagePath()) + ':' + cid;
    var hasBtn = !!document.querySelector('.biliopt-sub-cc-tool, .biliopt-sub-read-tool');
    if (subtitleDualInited === key && hasBtn) return;
    subtitleDualInited = key;
    const collectAudioUrls = async (bvidArg, cidArg, aidArg) => {
      try {
        const resolved = await resolveVideoIds(bvidArg, aidArg, cidArg);
        const bv = resolved.bvid;
        const a = resolved.aid;
        const cidNum = resolved.cid;
        const params = { cid: String(cidNum || 0), fnval: '16', fnver: '0', fourk: '1' };
        if (bv) params.bvid = bv; else if (a) params.aid = a;
        let j = null;
        if ((bv || a) && cidNum) {
          try {
            if (typeof wbiSigned === 'function') j = await wbiSigned('/x/player/wbi/playurl', params);
          } catch (e) { j = null; }
          if (!j || j.code !== 0) {
            try {
              const qs = new URLSearchParams(params).toString();
              const r = await fetch('https://api.bilibili.com/x/player/playurl?' + qs, { credentials: 'include' });
              j = await r.json().catch(() => null);
            } catch (e) { j = null; }
          }
        }
        let d = (j && (j.data || j.result)) || {};
        let dash = d.dash || (d.durl ? null : null);
        // 番剧/PGC 兜底
        if ((!dash || !Array.isArray(dash.audio) || !dash.audio.length) && !(d.durl && d.durl.length)) {
          const epMatch = pagePath().match(/\/bangumi\/play\/ep(\d+)/i);
          if (cidNum || epMatch) {
            try {
              const pgcParams = { fnval: '16', fnver: '0', fourk: '1' };
              if (cidNum) pgcParams.cid = String(cidNum);
              if (epMatch) pgcParams.ep_id = epMatch[1];
              const pr = await fetch('https://api.bilibili.com/pgc/player/web/playurl?' + new URLSearchParams(pgcParams).toString(), { credentials: 'include' });
              const pj = await pr.json().catch(() => null);
              if (pj && pj.code === 0 && (pj.result || pj.data)) {
                d = pj.result || pj.data;
                dash = d.dash || null;
              }
            } catch (e) { /* ignore */ }
          }
        }
        const out = [];
        const seen = new Set();
        const pushUrl = (u) => {
          const s = String(u || '').trim();
          if (!s || seen.has(s) || out.length >= 6) return;
          seen.add(s);
          out.push(s);
        };
        const arr = (dash && Array.isArray(dash.audio)) ? dash.audio.slice() : [];
        if (arr.length) {
          const isStandardAac = (x) => {
            const c = String((x && x.codecs) || '').toLowerCase();
            const id = Number((x && x.id) || 0);
            return c.startsWith('mp4a') || (id >= 30216 && id <= 30280);
          };
          const aac = arr.filter(isStandardAac);
          const pool = (aac.length ? aac : arr).sort((x, y) => (x.bandwidth || 0) - (y.bandwidth || 0));
          for (const item of pool) {
            pushUrl(item.baseUrl || item.base_url);
            const backups = item.backupUrl || item.backup_url || [];
            if (Array.isArray(backups)) backups.forEach(pushUrl);
            if (out.length >= 6) break;
          }
        }
        if (!out.length && Array.isArray(d.durl) && d.durl.length) {
          for (const du of d.durl) {
            pushUrl(du.url);
            const backups = du.backup_url || du.backupUrl || [];
            if (Array.isArray(backups)) backups.forEach(pushUrl);
          }
        }
        return out;
      } catch (e) { return []; }
    };
    window.__bilioptSubtitleDeps = {
      log: (function () { try { return typeof log !== 'undefined' && log ? log : console.log; } catch (e) { return console.log; } })(),
      videoMeta: () => {
        const titleEl = document.querySelector('h1.video-title, #viewbox_report h1, .video-info-title-inner h1, .playlist-video-title, .video-title');
        const title = (titleEl && titleEl.textContent ? titleEl.textContent : (document.title || '').replace(/_哔哩哔哩.*$/, '')).trim();
        const upEl = document.querySelector('.up-name, .username, .up-info-container a');
        const author = (upEl && upEl.textContent) ? upEl.textContent.trim() : '';
        return { title, author };
      },
      target: () => (settings.translate && settings.translate.target) || 'zh-CN',
      autoBilingual: () => settings.subtitleAutoBilingual !== false,
      aiSource: () => (settings.subtitleAiSource || 'asr'),
      asrUrl: () => (settings.asrUrl || 'http://127.0.0.1:8091'),
      asrStartJob: (endpoint, payload) => safeSendMessage({
        type: 'asrStartJob',
        endpoint,
        url: payload && payload.url,
        urls: payload && payload.urls,
        referer: payload && payload.referer,
        language: (payload && payload.language) || 'auto',
        isMusic: !!(payload && payload.isMusic)
      }),
      asrPollJob: (endpoint, jobId) => safeSendMessage({
        type: 'asrPollJob',
        endpoint,
        jobId
      }),
      asrTranscribeUrl: (endpoint, payload) => safeSendMessage({
        type: 'asrTranscribeUrl',
        endpoint,
        url: payload && payload.url,
        urls: payload && payload.urls,
        referer: payload && payload.referer,
        language: (payload && payload.language) || 'auto',
        isMusic: !!(payload && payload.isMusic)
      }),
      asrTranscribeAudio: (endpoint, audioBase64, mimeType, language) => safeSendMessage({
        type: 'asrTranscribeAudio',
        endpoint,
        audioBase64,
        mimeType: mimeType || 'audio/webm',
        language: language || 'auto'
      }),
      resolveIds: resolveVideoIds,
      fetchSubtitleJson: async (url) => {
        const resp = await safeSendMessage({ type: 'fetchSubtitleJson', url });
        return (resp && resp.ok && resp.data) ? resp.data : null;
      },
      onStatus: updatePanelSubStatus,
      audioUrls: collectAudioUrls,
      audioUrl: async (bvidArg, cidArg, aidArg) => {
        const urls = await collectAudioUrls(bvidArg, cidArg, aidArg);
        return urls[0] || '';
      },
      video: () => document.querySelector('video'),
      wbiSigned: (function () { try { return typeof wbiSigned !== 'undefined' ? wbiSigned : null; } catch (e) { return null; } })(),
      danmaku: async (cidArg) => {
        const c = cidArg || (await resolveVideoIds()).cid;
        if (!c) return '';
        const r = await fetch('https://api.bilibili.com/x/v1/dm/list.so?oid=' + encodeURIComponent(c),
          { credentials: 'include' });
        return await r.text();
      },
      translate: async (texts, target, opts) => {
        const msg = {
          type: 'translate',
          texts,
          target,
          sourceLang: (opts && opts.sourceLang) || 'auto',
          contextMode: !!(opts && opts.contextMode),
          videoTitle: (opts && opts.videoTitle) || '',
          isMusic: !!(opts && opts.isMusic)
        };
        if (opts && opts.engine) msg.engine = opts.engine;
        const resp = await chrome.runtime.sendMessage(msg);
        return (resp && resp.ok && resp.results) || [];
      },
      persistMode: (mode) => {
        settings.subtitleDualMode = mode;
        safeSendMessage({ type: 'saveSettings', settings: { subtitleDualMode: mode } }).catch(() => {});
      }
    };
    try {
      SD.init({ bvid, aid, cid, mode: settings.subtitleDualMode || 'off', prefix: 'biliopt' });
      document.documentElement.dataset.bilioptSd = 'inited:' + (settings.subtitleDualMode || 'off');
    } catch (e) {
      document.documentElement.dataset.bilioptSd = 'init-error:' + (e && e.message);
    }
  }

  // ============ 失效视频信息还原 ============
  // B站对「已删除 / 私密 / 审核中」的稿件返回 -404 / 62002 / 62004 等。
  // 这里在视频页做一次状态检查：
  //   - 正常：顺手记下标题/封面/UP（以后失效能还原）；
  //   - 失效：还原原始信息，并给出补档搜索 / 存档站入口。
  // 说明：稿件被删除时视频文件也一起没了，能还原的只有元数据，不能恢复播放。
  const INVALID_VIDEO_CODES = new Set([-404, -403, 62002, 62004, 62012]);
  let invalidCardEl = null;
  let invalidCheckedBvid = '';
  const invalidDismissed = new Set();

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }

  function invalidReasonText(code, message) {
    switch (Number(code)) {
      case -404: return _t('invalid.reason.404');
      case -403: return _t('invalid.reason.403');
      case 62002: return _t('invalid.reason.62002');
      case 62004: return _t('invalid.reason.62004');
      case 62012: return _t('invalid.reason.62012');
      default: return message ? _t('invalid.reason.defaultWithMsg', { msg: message }) : _t('invalid.reason.default');
    }
  }

  function formatPubdate(ts) {
    const n = Number(ts) || 0;
    if (!n) return '';
    const d = new Date(n * 1000);
    if (isNaN(d.getTime())) return '';
    const p = (x) => String(x).padStart(2, '0');
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  // 补档入口：搜索补档 / BiliPlus 存档 / Wayback 快照
  function recoverLinks(meta, bvid) {
    const keyword = encodeURIComponent((meta && meta.title) || bvid);
    const links = [
      { label: _t('invalid.searchBackup'), href: 'https://search.bilibili.com/all?keyword=' + keyword, kind: 'search' },
      // BiliPlus 的页面用 BV 就能定位（它内部会换算成自己的 id），港澳台/地区限制的片子它还能代播
      { label: _t('invalid.biliplus'), href: 'https://www.biliplus.com/video/' + bvid + '/', kind: 'biliplus' },
      { label: _t('invalid.wayback'), href: 'https://web.archive.org/web/https://www.bilibili.com/video/' + bvid, kind: 'wayback' }
    ];
    return links;
  }

  function rememberVideoMeta(data) {
    if (!settings || !settings.restoreInvalid || !data || !data.bvid) return;
    safeSendMessage({
      type: 'cacheVideoMeta',
      meta: {
        bvid: data.bvid,
        aid: data.aid,
        title: data.title,
        pic: data.pic,
        owner: data.owner && data.owner.name,
        ownerMid: data.owner && data.owner.mid,
        pubdate: data.pubdate,
        desc: data.desc,
        tname: data.tname
      }
    }).catch(() => {});
  }

  async function checkVideoAvailability() {
    const m = String(location.pathname || '').match(/\/video\/(BV[0-9A-Za-z]+)/i);
    if (!m) return;
    const bvid = m[1];
    if (invalidCheckedBvid === bvid) return;
    invalidCheckedBvid = bvid;
    removeInvalidCard(); // 换了视频，先把上一个视频的卡片收掉
    let j = null;
    try {
      const r = await fetch('https://api.bilibili.com/x/web-interface/view?bvid=' + encodeURIComponent(bvid), {
        credentials: 'include'
      });
      j = await r.json();
    } catch (e) {
      return; // 网络失败不判定为失效
    }
    if (!j) return;
    if (j.code === 0 && j.data) {
      rememberVideoMeta(j.data);
      removeInvalidCard();
      return;
    }
    // -412 风控 / -509 限流 不是"视频失效"，不能误报
    if (!INVALID_VIDEO_CODES.has(Number(j.code))) return;
    if (!settings || !settings.restoreInvalid) return;
    if (invalidDismissed.has(bvid)) return;

    // 先显示"正在查找"，再异步补上存档信息
    renderInvalidCard(bvid, j.code, j.message || '', null, '', true);
    let rec = null;
    try {
      rec = await safeSendMessage({ type: 'recoverVideo', bvid });
    } catch (e) {
      rec = null;
    }
    if (invalidDismissed.has(bvid) || invalidCheckedBvid !== bvid) return;
    const meta = rec && rec.ok ? rec.meta : null;
    // 再找"能看的地方"：原视频还活着就给原链接，否则找同名补档
    const backup = await lookupBackup({
      bvid,
      title: (meta && meta.title) || '',
      duration: (meta && meta.duration) || 0,
      ownerMid: (meta && meta.ownerMid) || 0
    });
    if (invalidDismissed.has(bvid) || invalidCheckedBvid !== bvid) return;
    renderInvalidCard(bvid, j.code, j.message || '', meta, (rec && rec.source) || '', false, backup);
  }

  // 找可观看的版本（原视频 / 补档）。开关关掉，或者连标题都没有时直接跳过。
  async function lookupBackup(info) {
    if (!settings || settings.autoFindBackup === false) return null;
    if (!info || (!info.title && !info.bvid)) return null;
    try {
      return await safeSendMessage({
        type: 'findBackup',
        bvid: info.bvid || '',
        aid: info.aid || 0,
        title: info.title || '',
        duration: info.duration || 0,
        ownerMid: info.ownerMid || 0
      });
    } catch (e) {
      return null;
    }
  }

  function removeInvalidCard() {
    if (invalidCardEl && invalidCardEl.parentElement) invalidCardEl.remove();
    invalidCardEl = null;
  }

  function formatDurationText(sec) {
    const n = Math.max(0, Math.round(Number(sec) || 0));
    const h = Math.floor(n / 3600);
    const m = Math.floor((n % 3600) / 60);
    const s = n % 60;
    const p = (x) => String(x).padStart(2, '0');
    return h ? h + ':' + p(m) + ':' + p(s) : m + ':' + p(s);
  }

  function renderInvalidCard(bvid, code, message, meta, source, loading, backup) {
    removeInvalidCard();
    const card = document.createElement('div');
    card.id = 'biliopt-invalid';
    card.className = 'biliopt-invalid';
    const srcLabel = source === 'biliplus' ? _t('invalid.src.biliplus') : (source === 'cache' ? _t('invalid.src.cache') : '');
    const cover = meta && meta.pic ? String(meta.pic).replace(/^http:\/\//, 'https://') : '';
    const title = meta && meta.title ? meta.title : (loading ? _t('invalid.loadingTitle') : _t('invalid.notFoundTitle'));
    const metaLine = meta
      ? [meta.owner ? escapeHtml(meta.owner) : '', escapeHtml(formatPubdate(meta.pubdate)),
         meta.tname ? escapeHtml(meta.tname) : ''].filter(Boolean).join(' · ')
      : '';
    // 能看的入口：原视频还活着就给原链接，否则给找到的补档
    let watch = null;
    if (backup && backup.ok && backup.bvid && backup.kind === 'original') {
      watch = {
        kind: 'original',
        label: _t('invalid.watchOriginal'),
        href: 'https://www.bilibili.com/video/' + backup.bvid + '/',
        tip: _t('invalid.watchOriginalTip')
      };
    } else if (backup && backup.ok && backup.bvid && backup.kind === 'backup') {
      const detail = (backup.title || '') +
        (backup.author ? ' · ' + backup.author : '') +
        (backup.duration ? ' · ' + formatDurationText(backup.duration) : '') +
        (backup.match ? '（' + backup.match + '）' : '');
      watch = {
        kind: 'backup',
        label: _t('invalid.watchBackup'),
        href: 'https://www.bilibili.com/video/' + backup.bvid + '/',
        tip: _t('invalid.watchBackupTip', { detail })
      };
    }
    const autoSearch = !!(settings && settings.autoFindBackup !== false);
    const noBackup = !loading && autoSearch && backup && !backup.ok;
    card.innerHTML = [
      '<div class="biliopt-invalid-head">',
      '<span class="biliopt-invalid-icon">🩹</span>',
      '<span class="biliopt-invalid-heading">', escapeHtml(_t('invalid.heading')), '</span>',
      '<span class="biliopt-invalid-bvid">', escapeHtml(bvid), '</span>',
      '<button class="biliopt-invalid-close" title="', escapeHtml(_t('common.close')), '">×</button>',
      '</div>',
      '<div class="biliopt-invalid-body">',
      cover ? '<img class="biliopt-invalid-cover" src="' + escapeHtml(cover) + '" alt="">' : '',
      '<div class="biliopt-invalid-info">',
      '<div class="biliopt-invalid-title">', escapeHtml(title), '</div>',
      metaLine ? '<div class="biliopt-invalid-meta">' + metaLine + '</div>' : '',
      '<div class="biliopt-invalid-reason">', escapeHtml(invalidReasonText(code, message)), '</div>',
      srcLabel ? '<div class="biliopt-invalid-source">' + escapeHtml(_t('invalid.sourceFrom', { src: srcLabel })) + '</div>' : '',
      loading
        ? '<div class="biliopt-invalid-source">' + escapeHtml(autoSearch ? _t('invalid.loadingHintBackup') : _t('invalid.loadingHint')) + '</div>'
        : '',
      noBackup ? '<div class="biliopt-invalid-source">' + escapeHtml(_t('invalid.noBackup')) + '</div>' : '',
      '</div>',
      '</div>',
      '<div class="biliopt-invalid-actions">',
      watch ? '<a class="biliopt-invalid-btn primary" href="' + escapeHtml(watch.href) + '" target="_blank" rel="noopener" title="' + escapeHtml(watch.tip) + '">' + escapeHtml(watch.label) + '</a>' : '',
      (!watch || watch.kind !== 'original')
        ? '<a class="biliopt-invalid-btn" href="' + escapeHtml('https://www.bilibili.com/video/' + bvid + '/') + '" target="_blank" rel="noopener">' + escapeHtml(_t('invalid.openOriginal')) + '</a>'
        : '',
      recoverLinks(meta, bvid).map(l =>
        '<a class="biliopt-invalid-btn" href="' + escapeHtml(l.href) + '" target="_blank" rel="noopener">' +
        escapeHtml(l.label) + '</a>').join(''),
      '<button class="biliopt-invalid-btn" data-act="copy">', escapeHtml(_t('invalid.copyBv')), '</button>',
      '</div>'
    ].join('');
    document.body.appendChild(card);
    invalidCardEl = card;
    const close = card.querySelector('.biliopt-invalid-close');
    if (close) close.addEventListener('click', () => { invalidDismissed.add(bvid); removeInvalidCard(); });
    const copy = card.querySelector('[data-act="copy"]');
    if (copy) copy.addEventListener('click', () => {
      try { navigator.clipboard.writeText(bvid); copy.textContent = _t('common.copied'); } catch (e) { /* 忽略 */ }
    });
  }

  // ============ 收藏夹 / 列表页的失效条目还原 ============
  // B站 把失效条目渲染成「已失效视频」占位，但卡片的链接里一般还留着 BV / av 号。
  // 这里按文本找到这些占位，用本地缓存或 BiliPlus 存档把标题、封面换回去。
  const INVALID_LABEL = '已失效视频';
  let listRestoreObserver = null;
  let listRestoreTimer = null;
  const listRestoreTried = new Set();

  function isListPage() {
    const host = String(location.hostname || '');
    const p = String(location.pathname || '');
    if (host === 'space.bilibili.com' && p.indexOf('/favlist') >= 0) return true;
    if (p.indexOf('/watchlater') === 0) return true;
    if (p.indexOf('/account/history') === 0) return true;
    return false;
  }

  // 从卡片链接里取 BV 或 av 号
  function extractVideoId(link) {
    if (!link) return null;
    const href = link.getAttribute ? (link.getAttribute('href') || '') : (link.href || '');
    const bv = String(href).match(/\/(BV[0-9A-Za-z]+)/);
    if (bv) return { bvid: bv[1], aid: 0 };
    const av = String(href).match(/\/video\/av(\d+)/i);
    if (av) return { bvid: '', aid: Number(av[1]) };
    return null;
  }

  function initListRestore() {
    if (!isListPage()) return;
    if (listRestoreObserver) { scheduleListRestore(); return; }
    listRestoreObserver = new MutationObserver(() => scheduleListRestore());
    try { listRestoreObserver.observe(document.body, { childList: true, subtree: true }); } catch (e) { /* 忽略 */ }
    scheduleListRestore();
  }

  function scheduleListRestore() {
    clearTimeout(listRestoreTimer);
    listRestoreTimer = setTimeout(restoreInvalidItems, 400);
  }

  function collectInvalidTextNodes() {
    const out = [];
    if (!document.body || !document.createTreeWalker) return out;
    let walker;
    try {
      walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
    } catch (e) { return out; }
    let n = walker.nextNode();
    while (n) {
      if ((n.nodeValue || '').trim() === INVALID_LABEL) {
        const parent = n.parentElement;
        if (parent && !parent.closest('[data-biliopt-restored]')) out.push(n);
      }
      n = walker.nextNode();
    }
    return out;
  }

  async function restoreInvalidItems() {
    if (!settings || !settings.restoreInvalid) return;
    // 离开收藏夹/历史页后停止空转（SPA 导航不会自动断开观察器）
    if (!isListPage()) {
      if (listRestoreObserver) { listRestoreObserver.disconnect(); listRestoreObserver = null; }
      return;
    }
    const nodes = collectInvalidTextNodes();
    if (!nodes.length) return;
    for (const node of nodes.slice(0, 30)) {
      const parent = node.parentElement;
      if (!parent) continue;
      // 向上找包含视频链接的卡片容器（最多 8 层）
      let card = parent;
      let link = null;
      for (let i = 0; i < 8 && card; i++) {
        if (card.querySelector) {
          const a = card.querySelector('a[href*="/video/"]');
          if (a) { link = a; break; }
        }
        card = card.parentElement;
      }
      if (!card || !link) continue;
      const id = extractVideoId(link);
      if (!id) continue;
      const key = id.bvid || ('av' + id.aid);
      if (listRestoreTried.has(key)) continue;
      listRestoreTried.add(key);
      card.setAttribute('data-biliopt-restored', 'pending');
      let rec = null;
      try {
        rec = await safeSendMessage({ type: 'recoverVideo', bvid: id.bvid, aid: id.aid });
      } catch (e) { rec = null; }
      if (!rec || !rec.ok || !rec.meta) {
        if (card.getAttribute && card.getAttribute('data-biliopt-restored') === 'pending') {
          card.removeAttribute('data-biliopt-restored');
        }
        continue;
      }
      if (node.isConnected === false) continue;
      applyRestoredInfo(card, node, rec.meta);
      queueBackupLookup(card, id, rec.meta);
    }
  }

  // 收藏夹/历史里的失效条目：先还原信息，再异步找补档。
  // 找到了就把卡片链接换成补档（点开就能看），找不到保持原样。
  const backupLooked = new Set();
  const backupQueue = [];
  let backupQueueRunning = false;

  function queueBackupLookup(card, id, meta) {
    if (!settings || settings.autoFindBackup === false) return;
    if (!card || !id || !meta || !meta.title) return;
    const key = id.bvid || ('av' + id.aid);
    if (backupLooked.has(key)) return;
    backupLooked.add(key);
    if (backupQueue.length >= 8) return;   // 一页最多查 8 条，避免触发搜索风控
    backupQueue.push({ card, id, meta });
    runBackupQueue();
  }

  async function runBackupQueue() {
    if (backupQueueRunning) return;
    backupQueueRunning = true;
    try {
      while (backupQueue.length) {
        const job = backupQueue.shift();
        let r = null;
        try {
          r = await lookupBackup({
            bvid: job.id.bvid,
            aid: job.id.aid,
            title: (job.meta && job.meta.title) || '',
            duration: (job.meta && job.meta.duration) || 0,
            ownerMid: (job.meta && job.meta.ownerMid) || 0
          });
        } catch (e) { r = null; }
        if (r && r.ok && job.card && job.card.isConnected !== false) {
          if (r.kind === 'backup') applyBackupLink(job.card, r);
          else if (r.kind === 'original') markPlayable(job.card);
        }
        await new Promise(res => setTimeout(res, 300));
      }
    } finally {
      backupQueueRunning = false;
    }
  }

  function markPlayable(card) {
    const badge = card.querySelector && card.querySelector('.biliopt-restored-badge');
    if (badge) badge.textContent = _t('badge.restoredPlayable');
  }

  function applyBackupLink(card, backup) {
    if (!card || !backup || !backup.bvid) return;
    const link = card.querySelector && card.querySelector('a[href*="/video/"]');
    if (link && link.setAttribute) {
      link.setAttribute('href', 'https://www.bilibili.com/video/' + backup.bvid + '/');
      link.setAttribute('title', _t('badge.restoredBackupTip', { title: backup.title || '' }));
    }
    const badge = card.querySelector && card.querySelector('.biliopt-restored-badge');
    if (badge) badge.textContent = _t('badge.restoredBackup');
    if (card.setAttribute) card.setAttribute('data-biliopt-backup', backup.bvid);
  }

  function applyRestoredInfo(card, textNode, meta) {
    if (!meta || !meta.title) return;
    const title = meta.title;
    if (textNode && textNode.parentNode) {
      const span = document.createElement('span');
      span.className = 'biliopt-restored-title';
      span.textContent = title;
      span.title = title;
      textNode.parentNode.replaceChild(span, textNode);
    } else {
      const t = card.querySelector('.bili-video-card__title, [class*="title"]');
      if (t) { t.textContent = title; t.title = title; }
    }
    // 封面：优先替换视频链接里的那张图
    const cover = card.querySelector('a[href*="/video/"] img') || card.querySelector('img');
    if (cover && meta.pic) {
      cover.setAttribute('src', String(meta.pic).replace(/^http:\/\//, 'https://'));
      // 不要加 referrerpolicy="no-referrer"：B 站图床校验 Referer，去掉会 403 → 页面显示「图片无法预览」
    }
    if (!card.querySelector('.biliopt-restored-badge')) {
      const badge = document.createElement('span');
      badge.className = 'biliopt-restored-badge';
      badge.textContent = _t('badge.restored');
      card.appendChild(badge);
    }
    if (card.classList) card.classList.add('biliopt-restored');
    card.setAttribute('data-biliopt-restored', 'done');
  }

  // ============ v1.9 本地洞察：探索 / 相似 / 速览 / 画面类型 / 评论过滤 ============

  const INSIGHT_DEFAULTS = { commentGuard: true, spamFoldAt: 0.55, explore: 0.2, summary: true, frameType: true };
  function insightConf() {
    return Object.assign({}, INSIGHT_DEFAULTS, (settings && settings.insight) || {});
  }

  // ---- 探索策略：UCB 选簇 + 每 10 张卡给 rate*10 个探索位 ----
  const exploreState = { cluster: -1, budget: 0, refilledAt: 0 };
  function refreshExplorePlan() {
    const conf = insightConf();
    if (!Insight || !InterestML || !settings.interestModel || conf.explore <= 0) {
      exploreState.cluster = -1; exploreState.budget = 0;
      return exploreState;
    }
    const plan = InterestML.planExplore(settings.interestModel, settings.exploreStats || {}, { rate: conf.explore });
    exploreState.cluster = plan.ok ? plan.exploreCluster : -1;
    // 预算按"每批 10 张"重置，避免一次刷新把探索位用光后整页不再探索
    exploreState.budget = plan.budget;
    exploreState.refilledAt = Date.now();
    return exploreState;
  }

  /** 这张卡能不能占一个探索位（同一批里最多 budget 张） */
  // 簇 id 只接受非负数字或 custom:<名字>；脏数据（null / 空串 / 超长）直接当无效，
  // 否则 String(null)==='null' 会让它在后台统计里占一个假簇
  function isValidClusterId(cluster) {
    if (typeof cluster === 'number') return Number.isFinite(cluster) && cluster >= 0;
    if (typeof cluster === 'string') return /^(\d+|custom:[^\s]{1,40})$/.test(cluster);
    return false;
  }

  function takeExploreSlot(cluster) {
    if (!Insight || exploreState.cluster < 0 || exploreState.budget <= 0) return false;
    if (Number(cluster) !== Number(exploreState.cluster)) return false;
    if (Date.now() - exploreState.refilledAt > 60000) refreshExplorePlan();
    exploreState.budget--;
    return true;
  }

  function noteExplore(kind, cluster) {
    if (!settings || !Number.isFinite(Number(cluster)) || Number(cluster) < 0) return;
    const stats = Object.assign({}, settings.exploreStats || {});
    const k = String(cluster);
    if (!stats[k]) stats[k] = { n: 0, clicks: 0 };
    stats[k][kind === 'click' ? 'clicks' : 'n']++;
    settings.exploreStats = stats;
    chrome.runtime.sendMessage({ type: 'saveSettings', settings: { exploreStats: stats } }).catch(() => {});
  }

  // 低分但属于"欠曝光簇"的卡片打「🧭 探索」，点开后计一次 click
  function markExploreCard(card, score, cluster) {
    if (!card || card.querySelector('.biliopt-explore-badge')) return;
    if (!isValidClusterId(cluster) || !takeExploreSlot(cluster)) return;
    const badge = document.createElement('span');
    badge.className = 'biliopt-explore-badge';
    badge.textContent = _t('badge.explore');
    badge.title = _t('badge.exploreTip');
    card.appendChild(badge);
    noteExplore('show', cluster);
    const link = card.querySelector('a[href*="/video/"]') || (card.closest && card.closest('a'));
    if (link) badge.dataset.cluster = String(cluster);
  }

  // ---- 相似视频 / 相似 UP ----
  let similarSpace = null;
  let similarSpaceKey = '';
  function interestSpaceFor(watchLog) {
    if (!InterestML || !Array.isArray(watchLog) || watchLog.length < 4) return null;
    const key = watchLog.length + '|' + (watchLog[watchLog.length - 1] || {}).ts;
    if (similarSpace && similarSpaceKey === key) return similarSpace;
    similarSpace = InterestML.makeSpace(watchLog);
    similarSpaceKey = key;
    return similarSpace;
  }

  function computeSimilar(info) {
    if (!InterestML || !info) return null;
    const space = interestSpaceFor(settings.watchLog || []);
    if (!space || !space.size) return null;
    const query = { title: info.title, tags: info.tags || [], tname: info.tname, author: info.author, bvid: info.bvid, aid: info.aid || '' };
    const selfKey = info.bvid ? 'bv:' + info.bvid
      : (/^\d+$/.test(String(info.aid || '')) ? 'av:' + String(info.aid) : '');
    const vids = InterestML.similarVideos(space, query, 4, { excludeKey: selfKey, minScore: 0.12 });
    const ups = InterestML.similarUps(space, query, 3, { minCount: 2 });
    if ((!vids.ok && !ups.ok)) return null;
    return { videos: vids.ok ? vids.items : [], ups: ups.ok ? ups.items : [] };
  }

  // ---- 视频页信息（速览用；只读页面已有文本） ----
  // B站的简介容器里混着一个「展开更多 / 收起」按钮（.toggle-btn）。
  // 直接读 textContent 会把按钮文字当成简介的一部分，速览里就出现「…展开更多」这种假内容。
  function cleanDesc(t) {
    return String(t || '')
      .replace(/(展开更多|收起|展开|查看更多|更多内容)/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/[\s,，、]+$/, '')
      .trim();
  }

  function pageVideoInfo() {
    const q = (sel) => {
      const el = document.querySelector(sel);
      return el ? (el.textContent || '').replace(/\s+/g, ' ').trim() : '';
    };
    const title = q('h1.video-title') || q('#viewbox_report h1') || q('h1[title]') || document.title.replace(/_哔哩哔哩.*$/, '');
    // 优先取正文容器 .basic-desc-info（不含按钮），拿不到再退回 #v_desc 并清洗掉按钮文字
    const desc = cleanDesc(q('.basic-desc-info')) ||
      cleanDesc(q('#v_desc')) ||
      cleanDesc(q('.desc-info-text')) ||
      cleanDesc(q('.video-desc')) ||
      cleanDesc((document.querySelector('meta[name="description"]') || {}).content) || '';
    const parts = [...document.querySelectorAll('.list-box li a, #multi_page .list-box a, .video-pod__item .title')]
      .map(el => (el.textContent || '').trim()).filter(Boolean).slice(0, 20);
    const comments = [...document.querySelectorAll('.reply-content, .reply-item .text-con')]
      .map(el => (el.textContent || '').trim()).filter(t => t.length >= 4).slice(0, 8);
    const tags = (typeof getVideoTags === 'function' ? getVideoTags() : []).slice(0, 12);
    const crumb = q('.video-tag') || q('.tag-area .tag') || '';
    const ids0 = mediaIdFromUrl();
    const bv = ids0.bvid;
    const author = q('.up-name') || q('.username') || '';
    return { title, desc, parts, comments, tags, tname: crumb, author, bvid: bv };
  }

  // ---- 画面类型：抽 3 帧，降采样到 160×90 后算特征 ----
  // v1.9.6：绝不 seek。
  // 旧实现为了取 3 帧会把 currentTime 拖到 20% / 50% / 80% 再拖回原位，
  // 用户看到的就是「进度条往后跳一下、又退回刚才的位置」。
  // 现在只在自然播放中抓真实帧，暂停时只抓当前这一帧。
  function sampleVideoFrames(video, count) {
    return new Promise((resolve) => {
      if (!video || !video.videoWidth) { resolve([]); return; }
      const w = 160, h = Math.max(1, Math.round(160 * video.videoHeight / video.videoWidth));
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext && canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) { resolve([]); return; }
      const total = Math.max(1, Math.min(count || 3, 4));
      const gap = 220;        // 相邻两帧的最小间隔：够看出运动，又不会让卡片等太久
      const budget = 2600;    // 总预算，超时就用已经拿到的帧
      const frames = [];
      let done = false;
      let timer = null;
      let lastAt = 0;

      const grab = () => {
        try {
          ctx.drawImage(video, 0, 0, w, h);
          frames.push({ data: ctx.getImageData(0, 0, w, h).data, width: w, height: h });
          lastAt = Date.now();
          return true;
        } catch (e) { return false; }
      };
      const finish = () => {
        if (done) return;
        done = true;
        if (timer) clearTimeout(timer);
        resolve(frames);
      };
      timer = setTimeout(finish, budget);

      // 暂停中的视频没有新帧可等，抓一帧就够（运动特征会缺省，不硬猜）
      if (video.paused) {
        grab();
        finish();
        return;
      }
      if (typeof video.requestVideoFrameCallback === 'function') {
        const tick = () => {
          if (done) return;
          if (!video.paused && Date.now() - lastAt >= gap) {
            if (!grab() || frames.length >= total) { finish(); return; }
          }
          video.requestVideoFrameCallback(tick);
        };
        video.requestVideoFrameCallback(tick);
        return;
      }
      const step = () => {
        if (done) return;
        if (!grab() || frames.length >= total) { finish(); return; }
        setTimeout(step, gap);
      };
      grab();
      if (frames.length >= total) { finish(); return; }
      setTimeout(step, gap);
    });
  }

  async function describeVideoNow(video) {
    if (!Insight || !video) return null;
    const frames = await sampleVideoFrames(video, 3);
    if (!frames.length) return null;
    const feats = frames.map((f, i) => Insight.frameFeatures(f, i > 0 ? frames[i - 1] : null));
    return Insight.describeFrames(feats);
  }

  // ---- 视频页洞察卡（速览 + 画面类型 + 相似） ----
  let insightEl = null;
  let insightSig = '';
  let insightBusy = false;

  async function refreshInsightCard() {
    if (!isVideoPage() || !settings || !settings.enabled) return;
    const conf = insightConf();
    if (!Insight || (!conf.summary && !conf.frameType)) { if (insightEl) { insightEl.remove(); insightEl = null; } return; }
    // 插在标题下方的信息条，打开视频就能看到；评论区只是最后兜底。
    const anchor = document.querySelector('#arc_toolbar_report') ||
      document.querySelector('#viewbox_report') || findCommentRoot();
    if (!anchor) return;
    const info = pageVideoInfo();
    const sig = [info.bvid, info.title, info.parts.length, info.comments.length, info.tags.join(',')].join('|');
    if (insightBusy) return;
    if (insightEl && insightEl.isConnected && insightSig === sig) return;
    insightBusy = true;

    const video = document.querySelector('video');
    let frame = null;
    if (conf.frameType) { try { frame = await describeVideoNow(video); } catch (e) { frame = null; } }
    const summary = conf.summary ? Insight.summarizeVideo(info) : null;
    const similar = computeSimilar(info);
    insightBusy = false;

    if (!insightEl) {
      insightEl = document.createElement('div');
      insightEl.className = 'biliopt-insight';
    }
    insightSig = sig;
    insightEl.innerHTML = '';
    insightEl.appendChild(buildInsightHTML(info, summary, frame, similar));
    if (!insightEl.isConnected) {
      if (typeof anchor.insertAdjacentElement === 'function') anchor.insertAdjacentElement('afterend', insightEl);
      else anchor.parentNode.insertBefore(insightEl, anchor.nextSibling || anchor);
    }
    insightEl.style.display = playerExpanded() ? 'none' : '';
  }

  // 相似的视频/UP 要能点进去：标题文字外面套一层链接
  function insightLink(href, text, title) {
    const a = document.createElement('a');
    a.className = 'biliopt-insight-link';
    a.href = href;
    a.target = '_blank';
    a.rel = 'noreferrer noopener';
    a.title = title || text;
    a.textContent = text;
    return a;
  }

  function videoHrefOf(rec) {
    const r = rec || {};
    const bv = String(r.bvid || '').trim();
    if (/^BV[0-9A-Za-z]+$/.test(bv)) return 'https://www.bilibili.com/video/' + bv;
    // 老视频只有 av 号，同样能跳
    const av = String(r.aid || r.av || '').trim().replace(/^av/i, '');
    if (/^\d{1,15}$/.test(av)) return 'https://www.bilibili.com/video/av' + av;
    if (r.url) return r.url;
    if (r.link) return r.link;
    return '';
  }

  function buildInsightHTML(info, summary, frame, similar) {
    const box = document.createElement('div');
    const rows = [];
    if (frame && frame.tags && frame.tags.length) {
      const m = frame.metrics || {};
      const bits = [];
      if (m.letterbox !== null && m.letterbox !== undefined && m.letterbox > 0.06) bits.push(_t('insight.metric.letterbox', { pct: Math.round(m.letterbox * 100) }));
      if (m.stillShare !== null && m.stillShare !== undefined) bits.push(_t('insight.metric.still', { pct: Math.round(m.stillShare * 100) }));
      if (m.sat !== null && m.sat !== undefined) bits.push(_t('insight.metric.sat', { val: m.sat.toFixed(2) }));
      if (m.edge !== null && m.edge !== undefined) bits.push(_t('insight.metric.edge', { val: m.edge.toFixed(2) }));
      rows.push([_t('insight.row.frame'), frame.tags.join(' · ') + (bits.length ? '\n' + bits.join('　') : '')]);
    }
    if (summary && summary.bullets && summary.bullets.length) {
      rows.push([_t('insight.row.summary'), summary.bullets.join('\n')]);
    }
    // 简介全文一行：不截断。极长时只把字号调小，仍然把作者原话完整放出来。
    if (summary && summary.desc) {
      const cls = summary.descVeryLong
        ? 'biliopt-insight-desc biliopt-insight-desc--xxs'
        : (summary.descLong ? 'biliopt-insight-desc biliopt-insight-desc--sm' : 'biliopt-insight-desc');
      rows.push([_t('insight.row.desc'), summary.desc, cls]);
    }
    // 只显示真的有关系的：0% 的条目对用户是噪音
    const simVids = (similar && similar.videos ? similar.videos : []).filter(v => v.score >= 0.15);
    const simUps = (similar && similar.ups ? similar.ups : []).filter(u => u.score >= 0.12);
    if (simVids.length) {
      const wrap = document.createElement('span');
      wrap.className = 'biliopt-insight-links';
      simVids.forEach((v, i) => {
        if (i) wrap.appendChild(document.createElement('br'));
        const title = (v.rec && v.rec.title) || _t('common.untitled');
        const href = videoHrefOf(v.rec);
        const label = title.slice(0, 42) + _t('insight.simScore', { pct: Math.round(v.score * 100) });
        // 没有 bvid/url 的历史记录只能显示成文字，不给假链接
        wrap.appendChild(href ? insightLink(href, label, title) : (() => {
          const sp = document.createElement('span'); sp.textContent = label; return sp;
        })());
      });
      rows.push([_t('insight.row.simVideos'), '', '', wrap]);
    }
    if (simUps.length) {
      const wrap = document.createElement('span');
      wrap.className = 'biliopt-insight-links';
      simUps.forEach((u, i) => {
        if (i) wrap.appendChild(document.createElement('br'));
        const label = _t('insight.simUpLabel', { name: u.name, count: u.count, pct: Math.round(u.score * 100) });
        wrap.appendChild(u.mid ? insightLink('https://space.bilibili.com/' + u.mid, label, _t('insight.openSpace', { name: u.name })) : (() => {
          const sp = document.createElement('span'); sp.textContent = label; return sp;
        })());
      });
      rows.push([_t('insight.row.simUps'), '', '', wrap]);
    }
    const head = document.createElement('div');
    head.className = 'biliopt-insight-head';
    head.textContent = _t('insight.head');
    const note = document.createElement('span');
    note.className = 'biliopt-insight-note';
    note.textContent = _t('insight.note');
    head.appendChild(note);
    box.appendChild(head);

    if (!rows.length) {
      const empty = document.createElement('div');
      empty.className = 'biliopt-insight-row';
      empty.textContent = _t('insight.empty');
      box.appendChild(empty);
      return box;
    }
    for (const [label, text, extraCls, node] of rows) {
      const row = document.createElement('div');
      row.className = 'biliopt-insight-row' + (extraCls ? ' ' + extraCls : '');
      const b = document.createElement('b');
      b.textContent = label;
      row.appendChild(b);
      if (node) {
        row.appendChild(node);
      } else {
        const span = document.createElement('span');
        span.textContent = text;
        span.style.whiteSpace = 'pre-line';
        row.appendChild(span);
      }
      box.appendChild(row);
    }
    if (summary && summary.note) {
      const foot = document.createElement('div');
      foot.className = 'biliopt-insight-foot';
      foot.textContent = summary.note;
      box.appendChild(foot);
    }
    return box;
  }

  function scheduleInsightCard() {
    const conf = insightConf();
    if (!Insight || (!conf.summary && !conf.frameType)) return;
    [900, 2200, 4200, 7000].forEach(t => setTimeout(refreshInsightCard, t));
  }

  // ---- 评论过滤：折叠疑似广告/刷屏 ----
  let commentGuardBound = false;
  let insightCommentObserver = null;
  const commentSeen = new Map(); // 文本 → 出现次数（判刷屏）
  const spamStats = { scanned: 0, folded: 0 };

  // B 站新版评论是自定义元素 + shadow DOM（bili-comment-renderer#comment → shadowRoot → #content
  // → bili-rich-text → shadowRoot），普通选择器一个都命中不到，所以要递归穿进去取文本。
  function deepText(node, depth, out) {
    if (!node || depth > 8) return out;
    const kids = node.childNodes;
    if (!kids) return out;
    for (let i = 0; i < kids.length; i++) {
      const c = kids[i];
      if (c.nodeName === 'STYLE' || c.nodeName === 'SCRIPT' || c.nodeName === 'TEMPLATE' || c.nodeName === 'NOSCRIPT') continue;
      if (c.nodeType === 3) out.push(c.nodeValue || '');
      else if (c.nodeType === 1) {
        // shadow 里没文本就退回 light DOM：自定义元素可能两者都有（bili-rich-text 就是）
        const before = out.length;
        if (c.shadowRoot) deepText(c.shadowRoot, depth + 1, out);
        if (out.length === before) deepText(c, depth + 1, out);
      }
    }
    return out;
  }

  function commentTextOf(item) {
    if (!item) return '';
    const legacy = item.querySelector && item.querySelector('.reply-content, .text-con, [class*="reply-content"]');
    const raw = legacy
      ? (legacy.textContent || '')
      : deepText(item.shadowRoot || item, 0, []).join(' ');
    return String(raw).replace(/\s+/g, ' ').trim();
  }

  // 收集评论节点：老版 .reply-item + 新版 bili-comment-renderer（含 reply），都要能进 shadowRoot
  function collectCommentHosts() {
    const hosts = [];
    const seen = new Set();
    const push = (el) => {
      if (!el || seen.has(el)) return;
      seen.add(el);
      hosts.push(el);
    };
    const visit = (root, depth) => {
      if (!root || depth > 8) return;
      let list;
      try { list = root.querySelectorAll('bili-comment-renderer, bili-comment-reply-renderer, .reply-item, .comment-item'); } catch (e) { return; }
      for (let i = 0; i < list.length; i++) push(list[i]);
      let all;
      try { all = root.querySelectorAll('*'); } catch (e) { return; }
      for (let i = 0; i < all.length; i++) {
        if (all[i].shadowRoot) visit(all[i].shadowRoot, depth + 1);
      }
    };
    visit(document, 0);
    return hosts;
  }

  function isAppealedComment(text) {
    const norm = String(text || '').trim().slice(0, 200);
    if (!norm || !settings || !Array.isArray(settings.spamAppeals)) return false;
    return settings.spamAppeals.includes(norm);
  }

  function foldComment(item, r) {
    const root = item.shadowRoot || item;
    const body = root.querySelector && root.querySelector('#content, .reply-content, .text-con');
    if (body) body.style.display = 'none';
    const bar = document.createElement('div');
    bar.className = 'biliopt-cmt-spam-bar';
    // shadow DOM 里读不到 content.css，只能内联样式
    bar.style.cssText = 'margin:8px 0 0;padding:8px 10px;border-radius:8px;background:rgba(255,107,129,.10);'
      + 'border:1px solid rgba(255,107,129,.55);color:#d23b52;font-size:12px;line-height:1.6;'
      + 'display:flex;gap:8px;align-items:center;flex-wrap:wrap';
    const why = r.hits.filter(h => h.weight > 0).map(h => h.note).slice(0, 2).join(' / ');
    const label = document.createElement('span');
    label.textContent = _t('spam.label', { why: why || _t('spam.whyDefault'), pct: Math.round(r.score * 100) });
    const show = document.createElement('button');
    show.textContent = _t('spam.expand');
    show.style.cssText = 'border:1px solid rgba(255,107,129,.6);border-radius:6px;padding:2px 8px;cursor:pointer;background:#fff;color:#d23b52;font-size:12px';
    show.addEventListener('click', () => {
      const hidden = body && body.style.display === 'none';
      if (body) body.style.display = hidden ? '' : 'none';
      show.textContent = hidden ? _t('spam.collapse') : _t('spam.expand');
    });
    const appeal = document.createElement('button');
    appeal.textContent = _t('spam.appeal');
    appeal.style.cssText = show.style.cssText;
    appeal.addEventListener('click', () => {
      if (body) body.style.display = '';
      bar.remove();
      item.setAttribute('data-biliopt-guarded', 'appealed');
      const rawText = commentTextOf(item);
      const norm = String(rawText || '').trim().slice(0, 200);
      if (norm && settings) {
        const list = Array.isArray(settings.spamAppeals) ? settings.spamAppeals.slice() : [];
        if (!list.includes(norm)) list.push(norm);
        settings.spamAppeals = list.slice(-100);
      }
      try { chrome.runtime.sendMessage({ type: 'learnSpamAppeal', text: rawText }).catch(() => {}); } catch (e) { /* ignore */ }
    });
    bar.appendChild(label);
    bar.appendChild(show);
    bar.appendChild(appeal);
    root.appendChild(bar);
  }

  function guardOneComment(item) {
    if (!Insight || !item || item.getAttribute('data-biliopt-guarded')) return;
    const text = commentTextOf(item);
    if (!text) return;
    if (isAppealedComment(text)) {
      item.setAttribute('data-biliopt-guarded', 'appealed');
      return;
    }
    item.setAttribute('data-biliopt-guarded', '1');
    spamStats.scanned++;
    const n = (commentSeen.get(text) || 0) + 1;
    commentSeen.set(text, n);
    const conf = insightConf();
    const r = Insight.scoreComment(text, { repeats: n - 1, foldAt: conf.spamFoldAt });
    if (!r.fold) return;
    spamStats.folded++;
    foldComment(item, r);
    if (conf.statistics !== false) updatePanelStats();
  }

  function scanComments() {
    if (!settings || !settings.enabled) return;
    const conf = insightConf();
    if (!Insight || !conf.commentGuard || !isVideoPage()) return;
    collectCommentHosts().forEach(guardOneComment);
  }

  function initCommentGuard() {
    if (commentGuardBound) return;
    commentGuardBound = true;
    insightCommentObserver = new MutationObserver(() => debounce(scanComments, 700));
    insightCommentObserver.observe(document.body, { childList: true, subtree: true });
    setTimeout(scanComments, 1600);
    // 评论是滚动懒加载 + shadow DOM 内部渲染，MutationObserver 看不见 shadow 里的变化，
    // 所以再挂一个低频定时器兜底（1.8s 一次，开销只有一次 querySelectorAll）。
    if (!window.__bilioptCommentTicker) {
      window.__bilioptCommentTicker = setInterval(scanComments, 1800);
    }
  }

  // 本地洞察（v1.9）的导出必须放在 v1.9 代码块之后：
  // 那些是 const 声明，写在上面的对象字面量里会撞 TDZ（Cannot access before initialization）。
  Object.assign(window.__bilioptInternals, {
    pagePath, isVideoPage, cleanDesc, uidFromHref, videoUid, spaceUid, injectVideoUid, injectSpaceUid, renderUid, scheduleUid, insightConf, refreshExplorePlan, takeExploreSlot, noteExplore, markExploreCard,
    interestSpaceFor, computeSimilar, pageVideoInfo, sampleVideoFrames, describeVideoNow, exploreState,
    refreshInsightCard, scheduleInsightCard, scanComments, guardOneComment, spamStats,
    buildInsightHTML, insightLink, videoHrefOf
  });
  // ---- 视频页标签展示（视频下方、评论上方；全屏/网页全屏时隐藏） ----
  let videoTagEl = null;
  let videoTagTimers = [];
  let fullscreenWatchTimer = null;
  let videoTagObserver = null;

  function findCommentRoot() {
    const sels = ['#commentapp', '#comment', '.comment-container',
      '[class*="comment-container"]', '.bili-comments', '#comment-list'];
    for (const sel of sels) {
      const el = document.querySelector(sel);
      if (el) return el;
    }
    return null;
  }

  function playerExpanded() {
    if (document.fullscreenElement) return true;
    const p = document.querySelector('.bpx-player-container');
    if (p) {
      const st = p.getAttribute('data-screen');
      if (st === 'full' || st === 'web') return true;
    }
    return false;
  }

  function removeVideoTags() {
    if (videoTagEl) { videoTagEl.remove(); videoTagEl = null; }
  }

  function renderVideoTags() {
    if (!isVideoPage()) return;
    const anchor = findCommentRoot();
    const fallback = document.querySelector('#arc_toolbar_report') || document.querySelector('#viewbox_report');
    const target = anchor || fallback;
    if (!target) return;
    const tags = getVideoTags().slice(0, 12);
    const sig = tags.join('|');
    if (videoTagEl && videoTagEl.getAttribute('data-sig') === sig && videoTagEl.isConnected) {
      videoTagEl.style.display = playerExpanded() ? 'none' : '';
      return;
    }
    if (!videoTagEl) {
      videoTagEl = document.createElement('div');
      videoTagEl.className = 'biliopt-video-tags';
    }
    videoTagEl.innerHTML = '';
    const label = document.createElement('span');
    label.className = 'biliopt-video-tags-label';
    label.setAttribute('data-i18n', 'tags.head');
    label.textContent = _t('tags.head');
    videoTagEl.appendChild(label);
    if (!tags.length) {
      const empty = document.createElement('span');
      empty.className = 'biliopt-video-tags-empty';
      empty.setAttribute('data-i18n', 'tags.empty');
      empty.textContent = _t('tags.empty');
      videoTagEl.appendChild(empty);
    } else {
      tags.forEach(t => {
        const chip = document.createElement('a');
        chip.className = 'biliopt-video-tag';
        chip.textContent = t;
        chip.href = 'https://search.bilibili.com/all?keyword=' + encodeURIComponent(t);
        chip.target = '_blank';
        chip.rel = 'noopener';
        videoTagEl.appendChild(chip);
      });
    }
    if (videoTagEl.parentElement !== target.parentElement || videoTagEl.nextElementSibling !== target) {
      target.parentElement.insertBefore(videoTagEl, target);
    }
    videoTagEl.setAttribute('data-sig', sig);
    videoTagEl.style.display = playerExpanded() ? 'none' : '';
  }

  function scheduleVideoTags() {
    videoTagTimers.forEach(t => clearTimeout(t));
    videoTagTimers = [600, 1500, 3000, 6000].map(ms => setTimeout(renderVideoTags, ms));
    if (!fullscreenWatchTimer) {
      fullscreenWatchTimer = setInterval(() => {
        if (!videoTagEl) return;
        videoTagEl.style.display = playerExpanded() ? 'none' : '';
      }, 400);
    }
    if (!videoTagObserver) {
      let pending = null;
      videoTagObserver = new MutationObserver(() => {
        if (pending) return;
        pending = setTimeout(() => { pending = null; renderVideoTags(); }, 400);
      });
      videoTagObserver.observe(document.body, { childList: true, subtree: true });
    }
  }

  // ---- festival / only 同人活动页学习 ----
  let lastFestivalKey = '';
  function initFestivalLearn() {
    const key = location.pathname + location.search;
    if (key === lastFestivalKey) return;
    lastFestivalKey = key;
    setTimeout(() => {
      if (!settings || !settings.enabled) return;
      const rawTitle = (document.title || '').split('_')[0];
      const name = rawTitle.replace(/[《》【】「」\s]/g, '')
        .replace(/创作挑战|创作接力|创作活动|Bonly|bonly|Only|only/g, '');
      if (name.length >= 2 && name.length <= 20) {
        addLearnedCount(name, 3);
        cleanLearnedTags();
        safeSendMessage({ type: 'saveSettings', settings: { learnedTags: settings.learnedTags } }).catch(() => {});
        console.log('[B站优化助手] 已学习活动标签:', name, '| 学习库共', Object.keys(settings.learnedTags).length, '条');
      }
    }, 5000);
  }

  // ---- 标签学习 ----
  function recordTagsAfterDelay() {
    if (tagLearnInterval) clearInterval(tagLearnInterval);
    let elapsed = 0;
    tagLearnInterval = setInterval(() => {
      elapsed += 5;
      if (elapsed >= 10) { // 停留满10秒记录本次浏览的标签
        clearInterval(tagLearnInterval); tagLearnInterval = null;
        recordCurrentTags();
      }
    }, 5000);
  }

  function getVideoTags() {
    const tags = new Set();
    const add = (els) => els.forEach(el => {
      const t = el.textContent.trim();
      if (t && t.length <= 20 && !t.includes('更多')) tags.add(t);
    });
    const panel = document.querySelectorAll('.tag-panel a, #v_tag a, .tag-link, .tag-item, [class*="tag-panel"] a');
    if (panel.length) add(panel);
    else add(document.querySelectorAll('a[href*="/tag/"]'));
    return [...tags];
  }

  // 视频页的语料：标题 / BV / UP 主 / 官方 tag。
  // 爬不到标签也要记——标题本身就是最强的兴趣信号，番剧页更是只有标题。
  function videoPageInterestInfo(tags) {
    const ids = mediaIdFromUrl();
    const bvid = ids.bvid;
    const aid = ids.aid;
    const titleEl = document.querySelector('h1.video-title, #viewbox_report h1, .video-title, [class*="video-title"]');
    let title = titleEl ? titleEl.textContent.trim() : '';
    if (!title) title = String(document.title || '').split('_')[0].trim();
    const authorEl = pickAnchor('.up-name, .username, [class*="up-name"], #v_upinfo .username');
    return {
      bvid,
      aid,
      title: title.slice(0, 120),
      tags: Array.isArray(tags) ? tags : [],
      tname: '',
      authorName: authorEl ? authorEl.textContent.trim() : ''
    };
  }

  async function recordCurrentTags() {
    if (!settings || !settings.enabled) return;
    let tags = getVideoTags();
    if (!tags.length && isBangumiPage()) {
      const h1 = document.querySelector('h1, .bangumi-title, [class*="bangumi-title"]');
      const name = h1 ? h1.textContent.trim().replace(/[《》【】「」\s]/g, '') : '';
      if (name && name.length <= 20) tags = [name];
    }
    // 兴趣聚类：看满 10 秒就算一次强正样本，不管有没有爬到官方 tag
    rememberInterested(videoPageInterestInfo(tags), 'watch');
    if (!tags.length) return;
    const learned = { ...(settings.learnedTags || {}) };
    settings.learnedTags = learned;
    for (const t of tags) addLearnedCount(t, 3); // 视频页完整观看权重3
    cleanLearnedTags();
    try {
      await chrome.runtime.sendMessage({ type: 'saveSettings', settings: { learnedTags: settings.learnedTags } });
      console.log('[B站优化助手] 已学习标签:', tags.join(', '), '| 学习库共', Object.keys(settings.learnedTags).length, '条');
      updatePanelStats();
    } catch (e) { /* 忽略 */ }
  }

  // ---- 标题/简介翻译 ----
  let metaTranslateTimers = [];
  function clearMetaTranslateTimers() {
    metaTranslateTimers.forEach(t => clearTimeout(t));
    metaTranslateTimers = [];
  }
  function scheduleMetaTranslate() {
    clearMetaTranslateTimers();
    addMetaTranslateButton();
    [600, 1800, 3500].forEach(delay => {
      metaTranslateTimers.push(setTimeout(() => {
        if (settings && settings.enabled && isVideoPage()) addMetaTranslateButton();
      }, delay));
    });
  }

  function addMetaTranslateButton() {
    const titleEl = document.querySelector('h1.video-title, #viewbox_report h1, .video-info-title-inner h1, .playlist-video-title, .video-title, [class*="video-title"]');
    if (titleEl && settings.translate.title) {
      addTranslateButton(titleEl, () => titleEl.textContent.trim(), { inline: true });
    }
    const descEl = document.querySelector('.basic-desc-info, .desc-info-text, .video-desc-container .desc-info-text, .video-desc, [class*="desc-info"]');
    if (descEl && settings.translate.intro) {
      addTranslateButton(descEl, () => descEl.textContent.trim(), { inline: false });
    }
  }

  function addTranslateButton(container, getText, opts) {
    if (container.querySelector('.biliopt-tr-btn')) return;
    const btn = document.createElement('button');
    btn.className = 'biliopt-tr-btn';
    btn.textContent = _t('tr.btn');
    btn.title = _t('tr.btnTip');
    btn.addEventListener('click', async () => {
      const src = getText().replace(/🌐.*$/, '').trim();
      if (!src) return;
      btn.textContent = _t('tr.busy');
      btn.disabled = true;
      try {
        const resp = await chrome.runtime.sendMessage({
          type: 'translate', texts: [src], target: settings.translate.target
        });
        if (resp && resp.ok && resp.results[0] && resp.results[0].translated) {
          const t = resp.results[0].translated;
          let tdiv = container.querySelector('.biliopt-tr-text');
          if (!tdiv) {
            tdiv = document.createElement('div');
            tdiv.className = 'biliopt-tr-text' + (opts.inline ? ' biliopt-tr-inline' : '');
            container.appendChild(tdiv);
          }
          tdiv.textContent = _t('tr.prefix', { text: t });
          btn.textContent = '✅';
          btn.title = _t('tr.origTip', { text: src });
        } else {
          btn.textContent = _t('tr.btn');
        }
      } catch (e) {
        btn.textContent = _t('tr.btn');
      }
      btn.disabled = false;
    });
    container.appendChild(btn);
  }

  // ---- 评论翻译 ----
  function initCommentTranslate() {
    if (commentObserver) { commentObserver.disconnect(); commentObserver = null; }
    commentObserver = new MutationObserver(() => debounce(addCommentBtns, 600));
    commentObserver.observe(document.body, { childList: true, subtree: true });
    setTimeout(addCommentBtns, 1500);
  }

  function addCommentBtns() {
    if (!settings || !settings.enabled || !settings.translate.comment) return;
    document.querySelectorAll('.reply-item, .reply-list .reply, .comment-item, [class*="reply-item"]').forEach(item => {
      if (item.querySelector('.biliopt-cmt-btn')) return;
      const contentEl = item.querySelector('.reply-content, .reply-info, .text-con, [class*="reply-content"]');
      if (!contentEl) return;
      const text = contentEl.textContent.trim();
      if (!text || text.length < 2) return;
      const btn = document.createElement('button');
      btn.className = 'biliopt-cmt-btn';
      btn.textContent = _t('tr.cmtBtn');
      btn.title = _t('tr.cmtBtnTip');
      btn.addEventListener('click', async () => {
        btn.textContent = '…';
        btn.disabled = true;
        try {
          const resp = await chrome.runtime.sendMessage({
            type: 'translate', texts: [text], target: settings.translate.target
          });
          if (resp && resp.ok && resp.results[0] && resp.results[0].translated) {
            const t = resp.results[0].translated;
            let tdiv = item.querySelector('.biliopt-cmt-tr');
            if (!tdiv) {
              tdiv = document.createElement('div');
              tdiv.className = 'biliopt-cmt-tr';
              contentEl.appendChild(tdiv);
            }
            tdiv.textContent = '🌐 ' + t;
            btn.textContent = '✅';
          } else {
            btn.textContent = _t('tr.cmtBtn');
          }
        } catch (e) {
          btn.textContent = _t('tr.cmtBtn');
        }
        btn.disabled = false;
      });
      contentEl.appendChild(btn);
    });
  }

  // ---- 弹幕翻译 ----
  const danmakuTranslated = new WeakSet();
  let danmakuTimer = null;

  function initDanmakuTranslate() {
    if (danmakuObserver) { danmakuObserver.disconnect(); danmakuObserver = null; }
    if (danmakuPollTimer) { clearInterval(danmakuPollTimer); danmakuPollTimer = null; }
    danmakuObserver = new MutationObserver(() => processNewDanmaku());
    danmakuObserver.observe(document.body, { childList: true, subtree: true });
    danmakuPollTimer = setInterval(processNewDanmaku, 3000);
  }

  function processNewDanmaku() {
    if (!settings || !settings.enabled || !settings.translate.danmaku) return;
    if (danmakuTimer) return;
    danmakuTimer = setTimeout(async () => {
      danmakuTimer = null;
      const items = document.querySelectorAll('.bili-dm, .bpx-player-dm-item, .bpx-player-dm-list .bili-dm');
      const toTranslate = [];
      const targetIsChinese = /^zh/i.test((settings.translate && settings.translate.target) || 'zh-CN');
      items.forEach(el => {
        if (danmakuTranslated.has(el)) return;
        danmakuTranslated.add(el);
        const text = el.textContent.trim();
        if (!text || text.length < 1) return;
        const cnRatio = (text.match(/[\u4e00-\u9fff]/g) || []).length / text.length;
        // 目标语言是中文时才跳过中文弹幕；目标是英文/日文时中文弹幕也要翻
        if (cnRatio > 0.4 && targetIsChinese) return;
        toTranslate.push({ el, text });
      });
      if (!toTranslate.length) return;
      try {
        const resp = await chrome.runtime.sendMessage({
          type: 'translate',
          texts: toTranslate.map(t => t.text),
          target: settings.translate.target
        });
        if (resp && resp.ok) {
          toTranslate.forEach((item, i) => {
            const r = resp.results[i];
            if (r && r.translated && r.translated !== item.text) {
              item.el.setAttribute('data-original', item.text);
              item.el.textContent = r.translated;
              item.el.title = _t('tr.origTip', { text: item.text });
            }
          });
        }
      } catch (e) { /* 忽略 */ }
    }, 600);
  }

  // ============ SPA 导航观察 ============
  let lastUrl = location.href;
  setInterval(() => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      videoPageInit = false;
      feedStarted = false;
      subtitleDualInited = '';
      clearMetaTranslateTimers();
      document.querySelectorAll('.biliopt-tr-text').forEach(el => el.remove());
      // 清理视频页资源，防止SPA导航泄漏
      if (tagLearnInterval) { clearInterval(tagLearnInterval); tagLearnInterval = null; }
      if (commentObserver) { commentObserver.disconnect(); commentObserver = null; }
      if (danmakuObserver) { danmakuObserver.disconnect(); danmakuObserver = null; }
      if (danmakuPollTimer) { clearInterval(danmakuPollTimer); danmakuPollTimer = null; }
      // 换页后上一页的隐藏记录要清掉：B站 SPA 有时会复用容器，
      // 不恢复的话新页面里会出现莫名的空白
      unhideAllCards();
      // 自检计数按页重置，这样新页面选择器失效时还能再报一次
      feedScanStats.scans = 0;
      feedScanStats.found = 0;
      feedScanStats.warned = false;
      if (settings && settings.enabled) route();
    }
  }, 1000);

  // ============ 工具 ============
  const debounceTimers = {};
  function debounce(fn, ms) {
    const key = fn.name || Math.random();
    clearTimeout(debounceTimers[key]);
    debounceTimers[key] = setTimeout(fn, ms);
  }

  // 启动
  init();
  // 浮层空列表兜底（独立于页面类型，视频页/首页都能用）
  try { watchPopups(); } catch (e) { /* 忽略 */ }
})();






