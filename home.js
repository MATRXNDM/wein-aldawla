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
  const add = () => {
    // In flight the wrapping toolbar owns its space, including the safe area on phones.
    const tools = document.getElementById('flyer-button')?.closest('#tools');
    if (tools) {
      b.className = 'tool-action';
      b.title = 'الرئيسية — رجوع لاختيار اللعبة';
      b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11 12 3l9 8M5 9.5V21h5v-7h4v7h5V9.5"/></svg><span>الرئيسية</span>';
      s.textContent = `
        #tools #home-btn{display:inline-flex;align-items:center;justify-content:center;flex:none;
          min-width:40px;min-height:40px;border-radius:12px;color:var(--sand);text-decoration:none}
        #tools #home-btn:hover,#tools #home-btn:focus-visible{background:var(--active);color:var(--gold)}
        #tools #home-btn:focus-visible{outline:2px solid currentColor;outline-offset:-2px}
        body:has(.panel:not([hidden]),.ask-back) #tools #home-btn{visibility:hidden}
        @media(min-width:651px) and (pointer:fine){
          #tools #home-btn{padding-inline:8px;gap:6px;font:500 13px/1.46 var(--ui)}
          #tools #home-btn span{display:inline}
        }
        @media(pointer:coarse),(max-width:650px){
          #tools #home-btn{min-width:43px;min-height:43px}
        }
      `;
    }
    document.head.append(s);
    (tools || document.body).append(b);
  };
  if (document.readyState === 'loading' && (!document.body || document.getElementById('flyer-button'))) addEventListener('DOMContentLoaded', add, {once:true});
  else add();
  addEventListener('pagehide', () => {
    try { const v = typeof viewer !== 'undefined' ? viewer : null; if (v && !v.isDestroyed()) v.destroy(); } catch (_) {}
  });
  // If a browser still restores the page from the cache, start it fresh.
  addEventListener('pageshow', e => { if (e.persisted && window.Cesium) location.reload(); });
})();
