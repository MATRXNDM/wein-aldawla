// Visits use stable data identities; only new arrivals write storage or update counters.
const visitedRegions = new Set(), visitedCities = new Set();
const sessionRegions = new Set(), sessionCities = new Set();
try {
  const saved = JSON.parse(localStorage.getItem('drone-visits') || '{}');
  for (const [key,set] of [['regions',visitedRegions],['cities',visitedCities]]) {
    if (Array.isArray(saved[key])) for (const id of saved[key]) if (typeof id === 'string') set.add(id);
  }
} catch (_) {}
const cityVisitKey = f => f.properties.key || JSON.stringify([f.properties.region,f.properties.en || f.properties.ar,f.properties.c]);
function renderVisits() {
  const totalRegions=typeof lazyCountries==='undefined'?REG.length:
    REG.filter(f=>!lazyCountries.has(f.properties.iso)).length+[...lazyCountries.values()].reduce((sum,c)=>sum+c.count,0);
  const totalCities=typeof lazyCountries==='undefined'?CITY.length:[...lazyCountries.values()].reduce((sum,c)=>sum+(c.cityCount||0),0);
  $('visits').replaceChildren();
  for (const text of ['زياراتك · هالجلسة / بالمجموع',
    `محافظات: ${sessionRegions.size} / ${visitedRegions.size} من ${totalRegions}`,
    `مدن: ${sessionCities.size} / ${visitedCities.size} من ${totalCities}`]) {
    const row = document.createElement('div'); row.textContent = text; $('visits').append(row);
  }
}
function markDestination(key) {
  const f = REG.find(f => f.properties.key === key);
  const button = [...$('destinations').children].find(b => b.dataset.region === key);
  if (button && f) button.textContent = (visitedRegions.has(key) ? '✓ ' : '') + f.properties.ar + (f.properties.arMissing ? ' *' : '');
}
function recordVisit(reg,city) {
  let changed = false;
  for (const [id,session,total] of [[reg?.properties.key,sessionRegions,visitedRegions],
    [city && cityVisitKey(city),sessionCities,visitedCities]]) {
    if (id && !session.has(id)) { session.add(id); total.add(id); changed = true; }
  }
  if (!changed) return;
  if (reg) markDestination(reg.properties.key);
  renderVisits();
  try { localStorage.setItem('drone-visits',JSON.stringify({regions:[...visitedRegions],cities:[...visitedCities]})); } catch (_) {}
}
function bindInfoLabel(el,action) {
  el.classList.add('clickable'); el.setAttribute('role','button'); el.tabIndex = 0;
  el.addEventListener('click',e => { e.stopPropagation(); if (!document.hidden) action(); });
  el.addEventListener('keydown',e => {
    if (e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); e.stopPropagation(); el.click(); }
  });
}
const facilityKinds = {embassy:'سفارة / قنصلية',gov:'وزارة / مقر حكومي',airport:'مطار',port:'ميناء',train:'محطة قطار'};
function showFacility(p) {
  const content = $('facility-content'); content.replaceChildren();
  const add = (tag,text) => { const el = document.createElement(tag); el.textContent = text; content.append(el); };
  add('h2',sourcePlaceName(p) || 'معلومات المكان');
  add('p',facilityKinds[p.kind]);
  // Prefer the stored association; geometry fallback respects polygon holes.
  const region = REG.find(f => f.properties.key === p.region) || (p.c && REG.find(f =>
    holds(f,p.c) && polysOf(f.geometry).some(poly => inRing(p.c,poly[0]) && !poly.slice(1).some(hole => inRing(p.c,hole)))));
  add('p',region ? 'المحافظة: ' + (region.properties.ar + (region.properties.arMissing ? ' *' : '')) : 'المحافظة مو محدّدة بالبيانات');
  if ($('facility-panel').hidden) togglePanel('facility-panel');
}
function initVisitInfo() {
  // Unselected countries are deliberately absent from memory; absence cannot invalidate a saved visit.
  REG.forEach(f => markDestination(f.properties.key));
  renderVisits();
  // Pooled labels bind one dispatch handler when first displayed.
}
