// Comfort preferences and event-driven keyboard navigation; no per-frame DOM scans.
function labelSizeScale() { return prefs.labelSize==='small'?.8:prefs.labelSize==='large'?1.3:1; }
function applyComfort() {
  document.body.style.setProperty('--label-scale',labelSizeScale());
  document.body.classList.toggle('reduce-motion',prefs.reduceMotion);
  labelScan = -Infinity;
}
applyComfort();
for (const id of panelIds) {
  $(id).setAttribute('role','dialog'); $(id).setAttribute('aria-modal','true');
  $(id).tabIndex = -1;
}
const focusable = 'button,input,select,textarea,a[href],[tabindex="0"]';
addEventListener('keydown',e => {
  if (document.hidden) return;
  if (e.key === 'Tab') { document.exitPointerLock?.(); resetInput(); }
  const panel = panelIds.map($).find(el => !el.hidden);
  if (panel && e.key === 'Tab') {
    const items = [...panel.querySelectorAll(focusable)].filter(el => !el.disabled && el.getClientRects().length);
    const first = items[0] || panel, last = items[items.length-1] || panel;
    if (!items.includes(document.activeElement) || (e.shiftKey ? document.activeElement === first : document.activeElement === last)) {
      e.preventDefault(); (e.shiftKey ? last : first).focus();
    }
  }
  if (e.key === 'Escape') {
    e.preventDefault();
    if (photoMode) togglePhoto();
    else if (panel) closePanels();
    else if (!$('reg-card').hidden) { $('reg-card').hidden = true; $('info-button').focus(); }
  }
},true);
// Keep the non-modal information card readable and scrollable with the keyboard.
$('reg-card').tabIndex = 0;
$('reg-card').setAttribute('aria-label','معلومات المحافظة');
$('reg-card').addEventListener('focusin',() => { clearVisibleTimeout(cardTimer); resetInput(); });
const originalToggleInfo = toggleInfo;
toggleInfo = function() {
  originalToggleInfo();
  if (!$('reg-card').hidden) { clearVisibleTimeout(cardTimer); $('reg-card').focus(); }
};
shortcuts.KeyI = toggleInfo; $('info-button').onclick = toggleInfo;
const comfortHelp = document.createElement('p');
comfortHelp.textContent = 'Tab بين الأزرار، وShift مع Tab للرجعة. Enter بيفتح الزر وEsc بيسكّر اللوحة وبيرجّع التركيز. بالإعدادات في عكس حركة الماوس لفوق وتحت، وحجم الأسامي، وتخفيف الحركة؛ أول مرة بياخد تفضيل تخفيف الحركة من جهازك.';
$('help-panel').append(comfortHelp);
