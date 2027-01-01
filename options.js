// B站优化助手 - 设置页逻辑
(function () {
  'use strict';

  // 全局错误捕获，防止任何未捕获异常导致页面白屏/闪退
  window.addEventListener('error', function (e) {
    console.error('[B站优化助手 options] 全局错误:', e.message, e.filename, e.lineno);
  });
  window.addEventListener('unhandledrejection', function (e) {
    console.error('[B站优化助手 options] 未处理的Promise拒绝:', e.reason);
  });

  const I18N = globalThis.XI18N;
  const _t = (key, params) => (I18N && I18N.t ? I18N.t(key, params) : key);

  let settings = null;
  let blackSource = {}; // mid -> 'bili' | 'local'，用于区分来源和删除
  let blSyncing = false;

  // ============ 学习次数（v1.6.1） ============
  // 这里统计的是"学过多少次"，不是权重，也不封顶：
  // 大小写不同、看起来一样的标签合并成一条，次数相加。
  function learnedTagKey(raw) {
    return String(raw == null ? '' : raw).trim().toLowerCase();
  }
  function normalizeLearnedTagsLocal() {
    const src = (settings.learnedTags && typeof settings.learnedTags === 'object') ? settings.learnedTags : {};
    const merged = new Map(); // key -> { name, count, best }
    for (const [k, v] of Object.entries(src)) {
      const key = learnedTagKey(k);
      if (!key) continue;
      const name = String(k).trim().slice(0, 20);
      const count = Math.max(0, Math.round(Number(v) || 0));
      const hit = merged.get(key);
      if (hit) {
        if (count > hit.best) { hit.name = name; hit.best = count; }
        hit.count += count;
      } else {
        merged.set(key, { name, count, best: count });
      }
    }
    const out = {};
    for (const { name, count } of merged.values()) out[name] = count;
    const changed = JSON.stringify(out) !== JSON.stringify(src);
    settings.learnedTags = out;
    return changed;
  }
  // 喜欢标签是字符串数组，重复添加时会出现一模一样的条目
  function dedupeFavTags() {
    const seen = new Set();
    const before = Array.isArray(settings.favTags) ? settings.favTags : [];
    const out = [];
    before.forEach(t => {
      const k = learnedTagKey(t);
      if (!k || seen.has(k)) return;
      seen.add(k);
      out.push(String(t).trim());
    });
    const changed = out.length !== before.length;
    settings.favTags = out;
    return changed;
  }

  // 喜欢标签权重：1-10，缺省 4
  const FAV_WEIGHT_DEFAULT = 4;
  const FAV_WEIGHT_MAX = 10;
  function favWeightOfLocal(tag) {
    const key = learnedTagKey(tag);
    if (!key) return FAV_WEIGHT_DEFAULT;
    const map = settings.favWeights || {};
    for (const [k, v] of Object.entries(map)) {
      if (learnedTagKey(k) !== key) continue;
      const n = Math.round(Number(v));
      return Number.isFinite(n) && n > 0 ? Math.min(FAV_WEIGHT_MAX, Math.max(1, n)) : FAV_WEIGHT_DEFAULT;
    }
    return FAV_WEIGHT_DEFAULT;
  }
  function setFavWeightLocal(tag, weight) {
    if (!settings.favWeights || typeof settings.favWeights !== 'object') settings.favWeights = {};
    const key = learnedTagKey(tag);
    // 先把大小写不同的旧键清掉，避免一份标签两条权重
    Object.keys(settings.favWeights).forEach(k => {
      if (learnedTagKey(k) === key) delete settings.favWeights[k];
    });
    settings.favWeights[String(tag).trim()] = Math.max(1, Math.min(FAV_WEIGHT_MAX, Math.round(Number(weight) || FAV_WEIGHT_DEFAULT)));
  }

  // 安全获取元素，不存在时返回null并打印警告
  function $(id) {
    const el = document.getElementById(id);
    if (!el) console.warn('[B站优化助手 options] 元素不存在:', id);
    return el;
  }

  // 安全绑定事件
  function bind(id, event, handler) {
    const el = $(id);
    if (el) el.addEventListener(event, handler);
  }

  function renderAllDynamic() {
    renderBlacklist();
    renderFavTags();
    renderDisTags();
    renderTitleKeywords();
    renderSuggestedKeywords();
    renderLearnedTags();
    renderDislikeTopics();
    renderDislikeTags();
    renderDeletedWords();
    renderRecentActions();
    renderInterest();
    renderInsight();
  }

  function updateSyncNowBtn() {
    const btn = document.getElementById('sync-now');
    if (btn) btn.textContent = blSyncing ? _t('opt.bl.syncing') : _t('opt.bl.syncNow');
  }

  async function load() {
    if (I18N && I18N.init) {
      try { await I18N.init(); } catch (e) { /* ignore */ }
    }
    if (I18N && I18N.applyDom) I18N.applyDom(document);
    const langSel = document.getElementById('ui-lang');
    if (I18N && I18N.bindLangSelect && langSel) I18N.bindLangSelect(langSel);
    if (I18N && I18N.onChange) {
      I18N.onChange(() => {
        if (I18N.applyDom) I18N.applyDom(document);
        updateSyncNowBtn();
        if (settings) {
          try { renderAllDynamic(); } catch (e) { /* ignore */ }
        }
      });
    }
    try {
      if (chrome && chrome.runtime && chrome.runtime.sendMessage) {
        const resp = await chrome.runtime.sendMessage({ type: 'getSettings' });
        if (resp && resp.ok && resp.settings) settings = resp.settings;
      }
    } catch (e) {
      console.warn('[B站优化助手 options] 获取设置失败:', e.message);
    }
    if (!settings || typeof settings !== 'object') settings = {};
    // 确保必要字段存在
    if (!Array.isArray(settings.favTags)) settings.favTags = [];
    if (!settings.favWeights || typeof settings.favWeights !== 'object') settings.favWeights = {};
    if (!Array.isArray(settings.disTags)) settings.disTags = [];
    if (!Array.isArray(settings.titleBlockKeywords)) settings.titleBlockKeywords = [];
    // 点过「不更改」的同音词，不再提示（v1.6.7）
    if (!Array.isArray(settings.titleTypoIgnored)) settings.titleTypoIgnored = [];
    if (!Array.isArray(settings.suggestedKeywords)) settings.suggestedKeywords = [];
    if (!settings.learnedTags || typeof settings.learnedTags !== 'object') settings.learnedTags = {};
    if (!settings.dislikeTopics || typeof settings.dislikeTopics !== 'object') settings.dislikeTopics = {};
    if (!settings.dislikeTags || typeof settings.dislikeTags !== 'object') settings.dislikeTags = {};
    if (!settings.dislikeAuthors || typeof settings.dislikeAuthors !== 'object') settings.dislikeAuthors = {};
    // 删过的词（不再自动学回来），v1.7.0
    if (!settings.deletedDislikeWords || typeof settings.deletedDislikeWords !== 'object') settings.deletedDislikeWords = {};
    if (!Array.isArray(settings.recentActions)) settings.recentActions = [];
    if (!settings.videoTags || typeof settings.videoTags !== 'object') settings.videoTags = {};
    if (typeof settings.useVideoTags !== 'boolean') settings.useVideoTags = true;
    if (!settings.translate || typeof settings.translate !== 'object') settings.translate = {};
    if (!settings.homeOptimize || typeof settings.homeOptimize !== 'object') settings.homeOptimize = {};
    if (!Array.isArray(settings.watchLog)) settings.watchLog = [];
    if (typeof settings.interestLearning !== 'boolean') settings.interestLearning = true;
    if (!Number.isFinite(Number(settings.interestMinScore))) settings.interestMinScore = 0.45;
    // 合并大小写不同、看起来完全一样的标签（学习次数相加，不封顶），顺手把喜欢标签去重。
    // 这两步只在本页做一次，变化了才写回，避免每次打开设置页都写库。
    try {
      const changedLearned = normalizeLearnedTagsLocal();
      const changedFav = dedupeFavTags();
      // 屏蔽词被删掉后，「不更改」的忽略记录要一起失效（v1.6.7）
      const changedTypo = pruneTypoIgnored();
      if (changedLearned || changedFav || changedTypo) {
        chrome.runtime.sendMessage({
          type: 'saveSettings',
          settings: {
            learnedTags: settings.learnedTags,
            favTags: settings.favTags,
            titleTypoIgnored: settings.titleTypoIgnored
          }
        }).catch(() => {});
      }
    } catch (e) {
      console.warn('[B站优化助手 options] 整理标签失败:', e.message);
    }
    try {
      fillForm();
      renderAllDynamic();
      loadInvalidStats();
      bindStorageSync();
    } catch (e) {
      console.error('[B站优化助手 options] 渲染失败:', e.message, e.stack);
    }
  }

  function fillForm() {
    document.getElementById('sync-bili').checked = !!settings.syncBiliBlacklist;
    document.getElementById('tr-title').checked = !!(settings.translate && settings.translate.title);
    document.getElementById('tr-intro').checked = !!(settings.translate && settings.translate.intro);
    document.getElementById('tr-comment').checked = !!(settings.translate && settings.translate.comment);
    document.getElementById('tr-danmaku').checked = !!(settings.translate && settings.translate.danmaku);
    document.getElementById('tr-target').value = (settings.translate && settings.translate.target) || 'zh-CN';
    const trEngEl = document.getElementById('tr-engine');
    if (trEngEl) trEngEl.value = (settings.translate && settings.translate.engine) || 'google-refine';
    const trGlossEl = document.getElementById('tr-custom-glossary');
    if (trGlossEl) {
      trGlossEl.value = (settings.translate && settings.translate.customGlossary) || '';
      const updateGlossCount = () => {
        const cntEl = document.getElementById('tr-glossary-count');
        if (!cntEl) return;
        const lines = String(trGlossEl.value || '').split(/\r?\n/).filter(ln => {
          const t = ln.trim();
          return t && !t.startsWith('#') && !t.startsWith('//') && /[=＝:：\t]|->|→/.test(t);
        });
        cntEl.textContent = String(lines.length);
      };
      updateGlossCount();
      if (!trGlossEl.__bilioptBound) {
        trGlossEl.__bilioptBound = true;
        trGlossEl.addEventListener('input', updateGlossCount);
      }
    }
    const aiSrcEl = document.getElementById('tr-ai-source');
    if (aiSrcEl) aiSrcEl.value = settings.subtitleAiSource || 'asr';
    const biEl = document.getElementById('tr-auto-bilingual');
    if (biEl) biEl.checked = settings.subtitleAutoBilingual !== false;
    const asrEl = document.getElementById('tr-asr-url');
    if (asrEl) asrEl.value = settings.asrUrl || 'http://127.0.0.1:8091';
    const ho = settings.homeOptimize || {};
    document.getElementById('opt-hide-black').checked = !!ho.hideBlack;
    document.getElementById('opt-hide-dis').checked = !!ho.hideDis;
    document.getElementById('opt-hide-title').checked = !!ho.hideTitleBlock;
    document.getElementById('opt-anime').checked = !!ho.animePriority;
    document.getElementById('opt-mark-fav').checked = !!ho.markFav;
    const uidEl = document.getElementById('opt-show-uid');
    if (uidEl) uidEl.checked = settings.showUid !== false;
    const disEl = document.getElementById('opt-show-dislike');
    if (disEl) disEl.checked = settings.showDislike !== false;
    const syncEl = document.getElementById('opt-dislike-sync');
    if (syncEl) syncEl.checked = settings.dislikeSyncServer === true;
    const ipEl = document.getElementById('opt-show-ip');
    if (ipEl) ipEl.checked = settings.showIp !== false;
    document.getElementById('opt-related-filter').checked = !!ho.relatedFilter;
    const ds = document.getElementById('dislike-suppress');
    if (ds) ds.checked = settings.dislikeSuppress !== false;
    const dtag = document.getElementById('dislike-use-tags');
    if (dtag) dtag.checked = settings.useVideoTags !== false;
    const ri = document.getElementById('opt-restore-invalid');
    if (ri) ri.checked = settings.restoreInvalid !== false;
    const ab = document.getElementById('opt-auto-backup');
    if (ab) ab.checked = settings.autoFindBackup !== false;
  }

  // ============ 黑名单 ============
  function renderBlacklist() {
    blackSource = {};
    const items = [];
    (settings.biliBlacklist || []).forEach(u => {
      if (!u) return;
      blackSource['b' + u.mid] = 'bili';
      items.push({ mid: u.mid, name: u.name, src: 'bili' });
    });
    (settings.localBlacklist || []).forEach(u => {
      if (!u) return;
      blackSource['l' + u.mid + u.name] = 'local';
      items.push({ mid: u.mid, name: u.name, src: 'local' });
    });

    const listEl = document.getElementById('black-list');
    const emptyEl = document.getElementById('black-empty');
    listEl.innerHTML = '';
    document.getElementById('black-count').textContent = items.length;
    emptyEl.style.display = items.length ? 'none' : 'block';

    items.forEach((item, idx) => {
      const div = document.createElement('div');
      div.className = 'black-item';
      const key = item.src === 'bili' ? 'b' + item.mid : 'l' + item.mid + item.name;
      div.innerHTML = `
        <div class="info">
          <span class="name">${escapeHtml(item.name || _t('common.unnamed'))}</span>
          ${item.mid ? `<span class="uid">UID ${item.mid}</span>` : ''}
          <span class="tag-src">${item.src === 'bili' ? _t('opt.bl.srcBili') : _t('opt.bl.srcLocal')}</span>
        </div>
        <span class="del" data-key="${key}">${_t('opt.bl.delBtn')}</span>`;
      div.querySelector('.del').addEventListener('click', () => removeBlack(key));
      listEl.appendChild(div);
    });
  }

  function removeBlack(key) {
    if (key.startsWith('b')) {
      const mid = key.slice(1);
      settings.biliBlacklist = (settings.biliBlacklist || []).filter(u => String(u.mid) !== mid);
    } else {
      // 本地条目：key = l{mid}{name}，按 key 精确删除
      settings.localBlacklist = (settings.localBlacklist || []).filter(u => ('l' + u.mid + u.name) !== key);
    }
    saveAndRender();
  }

  // 清空「点过不感兴趣的视频标签」
  bind('dislike-tag-clear', 'click', async () => {
    const total = Object.keys(settings.dislikeTags || {}).length;
    if (!total) return;
    if (!confirm(_t('opt.dislike.clearTagsConfirm'))) return;
    settings.dislikeTags = {};
    await saveAndRender();
    showSaveStatus(_t('opt.dislike.clearTagsOk'));
  });

  // 同步B站黑名单
  bind('sync-now', 'click', async () => {
    const btn = document.getElementById('sync-now');
    const status = document.getElementById('sync-status');
    btn.disabled = true;
    blSyncing = true;
    updateSyncNowBtn();
    status.textContent = _t('opt.bl.reading');
    status.style.color = '#f59e0b';
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'syncBiliBlacklist' });
      if (resp && resp.ok) {
        settings.biliBlacklist = resp.list;
        await chrome.runtime.sendMessage({ type: 'saveSettings', settings: { biliBlacklist: resp.list } });
        status.textContent = _t('opt.bl.synced', { n: resp.list.length });
        status.style.color = '#4ade80';
        renderBlacklist();
      } else {
        status.textContent = _t('opt.bl.syncFail', { msg: resp && resp.error ? resp.error : _t('opt.bl.syncFailDefault') });
        status.style.color = '#ff5c5c';
      }
    } catch (err) {
      status.textContent = _t('opt.bl.syncFail', { msg: err.message });
      status.style.color = '#ff5c5c';
    }
    btn.disabled = false;
    blSyncing = false;
    updateSyncNowBtn();
  });

  // 导入文件
  bind('import-file', 'click', () => {
    document.getElementById('file-input').click();
  });
  bind('file-input', 'change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const text = await file.text();
    const list = parseBlacklistFile(text, file.name);
    if (!list.length) {
      alert(_t('opt.bl.importEmpty'));
      return;
    }
    const merged = (settings.localBlacklist || []).concat(list);
    // 去重
    const seen = new Set();
    settings.localBlacklist = merged.filter(u => {
      const k = (u.mid || '') + '|' + (u.name || '');
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    await saveAll();
    alert(_t('opt.bl.importOk', { n: list.length }));
    renderBlacklist();
    e.target.value = '';
  });

  function parseBlacklistFile(text, filename) {
    const list = [];
    const trimmed = text.trim();
    if (!trimmed) return list;
    // JSON
    if (filename.endsWith('.json') || trimmed.startsWith('[')) {
      try {
        const arr = JSON.parse(trimmed);
        arr.forEach(u => {
          if (typeof u === 'object' && u !== null) {
            list.push({ mid: u.mid || u.uid || '', name: u.name || u.uname || '' });
          } else if (typeof u === 'number' || typeof u === 'string') {
            list.push(parseEntry(String(u)));
          }
        });
        return list;
      } catch (err) { /* 解析失败走文本解析 */ }
    }
    // CSV / TXT
    const lines = trimmed.split(/\r?\n/);
    lines.forEach(line => {
      const parts = line.split(/[,\t，]/);
      const first = parts[0].trim();
      if (!first) return;
      if (/^\d{6,}$/.test(first)) {
        list.push({ mid: first, name: (parts[1] || '').trim() });
      } else {
        list.push({ mid: '', name: first });
      }
    });
    return list;
  }

  function parseEntry(s) {
    if (/^\d{6,}$/.test(s)) return { mid: s, name: '' };
    return { mid: '', name: s };
  }

  // 导出
  bind('export-file', 'click', () => {
    const items = [
      ...(settings.biliBlacklist || []).map(u => ({ mid: u.mid, name: u.name })),
      ...(settings.localBlacklist || []).map(u => ({ mid: u.mid, name: u.name }))
    ];
    const lines = items.map(u => u.mid ? `${u.mid},${u.name}` : u.name).join('\n');
    const blob = new Blob([lines], { type: 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = _t('opt.bl.exportFilename');
    a.click();
    URL.revokeObjectURL(a.href);
  });

  // 手动添加
  bind('manual-add', 'click', () => {
    const input = document.getElementById('manual-input');
    const raw = input.value.trim();
    if (!raw) return;
    const parts = raw.split(/[,，;；\s]+/).filter(Boolean);
    const list = [];
    parts.forEach(p => {
      if (/^\d{6,}$/.test(p)) list.push({ mid: p, name: '' });
      else list.push({ mid: '', name: p });
    });
    settings.localBlacklist = (settings.localBlacklist || []).concat(list);
    input.value = '';
    saveAndRender();
  });
  bind('manual-input', 'keydown', (e) => {
    if (e.key === 'Enter') document.getElementById('manual-add').click();
  });

  // ============ 标签 ============
  function renderFavTags() {
    renderChips('fav-list', settings.favTags || [], 'fav');
  }
  function renderDisTags() {
    renderChips('dis-list', settings.disTags || [], 'dis');
  }
  function renderTitleKeywords() {
    renderChips('title-block-list', settings.titleBlockKeywords || [], 'title');
    renderTitleKeywordTypo();
  }

  // 标题屏蔽词最常见的坑是错别字：想屏蔽「司凤」却打成「司风」「似凤」，
  // 关键词就永远匹配不到那个标题（v1.6.3）。
  // 这里拿真实的「学习标签」「建议屏蔽」做对照，只差一个汉字时提示改法。
  const CJK_WORD_RE = /^[\u4e00-\u9fa5]{2,6}$/;

  function oneCharApart(a, b) {
    if (a === b || a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i] && ++diff > 1) return false;
    }
    return diff === 1;
  }

  // 这个屏蔽词本身就是一个真实存在的标签时，不当成错字（「网文」和「网左」只差一个字，
  // 但两个都是真的标签）
  function isKnownWord(word) {
    const key = learnedTagKey(word);
    if (!key) return true;
    if ((settings.favTags || []).some(t => learnedTagKey(t) === key)) return true;
    if ((settings.suggestedKeywords || []).some(t => learnedTagKey(t) === key)) return true;
    return Object.keys(settings.learnedTags || {}).some(t => learnedTagKey(t) === key);
  }

  function findNearMiss(word) {
    const w = String(word || '').trim();
    if (!CJK_WORD_RE.test(w) || isKnownWord(w)) return null;
    // 点过「不更改」的词就别再提示了（v1.6.7）
    if ((settings.titleTypoIgnored || []).some(k => learnedTagKey(k) === learnedTagKey(w))) return null;
    let best = null;
    const consider = (tag, count) => {
      const t = String(tag || '').trim();
      if (!CJK_WORD_RE.test(t) || !oneCharApart(w, t)) return;
      if (count < 2) return;             // 只出现过一次的标签不够可信
      if (!best || count > best.count) best = { better: t, count };
    };
    Object.entries(settings.learnedTags || {}).forEach(([t, n]) => consider(t, Number(n) || 0));
    return best;
  }

  // 「不更改」记录只对还留在屏蔽词列表里的词有意义：词删了就把记录一起清掉，
  // 以后再加回来提示会恢复。返回是否有变化
  function pruneTypoIgnored() {
    if (!Array.isArray(settings.titleTypoIgnored)) { settings.titleTypoIgnored = []; return false; }
    const kws = settings.titleBlockKeywords || [];
    const before = settings.titleTypoIgnored.length;
    settings.titleTypoIgnored = settings.titleTypoIgnored.filter(k => kws.includes(k));
    return settings.titleTypoIgnored.length !== before;
  }

  function renderTitleKeywordTypo() {
    const el = document.getElementById('title-block-typo');
    if (!el) return;
    el.innerHTML = '';
    const keywords = settings.titleBlockKeywords || [];
    pruneTypoIgnored();
    const fixes = [];
    keywords.forEach((kw) => {
      const hit = findNearMiss(kw);
      if (!hit) return;
      if (fixes.some(f => f.kw === kw)) return;
      fixes.push({
        kw, better: hit.better, count: hit.count,
        // 正确写法已经在列表里了：这条多出来的错字可以直接删掉
        already: keywords.includes(hit.better)
      });
    });
    if (!fixes.length) { el.style.display = 'none'; return; }
    el.style.display = 'block';
    fixes.slice(0, 3).forEach((f) => {
      const row = document.createElement('div');
      row.className = 'typo-row';
      const textEl = document.createElement('span');
      textEl.className = 'typo-text';
      const mainBtn = document.createElement('button');
      mainBtn.className = 'btn mini';
      const ghostBtn = document.createElement('button');
      ghostBtn.className = 'btn mini ghost';
      row.appendChild(textEl);
      row.appendChild(mainBtn);
      row.appendChild(ghostBtn);

      const askText = f.already
        ? _t('opt.typo.askAlready', { kw: f.kw, better: f.better })
        : _t('opt.typo.askReplace', { kw: f.kw, better: f.better, count: f.count });
      const confirmText = f.already
        ? _t('opt.typo.confirmAlready', { kw: f.kw, better: f.better })
        : _t('opt.typo.confirmReplace', { kw: f.kw, better: f.better });

      const apply = async () => {
        if (f.already) {
          settings.titleBlockKeywords = (settings.titleBlockKeywords || []).filter(k => k !== f.kw);
          await saveAndRender();
          showSaveStatus(_t('opt.typo.doneDel', { kw: f.kw }));
          return;
        }
        settings.titleBlockKeywords = [...new Set((settings.titleBlockKeywords || [])
          .map(k => (k === f.kw ? f.better : k)))];
        await saveAndRender();
        showSaveStatus(_t('opt.typo.doneReplace', { kw: f.kw, better: f.better }));
      };

      const showConfirm = () => {
        textEl.textContent = confirmText;
        mainBtn.textContent = f.already ? _t('opt.typo.btnConfirmDel') : _t('opt.typo.btnConfirmReplace');
        mainBtn.onclick = apply;
        ghostBtn.textContent = _t('opt.typo.btnCancel');
        ghostBtn.title = _t('opt.typo.btnCancelTip');
        ghostBtn.onclick = showAsk;
      };

      const showAsk = () => {
        textEl.textContent = askText;
        mainBtn.textContent = f.already ? _t('opt.typo.btnDel', { kw: f.kw }) : _t('opt.typo.btnReplace', { better: f.better });
        mainBtn.title = _t('opt.typo.btnAskTip');
        mainBtn.onclick = showConfirm;
        // 「不更改」：我就要这么写，别再提示了（v1.6.7）
        ghostBtn.textContent = _t('opt.typo.btnIgnore');
        ghostBtn.title = _t('opt.typo.btnIgnoreTip', { kw: f.kw });
        ghostBtn.onclick = async () => {
          if (!Array.isArray(settings.titleTypoIgnored)) settings.titleTypoIgnored = [];
          if (!settings.titleTypoIgnored.includes(f.kw)) settings.titleTypoIgnored.push(f.kw);
          await saveAndRender();
          showSaveStatus(_t('opt.typo.doneIgnore', { kw: f.kw }));
        };
      };

      showAsk();
      el.appendChild(row);
    });
  }
  // ---- 同一个词会在两份记录里各存一份，删除时一起删（v1.6.4） ----
  // 「🙈 不感兴趣学习」= dislikeTopics（会用权重抑制同类视频）；
  // 「🏷 点过不感兴趣的视频标签」= dislikeTags（只展示次数）。
  // 一个词既被点过不感兴趣、又是那条视频的真实 tag 时，两边各有一条。
  // 只删一边，另一边还留着同一个词：看着像没删掉，点「＋」又能把它加回来。
  function dislikeWordKeyLocal(raw) {
    return String(raw == null ? '' : raw).trim().toLowerCase();
  }
  // 同一个词的判断和 content.js 一致：忽略大小写和首尾空格
  function dislikeStoreKeys(store, word) {
    const key = dislikeWordKeyLocal(word);
    if (!key || !store || typeof store !== 'object') return [];
    return Object.keys(store).filter(k => dislikeWordKeyLocal(k) === key);
  }
  // 返回 { topics, tags }：两边各删掉几条，用来决定提示语
  function removeDislikeWordEverywhere(word) {
    const hit = { topics: 0, tags: 0 };
    if (!settings.dislikeTopics || typeof settings.dislikeTopics !== 'object') settings.dislikeTopics = {};
    if (!settings.dislikeTags || typeof settings.dislikeTags !== 'object') settings.dislikeTags = {};
    const removed = [];
    dislikeStoreKeys(settings.dislikeTopics, word).forEach(k => { delete settings.dislikeTopics[k]; hit.topics++; removed.push(k); });
    dislikeStoreKeys(settings.dislikeTags, word).forEach(k => { delete settings.dislikeTags[k]; hit.tags++; removed.push(k); });
    // 记一笔"这个词是我删的"：以后点不感兴趣时，同名标签/主题词不会再被自动学回来（v1.7.0）
    markDeletedWord(word);
    removed.forEach(k => markDeletedWord(k));
    return hit;
  }

  // ---- 「我删掉的词」：记下来，不再自动学回来（v1.7.0） ----
  function markDeletedWord(word) {
    const name = String(word == null ? '' : word).trim();
    if (!name) return;
    if (!settings.deletedDislikeWords || typeof settings.deletedDislikeWords !== 'object') {
      settings.deletedDislikeWords = {};
    }
    const key = dislikeWordKeyLocal(name);
    const existing = Object.keys(settings.deletedDislikeWords).find(k => dislikeWordKeyLocal(k) === key);
    settings.deletedDislikeWords[existing || name] = Date.now();
  }

  function restoreDeletedWord(word) {
    const map = settings.deletedDislikeWords || {};
    let hit = false;
    Object.keys(map).forEach(k => {
      if (dislikeWordKeyLocal(k) === dislikeWordKeyLocal(word)) { delete map[k]; hit = true; }
    });
    return hit;
  }

  function isDeletedWord(word) {
    const map = settings.deletedDislikeWords || {};
    return Object.keys(map).some(k => dislikeWordKeyLocal(k) === dislikeWordKeyLocal(word));
  }

  // 已删除、不再自动学习的词（可恢复）
  function renderDeletedWords() {
    const listEl = document.getElementById('deleted-word-list');
    const countEl = document.getElementById('deleted-word-count');
    if (!listEl) return;
    const words = Object.entries(settings.deletedDislikeWords || {}).sort((a, b) => b[1] - a[1]);
    if (countEl) countEl.textContent = words.length;
    listEl.innerHTML = '';
    if (!words.length) {
      listEl.innerHTML = '<div class="empty">' + escapeHtml(_t('opt.dislike.deletedEmpty')) + '</div>';
      return;
    }
    words.forEach(([word]) => {
      const chip = document.createElement('span');
      chip.className = 'chip deleted-word';
      chip.innerHTML = `${escapeHtml(word)} <span class="restore" title="${escapeHtml(_t('opt.dislike.restoreTip'))}">${escapeHtml(_t('common.restore'))}</span>`;
      chip.querySelector('.restore').addEventListener('click', async () => {
        restoreDeletedWord(word);
        await saveAndRender();
        showSaveStatus(_t('opt.dislike.restored', { word }));
      });
      listEl.appendChild(chip);
    });
  }

  // 不感兴趣学习：本机学到的主题词
  function renderDislikeTopics() {
    const listEl = document.getElementById('dislike-topic-list');
    const countEl = document.getElementById('dislike-topic-count');
    if (!listEl) return;
    const topics = Object.entries(settings.dislikeTopics || {}).sort((a, b) => b[1] - a[1]);
    if (countEl) countEl.textContent = topics.length;
    listEl.innerHTML = '';
    if (!topics.length) {
      listEl.innerHTML = '<div class="empty">' + escapeHtml(_t('opt.dislike.topicsEmpty')) + '</div>';
      return;
    }
    topics.forEach(([topic, count]) => {
      const chip = document.createElement('span');
      chip.className = 'chip dis';
      chip.innerHTML = `${escapeHtml(topic)} <span class="cnt">×${count}</span><span class="x" title="${escapeHtml(_t('opt.dislike.topicDelTip'))}">✕</span>`;
      chip.querySelector('.x').addEventListener('click', async () => {
        // 两份记录一起删：只删这份的话，下面「点过不感兴趣的视频标签」里
        // 还是同一个词，看着像没删掉
        const hit = removeDislikeWordEverywhere(topic);
        await saveAndRender();
        // 读回存储确认真的删掉了：如果被别的页面（B站 标签页）同时写回，
        // 这里能立刻发现并提示，而不是等用户刷新才发现词条还在
        const still = await storedHasDislikeWord(topic);
        if (still === true) {
          showSaveStatus(_t('opt.dislike.writeback', { word: topic }));
        } else if (still === false) {
          showSaveStatus(_t(hit.tags ? 'opt.dislike.deletedBothFromTopic' : 'opt.dislike.deletedOne', { word: topic }));
        }
      });
      listEl.appendChild(chip);
    });
  }

  // 点过不感兴趣的视频标签（只展示，不自动抑制）
  function renderDislikeTags() {
    const listEl = document.getElementById('dislike-tag-list');
    const countEl = document.getElementById('dislike-tag-count');
    if (!listEl) return;
    const tags = Object.entries(settings.dislikeTags || {}).sort((a, b) => b[1] - a[1]);
    if (countEl) countEl.textContent = tags.length;
    listEl.innerHTML = '';
    if (!tags.length) {
      listEl.innerHTML = '<div class="empty">' + escapeHtml(_t('opt.dislike.tagsEmpty')) + '</div>';
      return;
    }
    tags.forEach(([tag, count]) => {
      const chip = document.createElement('span');
      chip.className = 'chip dtag';
      chip.innerHTML = `${escapeHtml(tag)} <span class="cnt" title="${escapeHtml(_t('opt.dislike.tagCntTip'))}">×${count}</span>
        <span class="plus" title="${escapeHtml(_t('opt.dislike.tagPlusTip'))}">＋</span>
        <span class="x" title="${escapeHtml(_t('opt.dislike.tagDelTip'))}">✕</span>`;
      chip.querySelector('.plus').addEventListener('click', () => {
        if (!settings.dislikeTopics || typeof settings.dislikeTopics !== 'object') settings.dislikeTopics = {};
        // 直接给到隐藏门槛（4），不用再点两次才生效
        settings.dislikeTopics[tag] = Math.max(Number(settings.dislikeTopics[tag]) || 0, 4);
        // 手动加回来 = 反悔了，把"已删除"标记去掉，以后照常学习（v1.7.0）
        restoreDeletedWord(tag);
        saveAndRender();
        showSaveStatus(_t('opt.dislike.addedTopic', { tag }));
      });
      chip.querySelector('.x').addEventListener('click', async () => {
        // 反过来也一样：这个 tag 如果已经是不感兴趣词，一起删掉
        const hit = removeDislikeWordEverywhere(tag);
        await saveAndRender();
        const still = await storedHasDislikeWord(tag);
        if (still === true) {
          showSaveStatus(_t('opt.dislike.writeback', { word: tag }));
        } else if (still === false) {
          showSaveStatus(_t(hit.topics ? 'opt.dislike.deletedBothFromTag' : 'opt.dislike.deletedOne', { word: tag }));
        }
      });
      listEl.appendChild(chip);
    });
  }

  // 最近的不感兴趣操作（可撤销）
  function renderRecentActions() {
    const listEl = document.getElementById('recent-list');
    const countEl = document.getElementById('recent-count');
    if (!listEl) return;
    const actions = Array.isArray(settings.recentActions) ? settings.recentActions.slice().reverse() : [];
    if (countEl) countEl.textContent = actions.length;
    listEl.innerHTML = '';
    if (!actions.length) {
      listEl.innerHTML = '<div class="empty">' + escapeHtml(_t('opt.recent.empty')) + '</div>';
      return;
    }
    actions.forEach((a) => {
      const row = document.createElement('div');
      row.className = 'recent-row';
      const when = a.ts ? new Date(a.ts) : null;
      const timeStr = when
        ? `${String(when.getMonth() + 1).padStart(2, '0')}-${String(when.getDate()).padStart(2, '0')} ${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}`
        : '';
      const topics = Object.keys(a.topics || {});
      const authors = Object.keys(a.authors || {});
      const tags = Object.keys(a.tags || {});
      const sep = _t('opt.recent.sep');
      const detail = [];
      if (topics.length) detail.push(_t('opt.recent.topics', { list: topics.slice(0, 5).map(escapeHtml).join(sep) }));
      if (tags.length) detail.push(_t('opt.recent.tags', { list: tags.slice(0, 5).map(escapeHtml).join(sep) }));
      if (authors.length) detail.push(_t('opt.recent.authors', { list: authors.slice(0, 3).map(escapeHtml).join(sep) }));
      row.innerHTML = `
        <div class="recent-main">
          <div class="recent-title" title="${escapeHtml(a.title || '')}">${escapeHtml(a.title || _t('common.untitled'))}</div>
          <div class="recent-meta">${escapeHtml(timeStr)}${a.fromTags ? escapeHtml(_t('opt.recent.fromTags')) : ''} ${detail.length ? ' · ' + detail.join(' · ') : escapeHtml(_t('opt.recent.noNew'))}</div>
        </div>
        <button class="btn mini recent-undo" data-id="${escapeHtml(a.id || '')}">${escapeHtml(_t('opt.recent.undo'))}</button>
      `;
      row.querySelector('.recent-undo').addEventListener('click', () => undoRecentAction(a.id));
      listEl.appendChild(row);
    });
  }

  // 撤销一次操作：把那一次加进去的词按相同权重减回去，减到 0 就删除。
  // 只影响这一次的记录，不会连带清掉别的不感兴趣学习结果。
  function undoRecentAction(id) {
    const list = Array.isArray(settings.recentActions) ? settings.recentActions : [];
    const idx = list.findIndex(a => a && a.id === id);
    if (idx < 0) return;
    const action = list[idx];
    const topics = Object.keys(settings.dislikeTopics || {});
    Object.entries(action.topics || {}).forEach(([k, w]) => {
      const cur = Number(settings.dislikeTopics[k]) || 0;
      const next = cur - Number(w || 0);
      if (next > 0) settings.dislikeTopics[k] = next;
      else delete settings.dislikeTopics[k];
    });
    Object.entries(action.authors || {}).forEach(([k, w]) => {
      const cur = Number(settings.dislikeAuthors[k]) || 0;
      const next = cur - Number(w || 0);
      if (next > 0) settings.dislikeAuthors[k] = next;
      else delete settings.dislikeAuthors[k];
    });
    Object.entries(action.tags || {}).forEach(([k, w]) => {
      const cur = Number(settings.dislikeTags[k]) || 0;
      const next = cur - Number(w || 0);
      if (next > 0) settings.dislikeTags[k] = next;
      else delete settings.dislikeTags[k];
    });
    if (action.title && Array.isArray(settings.dislikedTitles)) {
      const ti = settings.dislikedTitles.indexOf(action.title);
      if (ti >= 0) settings.dislikedTitles.splice(ti, 1);
    }
    list.splice(idx, 1);
    settings.recentActions = list;
    // 主题词变了，之前那种"共同片段"可能是从这条标题推出来的，这里不做回算，
    // 直接提示用户：撤销只保证这次学的词被拿掉，其他记录按原样保留。
    saveAndRender();
    void topics;
  }

  function renderSuggestedKeywords() {
    const listEl = document.getElementById('suggested-list');
    if (!listEl) return;
    const list = settings.suggestedKeywords || [];
    listEl.innerHTML = '';
    if (!list.length) {
      listEl.innerHTML = '<div class="empty">' + escapeHtml(_t('opt.sug.empty')) + '</div>';
      return;
    }
    list.forEach((tag, idx) => {
      const chip = document.createElement('span');
      chip.className = 'chip title';
      chip.innerHTML = `${escapeHtml(tag)} <span class="ok" title="${escapeHtml(_t('opt.sug.acceptTip'))}">✓</span> <span class="x" title="${escapeHtml(_t('opt.sug.ignoreTip'))}">✕</span>`;
      chip.querySelector('.ok').addEventListener('click', () => {
        settings.titleBlockKeywords = [...new Set([...(settings.titleBlockKeywords || []), tag])];
        settings.suggestedKeywords.splice(idx, 1);
        saveAndRender();
        showSaveStatus(_t('opt.sug.acceptedOne', { tag }));
      });
      chip.querySelector('.x').addEventListener('click', () => {
        settings.suggestedKeywords.splice(idx, 1);
        saveAndRender();
      });
      listEl.appendChild(chip);
    });
  }
  function renderLearnedTags() {
    const learned = Object.entries(settings.learnedTags || {})
      .sort((a, b) => b[1] - a[1]);
    document.getElementById('learned-count').textContent = learned.length;
    const listEl = document.getElementById('learned-list');
    listEl.innerHTML = '';
    if (!learned.length) {
      listEl.innerHTML = '<div class="empty">' + escapeHtml(_t('opt.learned.empty')) + '</div>';
      return;
    }
    learned.forEach(([tag, count]) => {
      const chip = document.createElement('span');
      chip.className = 'chip';
      chip.innerHTML = `${escapeHtml(tag)} <span class="cnt" title="${escapeHtml(_t('opt.learned.cntTip'))}">×${count}</span>
        <span class="x" title="${escapeHtml(_t('opt.learned.addFavTip'))}">❤</span>
        <span class="x" title="${escapeHtml(_t('opt.learned.addDisTip'))}">🚫</span>`;
      const xs = chip.querySelectorAll('.x');
      xs[0].addEventListener('click', () => {
        // 已经在喜欢列表里 → 权重 +1（封顶 10）；否则加入并给默认权重
        const key = learnedTagKey(tag);
        const existing = (settings.favTags || []).find(t => learnedTagKey(t) === key);
        if (existing) {
          setFavWeightLocal(existing, Math.min(FAV_WEIGHT_MAX, favWeightOfLocal(existing) + 1));
        } else {
          settings.favTags = (settings.favTags || []).concat([tag]);
          setFavWeightLocal(tag, FAV_WEIGHT_DEFAULT);
        }
        saveAndRender();
      });
      xs[1].addEventListener('click', () => {
        settings.disTags = (settings.disTags || []).concat([tag]);
        saveAndRender();
      });
      listEl.appendChild(chip);
    });
  }

  function renderChips(id, tags, type) {
    const listEl = document.getElementById(id);
    listEl.innerHTML = '';
    if (!tags.length) {
      listEl.innerHTML = '<div class="empty">' + escapeHtml(_t('opt.tags.empty')) + '</div>';
      return;
    }
    tags.forEach((tag, idx) => {
      const chip = document.createElement('span');
      chip.className = 'chip ' + type;
      if (type === 'fav') {
        // 喜欢的标签带权重输入：1-10，越高首页越不容易把这类视频藏掉
        const w = favWeightOfLocal(tag);
        chip.innerHTML = `${escapeHtml(tag)} <input class="w" type="number" min="1" max="${FAV_WEIGHT_MAX}" step="1" value="${w}" title="${escapeHtml(_t('opt.tags.favWeightTip', { max: FAV_WEIGHT_MAX }))}">
          <span class="x" title="${escapeHtml(_t('opt.tags.delTip'))}">✕</span>`;
        const input = chip.querySelector('input.w');
        if (input) {
          input.addEventListener('change', () => {
            const v = Math.max(1, Math.min(FAV_WEIGHT_MAX, Math.round(Number(input.value) || 1)));
            input.value = String(v);
            setFavWeightLocal(tag, v);
            saveAndRender();
          });
          input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
        }
      } else {
        chip.innerHTML = `${escapeHtml(tag)} <span class="x" title="${escapeHtml(_t('opt.tags.delTip'))}">✕</span>`;
      }
      chip.querySelector('.x').addEventListener('click', () => {
        if (type === 'fav') {
          const key = learnedTagKey(tag);
          settings.favTags.splice(idx, 1);
          Object.keys(settings.favWeights || {}).forEach(k => { if (learnedTagKey(k) === key) delete settings.favWeights[k]; });
        }
        else if (type === 'title') settings.titleBlockKeywords.splice(idx, 1);
        else settings.disTags.splice(idx, 1);
        saveAndRender();
      });
      listEl.appendChild(chip);
    });
  }

  bind('fav-add', 'click', () => {
    addTag('fav-input', 'favTags');
  });
  bind('dis-add', 'click', () => {
    addTag('dis-input', 'disTags');
  });
  bind('title-block-add', 'click', () => {
    // 屏蔽词按逗号/分号拆分：空格属于关键词内容（英文标题常见），不能当分隔符
    addTag('title-block-input', 'titleBlockKeywords', false);
  });
  bind('fav-input', 'keydown', (e) => {
    if (e.key === 'Enter') document.getElementById('fav-add').click();
  });
  bind('dis-input', 'keydown', (e) => {
    if (e.key === 'Enter') document.getElementById('dis-add').click();
  });
  bind('title-block-input', 'keydown', (e) => {
    if (e.key === 'Enter') document.getElementById('title-block-add').click();
  });

  // 清空全部屏蔽词（用于清掉早期自动学习误加的词）
  bind('title-block-clear', 'click', () => {
    if (!(settings.titleBlockKeywords || []).length) return;
    if (!confirm(_t('opt.tags.blockClearConfirm'))) return;
    settings.titleBlockKeywords = [];
    saveAndRender();
  });

  // 建议词：全部采纳 / 清空
  bind('suggested-accept', 'click', () => {
    const list = settings.suggestedKeywords || [];
    if (!list.length) return;
    settings.titleBlockKeywords = [...new Set([...(settings.titleBlockKeywords || []), ...list])];
    settings.suggestedKeywords = [];
    saveAndRender();
    showSaveStatus(_t('opt.sug.acceptedMany', { n: list.length }));
  });
  bind('suggested-clear', 'click', () => {
    settings.suggestedKeywords = [];
    saveAndRender();
  });

  // 不感兴趣学习开关 / 清空
  bind('dislike-suppress', 'change', (e) => {
    settings.dislikeSuppress = e.target.checked;
    saveAndRender();
  });
  bind('dislike-topic-clear', 'click', async () => {
    const total = Object.keys(settings.dislikeTopics || {}).length +
                  Object.keys(settings.dislikeAuthors || {}).length;
    if (!total) return;
    if (!confirm(_t('opt.dislike.clearTopicsConfirm'))) return;
    settings.dislikeTopics = {};
    settings.dislikeAuthors = {};
    settings.recentActions = [];
    // 标题样本是"共同词分析"的原料，不清掉的话下次点不感兴趣会从旧标题里再推出建议词
    settings.dislikedTitles = [];
    // 建议词都是从这些学习记录里推出来的，一起清掉；
    // 否则列表里还留着同一批词，看着像"清完又出现了"
    settings.suggestedKeywords = [];
    await saveAndRender();
    // 读回存储确认真的落库。旧版 background 对词表是按字段合并写入的，
    // 提交 {} 会被旧值合并回来，表现为"点了清空、刷新又全部出现"。
    const left = await countStoredDislikeTokens();
    if (left === null) return;
    if (left > 0) {
      showSaveStatus(_t('opt.dislike.clearTopicsLeft', { n: left }));
    } else {
      showSaveStatus(_t('opt.dislike.clearTopicsOk'));
    }
  });
  bind('dislike-use-tags', 'change', (e) => {
    settings.useVideoTags = e.target.checked;
    saveAndRender();
  });
  bind('recent-undo-last', 'click', () => {
    const list = Array.isArray(settings.recentActions) ? settings.recentActions : [];
    if (!list.length) return;
    undoRecentAction(list[list.length - 1].id);
  });
  bind('recent-clear', 'click', () => {
    if (!(settings.recentActions || []).length) return;
    if (!confirm(_t('opt.recent.clearConfirm'))) return;
    settings.recentActions = [];
    saveAndRender();
  });

  function addTag(inputId, field, splitBySpace) {
    const input = document.getElementById(inputId);
    const raw = input.value.trim();
    if (!raw) return;
    const re = splitBySpace === false ? /[,，;；]+/ : /[,，;；\s]+/;
    const tags = raw.split(re).map(s => s.trim()).filter(Boolean);
    // 喜欢标签：重复添加同一个标签 = 权重 +1（封顶 10），不会再出现第二条一样的
    if (field === 'favTags') {
      tags.forEach(t => {
        const key = learnedTagKey(t);
        const existing = (settings.favTags || []).find(x => learnedTagKey(x) === key);
        if (existing) {
          setFavWeightLocal(existing, Math.min(FAV_WEIGHT_MAX, favWeightOfLocal(existing) + 1));
        } else {
          settings.favTags = (settings.favTags || []).concat([t]);
          setFavWeightLocal(t, FAV_WEIGHT_DEFAULT);
        }
      });
      input.value = '';
      saveAndRender();
      return;
    }
    const cur = settings[field] || [];
    const lower = new Set(cur.map(s => String(s).toLowerCase()));
    const added = tags.filter(t => {
      const k = t.toLowerCase();
      if (lower.has(k)) return false;
      lower.add(k);
      return true;
    });
    settings[field] = cur.concat(added);
    input.value = '';
    saveAndRender();
  }

  // ============ 兴趣聚类（v1.8.0） ============
  // 训练逻辑放在 ml/interest-ml.js 里（buildProfile），内容脚本和这里调的是同一个函数：
  // 两边要是各写一遍，排序头的样本顺序、watchCount 的口径稍微不一致，
  // 同一个语料算出来的「兴趣 NN%」就对不上。
  const InterestMLPage = (typeof window !== 'undefined' && window.BiliInterestML) ? window.BiliInterestML : null;

  function interestEl(id) { return document.getElementById(id); }

  // 上次训练时间：显示相对时间，比一串时间戳直观
  function formatAgo(ts) {
    const n = Number(ts);
    if (!Number.isFinite(n) || n <= 0) return _t('opt.interest.untrained');
    const diff = Date.now() - n;
    if (diff < 0) return _t('opt.interest.agoJust');
    const min = Math.floor(diff / 60000);
    if (min < 1) return _t('opt.interest.agoJust');
    if (min < 60) return _t('opt.interest.agoMin', { n: min });
    const hour = Math.floor(min / 60);
    if (hour < 24) return _t('opt.interest.agoHour', { n: hour });
    const day = Math.floor(hour / 24);
    if (day < 30) return _t('opt.interest.agoDay', { n: day });
    return new Date(n).toLocaleDateString(I18N && I18N.getLang ? I18N.getLang() : 'zh-CN');
  }

  // 存储里的语料条数（含「有点过但没标题」的脏记录时要如实反映，否则用户以为训练没生效）
  function watchLogCount(s) {
    return Array.isArray(s && s.watchLog) ? s.watchLog.length : 0;
  }

  function renderInterest() {
    const s = settings || {};
    const model = (s.interestModel && typeof s.interestModel === 'object') ? s.interestModel : null;
    const samplesEl = interestEl('interest-samples');
    if (samplesEl) samplesEl.textContent = String(watchLogCount(s));
    const kEl = interestEl('interest-k');
    if (kEl) kEl.textContent = model && model.k ? String(model.k) : '-';
    const silEl = interestEl('interest-sil');
    if (silEl) silEl.textContent = model && Number.isFinite(model.silhouette) ? model.silhouette.toFixed(3) : '-';
    const rankEl = interestEl('interest-ranker');
    if (rankEl) rankEl.textContent = model ? (model.ranker ? String(model.rankerSamples || 0) : _t('opt.interest.untrained')) : '-';
    const upEl = interestEl('interest-updated');
    if (upEl) upEl.textContent = model ? formatAgo(model.updatedAt) : _t('opt.interest.untrained');

    // 让人知道「为什么现在是 2 簇、还要看多少才变多」（语料最多可分出 cap 个簇）
    const nextEl = interestEl('interest-next');
    if (nextEl) {
      const n = watchLogCount(s);
      const cap = Math.floor(n / 2);
      const now = model && model.k ? model.k : 0;
      if (n < 6) {
        nextEl.textContent = _t('opt.interest.nextNeed', { n, left: 6 - n });
      } else {
        const extra = INTEREST_REBUILD_STEP - (n % INTEREST_REBUILD_STEP);
        nextEl.textContent = _t('opt.interest.nextTrained', { n, cap, now, extra });
      }
    }

    // 三个控件按存储回填
    const markEl = interestEl('opt-mark-interest');
    if (markEl) markEl.checked = !(s.homeOptimize && s.homeOptimize.markInterest === false);
    const learnEl = interestEl('opt-interest-learning');
    if (learnEl) learnEl.checked = s.interestLearning !== false;
    const thEl = interestEl('interest-threshold');
    const thVal = Number.isFinite(Number(s.interestMinScore)) ? Number(s.interestMinScore) : 0.45;
    if (thEl) thEl.value = String(Math.round(thVal * 100));
    const thLabel = interestEl('interest-threshold-val');
    if (thLabel) thLabel.textContent = String(Math.round(thVal * 100));

    renderInterestClusters(model);
    renderCustomClusters();
    bindCustomClusterUI();
    renderPushTerms();
    bindInterestTermUI();
    bindClusterDeleteUI();
  }

  function renderInterestClusters(model) {
    const list = interestEl('interest-cluster-list');
    const cntEl = interestEl('interest-cluster-count');
    if (!list) return;
    const all = (model && Array.isArray(model.clusters)) ? model.clusters : [];
    const hidden = hiddenClusters();
    const hiddenSet = new Set(hidden.map(h => String(h).toLowerCase()));
    const clusters = all.filter(c => !hiddenSet.has(interestSignature(c).toLowerCase()));
    renderHiddenClusters(all, hidden);
    if (cntEl) cntEl.textContent = clusters.length ? String(clusters.length) : '';
    if (!clusters.length) {
      list.innerHTML = '<div class="empty">' + escapeHtml(model
        ? _t('opt.cluster.emptySingle')
        : (watchLogCount(settings) < 6
          ? _t('opt.cluster.emptyFew')
          : _t('opt.cluster.emptyUntrained'))) + '</div>';
      return;
    }
    list.innerHTML = clusters.map(c => {
      const sig = interestSignature(c);
      // 用户编辑过的簇以编辑结果为准（删空的簇没有任何芯片，只剩"＋"）
      const terms = interestEffectiveTerms(c);
      const share = Number.isFinite(c.share) ? Math.round(c.share * 100) : 0;
      // 代表词里挑几个权重最高的当名字，剩下的当标签展示
      const words = terms.map(t => InterestMLPage.termText(t));
      const name = words.slice(0, 3).join(' · ') || _t('opt.cluster.defaultName', { n: Number(c.id) + 1 });
      const weights = interestTermWeights(c);
      const chips = terms.map(t => chipHTML(sig, t, weights[String(t).toLowerCase()] || 0)).join('') + addChipHTML(sig);
      const examples = (Array.isArray(c.examples) ? c.examples : []).slice(0, 3)
        .map(t => '<div>· <em>' + escapeHtml(t) + '</em></div>').join('');
      const size = Number.isFinite(c.size) ? c.size : 0;
      const feats = (c.proto && typeof c.proto === 'object') ? Object.keys(c.proto).length : terms.length;
      return '<div class="cluster-card">' +
        '<div class="cluster-head">' +
          '<span class="cluster-name">' + escapeHtml(name) + '</span>' +
          '<span class="cluster-share">' + share + '%</span>' +
          '<span class="cluster-meta">' + escapeHtml(_t('opt.cluster.meta', { size, feats })) + '</span>' +
          '<button class="cluster-del" data-sig="' + escapeHtml(sig) + '" title="' + escapeHtml(_t('opt.cluster.delTip')) + '">' + escapeHtml(_t('opt.cluster.del')) + '</button>' +
        '</div>' +
        '<div class="cluster-terms">' + chips + '</div>' +
        (examples ? '<div class="cluster-example">' + examples + '</div>' : '') +
      '</div>';
    }).join('');
  }

  // ===== 手动兴趣簇（v2.2）=====
  function customClusters() {
    const s = settings || {};
    if (!InterestMLPage || !InterestMLPage.normalizeCustomClusters) return [];
    return InterestMLPage.normalizeCustomClusters(s.interestCustomClusters);
  }

  async function saveCustomClusters(list) {
    const next = customClustersOf(list);
    settings = Object.assign({}, settings, { interestCustomClusters: next });
    await chrome.runtime.sendMessage({ type: 'saveSettings', settings: { interestCustomClusters: next } });
    renderInterest();
    renderPushTerms();
  }

  function customClustersOf(list) {
    if (!InterestMLPage || !InterestMLPage.normalizeCustomClusters) return [];
    return InterestMLPage.normalizeCustomClusters(list);
  }

  // 手写词条的权重来自行为统计（watchLog + recentActions），和内容脚本用同一套算法
  function customTermWeights(customs) {
    const s = settings || {};
    if (!InterestMLPage || !InterestMLPage.collectTermStats) return {};
    const terms = [];
    (customs || []).forEach(c => c.terms.forEach(t => terms.push(t)));
    if (!terms.length) return {};
    let stats = null;
    try {
      stats = InterestMLPage.collectTermStats(s.watchLog || [], (s.recentActions || []).filter(a => a && a.kind === 'dislike'), terms);
    } catch (e) { stats = null; }
    return InterestMLPage.learnedTermWeights(terms, stats);
  }

  function renderCustomClusters() {
    const box = interestEl('interest-custom-list');
    const cnt = interestEl('interest-custom-count');
    if (!box) return;
    const customs = customClusters();
    const weights = customTermWeights(customs);
    if (cnt) cnt.textContent = customs.length ? String(customs.length) : '';
    box.innerHTML = customs.length
      ? customs.map(c => {
        const chips = c.terms.map(t => {
          const key = InterestMLPage.termNorm ? InterestMLPage.termNorm(t) : String(t || '').trim().toLowerCase();
          const hit = weights[key];
          // v3.0.2 手动簇的词条一律显示权重：查不到就按 0.5 基线，避免出现“没有数字”的裸词条
          const w = Number.isFinite(hit) ? Number(hit) : 0.5;
          const wtxt = '<span class="chip-w">' + w.toFixed(3) + '</span>';
          return '<span class="chip chip-custom">' + escapeHtml(t) + wtxt + '</span>';
        }).join('');
        return '<div class="cluster-card" data-custom-id="' + escapeHtml(c.id) + '">'
          + '<div class="cluster-head"><span class="cluster-name">' + escapeHtml(c.name) + '</span>'
          + '<span class="cluster-meta">' + escapeHtml(_t('opt.custom.meta', { n: c.terms.length })) + '</span>'
          + '<button class="btn btn-mini cluster-custom-del" data-custom-id="' + escapeHtml(c.id) + '">' + escapeHtml(_t('opt.cluster.del')) + '</button></div>'
          + '<div class="cluster-terms">' + chips + '</div>'
          + '<div class="cluster-example">' + escapeHtml(_t('opt.custom.note')) + '</div>'
          + '</div>';
      }).join('')
      : '<div class="empty">' + escapeHtml(_t('opt.custom.empty')) + '</div>';
  }

  function bindCustomClusterUI() {
    const addBtn = interestEl('interest-custom-add');
    if (addBtn && !addBtn.__bound) {
      addBtn.__bound = true;
      addBtn.addEventListener('click', async () => {
        const nameEl = interestEl('interest-custom-name');
        const termsEl = interestEl('interest-custom-terms');
        const status = interestEl('interest-custom-status');
        const name = (nameEl && nameEl.value || '').trim();
        const terms = (termsEl && termsEl.value || '').split(/[,，、\/|]+/).map(t => t.trim()).filter(Boolean);
        if (!name) { if (status) status.textContent = _t('opt.custom.needName'); return; }
        if (!terms.length) { if (status) status.textContent = _t('opt.custom.needTerms'); return; }
        const list = customClusters().concat([{ id: 'u' + Date.now().toString(36), name, terms, createdAt: Date.now() }]);
        await saveCustomClusters(list);
        if (nameEl) nameEl.value = '';
        if (termsEl) termsEl.value = '';
        if (status) status.textContent = _t('opt.custom.added', { name });
      });
    }
    boxOnce();
  }

  function boxOnce() {
    const box = interestEl('interest-custom-list');
    if (!box || box.__bound) return;
    box.__bound = true;
    box.addEventListener('click', async (e) => {
      const btn = e.target && e.target.closest && e.target.closest('.cluster-custom-del');
      if (!btn) return;
      const id = btn.getAttribute('data-custom-id');
      const next = customClusters().filter(c => c.id !== id);
      await saveCustomClusters(next);
    });
  }

  // ===== 已删除的兴趣簇（v2.1.5）=====
  function hiddenClusters() {
    const s = settings || {};
    return Array.isArray(s.interestHidden) ? s.interestHidden.slice() : [];
  }

  async function saveHiddenClusters(list) {
    const uniq = [];
    for (const h of list) {
      const t = String(h || '').trim();
      if (t && uniq.indexOf(t) < 0) uniq.push(t);
    }
    const next = uniq.slice(0, 60);
    settings = Object.assign({}, settings, { interestHidden: next });
    await chrome.runtime.sendMessage({ type: 'saveSettings', settings: { interestHidden: next } });
    renderInterest();
  }

  function renderHiddenClusters(all, hidden) {
    const box = interestEl('interest-hidden-list');
    const wrap = interestEl('interest-hidden');
    if (!box || !wrap) return;
    const set = new Set((hidden || []).map(h => String(h).toLowerCase()));
    const items = (all || []).filter(c => set.has(interestSignature(c).toLowerCase()));
    wrap.style.display = hidden.length ? '' : 'none';
    const cnt = interestEl('interest-hidden-count');
    if (cnt) cnt.textContent = hidden.length ? String(hidden.length) : '';
    if (!hidden.length) { box.innerHTML = ''; return; }
    box.innerHTML = items.length
      ? items.map(c => {
        const sig = interestSignature(c);
        const name = (interestEffectiveTerms(c) || []).slice(0, 3).map(t => InterestMLPage.termText(t)).join(' · ') || sig;
        return '<div class="cluster-card cluster-card--hidden">' +
          '<div class="cluster-head"><span class="cluster-name">' + escapeHtml(name) + '</span>' +
          '<button class="cluster-restore" data-sig="' + escapeHtml(sig) + '">' + escapeHtml(_t('common.restore')) + '</button></div></div>';
      }).join('')
      : '<div class="empty">' + escapeHtml(_t('opt.hidden.empty', { n: hidden.length })) + '</div>';
  }

  // ===== 推送词条（v1.8.2）=====
  // 设计取舍：编辑结果按「簇签名」存，而不是按簇 id 存。
  // 重新训练后簇的 id 会重排，但主题不变时 top-3 代表词还是那几个，
  // 按签名存才不会让你辛苦删改的词条在下次训练后全跑到别的簇头上。
  const INTEREST_MAX_TERM = 30;
  // 每记录这么多条新语料就自动重训一次（与 content.js 的 INTEREST_REBUILD_EVERY 保持一致）
  const INTEREST_REBUILD_STEP = 3;

  function interestSignature(cluster) {
    try { return InterestMLPage.clusterSignature(cluster); } catch (e) { return ''; }
  }

  function interestEditsOf() {
    const s = settings || {};
    const e = (s.interestEdits && typeof s.interestEdits === 'object' && !Array.isArray(s.interestEdits)) ? s.interestEdits : {};
    return e;
  }

  function interestExtraOf() {
    const s = settings || {};
    return Array.isArray(s.interestExtra) ? s.interestExtra : [];
  }

  // 簇当前生效的词条：有编辑用编辑，没有就用算法给的 top 词
  function interestEffectiveTerms(cluster) {
    try {
      return InterestMLPage.editableTerms(cluster, interestEditsOf());
    } catch (e) {
      return Array.isArray(cluster && cluster.terms) ? cluster.terms.slice() : [];
    }
  }

  // editableTerms 只吐文本（编辑后的词是没有权重的），所以权重单独按原簇词表查
  function interestTermWeights(cluster) {
    const map = {};
    const list = (cluster && Array.isArray(cluster.terms)) ? cluster.terms : [];
    list.forEach((t) => {
      const w = Number(InterestMLPage.termWeight(t));
      const k = String(InterestMLPage.termText(t)).trim().toLowerCase();
      if (k && !(k in map) && Number.isFinite(w)) map[k] = w;
    });
    return map;
  }

  function chipHTML(sig, term, weight) {
    const w = Number(weight);
    const wHtml = Number.isFinite(w) && w > 0
      ? '<span class="chip-w">' + w.toFixed(3) + '</span>'
      : '<span class="chip-w">0.500</span>';
    return '<span class="chip dtag chip-edit" data-cluster="' + escapeHtml(sig) + '" data-term="' + escapeHtml(term) + '"' +
      ' title="' + escapeHtml(_t('opt.cluster.termTip')) + '">' + escapeHtml(term) + wHtml +
      '<button class="chip-x" data-cluster="' + escapeHtml(sig) + '" data-term="' + escapeHtml(term) + '" title="' + escapeHtml(_t('opt.cluster.termDelTip')) + '">×</button></span>';
  }

  function addChipHTML(sig) {
    return '<span class="chip chip-add" data-add-cluster="' + escapeHtml(sig) + '" title="' + escapeHtml(_t('opt.cluster.termAddTip')) + '">＋</span>';
  }

  function pushChipHTML(term, from) {
    return '<span class="chip dtag ' + (from === 'custom' ? 'chip-custom' : '') + '" data-extra="' + escapeHtml(term) + '"' +
      ' title="' + escapeHtml(from === 'custom' ? _t('opt.push.tipCustom') : _t('opt.push.tipCluster', { term })) + '">' +
      escapeHtml(term) + '<button class="chip-x" data-extra="' + escapeHtml(term) + '" title="' + escapeHtml(_t('opt.cluster.termDelTip')) + '">×</button></span>';
  }

  function interestPushStatus(msg) {
    const el = interestEl('interest-push-status');
    if (!el) return;
    el.textContent = msg;
    clearTimeout(interestPushStatus._t);
    interestPushStatus._t = setTimeout(() => { if (el) el.textContent = ''; }, 4000);
  }

  // 写库：只提交这两个字段，别把整份设置（含本页可能过期的快照）盖回去
  async function saveInterestTerms(edits, extra, okMsg) {
    settings = settings || {};
    settings.interestEdits = edits;
    settings.interestExtra = extra;
    try {
      await chrome.runtime.sendMessage({ type: 'saveSettings', settings: { interestEdits: edits, interestExtra: extra } });
      interestPushStatus(okMsg || _t('opt.push.saved'));
      renderInterest();
    } catch (e) {
      interestPushStatus(_t('opt.push.saveFail', { msg: (e && e.message) || e }));
    }
  }

  function setClusterTerms(sig, terms) {
    const edits = Object.assign({}, interestEditsOf());
    if (!sig) return null;
    edits[sig] = { terms: terms.slice(0, 40) };
    return edits;
  }

  // 所有簇 + 自定义词条，就是B站页面里用的那份推送依据
  function renderPushTerms() {
    const box = interestEl('interest-push-terms');
    const cnt = interestEl('interest-push-count');
    if (!box) return;
    const s = settings || {};
    let list = [];
    try {
      const hiddenSet = new Set(hiddenClusters().map(h => String(h).toLowerCase()));
      const visible = (s.interestModel && Array.isArray(s.interestModel.clusters))
        ? Object.assign({}, s.interestModel, { clusters: s.interestModel.clusters.filter(c => !hiddenSet.has(interestSignature(c).toLowerCase())) })
        : s.interestModel;
      list = InterestMLPage.pushTerms(visible, interestEditsOf(), interestExtraOf());
    } catch (e) {
      list = [];
    }
    if (cnt) cnt.textContent = list.length ? String(list.length) : '';
    box.innerHTML = list.length
      ? list.map(t => pushChipHTML(t.term, t.from)).join('')
      : '<div class="empty">' + escapeHtml(_t('opt.push.empty')) + '</div>';
  }

  // 事件委托：芯片只在重渲染时换，绑在容器上一次就够
  function bindClusterDeleteUI() {
    const list = interestEl('interest-cluster-list');
    if (list && !list.__delBound) {
      list.__delBound = true;
      list.addEventListener('click', (e) => {
        const btn = e.target && e.target.closest ? e.target.closest('.cluster-del') : null;
        if (!btn) return;
        e.preventDefault();
        const sig = btn.getAttribute('data-sig');
        if (sig) saveHiddenClusters(hiddenClusters().concat([sig]));
      });
    }
    const box = interestEl('interest-hidden-list');
    if (box && !box.__delBound) {
      box.__delBound = true;
      box.addEventListener('click', (e) => {
        const btn = e.target && e.target.closest ? e.target.closest('.cluster-restore') : null;
        if (!btn) return;
        e.preventDefault();
        const sig = String(btn.getAttribute('data-sig') || '').toLowerCase();
        saveHiddenClusters(hiddenClusters().filter(h => String(h).toLowerCase() !== sig));
      });
    }
    const allBtn = interestEl('interest-hidden-restore-all');
    if (allBtn && !allBtn.__delBound) {
      allBtn.__delBound = true;
      allBtn.addEventListener('click', () => saveHiddenClusters([]));
    }
  }

  function bindInterestTermUI() {
    const list = interestEl('interest-cluster-list');
    if (list && !list.__termBound) {
      list.__termBound = true;
      list.addEventListener('click', ev => {
        const x = ev.target.closest && ev.target.closest('.chip-x');
        if (x) {
          const sig = x.getAttribute('data-cluster');
          const term = x.getAttribute('data-term');
          const model = (settings && settings.interestModel) || null;
          const cluster = model && (model.clusters || []).find(c => interestSignature(c) === sig);
          const base = cluster ? interestEffectiveTerms(cluster) : [];
          const next = base.filter(t => t !== term);
          saveInterestTerms(setClusterTerms(sig, next), interestExtraOf(), _t('opt.cluster.termDeleted', { term }));
          return;
        }
        const add = ev.target.closest && ev.target.closest('[data-add-cluster]');
        if (add) {
          const sig = add.getAttribute('data-add-cluster');
          const val = (window.prompt(_t('opt.cluster.promptAdd'), '') || '').trim();
          if (!val) return;
          const model = (settings && settings.interestModel) || null;
          const cluster = model && (model.clusters || []).find(c => interestSignature(c) === sig);
          const base = cluster ? interestEffectiveTerms(cluster) : [];
          if (base.includes(val)) { interestPushStatus(_t('opt.cluster.termExists')); return; }
          saveInterestTerms(setClusterTerms(sig, base.concat([val])), interestExtraOf(), _t('opt.cluster.termAdded', { term: val }));
          return;
        }
        const chip = ev.target.closest && ev.target.closest('.chip-edit');
        if (chip && ev.target === chip) {
          const sig = chip.getAttribute('data-cluster');
          const term = chip.getAttribute('data-term');
          const val = window.prompt(_t('opt.cluster.promptRename'), term);
          if (val == null) return;
          const nextVal = String(val).trim().slice(0, INTEREST_MAX_TERM);
          if (!nextVal || nextVal === term) return;
          const model = (settings && settings.interestModel) || null;
          const cluster = model && (model.clusters || []).find(c => interestSignature(c) === sig);
          const base = cluster ? interestEffectiveTerms(cluster) : [];
          const next = base.map(t => (t === term ? nextVal : t)).filter((t, i, arr) => arr.indexOf(t) === i);
          saveInterestTerms(setClusterTerms(sig, next), interestExtraOf(), _t('opt.cluster.termRenamed', { old: term, next: nextVal }));
        }
      });
    }

    const box = interestEl('interest-push-terms');
    if (box && !box.__termBound) {
      box.__termBound = true;
      box.addEventListener('click', ev => {
        const x = ev.target.closest && ev.target.closest('.chip-x');
        if (!x) return;
        const term = x.getAttribute('data-extra');
        const extra = interestExtraOf().filter(t => t !== term);
        // 可能是簇词条：那就得从对应簇里删，而不是只删 extra
        const edits = Object.assign({}, interestEditsOf());
        const model = (settings && settings.interestModel) || null;
        let touched = false;
        for (const c of ((model && model.clusters) || [])) {
          const eff = interestEffectiveTerms(c);
          if (eff.includes(term)) {
            edits[interestSignature(c)] = { terms: eff.filter(t => t !== term) };
            touched = true;
          }
        }
        saveInterestTerms(edits, extra, _t(touched ? 'opt.push.deletedTouched' : 'opt.push.deleted', { term }));
      });
    }

    const addBtn = interestEl('interest-push-add-btn');
    const addInput = interestEl('interest-push-add');
    if (addBtn && !addBtn.__termBound) {
      addBtn.__termBound = true;
      addBtn.addEventListener('click', () => {
        const raw = (addInput && addInput.value || '').trim().slice(0, INTEREST_MAX_TERM);
        if (!raw) { interestPushStatus(_t('opt.push.needTerm')); return; }
        const extra = interestExtraOf();
        if (extra.includes(raw)) { interestPushStatus(_t('opt.push.exists')); return; }
        if (addInput) addInput.value = '';
        saveInterestTerms(interestEditsOf(), extra.concat([raw]), _t('opt.push.added', { term: raw }));
      });
    }
    if (addInput && !addInput.__termBound) {
      addInput.__termBound = true;
      addInput.addEventListener('keydown', ev => {
        if (ev.key === 'Enter' && addBtn) addBtn.click();
      });
    }
  }

  function interestStatus(msg) {
    const el = interestEl('interest-status');
    if (!el) return;
    el.textContent = msg;
    clearTimeout(interestStatus._t);
    interestStatus._t = setTimeout(() => { if (el) el.textContent = ''; }, 4000);
  }

  // 从存储里重新读一遍语料：别的标签页可能刚记了新样本，
  // 用本页的旧快照训练等于白训
  async function latestSettings() {
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'getSettings' });
      if (resp && resp.ok && resp.settings) {
        settings = resp.settings;
        if (!Array.isArray(settings.watchLog)) settings.watchLog = [];
        return settings;
      }
    } catch (e) { /* 用本地快照兜底 */ }
    return settings || {};
  }

  // 设置页只做「训练 + 写回模型」，打分和打标签仍然在B站页面里发生
  async function retrainInterest() {
    const btn = interestEl('interest-rebuild');
    if (!InterestMLPage) { interestStatus(_t('opt.interest.retrainNoMl')); return; }
    if (btn) btn.disabled = true;
    interestStatus(_t('opt.interest.retraining'));
    try {
      const s = await latestSettings();
      const r = InterestMLPage.buildProfile(s.watchLog, {
        negatives: dislikeSamplesForPage(s),
        minSamples: 6,
        now: Date.now()
      });
      if (!r.ok) {
        interestStatus(r.error === 'need>=6'
          ? _t('opt.interest.retrainNeed', { n: r.samples })
          : _t('opt.interest.retrainFail', { msg: r.error || _t('common.unknownReason') }));
        renderInterest();
        return;
      }
      settings.interestModel = r.profile;
      await chrome.runtime.sendMessage({ type: 'saveSettings', settings: { interestModel: r.profile } });
      renderInterest();
      interestStatus(_t('opt.interest.retrainOk', {
        k: r.profile.k,
        n: r.samples,
        ranker: r.profile.ranker ? _t('opt.interest.rankerTrained', { n: r.profile.rankerSamples }) : _t('opt.interest.rankerUntrained')
      }));
    } catch (e) {
      interestStatus(_t('opt.interest.retrainFail', { msg: (e && e.message) || e }));
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  // 和 content.js 的 dislikeSamplesFor 同口径：最近 120 条「不感兴趣」当负样本。
  // recentActions 里的 tags 是 { 词: 次数 } 的对象，不是数组——按数组取会静默丢掉全部负样本，
  // 排序头就变成了「没有负样本所以不训练」，用户只会看到排序头一直是「未训练」。
  function dislikeSamplesForPage(s) {
    const src = (s && Array.isArray(s.recentActions)) ? s.recentActions : [];
    const out = [];
    for (const a of src) {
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

  function homeOptimizeFromDom() {
    const pick = (id, dflt) => {
      const el = document.getElementById(id);
      return el ? !!el.checked : dflt;
    };
    return {
      hideBlack: pick('opt-hide-black', true),
      hideDis: pick('opt-hide-dis', true),
      hideTitleBlock: pick('opt-hide-title', true),
      animePriority: pick('opt-anime', true),
      markFav: pick('opt-mark-fav', true),
      markInterest: pick('opt-mark-interest', true),
      relatedFilter: pick('opt-related-filter', false)
    };
  }

  // 兴趣面板的三个控件即时生效（和标签页里的 chip 一样），
  // 不用等用户去点底部的「保存所有设置」。
  // ============ 本地洞察（v1.9） ============

  const INSIGHT_DEFAULTS = { commentGuard: true, spamFoldAt: 0.55, explore: 0.2, summary: true, frameType: true };

  function insightSettings(s) {
    const src = (s && s.insight) || {};
    return Object.assign({}, INSIGHT_DEFAULTS, src);
  }

  function renderInsight() {
    if (!settings) return;
    const c = insightSettings(settings);
    const cg = document.getElementById('opt-comment-guard');
    if (cg) cg.checked = !!c.commentGuard;
    const sf = document.getElementById('opt-spam-fold');
    if (sf) sf.value = String(Math.round(c.spamFoldAt * 100));
    const sfv = document.getElementById('opt-spam-fold-val');
    if (sfv) sfv.textContent = Math.round(c.spamFoldAt * 100) + '%';
    const sm = document.getElementById('opt-summary');
    if (sm) sm.checked = !!c.summary;
    const ft = document.getElementById('opt-frame-type');
    if (ft) ft.checked = !!c.frameType;
    const ex = document.getElementById('opt-explore');
    if (ex) ex.value = String(Math.round(c.explore * 100));
    const exv = document.getElementById('opt-explore-val');
    if (exv) exv.textContent = Math.round(c.explore * 100) + '%';
    const note = document.getElementById('insight-explore-note');
    if (note) {
      const model = settings.interestModel;
      note.textContent = model && model.clusters && model.clusters.length
        ? _t('opt.insight.exploreNoteReady', { n: model.clusters.length })
        : _t('opt.insight.exploreNoteEmpty');
    }
    renderAppeals();
  }

  function renderAppeals() {
    const box = document.getElementById('insight-appeals');
    if (!box) return;
    const list = Array.isArray(settings && settings.spamAppeals) ? settings.spamAppeals : [];
    box.innerHTML = '';
    if (!list.length) {
      const empty = document.createElement('div');
      empty.className = 'cluster-meta';
      empty.textContent = _t('opt.insight.appealsEmpty');
      box.appendChild(empty);
      return;
    }
    for (const t of list.slice().reverse()) {
      const card = document.createElement('div');
      card.className = 'cluster-card';
      const text = document.createElement('div');
      text.className = 'cluster-name';
      text.textContent = t.length > 60 ? t.slice(0, 60) + '…' : t;
      card.appendChild(text);
      box.appendChild(card);
    }
  }

  function insightFromDom() {
    const num = (id, dflt) => {
      const el = document.getElementById(id);
      const v = el ? Number(el.value) : NaN;
      return Number.isFinite(v) ? v : dflt;
    };
    return {
      commentGuard: !!(document.getElementById('opt-comment-guard') || {}).checked,
      spamFoldAt: Math.min(0.9, Math.max(0.3, num('opt-spam-fold', 55) / 100)),
      summary: !!(document.getElementById('opt-summary') || {}).checked,
      frameType: !!(document.getElementById('opt-frame-type') || {}).checked,
      explore: Math.min(0.6, Math.max(0, num('opt-explore', 20) / 100))
    };
  }

  async function saveInsight() {
    const next = insightFromDom();
    settings.insight = next;
    try {
      await chrome.runtime.sendMessage({ type: 'saveSettings', settings: { insight: next } });
      showSaveStatus(_t('common.saved'));
      renderInsight();
    } catch (e) {
      showSaveStatus(_t('common.saveFailed'));
    }
  }

  ['opt-comment-guard', 'opt-summary', 'opt-frame-type'].forEach(id => bind(id, 'change', saveInsight));
  bind('opt-spam-fold', 'input', () => {
    const el = document.getElementById('opt-spam-fold');
    const v = document.getElementById('opt-spam-fold-val');
    if (el && v) v.textContent = el.value + '%';
  });
  bind('opt-spam-fold', 'change', saveInsight);
  bind('opt-explore', 'input', () => {
    const el = document.getElementById('opt-explore');
    const v = document.getElementById('opt-explore-val');
    if (el && v) v.textContent = el.value + '%';
  });
  bind('opt-explore', 'change', saveInsight);

  bind('insight-appeals-clear', 'click', async () => {
    try {
      await chrome.runtime.sendMessage({ type: 'saveSettings', settings: { spamAppeals: [] } });
      settings.spamAppeals = [];
      renderAppeals();
      const st = document.getElementById('insight-appeals-status');
      if (st) st.textContent = _t('common.cleared');
    } catch (e) {
      const st = document.getElementById('insight-appeals-status');
      if (st) st.textContent = _t('common.clearFailed');
    }
  });

  async function saveInterestFlags() {
    const thEl = interestEl('interest-threshold');
    const pct = thEl ? Number(thEl.value) : 45;
    const next = {
      interestLearning: !!(interestEl('opt-interest-learning') || { checked: true }).checked,
      interestMinScore: Math.min(0.9, Math.max(0.2, pct / 100)),
      homeOptimize: homeOptimizeFromDom()
    };
    settings.interestLearning = next.interestLearning;
    settings.interestMinScore = next.interestMinScore;
    settings.homeOptimize = next.homeOptimize;
    try {
      await chrome.runtime.sendMessage({ type: 'saveSettings', settings: next });
      showSaveStatus(_t('common.saved'));
    } catch (e) {
      showSaveStatus(_t('common.saveFailed'));
    }
  }

  bind('opt-mark-interest', 'change', saveInterestFlags);
  bind('opt-show-dislike', 'change', async () => {
    const el = document.getElementById('opt-show-dislike');
    await chrome.runtime.sendMessage({ type: 'saveSettings', settings: { showDislike: !!(el && el.checked) } });
  });
  bind('opt-dislike-sync', 'change', async () => {
    const el = document.getElementById('opt-dislike-sync');
    await chrome.runtime.sendMessage({ type: 'saveSettings', settings: { dislikeSyncServer: !!(el && el.checked) } });
  });
  bind('opt-show-ip', 'change', async () => {
    const el = document.getElementById('opt-show-ip');
    await chrome.runtime.sendMessage({ type: 'saveSettings', settings: { showIp: !!(el && el.checked) } });
  });
  bind('opt-show-uid', 'change', async () => {
    const el = document.getElementById('opt-show-uid');
    await chrome.runtime.sendMessage({ type: 'saveSettings', settings: { showUid: !!(el && el.checked) } });
  });
  bind('opt-interest-learning', 'change', saveInterestFlags);
  bind('interest-threshold', 'input', () => {
    const el = interestEl('interest-threshold');
    const label = interestEl('interest-threshold-val');
    if (el && label) label.textContent = String(el.value);
  });
  bind('interest-threshold', 'change', saveInterestFlags);
  bind('interest-rebuild', 'click', retrainInterest);
  bind('interest-clear', 'click', async () => {
    const btn = interestEl('interest-clear');
    if (btn) btn.disabled = true;
    try {
      // 语料和模型一起清：只清模型留着语料的话，下次采集满 8 条又会自动训回来，
      // 用户会以为「清空没生效」。
      await chrome.runtime.sendMessage({
        type: 'saveSettings',
        settings: { watchLog: [], interestModel: null }
      });
      settings.watchLog = [];
      settings.interestModel = null;
      renderInterest();
      interestStatus(_t('opt.interest.clearOk'));
    } catch (e) {
      interestStatus(_t('opt.interest.clearFail'));
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  // ============ 保存 ============
  // 视频 tag 缓存（videoTags）可能有几百条，设置页不会编辑它；
  // 每次点开关都整份重写既慢又没必要，这里剔掉，交给后台按需维护。
  function settingsPayload() {
    const s = Object.assign({}, settings);
    delete s.videoTags;
    return s;
  }

  async function saveAll() {
    await chrome.runtime.sendMessage({ type: 'saveSettings', settings: settingsPayload() });
    showSaveStatus(_t('common.saved'));
  }

  function saveAndRender() {
    // 保存前先清理：屏蔽词删掉后，「不更改」的忽略记录要跟着失效
    pruneTypoIgnored();
    return chrome.runtime.sendMessage({ type: 'saveSettings', settings: settingsPayload() }).then(() => {
      renderBlacklist();
      renderFavTags();
      renderDisTags();
      renderTitleKeywords();
      renderSuggestedKeywords();
      renderLearnedTags();
      renderDislikeTopics();
      renderDislikeTags();
      renderDeletedWords();
      renderRecentActions();
      showSaveStatus(_t('common.saved'));
    }).catch(() => { showSaveStatus(_t('common.saveFailed')); });
  }

  // 直接从存储里数一遍不感兴趣词条，用来验证"清空"是否真的写进去了
  async function countStoredDislikeTokens() {
    try {
      const got = await chrome.storage.local.get('settings');
      const s = got && got.settings;
      if (!s || typeof s !== 'object') return null;
      return Object.keys(s.dislikeTopics || {}).length + Object.keys(s.dislikeAuthors || {}).length;
    } catch (e) {
      return null;
    }
  }

  // 存储里还有没有这个词条：不感兴趣词和视频标签两份都查，
  // 避免"这边删了、那边还有"被当成删除成功（v1.6.4）
  async function storedHasDislikeWord(word) {
    try {
      const got = await chrome.storage.local.get('settings');
      const s = got && got.settings;
      if (!s || typeof s !== 'object') return null;
      return dislikeStoreKeys(s.dislikeTopics, word).length > 0 ||
             dislikeStoreKeys(s.dislikeTags, word).length > 0;
    } catch (e) {
      return null;
    }
  }

  // 别处（B站页面）改了设置时同步到本页，避免本页拿着旧快照保存、
  // 把对方刚删掉的词条又整份写回去
  let storageSyncBound = false;
  function bindStorageSync() {
    if (storageSyncBound) return;
    if (!chrome.storage || !chrome.storage.onChanged) return;
    storageSyncBound = true;
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes.settings) return;
      const next = changes.settings.newValue;
      if (!next || typeof next !== 'object') return;
      settings = next;
      if (!Array.isArray(settings.suggestedKeywords)) settings.suggestedKeywords = [];
      if (!Array.isArray(settings.recentActions)) settings.recentActions = [];
      if (!settings.dislikeTopics || typeof settings.dislikeTopics !== 'object') settings.dislikeTopics = {};
      if (!settings.dislikeTags || typeof settings.dislikeTags !== 'object') settings.dislikeTags = {};
      if (!settings.dislikeAuthors || typeof settings.dislikeAuthors !== 'object') settings.dislikeAuthors = {};
      if (!Array.isArray(settings.watchLog)) settings.watchLog = [];
      // 只刷新列表，不动用户正在输入的文本框
      try {
        renderSuggestedKeywords();
        renderDislikeTopics();
        renderDislikeTags();
        renderDeletedWords();
        renderRecentActions();
        renderLearnedTags();
        // 别的标签页刚训练完 / 刚记了新语料时，这里的数据条数和簇要跟着变
        renderInterest();
      } catch (e) { /* 渲染失败不影响数据 */ }
    });
  }

  function showSaveStatus(msg) {
    const el = document.getElementById('save-status');
    if (!el) return;
    el.textContent = msg;
    setTimeout(() => { if (el) el.textContent = ''; }, 3000);
  }

  // 失效视频缓存统计
  async function loadInvalidStats() {
    const el = document.getElementById('invalid-cache-count');
    if (!el) return;
    try {
      const r = await chrome.runtime.sendMessage({ type: 'invalidStats' });
      if (r && r.ok) el.textContent = String(r.count || 0);
    } catch (e) { /* 忽略 */ }
  }
  bind('invalid-cache-clear', 'click', async () => {
    try {
      await chrome.runtime.sendMessage({ type: 'clearInvalidCache' });
      loadInvalidStats();
      showSaveStatus(_t('opt.invalid.cleared'));
    } catch (e) {
      showSaveStatus(_t('common.clearFailedMsg', { msg: e.message }));
    }
  });

  // 保存按钮
  bind('save-all', 'click', async () => {
    settings.syncBiliBlacklist = document.getElementById('sync-bili').checked;
    const dsEl = document.getElementById('dislike-suppress');
    if (dsEl) settings.dislikeSuppress = dsEl.checked;
    const dtagEl = document.getElementById('dislike-use-tags');
    if (dtagEl) settings.useVideoTags = dtagEl.checked;
    const riEl = document.getElementById('opt-restore-invalid');
    if (riEl) settings.restoreInvalid = riEl.checked;
    const abEl = document.getElementById('opt-auto-backup');
    if (abEl) settings.autoFindBackup = abEl.checked;
    settings.translate = {
      title: document.getElementById('tr-title').checked,
      intro: document.getElementById('tr-intro').checked,
      comment: document.getElementById('tr-comment').checked,
      danmaku: document.getElementById('tr-danmaku').checked,
      target: document.getElementById('tr-target').value,
      engine: (document.getElementById('tr-engine') || { value: 'google-refine' }).value,
      customGlossary: (document.getElementById('tr-custom-glossary') || { value: '' }).value || ''
    };
    settings.subtitleAiSource = (document.getElementById('tr-ai-source') || { value: 'asr' }).value;
    const biSave = document.getElementById('tr-auto-bilingual');
    if (biSave) settings.subtitleAutoBilingual = !!biSave.checked;
    settings.asrUrl = ((document.getElementById('tr-asr-url') || { value: '' }).value || 'http://127.0.0.1:8091').trim();
    // 整份重建而不是挑几个写：漏一个键，用户点一次保存就把它写回默认值，
    // 兴趣标记（markInterest）之前就是这么被悄悄关掉的。
    settings.homeOptimize = homeOptimizeFromDom();
    settings.interestLearning = !!(interestEl('opt-interest-learning') || { checked: true }).checked;
    const thSave = interestEl('interest-threshold');
    if (thSave) settings.interestMinScore = Math.min(0.9, Math.max(0.2, Number(thSave.value) / 100));
    settings.insight = insightFromDom();
    await saveAll();
  });

  // 切换标签页（带保护）
  try {
    document.querySelectorAll('.tab').forEach(tab => {
      tab.addEventListener('click', () => {
        try {
          document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
          document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
          tab.classList.add('active');
          const panel = document.getElementById('tab-' + tab.dataset.tab);
          if (panel) panel.classList.add('active');
        } catch (e) { console.warn('[B站优化助手 options] 标签切换失败:', e.message); }
      });
    });
  } catch (e) { console.warn('[B站优化助手 options] 标签绑定失败:', e.message); }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  // 自动化测试入口（设置页本身不依赖它，测试脚本会用）
  try {
    window.__bilioptOptions = {
      undoRecentAction, renderRecentActions, renderDislikeTags,
      findNearMiss, renderTitleKeywordTypo,
      removeDislikeWordEverywhere, dislikeStoreKeys,
      renderDeletedWords, restoreDeletedWord, isDeletedWord, markDeletedWord,
      getSettings: () => settings,
      setSettings: (s) => { settings = s; },
      // 兴趣聚类（v1.8.0）：测试要能直接驱动训练和渲染
      renderInterest, renderInterestClusters, renderPushTerms, retrainInterest,
      renderHiddenClusters, hiddenClusters, saveHiddenClusters, bindClusterDeleteUI,
      customClusters, saveCustomClusters, renderCustomClusters, customTermWeights, bindCustomClusterUI,
      interestEffectiveTerms, interestSignature, saveInterestTerms, setClusterTerms,
      dislikeSamplesForPage, homeOptimizeFromDom, formatAgo, watchLogCount,
      // 本地洞察（v1.9）
      renderInsight, insightFromDom, saveInsight, renderAppeals, insightSettings
    };
  } catch (e) { /* ignore */ }

  // 启动（带保护，任何错误都不会导致页面白屏）
  try {
    load();
  } catch (e) {
    console.error('[B站优化助手 options] 启动失败:', e.message, e.stack);
  }
})();

