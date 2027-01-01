/* B站优化助手 · 设置页交互层 v3.0.3
   只做三件事：侧栏切换时同步标题、设置项搜索、长说明折叠。
   不碰 options.js 里的读写与渲染逻辑。 */
(function () {
  'use strict';

  const I18N = globalThis.XI18N;
  const _t = (key, params) => (I18N && I18N.t ? I18N.t(key, params) : key);

  const TITLE_KEYS = {
    blacklist: ['opt.tab.blacklist', 'opt.sub.blacklist'],
    tags: ['opt.tab.tags', 'opt.sub.tags'],
    home: ['opt.tab.home', 'opt.sub.home'],
    interest: ['opt.tab.interest', 'opt.sub.interest'],
    insight: ['opt.tab.insight', 'opt.sub.insight'],
    translate: ['opt.tab.translate', 'opt.sub.translate']
  };

  const titleEl = document.getElementById('page-title');
  const subEl = document.getElementById('page-sub');
  const searchInput = document.getElementById('search-input');

  function syncHeaderForTab(tabKey) {
    const keys = TITLE_KEYS[tabKey];
    if (keys && titleEl && subEl) {
      titleEl.textContent = _t(keys[0]);
      subEl.textContent = _t(keys[1]);
    }
  }

  function currentActiveTab() {
    const active = document.querySelector('.tab.active');
    return active && active.dataset ? active.dataset.tab : 'blacklist';
  }

  // ---------- 切换时同步标题 ----------
  document.querySelectorAll('.tab').forEach(function (tab) {
    tab.addEventListener('click', function () {
      syncHeaderForTab(tab.dataset.tab);
    });
  });

  // ---------- 长说明折叠（超过 90 字默认收成 2 行）----------
  const descToggles = [];
  document.querySelectorAll('.panels .desc').forEach(function (p) {
    if (p.textContent.trim().length < 90) return;
    p.classList.add('clamp');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'desc-toggle';
    btn.textContent = _t('opt.descExpand');
    btn.addEventListener('click', function () {
      const clamped = p.classList.toggle('clamp');
      btn.textContent = clamped ? _t('opt.descExpand') : _t('opt.descCollapse');
    });
    p.insertAdjacentElement('afterend', btn);
    descToggles.push({ p: p, btn: btn });
  });

  function refreshLocaleUi() {
    syncHeaderForTab(currentActiveTab());
    descToggles.forEach(function (entry) {
      const clamped = entry.p.classList.contains('clamp');
      entry.btn.textContent = clamped ? _t('opt.descExpand') : _t('opt.descCollapse');
    });
  }

  if (I18N && I18N.onChange) {
    I18N.onChange(refreshLocaleUi);
  }
  refreshLocaleUi();

  // ---------- 设置项搜索 ----------
  if (searchInput) {
    const allCards = Array.prototype.slice.call(document.querySelectorAll('.panels .card'));

    searchInput.addEventListener('input', function () {
      const q = searchInput.value.trim().toLowerCase();

      if (!q) {
        allCards.forEach(function (c) { c.classList.remove('search-hidden'); });
        return;
      }

      let firstTab = null;
      document.querySelectorAll('.tab-panel').forEach(function (panel) {
        let hits = 0;
        panel.querySelectorAll('.card').forEach(function (card) {
          const ok = card.textContent.toLowerCase().indexOf(q) !== -1;
          card.classList.toggle('search-hidden', !ok);
          if (ok && card.style.display !== 'none') hits++;
        });
        if (hits && !firstTab) firstTab = panel.id.replace('tab-', '');
      });

      // 命中在别的页时自动切过去，省得用户自己找
      if (firstTab) {
        const btn = document.querySelector('.tab[data-tab="' + firstTab + '"]');
        if (btn && !btn.classList.contains('active')) btn.click();
      }
    });

    document.addEventListener('keydown', function (e) {
      const tag = document.activeElement ? document.activeElement.tagName : '';
      if (e.key === '/' && document.activeElement !== searchInput && !/^(INPUT|TEXTAREA|SELECT)$/.test(tag)) {
        e.preventDefault();
        searchInput.focus();
        searchInput.select();
      }
      if (e.key === 'Escape' && document.activeElement === searchInput) {
        searchInput.value = '';
        searchInput.dispatchEvent(new Event('input'));
        searchInput.blur();
      }
    });
  }

  // ---------- Material Design Ink Ripple ----------
  (function initMdRipple() {
    if (typeof document === 'undefined' || !document.addEventListener) return;
    const reduced = typeof window !== 'undefined' && typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;
    document.addEventListener('pointerdown', function (e) {
      const host = e.target && e.target.closest ? e.target.closest('.btn, .tab, .chip') : null;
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
      setTimeout(function () { if (span.parentNode) span.parentNode.removeChild(span); }, 580);
    }, { passive: true });
  })();
})();
