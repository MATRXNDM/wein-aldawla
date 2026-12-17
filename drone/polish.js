// Notices stay independent of the render loop, including when a frame fails.
const noticeStack = document.createElement('div');
noticeStack.id = 'notice-stack';
document.body.append(noticeStack);
const renderNotice = document.createElement('div'), loadNotice = document.createElement('div');
for (const notice of [renderNotice, loadNotice]) {
  notice.className = 'box'; notice.hidden = true; notice.setAttribute('role','status'); noticeStack.append(notice);
}
let noticeTimer = 0, loadFailed = false;
function showRenderNotice() {
  renderNotice.textContent = 'صار خطأ بالرسم، عم كمّل…'; renderNotice.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { renderNotice.hidden = true; },3000);
}
function showLoadFailure(message) {
  loadFailed = true; loadNotice.textContent = message; loadNotice.hidden = false;
  document.getElementById('loading').classList.add('done');
}
function initViewport() {
  // A scrollable phone HUD reserves the bottom area for touch controls.
  const dock = document.createElement('div'); dock.id = 'hud-dock';
  document.body.append(dock);
  const rail = document.createElement('div'); rail.id = 'tools-rail';
  const legendToggle = document.createElement('details'); legendToggle.className = 'legend-toggle box';
  const summary = document.createElement('summary'); summary.textContent = 'شرح الرموز';
  let showLegend=false;
  try{showLegend=localStorage.getItem('drone-legend-desktop')==='1';}catch(_){}
  const compact=matchMedia('(max-width:650px), (pointer:coarse)').matches;
  legendToggle.open = !matchMedia('(max-width:650px), (pointer:coarse)').matches && showLegend;
  if(!compact)legendToggle.addEventListener?.('toggle',()=>{
    try{localStorage.setItem('drone-legend-desktop',legendToggle.open?'1':'0');}catch(_){}
  });
  legendToggle.append(summary,$('legend'));
  rail.append($('tools'),legendToggle,$('reg-card')); dock.append(rail);
  for (const id of ['hud','minimap','visits','altimeter','credits']) dock.append($(id));
  let pending = false, ratioQuery;
  function resize() {
    pending = false;
    if (document.hidden) return;
    const ratio = Math.max(.5,window.devicePixelRatio || 1);
    viewer.resolutionScale = typeof baseResolution === 'function' ? baseResolution()*quality.scale : Math.min(1,1.25/ratio);
    viewer.resize();
    const canvas = $('minimap'), rect = canvas.getBoundingClientRect();
    const width = Math.max(1,Math.round(rect.width*ratio)), height = Math.max(1,Math.round(rect.height*ratio));
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    labelScan = -Infinity; uiTime = -Infinity;
    viewer.scene.requestRender();
  }
  function schedule() {
    if (!pending && !document.hidden) { pending = true; requestAnimationFrame(resize); }
  }
  function watchRatio() {
    ratioQuery?.removeEventListener('change',ratioChanged);
    ratioQuery = matchMedia('(resolution: '+(window.devicePixelRatio || 1)+'dppx)');
    ratioQuery.addEventListener('change',ratioChanged);
  }
  function ratioChanged() { watchRatio(); schedule(); }
  addEventListener('resize',schedule);
  window.visualViewport?.addEventListener('resize',schedule);
  document.addEventListener('visibilitychange',() => { if (!document.hidden) { watchRatio(); schedule(); } });
  const observer = new ResizeObserver(schedule);
  observer.observe($('c')); observer.observe($('minimap'));
  watchRatio(); resize();
}
