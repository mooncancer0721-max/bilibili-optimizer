// B站优化助手 - 弹窗逻辑
(function () {
  'use strict';

  let settings = null;

  async function load() {
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'getSettings' });
      if (resp && resp.ok) settings = resp.settings;
    } catch (e) { /* 忽略 */ }
    if (!settings) settings = {};
    render();
  }

  function render() {
    const master = document.getElementById('master-switch');
    master.checked = !!settings.enabled;

    const blackCount = (settings.localBlacklist || []).length + (settings.biliBlacklist || []).length;
    document.getElementById('stat-black').textContent = blackCount;

    const learned = settings.learnedTags || {};
    document.getElementById('stat-tags').textContent = Object.keys(learned).length;

    const sync = document.getElementById('stat-sync');
    const biliList = settings.biliBlacklist || [];
    if (biliList.length > 0) {
      sync.textContent = biliList.length + '人';
      sync.style.color = '#0b7a53';
    } else if (settings.syncBiliBlacklist) {
      sync.textContent = '未同步';
      sync.style.color = '#b45309';
    } else {
      sync.textContent = '已关闭';
      sync.style.color = '#6b7485';
    }

    renderQuick();
  }

  // ---------- 快捷开关：复用主页优化的三个字段 ----------
  const QUICK = [
    ['q-hide-black', 'hideBlack'],
    ['q-hide-title', 'hideTitleBlock'],
    ['q-mark-interest', 'markInterest']
  ];

  function renderQuick() {
    const ho = settings.homeOptimize || {};
    QUICK.forEach(([id, key]) => {
      const el = document.getElementById(id);
      if (el) el.checked = ho[key] !== false;
    });
  }

  QUICK.forEach(([id, key]) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('change', async () => {
      settings.homeOptimize = settings.homeOptimize || {};
      settings.homeOptimize[key] = el.checked;
      try {
        await chrome.runtime.sendMessage({ type: 'saveSettings', settings: { homeOptimize: settings.homeOptimize } });
        showHint(el.checked ? '已开启' : '已关闭');
      } catch (err) {
        showHint('保存失败: ' + err.message);
        el.checked = !el.checked;
      }
    });
  });

  // 总开关
  document.getElementById('master-switch').addEventListener('change', async (e) => {
    settings.enabled = e.target.checked;
    try {
      await chrome.runtime.sendMessage({ type: 'saveSettings', settings: { enabled: settings.enabled } });
      showHint(settings.enabled ? '✅ 插件已启用' : '⏸ 插件已停用');
    } catch (err) {
      showHint('保存失败: ' + err.message);
    }
  });

  // 同步B站黑名单
  document.getElementById('btn-sync').addEventListener('click', async () => {
    const btn = document.getElementById('btn-sync');
    btn.textContent = '同步中…';
    btn.disabled = true;
    showHint('正在读取B站账号黑名单…');
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'syncBiliBlacklist' });
      if (resp && resp.ok) {
        settings.biliBlacklist = resp.list;
        await chrome.runtime.sendMessage({ type: 'saveSettings', settings: { biliBlacklist: resp.list } });
        showHint('✅ 已同步 ' + resp.list.length + ' 位拉黑用户');
        render();
      } else {
        showHint('⚠ ' + (resp && resp.error ? resp.error : '同步失败，请确认已登录B站'));
      }
    } catch (err) {
      showHint('⚠ 同步失败: ' + err.message);
    }
    btn.textContent = '同步B站黑名单';
    btn.disabled = false;
  });

  // 打开设置
  document.getElementById('btn-options').addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });

  function showHint(msg) {
    const hint = document.getElementById('hint');
    hint.textContent = msg;
    setTimeout(() => { hint.textContent = ''; }, 4000);
  }

  // Material Design Ink Ripple
  function initMdRipple(selector) {
    if (typeof document === 'undefined' || !document.addEventListener) return;
    const reduced = typeof window !== 'undefined' && typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;
    document.addEventListener('pointerdown', (e) => {
      const host = e.target && e.target.closest ? e.target.closest(selector) : null;
      if (!host || host.disabled) return;
      host.classList.add('md-ripple-host');
      const r = host.getBoundingClientRect();
      const size = Math.max(r.width, r.height) * 0.6;
      const span = document.createElement('span');
      span.className = 'md-ripple';
      span.style.width = size + 'px';
      span.style.height = size + 'px';
      span.style.left = (e.clientX - r.left - size / 2) + 'px';
      span.style.top = (e.clientY - r.top - size / 2) + 'px';
      host.appendChild(span);
      setTimeout(() => { if (span.parentNode) span.parentNode.removeChild(span); }, 580);
    }, { passive: true });
  }

  initMdRipple('.btn, .q-row, .stat');
  load();
})();
