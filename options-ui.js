/* B站优化助手 · 设置页交互层 v3.0.3
   只做三件事：侧栏切换时同步标题、设置项搜索、长说明折叠。
   不碰 options.js 里的读写与渲染逻辑。 */
(function () {
  'use strict';

  const TITLES = {
    blacklist: ['黑名单', '同步 B站账号拉黑名单，或手动添加不想看到的 UP 主。'],
    tags: ['标签偏好', '决定首页推荐里「想看的」和「不想看的」怎么算，改动即时生效。'],
    home: ['主页优化', '对首页推荐流做过滤与标记，并补充页面上的辅助信息。'],
    interest: ['兴趣聚类', '本地训练的 TF-IDF + 球面 k-means，把看过的视频聚成兴趣簇。'],
    insight: ['本地洞察', '评论过滤、探索策略、视频速览、画面类型，全部在本机计算。'],
    translate: ['翻译', '翻译标题、简介、评论和弹幕，相同文本走缓存不重复请求。']
  };

  const titleEl = document.getElementById('page-title');
  const subEl = document.getElementById('page-sub');
  const searchInput = document.getElementById('search-input');

  // ---------- 切换时同步标题 ----------
  document.querySelectorAll('.tab').forEach(function (tab) {
    tab.addEventListener('click', function () {
      const meta = TITLES[tab.dataset.tab];
      if (meta && titleEl && subEl) {
        titleEl.textContent = meta[0];
        subEl.textContent = meta[1];
      }
    });
  });

  // ---------- 长说明折叠（超过 90 字默认收成 2 行）----------
  document.querySelectorAll('.panels .desc').forEach(function (p) {
    if (p.textContent.trim().length < 90) return;
    p.classList.add('clamp');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'desc-toggle';
    btn.textContent = '展开说明';
    btn.addEventListener('click', function () {
      const clamped = p.classList.toggle('clamp');
      btn.textContent = clamped ? '展开说明' : '收起';
    });
    p.insertAdjacentElement('afterend', btn);
  });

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
