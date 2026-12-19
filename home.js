// Shared "back to the start screen" button for both games (index.html at the game root).
// Uses location.replace so the game page is not kept in history, and frees the drone's
// map memory on leave: a page kept in the back/forward cache held its GPU memory and made
// the next drone visit hang on the loading screen.
(function () {
  const home = new URL('index.html', document.currentScript.src).href;
  const b = document.createElement('a');
  b.href = home;
  b.id = 'home-btn';
  b.textContent = '⌂ الرئيسية';
  b.title = 'رجوع لاختيار اللعبة';
  b.setAttribute('aria-label', 'رجوع لاختيار اللعبة');
  b.addEventListener('click', e => { e.preventDefault(); location.replace(home); });
  const s = document.createElement('style');
  s.textContent = '#home-btn{position:fixed;top:58px;left:12px;z-index:2147483000;direction:rtl;' +
    'font:600 15px "IBM Plex Sans Arabic",system-ui,sans-serif;color:#eefaff;text-decoration:none;' +
    'background:#0f3242e6;border:1px solid #5fb7c96b;border-radius:12px;padding:8px 14px;box-shadow:0 4px 14px #0007}' +
    '#home-btn:hover,#home-btn:focus-visible{background:#164a5c;border-color:#5fd3e0;outline:none}';
  const add = () => { document.head.append(s); document.body.append(b); };
  document.body ? add() : addEventListener('DOMContentLoaded', add);
  addEventListener('pagehide', () => {
    try { const v = typeof viewer !== 'undefined' ? viewer : null; if (v && !v.isDestroyed()) v.destroy(); } catch (_) {}
  });
  // If a browser still restores the page from the cache, start it fresh.
  addEventListener('pageshow', e => { if (e.persisted && window.Cesium) location.reload(); });
})();
