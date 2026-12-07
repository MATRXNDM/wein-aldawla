// Search runs only on input; camera updates reuse the existing scratch objects.
function saveFlightPrefs() {
  try { localStorage.setItem('drone-prefs', JSON.stringify(prefs)); } catch (_) {}
}
function openHelp() {
  togglePanel('help-panel');
  if (!$('help-panel').hidden) { prefs.helpSeen = true; saveFlightPrefs(); }
}
function showFirstHelp() { if (!prefs.helpSeen && !prefs.hideAll) openHelp(); }
let cameraMode = 0, cameraRange = null, cameraPitch = st.look;
const cameraNames = ['ورا الدرون','خريطة من فوق','من عين الدرون'];
function cycleCamera() {
  cameraMode = (cameraMode + 1) % cameraNames.length;
  cameraButton.title = 'المنظور: ' + cameraNames[cameraMode] + ' — C';
}
const cameraButton = document.createElement('button');
cameraButton.className = 'camera-button';
cameraButton.textContent = 'المنظور'; cameraButton.title = 'المنظور: ' + cameraNames[0] + ' — C';   // owner: one word only
cameraButton.onclick = cycleCamera; $('tools').append(cameraButton);
for (const [label,title,action] of [
  ['بحث','دوّر على مكان — /',openSearch], ['؟','المساعدة — H',openHelp]
]) {
  const button = document.createElement('button'); button.textContent = label; button.title = title;
  button.setAttribute('aria-label',title); button.onclick = action; $('tools').append(button);
}
Object.assign(shortcuts, {KeyH:openHelp, KeyC:cycleCamera, Slash:openSearch});
$('keys').append(' · H مساعدة · C كاميرا · / بحث · عجلة الماوس للمسافة');
$('legend').append(document.createElement('br'),'؟ مساعدة · بحث للأماكن · الكاميرا لتغيير المنظر');
$('c').addEventListener('wheel', e => {
  if (document.hidden || panelOpen()) return;
  e.preventDefault();
  if (cameraMode === 2) return;
  const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 300 : 1);
  prefs.cameraDistance = Math.max(.25, Math.min(4, prefs.cameraDistance * Math.exp(Math.max(-.5,Math.min(.5,delta*.001)))));
  saveFlightPrefs();
}, {passive:false});
// Temporary overview changes camera targets only, preserving flight and saved preferences.
let overviewRemaining = 0, overviewRange = 3500;
function showOverview() { if (!document.hidden && !panelOpen() && !flight) { overviewRemaining = 3; overviewRange = Math.min(600000,Math.max(3500,(cameraRange || 0)*2)); } }
shortcuts.KeyL = showOverview;
const overviewButton = document.createElement('button');
overviewButton.textContent = 'وين أنا؟'; overviewButton.title = 'نظرة من فوق — L'; overviewButton.onclick = showOverview; $('tools').append(overviewButton);
$('keys').append(' · L وين أنا؟');
const mapHelp = document.createElement('p');
mapHelp.textContent = 'L أو «وين أنا؟»: نظرة قصيرة من فوق وبترجع الكاميرا. بالإعدادات في مقياس مسافة تقريبي وخيار لفّ الخريطة مع اتجاهك؛ افتراضياً الشمال لفوق. إحداثيات موقعك تحت السرعة: اضغط وحدّد وانسخ. مرّر الماوس عاسم محافظة لتضوي حدودها شوي؛ Esc بيفكّ الماوس.';
$('help-panel').append(mapHelp);
$('coordinates').addEventListener('click',e => e.target.select());
function bindRegionHover(el,region) {
  let timer = 0, hovered = null;
  const restore = () => { clearVisibleTimeout(timer); if(hovered)for (const e of hovered.borders || []) { if(e.wall)e.wall.material=hovered.color.withAlpha(.32);else if(e.polyline){e.polyline.material = hovered.color;e.polyline.width = 3.5;} } hovered=null; };
  el.addEventListener('pointerenter',e => {
    if (e.pointerType !== 'mouse' || document.hidden) return;
    restore();
    hovered=typeof region==='function'?region():region;if(!hovered)return;
    const c = hovered.color, bright = new Cesium.Color(c.red*.4+.6,c.green*.4+.6,c.blue*.4+.6,1);
    for (const e of hovered.borders || []) { if(e.wall)e.wall.material=bright.withAlpha(.45);else if(e.polyline){e.polyline.material = bright;e.polyline.width = 5;} }
    timer = visibleTimeout(restore,1400);
  });
  el.addEventListener('pointerleave',restore);
  return restore;
}
function updateCamera(pos, agl, dt) {
  if (flight || panelOpen()) overviewRemaining = 0;
  const overview = overviewRemaining > 0;
  overviewRemaining = Math.max(0,overviewRemaining-dt);
  const base = 16 + agl * .12;
  const targetRange = overview ? Math.max(overviewRange,Math.min(600000,(16+agl*.12)*8)) : cameraMode === 2 ? .01 : Math.max(4,Math.min(600000,
    (cameraMode === 1 ? Math.max(800,base*3) : base)*prefs.cameraDistance));
  const targetPitch = overview || cameraMode === 1 ? -Math.PI/2 : st.look;
  cameraRange = cameraRange === null ? targetRange : ease(cameraRange,targetRange,6,dt);
  cameraPitch = ease(cameraPitch,targetPitch,6,dt);
  if (drone) drone.show = (overview || cameraMode !== 2) && !OPT.has('nodrone');
  scratch.camera.heading = st.heading; scratch.camera.pitch = cameraPitch; scratch.camera.range = cameraRange;
  if (!overview && cameraMode === 2 && cameraRange < .05) {
    scratch.view.destination=pos;scratch.view.orientation.heading=st.heading;scratch.view.orientation.pitch=cameraPitch;
    viewer.camera.setView(scratch.view);
  } else {
    viewer.camera.lookAt(pos,scratch.camera);
    viewer.camera.lookAtTransform(Cesium.Matrix4.IDENTITY);
  }
}
const searchEntries = [];
let searchReady = false;
function finishSearch(){
  const compare=new Intl.Collator('ar').compare;
  searchEntries.sort((a,b)=>compare(a.ar||a.en,b.ar||b.en));
  searchReady=true;if(!$('search-panel').hidden)renderSearch();
}
function searchText(value) {
  return String(value || '').normalize('NFKD').replace(/[\u0300-\u036f\u064b-\u065f\u0670\u0640]/g,'')
    .replace(/[أإآٱ]/g,'ا').replace(/ى/g,'ي').toLocaleLowerCase().trim();
}
function initSearch(places, official, transport, incremental=false) {
  searchEntries.length = 0;
  const seen = new Set();
  const add = (p,c,kind) => {
    if (!c || !c.every(Number.isFinite) || !(p.ar || p.en)) return;
    const key = [p.ar,p.en,c[0].toFixed(4),c[1].toFixed(4)].join('|');
    if (seen.has(key)) return; seen.add(key);
    searchEntries.push({iso:placeCountry(p),ar:sourcePlaceName(p),en:p.en,c,kind,text:searchText([p.ar,p.en].filter(Boolean).join(' '))});
  };
  const inputs=[...REG.map(f=>[f.properties,f.center,'محافظة']),...CITY.map(f=>[f.properties,f.properties.c,'مدينة']),
    ...places.map(p=>[p,p.c,['city','town'].includes(p.kind)?'مدينة':'مكان']),...official.map(p=>[p,p.c,'مكان']),...transport.map(p=>[p,p.c,'مكان'])];
  if(incremental)return eachSlice(inputs,parts=>add(...parts)).then(finishSearch);
  inputs.forEach(parts=>add(...parts));finishSearch();
}
function openSearch() {
  togglePanel('search-panel');
  if (!$('search-panel').hidden) { renderSearch(); $('search-input').focus(); }
}
function renderSearch() {
  const list = $('search-results'); list.replaceChildren();
  const query = searchText($('search-input').value);
  if (!searchReady || !query) {
    $('search-status').textContent = !searchReady ? 'الأماكن لسه مو جاهزة؛ ناطرين بيانات الخريطة.' : 'اكتب اسم المكان اللي بدّك تروح عليه.';
    return;
  }
  const words = query.split(/\s+/);
  const results=[];
  for(const p of searchEntries)if(countrySelected(p.iso)&&(p.kind!=='مدينة'||prefs.citiesLayer)&&(p.kind!=='محافظة'||prefs.governorateLayer)&&words.every(w=>p.text.includes(w))){results.push(p);if(results.length===31)break;}
  $('search-status').textContent = results.length ? (results.length > 30 ? 'أول ٣٠ نتيجة؛ زيد حروف لتحدّد البحث.' : 'اختار المكان لتطير لعنده.') : 'ما لقينا نتيجة بهالاسم.';
  results.slice(0,30).forEach(p => {
    const button = document.createElement('button'); button.textContent = (p.ar || p.en || 'مكان') + ' · ' + p.kind;
    button.onclick = async () => {
      if(p.iso && typeof ensureCountry==='function')try{await ensureCountry(p.iso);}catch(_){$('search-status').textContent='ما قدرنا نحمّل المكان؛ جرّب كمان مرة.';return;}
      flyTo({lon:p.c[0],lat:p.c[1],h:3000});
    }; list.append(button);
  });
}
$('search-input').addEventListener('input',renderSearch);
$('search-input').addEventListener('keydown',e => {
  if (e.key === 'Enter') { e.preventDefault(); $('search-results').querySelector('button')?.click(); }
});
