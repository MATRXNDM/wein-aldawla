// One persisted owner choice gates every geographic overlay and data request.
let selectionRestored=false;
prefs.countryLayer=true;prefs.governorateLayer=true;prefs.citiesLayer=true;prefs.hideAll=false;
prefs.selectedCountries=[];
try{
 const saved=JSON.parse(localStorage.getItem('drone-prefs')||'{}');
 for(const key of ['countryLayer','governorateLayer','citiesLayer','hideAll'])if(typeof saved[key]==='boolean')prefs[key]=saved[key];
 if(Array.isArray(saved.selectedCountries)){prefs.selectedCountries=[...new Set(saved.selectedCountries.filter(s=>/^[A-Z]{3}$/.test(s)))];selectionRestored=true;}
}catch(_){}
const selectedCountries=new Set(prefs.selectedCountries);
function countrySelected(iso){return selectedCountries.has(iso);}
function placeCountry(p){return p.iso||p.region?.split(':')[0]||p.gov?.split(':')[0]||null;}
function persistSelection(){prefs.selectedCountries=[...selectedCountries];saveFlightPrefs();}
function renderSelectionList(){
 const box=$('visible-countries'),query=$('visible-country-search').value.trim();box.replaceChildren();
 for(const row of countryCatalogue){
  if(query&&!searchText(row.name+' '+row.iso).includes(searchText(query)))continue;
  const button=document.createElement('button'),on=countrySelected(row.iso);
  button.textContent=(on?'✓ ':'')+row.name;button.className=on?'country-ticked':'';
  button.setAttribute('aria-pressed',String(on));button.onclick=()=>setCountrySelected(row.iso,!countrySelected(row.iso));box.append(button);
 }
}
function applyOverlaySettings(){
 if(typeof invalidatePlaceLookup==='function')invalidatePlaceLookup();
 document.body.classList.toggle('hide-all',prefs.hideAll);$('restore-overlays').hidden=!prefs.hideAll;
 $('hideAll').checked=prefs.hideAll;
 invalidateBorders();labelScan=-Infinity;
 for(const L of activeLabels)if(!labelEnabled(L))hideLabel(L);
 for(const b of OFFICIAL){const show=!prefs.hideAll&&countrySelected(placeCountry(b.o))&&prefs.officialNames;if(b.entity)b.entity.show=show;if(b.glow)b.glow.show=show&&prefs.officialGlow;}
 if(cardRegion&&!countrySelected(cardRegion.properties.iso))showRegionCard(null);
 if(here.reg&&!countrySelected(here.reg.properties.iso))applyPlace(null,true);
 else if(here.reg)applyPlace(here.reg,true);
 persistSelection();
}
function setCountrySelected(iso,on){
 if(!lazyCountries.has(iso))return;
 if(on)lazyPinned=iso;
 else if(lazyPinned===iso)lazyPinned=null;
 if(on)selectedCountries.add(iso);else{selectedCountries.delete(iso);lazyControllers.get(iso)?.abort();selectedCityLoads.get(iso)?.controller.abort();dropFullGeometry(iso);}
 applyOverlaySettings();renderSelectionList();
 if(on&&!prefs.hideAll)ensureCountry(iso).catch(err=>{if(err.name!=='AbortError')lazyStatus.textContent='ما قدرنا نحمّل هالدولة؛ طفّي الصح ورجّعه لتجرّب كمان مرة.';});
 else evictLazyCountries().catch(err=>console.warn('Selection release:',err));
}
function setHideAll(value){
 prefs.hideAll=value;
 if(value){closePanels(false);resetInput();document.exitPointerLock?.();}
 applyOverlaySettings();
}
for(const key of ['countryLayer','governorateLayer','citiesLayer','hideAll']){
 const input=$(key);input.checked=prefs[key];
 input.oninput=()=>{if(key==='hideAll')setHideAll(input.checked);else{prefs[key]=input.checked;applyOverlaySettings();if(key==='citiesLayer'&&prefs.citiesLayer)for(const iso of countryRegions.keys())loadSelectedCities(iso).catch(err=>console.warn('Cities:',err));}};
}
$('visible-country-search').oninput=renderSelectionList;
$('restore-overlays').onclick=()=>setHideAll(false);
shortcuts.KeyX=()=>setHideAll(!prefs.hideAll);
const selectionHelp=document.createElement('p');
selectionHelp.textContent='من الإعدادات اختار الدول بعلامة الصح الخضرا، وشغّل الدولة والمحافظات والمدن كل وحدة لحالها. X بيخفي كل شي وبيرجّعه، أو زر ◉. أسامي المحافظات عالخريطة من سطح الأرض لـ٦٠ كم فوقها؛ بالنزول بترجع تحت ٥٨ كم، وضمن ١٢٠ كم منك إذا مكانها ضمن الشاشة. اسم المكان فوق بيضل ظاهر بكل ارتفاع للدول المختارة. الجدران بتكبر كل ما طلعت: حوالي ١٢٠ متر قرب الأرض ولحد كم كيلومتر من فوق، حتى تضل باينة من كل ارتفاع. عدد الأجزاء محدود ليضل الطيران سلس؛ ما رح يبين محيط دولة كبيرة كامل بنفس الوقت.';
$('help-panel').append(selectionHelp);$('keys').append(' · X إخفاء كل شي / رجعة');
$('legend').append(document.createElement('br'),'X إخفاء / رجعة');
document.body.classList.toggle('hide-all',prefs.hideAll);$('restore-overlays').hidden=!prefs.hideAll;

// --- Side key (owner's idea, 17 Nov): only the lowest switched-on level writes names on the map. The levels
// above it move into a box on the left: each country with a square in its border colour, and - when cities are
// on - the governorates of the country the drone is in, each with its own colour square.
const mapKey=document.createElement('div');mapKey.id='map-key';mapKey.className='box';mapKey.hidden=true;document.body.append(mapKey);   // phone: joins the scrolling dock list; desktop: dock is display:contents
const mapKeyStyle=document.createElement('style');
mapKeyStyle.textContent='#map-key{position:fixed;left:14px;top:14px;z-index:6;max-width:210px;max-height:calc(100vh - 385px);overflow:auto;padding:8px 10px;font-size:15px;line-height:1.5;direction:rtl}'+
 '#map-key[hidden]{display:none}#map-key .key-row{display:flex;align-items:center;gap:8px;white-space:nowrap}#map-key .key-country{font-weight:800;font-size:17px;margin-top:4px}#map-key .key-country:first-child{margin-top:0}'+
 '#map-key .key-gov{padding-right:10px}#map-key .key-here{font-weight:800;text-decoration:underline}'+
 '#map-key i{flex:none;width:16px;height:16px;border-radius:4px;border:2px solid #fff}#map-key .key-gov i{width:13px;height:13px;border-width:1.5px}'+
 'body.hide-all #map-key,body.photo-mode #map-key{display:none}@media(max-width:650px),(pointer:coarse){#hud-dock>#map-key{grid-column:1/-1;max-width:none;max-height:none;font-size:13px}}';
document.head.append(mapKeyStyle);
let mapKeySignature='';
// Owner (30 Nov): every ticked country stays listed; one click on a country opens/closes its governorates, ▸ on
// a governorate opens its cities, two clicks fly there. Names are cached, because a far country's map data is
// released after a while (countries-lazy.js) but must stay in this list.
const keyNames=new Map();   // iso -> {govs:[{key,ar,en,c,cities:[{key,name,en,c}]}]}
// Saved in this browser too, so a country's list opens at once next time, before its map data has loaded.
try{const s=JSON.parse(localStorage.getItem('drone-key-names')||'{}');for(const [iso,govs] of Object.entries(s))if(Array.isArray(govs))keyNames.set(iso,{govs,cityCount:-1});}catch(_){}
let keyNamesSave=0;
function saveKeyNames(){clearTimeout(keyNamesSave);keyNamesSave=setTimeout(()=>{
 try{localStorage.setItem('drone-key-names',JSON.stringify(Object.fromEntries([...keyNames].map(([iso,n])=>[iso,n.govs]))));}catch(_){}},2000);}
const keyOpen=new Set(),keyClosed=new Set(),keyOpenGov=new Set();
function cacheKeyNames(iso){
 const feats=countryRegions.get(iso);if(!feats)return;
 const cityCount=CITY.length+(selectedPlaceData.get(iso)?.places.length||0);
 const old=keyNames.get(iso);if(old&&old.feats===feats&&old.cityCount===cityCount)return;
 const cities=new Map(),add=(gov,t)=>{if(!cities.has(gov))cities.set(gov,[]);cities.get(gov).push(t);};
 for(const f of CITY){const p=f.properties;if(placeCountry(p)!==iso||!p.c)continue;add(p.region,{key:p.key||p.region+'~'+p.en,name:p.ar||p.en,en:p.en,c:p.anchor||p.c,aliases:p.aliases});}
 const pd=selectedPlaceData.get(iso);if(pd)for(const p of pd.places)if(p.kind==='city')add(p.region,{key:p.key||(p.wikidata?'point:'+p.wikidata:p.region+'~'+p.en),name:p.ar||p.en,en:p.en,c:p.c,point:true,aliases:p.aliases});
 for(const l of cities.values())l.sort((a,b)=>a.name.localeCompare(b.name,'ar'));
 const govs=feats.map(f=>({key:f.properties.key,ar:f.properties.ar+(f.properties.arMissing?' *':''),en:f.properties.en,c:f.center,cities:cities.get(f.properties.key)||[],aliases:f.properties.aliases}))
  .sort((a,b)=>a.ar.localeCompare(b.ar,'ar'));
 // Keep an older, fuller city list if the cities are released before the governorates.
 if(old&&!cityCount&&old.govs)for(const g of govs)g.cities=old.govs.find(o=>o.key===g.key)?.cities||[];
 keyNames.set(iso,{feats,cityCount,govs});saveKeyNames();
}
function keyCountryOpen(iso){return keyOpen.has(iso);}
function toggleKeyCountry(iso){
 if(keyCountryOpen(iso)){keyOpen.delete(iso);keyClosed.add(iso);}
 else{keyOpen.add(iso);keyClosed.delete(iso);if(!countryRegions.has(iso))ensureCountry(iso).catch(()=>{});}
 mapKeySignature='';renderMapKey();
}
function renderMapKey(){
 // Country search still calls cacheKeyNames(current) on demand. Do not sort
 // every selected country's city list for a hidden sidebar.
 if(!showsFlightPart('mapkey')){
  if(!mapKey.hidden)mapKey.hidden=true;
  mapKeySignature='';return;
 }
 const dock=document.getElementById('hud-dock');if(dock&&mapKey.parentElement!==dock)dock.append(mapKey);   // the dock is built after this script runs
 const show=!prefs.hideAll&&(prefs.governorateLayer||prefs.citiesLayer);
 const countries=show?[...selectedCountries].filter(iso=>lazyCountries.has(iso)):[];
 for(const iso of countries)cacheKeyNames(iso);
 const hereKey=here.reg?.properties.key||null;
 const signature=countries.map(iso=>iso+(keyCountryOpen(iso)?'+'+(keyNames.get(iso)?.govs.length||0)+'/'+(keyNames.get(iso)?.cityCount||0):'')).join(',')+'|'+[...keyOpenGov].join(',')+'|'+hereKey+'|'+(guide?.key||'')+'|'+[...hiddenRegions].join(',');
 // Hidden ones go to the bottom of their list: after a "−" the next name moves up under the mouse.
 const shownFirst=(list,parent)=>[...list.filter(x=>!regionHidden(x.key,parent)),...list.filter(x=>regionHidden(x.key,parent))];
 if(signature===mapKeySignature)return;mapKeySignature=signature;
 const scroll=mapKey.scrollTop;
 mapKey.hidden=!countries.length;mapKey.replaceChildren();
 const row=(cls,color,text,kind,key,title)=>{const r=document.createElement('div'),sq=document.createElement('i');r.className='key-row '+cls+(guide?.key===key?' key-target':'');r.dataset.kind=kind;r.dataset.key=key;r.dataset.name=text;r.title=title||'كبسة: سهم للاتجاه · كبستين: طير لهون';if(color)sq.style.background=color;r.append(sq,text);mapKey.append(r);return r;};
 for(const iso of countries){
  const open=keyCountryOpen(iso);
  row('key-country',countryLineCss(iso),(open?'▾ ':'▸ ')+(COUNTRY[iso]||iso),'country',iso,'كبسة: افتح/سكّر محافظاتها · كبستين: طير لهون');
  if(!open)continue;
  const names=keyNames.get(iso);
  if(!names){const r=document.createElement('div');r.className='key-row key-gov';r.textContent='عم نحمّل…';mapKey.append(r);continue;}
  for(const g of shownFirst(names.govs)){
   const r=row('key-gov'+(g.key===hereKey?' key-here':''),cityNameBackground(g.key),g.ar,'gov',g.key);
   if(g.cities.length){const b=document.createElement('button');b.type='button';b.className='key-open';b.textContent=keyOpenGov.has(g.key)?'▾':'▸';b.title='مدنها';
    b.setAttribute('aria-label','مدن '+g.ar);b.setAttribute('aria-expanded',String(keyOpenGov.has(g.key)));
    b.onclick=e=>{e.stopPropagation();keyOpenGov.has(g.key)?keyOpenGov.delete(g.key):keyOpenGov.add(g.key);mapKeySignature='';renderMapKey();};b.ondblclick=e=>e.stopPropagation();r.prepend(b);}
   if(keyOpenGov.has(g.key))for(const t of shownFirst(g.cities,null))row('key-city',null,t.name,'city',t.key).dataset.parent=g.key;
  }
 }
 mapKey.scrollTop=scroll;
}
setInterval(()=>{if(!document.hidden)renderMapKey();},500);

// Sources box: folded to one line by default, opens on click.
(()=>{
 const credits=$('credits');if(!credits)return;
 const toggle=document.createElement('button');toggle.type='button';toggle.className='credits-toggle';
 const set=open=>{credits.classList.toggle('credits-closed',!open);toggle.textContent=open?'المصادر ▾':'المصادر ▴';toggle.setAttribute('aria-expanded',String(open));};
 toggle.onclick=()=>set(credits.classList.contains('credits-closed'));
 credits.prepend(toggle);set(false);
})();

// --- Saved points (أماكني): mark where the drone is, name it, fly back later. Kept in this browser only. ---
const PIN_KEY='drone-pins';
let pins=[];
try{
 const raw=JSON.parse(localStorage.getItem(PIN_KEY)||'[]');
 if(Array.isArray(raw))pins=raw.filter(p=>p&&typeof p.name==='string'&&p.name.trim()&&[p.lon,p.lat,p.h].every(Number.isFinite)&&Math.abs(p.lon)<=180&&Math.abs(p.lat)<=90).slice(0,200);
}catch(_){pins=[];}
function savePins(){
 try{
  // Live label slots refer to themselves and to DOM nodes. Only serialise
  // the saved coordinates and optional discovery record.
  localStorage.setItem(PIN_KEY,JSON.stringify(pins.map(({name,lon,lat,h,g,where,at,sight})=>({name,lon,lat,h,g,where,at,sight}))));
  return true;
 }catch(_){$('pin-status').textContent='ما قدرنا نحفظ بالمتصفح (التخزين مسكّر)؛ النقطة رح تضيع لما تسكّر الصفحة.';return false;}
}
function sightKey(p){return p.id||p.c.join(',');}
function pinLabel(p){
 const L={p:{kind:'pin'},text:'📍 '+p.name,className:'plabel pin',near:0,max:Infinity,
  sightKey:p.sight?sightKey(p.sight):null,
  pos:Cesium.Cartesian3.fromDegrees(p.lon,p.lat,(Number.isFinite(p.g)?p.g:p.h)+40)};
 addPlaceLabel(L);PIN_LABELS.push(L);p.label=L;labelScan=-Infinity;
}
let lastPinRemoval=null;
function dropPin(p,row){
 const index=pins.indexOf(p);if(index<0)return;
 if(lastPinRemoval){clearVisibleTimeout(lastPinRemoval.timer);lastPinRemoval.row.remove();lastPinRemoval=null;}
 if(guide?.pin===p)setGuide(null);
 if(p.label){removePlaceLabel(p.label);const i=PIN_LABELS.indexOf(p.label);if(i>=0)PIN_LABELS.splice(i,1);p.label=null;}
 pins.splice(index,1);savePins();
 if(!row){renderPins();return;}
 // Leave the undo action exactly where the thumb was, even far down a list.
 const undo=document.createElement('button');undo.textContent='رجّع «'+p.name+'»';undo.className='pin-undo';
 row.replaceChildren(undo);
 const removal=lastPinRemoval={row,timer:visibleTimeout(()=>{
  if(lastPinRemoval!==removal)return;
  lastPinRemoval=null;row.remove();
  if(!pins.length)renderPins();
 },8000)};
 undo.onclick=()=>{
  if(lastPinRemoval!==removal||!undo.isConnected)return;
  if(pins.length>=200){$('pin-status').textContent='أماكنك مليانة.';return;}
  clearVisibleTimeout(removal.timer);lastPinRemoval=null;
  pins.splice(Math.min(index,pins.length),0,p);pinLabel(p);
  if(savePins())$('pin-status').textContent='';
  renderPins();
 };
}
function renderPins(){
 if($('pins-panel').hidden)return;
 const list=$('pin-list');list.replaceChildren();
 if(!pins.length){const e=document.createElement('p');e.textContent='لسا ما علّمت ولا مكان.';e.style.opacity='.7';list.append(e);return;}
 const from=[st.lon,st.lat];
 for(const p of pins){
  const row=document.createElement('div'),text=document.createElement('div'),go=document.createElement('button'),del=document.createElement('button');
  row.className='pin-row';text.className='pin-text';text.textContent='📍 '+p.name;
  const s=document.createElement('small'),direct=document.createElement('button');
  s.textContent=fmtKm(greatCircle(from,[p.lon,p.lat]).km)+(p.where?' · '+p.where:'');text.append(s);
  direct.textContent='دلّني';direct.setAttribute('aria-label','دلّني على '+p.name);
  direct.onclick=()=>explorePlace({ar:p.name,kind:p.sight?.kind,c:[p.lon,p.lat]},true,p);
  go.setAttribute('aria-label','روح لـ'+p.name);
  go.textContent='روح';go.onclick=()=>{
   if(p.sight&&typeof p.sight==='object'){
    const id=/^Q\d+$/.test(p.sight.id)?p.sight.id:'';
    explorePlace({...p.sight,c:[p.lon,p.lat],id},false);return;
   }
   setGuide(null);
   if(!flyTo({lon:p.lon,lat:p.lat,h:Math.min(3000000,Math.max(25,p.h))}))$('pin-status').textContent='ما قدرت أطير لهالنقطة.';
  };
  del.textContent='امسح';del.setAttribute('aria-label','امسح '+p.name);del.onclick=()=>dropPin(p,row);
  row.append(text,go,direct,del);list.append(row);
 }
}
$('pin-form').addEventListener('submit',e=>{
 e.preventDefault();
 const input=$('pin-name'),name=input.value.trim().slice(0,40);
 if(!name){$('pin-status').textContent='اكتب اسم للمكان أول.';input.focus();return;}
 const where=here.reg?((here.city?.properties.ar?here.city.properties.ar+' · ':'')+here.reg.properties.ar+' · '+(COUNTRY[here.reg.properties.iso]||'')):'';
 const p={name,lon:st.lon,lat:st.lat,h:st.h,g:Number.isFinite(ground)?ground:undefined,where,at:Date.now()};
 if(pins.length>=200){$('pin-status').textContent='قائمة أماكنك مليانة. امسح نقطة قديمة إذا بدّك تضيف هالمكان.';return;}
 pins.unshift(p);pinLabel(p);const ok=savePins();renderPins();
 input.value='';if(ok)$('pin-status').textContent='انعلّم «'+name+'».';
});
for(const p of pins)pinLabel(p);
panelIds.push('pins-panel');
shortcuts.KeyB=()=>{$('pin-status').textContent='';togglePanel('pins-panel');renderPins();};
{const b=document.createElement('button');b.textContent='📍 أماكني';b.title='علّم مكانك وارجعله — B';b.onclick=shortcuts.KeyB;$('tools').append(b);}
$('keys').append(' · B أماكني');
// One terrain probe per turn. A dense list must never resample 200 pins at once.
let pinCursor=0;
function settleNextPin(){
 if(document.hidden||!tiles||flight||!pins.length)return;
 for(let i=0;i<Math.min(pins.length,20);i++){
  if(pinCursor>=pins.length)pinCursor=0;
  const p=pins[pinCursor++];
  if(Number.isFinite(p.g)||!p.label)continue;
  if(greatCircle([st.lon,st.lat],[p.lon,p.lat]).km>45)continue;
  const g=tiles.getHeight(Cesium.Cartographic.fromDegrees(p.lon,p.lat),scene);
  if(!Number.isFinite(g)||g<-500||g>9000)return;
  p.g=g;p.label.pos=Cesium.Cartesian3.fromDegrees(p.lon,p.lat,g+40);savePins();return;
 }
}
setInterval(settleNextPin,500);

// --- Shared helpers for the guide arrow and the distance measure (25 Nov) ---
function greatCircle(a,b){   // km and bearing (radians, from north) from point a to point b, both [lon,lat]
 const rad=Math.PI/180,p=a[1]*rad,q=b[1]*rad,dl=(b[0]-a[0])*rad;
 const h=Math.sin((q-p)/2)**2+Math.cos(p)*Math.cos(q)*Math.sin(dl/2)**2;
 return {km:12742*Math.asin(Math.sqrt(Math.max(0,Math.min(1,h)))),bearing:Math.atan2(Math.sin(dl)*Math.cos(q),Math.cos(p)*Math.sin(q)-Math.sin(p)*Math.cos(q)*Math.cos(dl))};
}
const fmtKm=km=>km<1?Math.round(km*1000)+' م':km<100?km.toFixed(1)+' كم':Math.round(km).toLocaleString('ar')+' كم';
function markerLabel(text,lon,lat,cls){   // an always-on map label, like a saved point (no country)
 const g=tiles?.getHeight?.(Cesium.Cartographic.fromDegrees(lon,lat),scene);
 const L={p:{kind:'pin'},text,className:'plabel pin '+cls,near:0,max:Infinity,pos:Cesium.Cartesian3.fromDegrees(lon,lat,(Number.isFinite(g)?g:Number.isFinite(ground)?ground:0)+40)};
 addPlaceLabel(L);PIN_LABELS.push(L);labelScan=-Infinity;return L;
}
function dropMarker(L){if(!L)return;removePlaceLabel(L);const i=PIN_LABELS.indexOf(L);if(i>=0)PIN_LABELS.splice(i,1);}
const navStyle=document.createElement('style');
navStyle.textContent='.nav-box{display:flex;align-items:center;gap:6px;margin-top:6px;padding-top:6px;border-top:1px solid #ffffff33;font:13px system-ui;pointer-events:auto}'+
 '.nav-box[hidden]{display:none}.nav-arrow{display:inline-block;font-size:24px;line-height:1;color:#ffe082}.nav-box button{margin-inline-start:auto;padding:0 7px}'+
 '#map-key .key-row{cursor:pointer;border-radius:4px}#map-key .key-row:hover{background:#ffffff1a}#map-key .key-target{outline:2px solid #ffe082}'+
 '.plabel.pin.guide{background:#ffe082;font-size:18px}.plabel.pin.measure{background:#b3e5fc}';
document.head.append(navStyle);
// Guide arrow, distance and tour boxes live in their own strip at the bottom centre (not in the readout box,
// which would grow into the altitude bar).
const navDock=document.createElement('div');navDock.id='nav-dock';document.body.append(navDock);
function navBox(){const box=document.createElement('div'),arrow=document.createElement('span'),text=document.createElement('span'),x=document.createElement('button');
 box.className='nav-box';box.hidden=true;arrow.className='nav-arrow';arrow.textContent='↑';x.type='button';x.textContent='✕';box.className='nav-box box';box.append(arrow,text,x);navDock.append(box);return {box,arrow,text,x};}

// --- Guide: one click on a place in the side box = arrow towards it; two clicks = fly there ---
let guide=null,guideNotice=0;
const guideUI=navBox();guideUI.x.title='وقّف السهم';guideUI.x.onclick=()=>setGuide(null);
function placeTarget(kind,key){
 if(kind==='country'){const row=lazyCountries.get(key),c=row?.frame||row?.center;if(!c)return null;return {kind,key,iso:key,name:COUNTRY[key]||key,lon:c[0],lat:c[1],h:200000};}
 if(kind==='city'){
  for(const [iso,n] of keyNames)for(const g of n.govs){const t=g.cities.find(c=>c.key===key);if(t)return {kind,key,iso,name:t.name,lon:t.c[0],lat:t.c[1],h:4000};}
  return null;
 }
 const f=regionByKey.get(key);
 if(!f?.center){   // its country's map data was released: use the cached name and centre
  for(const [iso,n] of keyNames){const g=n.govs.find(g=>g.key===key);if(g)return {kind,key,iso,name:g.ar,lon:g.c[0],lat:g.c[1],h:4000};}
  return null;
 }
 return {kind,key,iso:f.properties.iso,name:f.properties.ar+(f.properties.arMissing?' *':''),lon:f.center[0],lat:f.center[1],h:4000};
}
function setGuide(t,message){
 clearVisibleTimeout(guideNotice);guideNotice=0;
 if(guide)dropMarker(guide.label);
 guide=t;resetGuideTrack();guideUI.box.hidden=!t;mapKeySignature='';
 if(t){t.label=markerLabel('🎯 '+t.name,t.lon,t.lat,'guide');updateGuide();}
 else if(message){
  guideUI.box.hidden=false;guideUI.arrow.textContent='✓';guideUI.arrow.style.transform='';guideUI.text.textContent=message;
  guideNotice=visibleTimeout(()=>{guideNotice=0;if(!guide)guideUI.box.hidden=true;},4000);
 }
}
function resetGuideTrack(){if(guide){guide.lastKm=NaN;guide.cue='';}}
// A little hysteresis keeps the words steady while the arrow stays exact.
function turnCue(delta,previous){
 const angle=Math.atan2(Math.sin(delta),Math.cos(delta))*180/Math.PI;
 const size=Math.abs(angle);
 if(size<=(previous==='قدّامك'?18:12))return 'قدّامك';
 if(size>=(previous==='وراك'?150:160))return 'وراك';
 return angle>0?'لفّ يمين':'لفّ يسار';
}
document.addEventListener('visibilitychange',resetGuideTrack);
// Project the goal onto the short great-circle arc between manual samples.
// The nearest point on the infinite arc counts only if it's inside this step.
function crossedGuide(t,lon,lat,radius){
 if(!Number.isFinite(t.lastKm))return false;
 const rad=Math.PI/180,a=t.lastLat*rad,b=lat*rad,dl=(lon-t.lastLon)*rad;
 const east=Math.sin(dl)*Math.cos(b),north=Math.cos(a)*Math.sin(b)-Math.sin(a)*Math.cos(b)*Math.cos(dl);
 const dot=Math.sin(a)*Math.sin(b)+Math.cos(a)*Math.cos(b)*Math.cos(dl);
 const step=Math.atan2(Math.hypot(east,north),dot);
 if(!step||step*6371+radius<t.lastKm)return false;
 const d=t.lastKm/6371,delta=t.lastBearing-Math.atan2(east,north);
 if(Math.abs(Math.sin(d)*Math.sin(delta))>=Math.sin(radius/6371))return false;
 const along=Math.atan2(Math.sin(d)*Math.cos(delta),Math.cos(d));
 return along>=0&&along<=step;
}
function updateGuide(){
 if(!guide)return;
 if(flight){resetGuideTrack();return;}
 const {km,bearing}=greatCircle([st.lon,st.lat],[guide.lon,guide.lat]);
 const radius=guide.kind==='city'?2:guide.kind==='landmark'?0.35:0;
 const arrived=radius?km<radius||crossedGuide(guide,st.lon,st.lat,radius):
  guide.kind==='gov'?here.reg?.properties.key===guide.key:here.reg?.properties.iso===guide.key;
 if(arrived){const name=guide.name;setGuide(null,'وصلت: '+name);return;}
 guide.lastKm=km;guide.lastBearing=bearing;guide.lastLon=st.lon;guide.lastLat=st.lat;
 if(guideUI.arrow.textContent!=='↑')guideUI.arrow.textContent='↑';
 const delta=bearing-st.heading,rotation='rotate('+delta+'rad)';
 const phone=typeof DEVICE!=='undefined'&&DEVICE==='phone';
 if(phone)guide.cue=turnCue(delta,guide.cue);
 const line=phone?guide.cue+' · '+fmtKm(km)+' · \u2068'+guide.name+'\u2069':'🎯 '+guide.name+' · '+fmtKm(km);
 if(guideUI.arrow.style.transform!==rotation)guideUI.arrow.style.transform=rotation;
 if(guideUI.text.textContent!==line)guideUI.text.textContent=line;
}
let keyClickTimer=0;
// A child button stops bubbling. Cancel the earlier delayed row action before
// the child changes the list, also for a keyboard-generated button click.
function cancelRowAction(e){if(e.target.closest('button'))clearTimeout(keyClickTimer);}
mapKey.addEventListener('pointerdown',cancelRowAction,true);
mapKey.addEventListener('click',cancelRowAction,true);
mapKey.addEventListener('click',e=>{
 const r=e.target.closest('.key-row');if(!r)return;
 // Wait a moment: a second click turns it into "fly there" instead. One click on a country opens/closes its list.
 clearTimeout(keyClickTimer);keyClickTimer=setTimeout(()=>{
  if(!r.isConnected||document.hidden||panelOpen())return;
  if(r.dataset.kind==='country'){toggleKeyCountry(r.dataset.key);return;}
  const t=placeTarget(r.dataset.kind,r.dataset.key);if(t)setGuide(t);},260);
});
mapKey.addEventListener('dblclick',e=>{
 const r=e.target.closest('.key-row');if(!r)return;clearTimeout(keyClickTimer);
 const t=placeTarget(r.dataset.kind,r.dataset.key);if(!t)return;
 setGuide(null);
 if(t.kind==='country')flyCountryView(t.iso);
 else flyAreaView(t.kind,t.key,[t.lon,t.lat]);
});

// --- Distance measure (M): first press = start point, second = end point, third = clear ---
let measure=null;
const measureUI=navBox();measureUI.arrow.textContent='📏';measureUI.x.title='امسح القياس';measureUI.x.onclick=()=>clearMeasure();
const measureLine=viewer.entities.add({show:false,polyline:{positions:[],width:4,arcType:Cesium.ArcType.GEODESIC,material:new Cesium.PolylineDashMaterialProperty({color:Cesium.Color.fromCssColorString('#b3e5fc'),dashLength:24})}});
function clearMeasure(){if(measure){dropMarker(measure.aL);dropMarker(measure.bL);}measure=null;measureUI.box.hidden=true;measureLine.show=false;measureButton.textContent='📏 قياس';}
function measureStep(){
 if(!measure){measure={a:[st.lon,st.lat],b:null,flown:0,last:[st.lon,st.lat],next:[0,0]};measure.aL=markerLabel('📏 البداية',st.lon,st.lat,'measure');measureButton.textContent='📏 حدّد النهاية';measureUI.box.hidden=false;updateMeasure();return;}
 if(!measure.b){measure.b=[st.lon,st.lat];measure.bL=markerLabel('🏁 النهاية',st.lon,st.lat,'measure');measureButton.textContent='📏 امسح القياس';updateMeasure();return;}
 clearMeasure();
}
function updateMeasure(){
 if(!measure)return;
 const m=measure;
 const moved=!m.b&&(m.last[0]!==st.lon||m.last[1]!==st.lat);
 if(moved){
  const next=m.next;next[0]=st.lon;next[1]=st.lat;
  if(!flight){const step=greatCircle(m.last,next).km;if(step<50)m.flown+=step;}
  m.next=m.last;m.last=next;
 }
 const end=m.b||m.last;
 if(moved||m.fixed!==m.b){
  m.fixed=m.b;m.km=greatCircle(m.a,end).km;m.lineDirty=true;
  const text=(m.b?'المسافة: ':'من البداية: ')+fmtKm(m.km)+' خط مستقيم · طرت '+fmtKm(m.flown);
  if(measureUI.text.textContent!==text)measureUI.text.textContent=text;
 }
 // The line is drawn only from high up (top view), high above the ground, so it never cuts through hills.
 const high=(viewer.camera.positionCartographic?.height||0)-(Number.isFinite(ground)?ground:0)>12000;
 const show=high&&!prefs.hideAll&&m.km>.05;
 if(show&&m.lineDirty){
  measureLine.polyline.positions=Cesium.Cartesian3.fromDegreesArrayHeights([m.a[0],m.a[1],9900,end[0],end[1],9900]);
  m.lineDirty=false;
 }
 if(measureLine.show!==show)measureLine.show=show;
}
const measureButton=document.createElement('button');measureButton.textContent='📏 قياس';measureButton.title='قياس المسافة بين نقطتين — M';measureButton.onclick=()=>measureStep();$('tools').append(measureButton);
shortcuts.KeyM=measureStep;$('keys').append(' · M قياس');
// The shortcut bar is retired. Leave dock placement to the responsive stylesheet.
setInterval(()=>{if(document.hidden)return;updateGuide();updateMeasure();},150);

// --- City tours: pick a city or governorate, fly there, then visit its most famous places (top 5 by Wikipedia
// articles, from selection-data/tours/<ISO>.json built by make-tours.mjs). Loaded only when asked for. ---
const tourFiles=new Map();let scenicPlaces;
async function tourPlaces(iso){
 if(!scenicPlaces)scenicPlaces=fetch('selection-data/scenic.json').then(r=>{if(!r.ok)throw Error('Scenic sites');return r.json();}).catch(()=>{scenicPlaces=null;return {};});
 if(!tourFiles.has(iso)){
  const normal=fetch(lazyCountries.get(iso)?.tourFile||'selection-data/tours/'+iso+'.json').then(r=>{if(!r.ok)throw Error('Tour sites');return r.json();});
  tourFiles.set(iso,Promise.all([normal,scenicPlaces]).then(([d,s])=>
    [...(d.places||[]),...(s[iso]||[])].sort((a,b)=>(b.links||0)-(a.links||0))).catch(()=>{tourFiles.delete(iso);return null;}));
 }
 return tourFiles.get(iso);
}
function countryTourTarget(row){
 return {iso:row.iso,kind:'دولة',name:COUNTRY[row.iso]||row.name,en:row.iso,c:row.center,match:()=>true};
}
function tourTargets(query){   // Build only the first screen of matches, keeping catalogue order.
 const out=[],matches=(name,en)=>searchText((name||'')+' '+(en||'')).includes(query);
 for(const row of countryCatalogue)if(row.center&&matches(COUNTRY[row.iso]||row.name,row.iso)){
  out.push(countryTourTarget(row));if(out.length===20)return out;
 }
 for(const [iso,feats] of countryRegions)if(countrySelected(iso))for(const f of feats){
  const p=f.properties,name=p.ar+(p.arMissing?' *':'');if(!matches(name,p.en))continue;
  out.push({iso,kind:'محافظة',name,en:p.en,c:f.center,match:q=>q.gov===p.key});
  if(out.length===20)return out;
 }
 for(const f of CITY){const p=f.properties,iso=placeCountry(p);if(!countrySelected(iso)||!p.c||!matches(p.ar||p.en,p.en))continue;const key=p.key||p.region+'~'+p.en;
  // tour places carry a city key only for the older city sets; otherwise a place counts if it lies inside the city
  out.push({iso,kind:'مدينة',name:p.ar||p.en,en:p.en,c:p.c,match:q=>q.city===key||(!q.city&&Array.isArray(q.c)&&holds(f,q.c))});
  if(out.length===20)return out;
 }
 for(const [iso,data] of selectedPlaceData)if(countrySelected(iso))for(const p of data.places)if(p.kind==='city'&&matches(p.ar||p.en,p.en)){
  out.push({iso,kind:'قرب المدينة',name:p.ar||p.en,en:p.en,c:p.c,match:q=>
    q.city===(p.key||(p.wikidata?'point:'+p.wikidata:p.region+'~'+p.en))||(!q.city&&Array.isArray(q.c)&&greatCircle(p.c,q.c).km<=15)});
  if(out.length===20)return out;
 }
 return out;
}
function renderTourResults(){
 const q=searchText($('city-tour-search').value),box=$('city-tour-results');box.replaceChildren();
 if(!q){
  $('city-tour-status').textContent='';
  const iso=here.reg?.properties.iso,row=iso&&!flight&&countrySelected(iso)&&lazyCountries.get(iso);
  if(row?.center){
   const t=countryTourTarget(row),b=document.createElement('button');
   b.textContent='جولة بهالبلد · '+t.name;b.className='tour-here';
   b.onclick=()=>startCityTour(t);box.append(b);
  }
  return;
 }
 const hits=tourTargets(q);
 $('city-tour-status').textContent=hits.length?'':'ما لقينا مكان بهالاسم بالدول المعلّمة (المدن بتطلع لما يكون مفتاح المدن شغّال).';
 for(const t of hits){const b=document.createElement('button');b.textContent=t.name+' · '+t.kind+(t.kind==='دولة'?'':' · '+(COUNTRY[t.iso]||t.iso));b.onclick=()=>startCityTour(t);box.append(b);}
}
$('city-tour-search').addEventListener('input',renderTourResults);
panelIds.push('city-tour-panel');
let cityTour=null;
// The tour never moves on by itself: "التالي ▶" / "◀" go to the next / previous stop, and pressing the tour text
// opens the list of its places to pick any of them.
const cityTourUI=navBox();cityTourUI.arrow.textContent='🗺';cityTourUI.x.title='وقّف الجولة';cityTourUI.x.onclick=()=>stopCityTour();
cityTourUI.text.className='tour-text';cityTourUI.text.setAttribute('role','button');cityTourUI.text.tabIndex=0;cityTourUI.text.title='اكبس لتشوف كل أماكن الجولة';
const tourPrev=document.createElement('button'),tourNext=document.createElement('button');
tourPrev.type=tourNext.type='button';tourPrev.textContent='◀';tourPrev.title='المكان اللي قبل';tourNext.textContent='التالي ▶';tourNext.title='المكان الجاي';
cityTourUI.box.insertBefore(tourNext,cityTourUI.x);cityTourUI.box.insertBefore(tourPrev,tourNext);
const tourMore=document.createElement('button');
tourMore.type='button';tourMore.textContent='أماكن تانية';tourMore.hidden=true;
cityTourUI.box.insertBefore(tourMore,tourNext);
tourMore.onclick=()=>extendTour(cityTour);
const tourList=document.createElement('div');tourList.className='tour-list box';tourList.hidden=true;navDock.append(tourList);
tourPrev.onclick=()=>{if(cityTour?.stops&&cityTour.index>0)goToStop(cityTour,cityTour.index-1);};
tourNext.onclick=()=>{if(cityTour?.stops)goToStop(cityTour,cityTour.index+1);};
const toggleTourList=()=>{if(!cityTour?.stops)return;if(cityTour.single){goToStop(cityTour,0);return;}tourList.hidden=!tourList.hidden;if(!tourList.hidden)tourInfo.hidden=true;renderTourList();};
cityTourUI.text.onclick=toggleTourList;cityTourUI.text.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();toggleTourList();}};
function renderTourList(){
 tourList.replaceChildren();const run=cityTour;if(!run?.stops)return;
 run.stops.forEach((p,i)=>{const b=document.createElement('button');b.type='button';b.textContent=(i+1)+'. '+(p.ar||p.en);if(i===run.index)b.className='tour-current';b.onclick=()=>{tourList.hidden=true;goToStop(run,i);};tourList.append(b);});
}
// --- "ℹ معلومات" about the current tour stop: Wikidata's short description + the first lines of its Wikipedia
// article (Arabic when there is one, else English), fetched live, with a link to the full article.
const tourInfoBtn=document.createElement('button');tourInfoBtn.type='button';tourInfoBtn.textContent='ℹ معلومات';tourInfoBtn.title='شو هالمكان؟';
cityTourUI.box.insertBefore(tourInfoBtn,tourPrev);
tourInfoBtn.className='tour-info-btn';
const angleBtn=document.createElement('button');angleBtn.type='button';angleBtn.className='place-angle';angleBtn.hidden=true;
cityTourUI.box.insertBefore(angleBtn,tourInfoBtn);
angleBtn.onclick=()=>{if(!cityTour?.single)return;cityTour.above=!cityTour.above;goToStop(cityTour,0);};
const tourInfo=document.createElement('div');tourInfo.className='tour-info box';tourInfo.hidden=true;navDock.append(tourInfo);
const tourInfoCache=new Map();
async function placeInfo(id){
 if(tourInfoCache.has(id))return tourInfoCache.get(id);
 const job=(async()=>{
  const w=await (await fetch('https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&origin=*&props=descriptions|sitelinks&languages=ar|en&sitefilter=arwiki|enwiki&ids='+id)).json();
  const e=w.entities?.[id]||{},out={desc:e.descriptions?.ar?.value||e.descriptions?.en?.value||'',descAr:!!e.descriptions?.ar};
  // What the place is about (history, who built it, what it was for), not where it lies: pick those sentences
  // from the article. Arabic first; English when the Arabic article has none.
  const links=[['ar',e.sitelinks?.arwiki?.title],['en',e.sitelinks?.enwiki?.title]].filter(l=>l[1]);
  for(const [lang,title] of links){
   if(!out.title){out.lang=lang;out.title=title;}
   const text=storyText(await articleRaw(lang,title));
   if(text){out.lang=lang;out.title=title;out.text=text;break;}
  }
  if(!out.text&&out.title){   // no story sentences anywhere: the article's opening lines are better than nothing
   const p=await articleRaw(out.lang,out.title);
   out.text=(p?.[0]||'').split(/(?<=[.!?؟])\s+/).slice(0,2).join(' ').slice(0,420);
  }
  return out;
 })().catch(()=>null);
 tourInfoCache.set(id,job);job.then(r=>{if(!r)tourInfoCache.delete(id);});   // a failed fetch is retried next time
 return job;
}
async function showTourInfo(){
 const run=cityTour,p=run?.stops?.[run.index];if(!p){tourInfo.hidden=true;return;}
 tourInfo.hidden=false;tourInfo.replaceChildren();tourInfo.classList.remove('tour-info-open');
 const h=document.createElement('b');h.textContent=(p.ar||p.en)+(p.kind?' · '+p.kind:'');tourInfo.append(h);
 const wait=document.createElement('p');wait.textContent=p.desc||'عم نجيب المعلومات…';tourInfo.append(wait);
 const remote=p.id?await placeInfo(p.id):null;
 const info=p.desc&&!remote?.desc?{...remote,desc:p.desc,descAr:true}:remote;
 if(cityTour!==run||run.stops[run.index]!==p||tourInfo.hidden)return;
 wait.remove();
 if(!info||(!info.desc&&!info.text)){const n=document.createElement('p');n.textContent='ما لقينا معلومات عن هالمكان.';tourInfo.append(n);return;}
 if(info.desc){const d=document.createElement('p');d.className='tour-desc';d.textContent=info.desc;if(!info.descAr)d.lang='en';tourInfo.append(d);}
 if(info.text){const t=document.createElement('p');t.textContent=info.text;if(info.lang==='en'){t.lang='en';t.dir='ltr';}tourInfo.append(t);}
 // "اقرأ أكتر" opens the rest of the article right here in the game (owner: no outside link).
 if(info.title){
  const more=document.createElement('button');more.type='button';more.className='tour-more';more.textContent=info.lang==='ar'?'اقرأ أكتر':'اقرأ أكتر (بالإنجليزي)';
  more.onclick=async()=>{
   more.disabled=true;more.textContent='عم نجيب المقالة…';
   const full=await articleText(info.lang,info.title);
   if(cityTour!==run||run.stops[run.index]!==p)return;
   more.remove();tourInfo.classList.add('tour-info-open');
   if(!full){const n=document.createElement('p');n.textContent='ما قدرنا نجيب باقي المقالة.';tourInfo.append(n);return;}
   tourInfo.querySelectorAll('p:not(.tour-desc)').forEach(e=>e.remove());   // the short lines are the start of the full text
   for(const para of full){const t=document.createElement('p');t.textContent=para;if(info.lang==='en'){t.lang='en';t.dir='ltr';}tourInfo.append(t);}
   const s=tourInfo.querySelector('.tour-src');if(s)tourInfo.append(s);   // source line stays last
  };
  tourInfo.append(more);
 }
 const src=document.createElement('small');src.className='tour-src';src.textContent=info.text||info.title?'المصدر · ويكيبيديا وويكي داتا (CC BY-SA)':'المصدر · ويكي داتا (CC0)';tourInfo.append(src);
}
// The article as plain paragraphs (headings kept as their own short lines), cut at ~6000 characters.
const END_HEADS=/^(المراجع|مراجع|انظر أيضًا|انظر أيضا|وصلات خارجية|مصادر|هوامش|References|See also|External links|Notes|Further reading|Bibliography|Sources)$/;
const articleCache=new Map();
// The article's paragraphs (plain text) up to the references; cached per article.
function articleRaw(lang,title){
 const k=lang+':'+title;
 if(!articleCache.has(k))articleCache.set(k,(async()=>{
  try{
   const j=await (await fetch('https://'+lang+'.wikipedia.org/w/api.php?action=query&format=json&origin=*&prop=extracts&explaintext=1&exsectionformat=plain&redirects=1&titles='+encodeURIComponent(title))).json();
   const page=Object.values(j.query?.pages||{})[0],text=(page?.extract||'').trim();if(!text)return null;
   const out=[];
   for(const para of text.split(/\n+/).map(s=>s.trim()).filter(Boolean)){if(END_HEADS.test(para))break;out.push(para);}
   return out;
  }catch(_){return null;}
 })());
 const job=articleCache.get(k);job.then(r=>{if(!r)articleCache.delete(k);});
 return job;
}
// Sentences that tell the place's story score up; sentences that only say where it is score down.
const STORY_RE=/قرن|القرن|ق\.\s?م|قبل الميلاد|للميلاد|ميلادي|هجري|للهجرة|\b\d{3,4}\b|[٠-٩]{3,4}|بُني|بني|بنا|بنى|بناه|بناها|شُيّد|شيد|شيّد|أسس|أسّس|تأسس|أنشأ|أنشئ|حكم|مملكة|إمبراطورية|دولة ال|سلالة|الأسرة|الأنباط|نبطي|فرعون|الفراعنة|الفرعوني|الملك|الملكة|السلطان|الخليفة|الأمير|الرومان|روماني|البيزنط|اليونان|الإغريق|العثماني|الأموي|العباسي|الفاطمي|المملوك|الأيوبي|الصليبي|الفتح|عاصمة|معبد|للإله|الإله|دفن|قبر|مقبرة|مدفن|ضريح|أثري|آثار|حضارة|يعود|تعود|يرجع|ترجع|اليونسكو|التراث العالمي|سمي|سميت|سُمّي|نسبة|تكريم|تخليد|معركة|حصن|قلعة|مسجد|كنيسة|دير|ملجأ|استخدم|استُخدم|كان|كانت|built|construct|founded|establish|centur|\bBC\b|\bBCE\b|\bAD\b|\bCE\b|dynast|king|queen|pharaoh|sultan|caliph|emperor|tomb|buried|burial|temple|dedicated|capital|empire|kingdom|Nabataean|Roman|Byzantine|Greek|Ottoman|Umayyad|Abbasid|Fatimid|Mamluk|Ayyubid|Crusade|UNESCO|World Heritage|named after|ancient|histor|served as|was used|battle|fortress|mosque|church|monastery/gi;
const WHERE_RE=/يقع|تقع|يوجد|توجد|تبعد|يبعد|كيلومتر|\d\s?كم|متر فوق|ارتفاع|located|situated|lies |\bkm\b|kilomet|miles|elevation|altitude|coordinates|population|عدد سكان|نسمة/gi;
const UNITS_RE=/متر|مترًا|مترا|كجم|كغ|طن|رطل|قدم|جالون|مليون|مليار|دولار|درهم|ريال|نافذة|طابق|\bmetres?\b|\bmeters?\b|\bfeet\b|\bft\b|\btons?\b|\bkg\b|million|billion|\$|floors?\b|storeys?/gi;
function storyText(paras){
 if(!paras?.length)return '';
 const sents=[];let n=0;
 for(const para of paras){
  if(para.length<40&&!/[.!?؟]$/.test(para))continue;   // a section heading
  for(const s of para.split(/(?<=[.!?؟])\s+/)){
   const t=s.trim();if(t.length<25)continue;
   // distinct story words (capped so one very long sentence doesn't win by length), measurements count against
   const story=Math.min(5,new Set((t.match(STORY_RE)||[]).map(w=>w.toLowerCase())).size);
   const where=(t.match(WHERE_RE)||[]).length,units=Math.min(3,(t.match(UNITS_RE)||[]).length);
   const cut=t.length>480?t.slice(0,t.lastIndexOf('،',440)>200?t.lastIndexOf('،',440):440).trim()+'…':t;
   // the opening lines say what the place is: a small head start for them
   sents.push({t:cut,i:sents.length,score:story-1.5*Math.min(2,where)-units+(sents.length<6?2.5:0)});
   n+=t.length;
  }
  if(n>12000)break;
 }
 const best=sents.filter(s=>s.score>=2).sort((a,b)=>b.score-a.score||a.i-b.i);
 const pick=[];let len=0;
 const words=t=>new Set(t.split(/\s+/).filter(w=>w.length>3));
 for(const s of best){
  if(pick.length>=3||len+s.t.length>650&&pick.length)break;
  const w=words(s.t);   // skip a sentence that mostly repeats one already picked
  if(pick.some(p=>{const o=words(p.t);let n=0;w.forEach(x=>{if(o.has(x))n++;});return n>0.5*Math.min(w.size,o.size);}))continue;
  pick.push(s);len+=s.t.length;
 }
 return pick.sort((a,b)=>a.i-b.i).map(s=>s.t).join(' ');
}
// The whole article for "اقرأ أكتر", cut at ~6000 characters.
async function articleText(lang,title){
 const paras=await articleRaw(lang,title);if(!paras)return null;
 const out=[];let n=0;
 for(const para of paras){out.push(para);n+=para.length;if(n>6000){out.push('…');break;}}
 return out;
}
tourInfoBtn.onclick=()=>{if(!tourInfo.hidden){tourInfo.hidden=true;return;}tourList.hidden=true;showTourInfo();};
function tourControls(){
 const run=cityTour,ready=!!run?.stops;
 angleBtn.hidden=!run?.single;
 angleBtn.textContent=run?.above?'من الجنب':'من فوق';
 cityTourUI.text.title=run?.single?'ارجع للمنظر':'اكبس لتشوف كل أماكن الجولة';
 cityTourUI.x.title=run?.single?'سكّر المكان':'وقّف الجولة';
 cityTourUI.arrow.textContent=run?.single?'⌖':'🗺';
 cityTourUI.box.classList.toggle('one-place',!!run?.single);
 tourPrev.hidden=tourNext.hidden=!ready||!!run.single;
 tourMore.hidden=!ready||!run.more?.length||run.index!==run.stops.length-1;
 tourInfoBtn.hidden=!ready||run.index<0||!run.stops[run.index]?.id;
 if(tourInfoBtn.hidden)tourInfo.hidden=true;else if(!tourInfo.hidden)showTourInfo();   // follows "next" / "previous"
 if(!ready)return;
 tourPrev.disabled=run.index<=0;tourNext.textContent=run.index>=run.stops.length-1?'خلص ✓':run.index<0?'ابدأ ▶':'التالي ▶';
}
function stopCityTour(message){
 if(cityTour?.single){
  if(flight&&flight===cityTour.flight)flight=null;
  if(typeof mapFrameTarget!=='undefined'&&mapFrameTarget?.sightKey)clearMapFrame();
 }
 if(cityTour){dropMarker(cityTour.label);dropBeam(cityTour);}cityTour=null;tourList.hidden=true;tourControls();
 if(message){cityTourUI.box.hidden=false;cityTourUI.text.textContent=message;visibleTimeout(()=>{if(!cityTour)cityTourUI.box.hidden=true;},6000);}
 else cityTourUI.box.hidden=true;
}
function tourHeight(lon,lat){   // flyTo wants height above sea level: stay ~450 m over the ground there
 const g=tiles?.getHeight?.(Cesium.Cartographic.fromDegrees(lon,lat),scene);
 const near=greatCircle([lon,lat],[st.lon,st.lat]).km<20;
 return Math.max(25,(Number.isFinite(g)&&g>-450&&g<9000?g:near&&Number.isFinite(ground)?ground:800)+450);
}
function tourBatches(places,match){
 const stops=[],more=[],ids=new Set(),points=new Set();
 for(const p of places){
  if(!match(p)||!p.c)continue;
  const key=sightKey(p),point=p.c.join(',');
  if(ids.has(key)||points.has(point))continue;
  ids.add(key);points.add(point);
  (stops.length<5?stops:more).push(p);
  if(more.length===5)break;
 }
 return {stops,more};
}
function extendTour(run){
 if(!run?.more?.length||run.index!==run.stops.length-1)return;
 const next=run.stops.length;
 run.stops.push(...run.more);run.more=null;
 tourList.hidden=true;goToStop(run,next);
}
async function startCityTour(t){
 closePanels();if(typeof stopTour==='function')stopTour();setGuide(null);stopCityTour();
 const run={t,stops:null,index:-1,label:null};cityTour=run;
 cityTourUI.box.hidden=false;cityTourUI.text.textContent='طايرين على '+t.name+'…';tourControls();
 flyTo({lon:t.c[0],lat:t.c[1],h:Math.max(3000,tourHeight(t.c[0],t.c[1])+1500)});run.flight=flight;
 const places=await tourPlaces(t.iso);
 if(cityTour!==run)return;
 if(places===null){stopCityTour('ما قدرنا نحمّل أماكن الجولة؛ تأكّد من الاتصال وجرّب كمان مرة.');return;}
 Object.assign(run,tourBatches(places,t.match));
 if(!run.stops.length){stopCityTour(t.name+': ما فيها أماكن مشهورة بمصادرنا للجولة.');return;}
 cityTourUI.text.textContent=(t.kind==='قرب المدينة'?'جولة قرب ':'جولة ')+t.name+' · '+run.stops.length+' أماكن · اكبس هون لتختار';
 tourControls();tourList.hidden=false;renderTourList();
}
function explorePlace(p,guideOnly,pin=null){
 closePanels();if(typeof stopTour==='function')stopTour();setGuide(null);stopCityTour();
 if(guideOnly){
  flight=null;clearMapFrame();
  setGuide({kind:p.kind==='مدينة'?'city':'landmark',name:p.ar||p.en,lon:p.c[0],lat:p.c[1],pin});return;
 }
 const run=cityTour={t:{name:p.country},single:true,stops:[p],index:-1,label:null};
 cityTourUI.box.hidden=false;goToStop(run,0);
}
function goToStop(run,i){
 if(i>=run.stops.length){stopCityTour('خلصت الجولة بـ'+run.t.name+'.');return;}
 run.index=i;dropMarker(run.label);dropBeam(run);
 const p=run.stops[i],name=p.ar||p.en;
 // Leave space for a skyline or valley. Give single buildings a closer view.
 const from=[st.lon,st.lat],back=greatCircle(p.c,from);
 if(!run.single||run.bearing==null)run.bearing=back.km>.05?back.bearing:Math.PI;
 const bearing=run.bearing,nature=p.category==='طبيعة'||p.kind==='وجهة طبيعية',city=p.kind==='مدينة';
 // A searched address: look down steeply, or a tower in front hides the street.
 const dist=run.above?0:p.exact?190:p.wide?7500:city?1850:nature?2100:run.single?520:1000;
 run.clearance=run.above?(p.wide?20000:city?5600:nature?3600:680):p.exact?560:p.wide?5900:city?1050:nature?1200:run.single?290:450;
 const lat=Math.min(89.9999,Math.max(-89.9999,p.c[1]+dist*Math.cos(bearing)/111320));
 const lon=((p.c[0]+dist*Math.sin(bearing)/(111320*Math.max(.001,Math.cos(p.c[1]*Math.PI/180)))+540)%360)-180;
 const previous=run.single&&run.grounded?run.ground:null;
 const initial=Number.isFinite(previous)?previous:Number.isFinite(p.metres)?p.metres:back.km<20?tourHeight(...p.c)-450:800;
 const h=Math.max(25,initial+run.clearance);
 const key=run.single?sightKey(p):null;
 flyTo({lon,lat,h,groundHint:initial,sightKey:key,distance:dist,above:run.above,heading:run.above?0:Math.atan2(-Math.sin(bearing),-Math.cos(bearing)),look:run.above?-1.55:-Math.atan2(run.clearance,dist)});
 run.flight=flight;run.arrivalPoint=[lon,lat];run.checkUntil=performance.now()+22000;run.recheckAt=0;run.lastSample=null;
 run.label=markerLabel('⌖ '+name,p.c[0],p.c[1],'guide');run.grounded=run.settled=false;
 run.label.sightKey=key;run.label.exact=run.exact=!!p.exact;
 run.label.pos=Cesium.Cartesian3.fromDegrees(p.c[0],p.c[1],initial+(p.exact?40:160));
 cityTourUI.text.textContent=run.single?name+' · '+p.kind+' · '+p.country:'جولة '+run.t.name+' ('+(i+1)+'/'+run.stops.length+'): '+name+(p.kind?' · '+p.kind:'');
 tourControls();renderTourList();
}
setInterval(()=>{
 const run=cityTour;if(!run||document.hidden)return;
 if(flight&&flight!==run.flight){stopCityTour();return;}   // the owner flew somewhere else on purpose: the tour gives way
 // Once the place's own ground has loaded, stand the name and a light beam on it, so it is clear what the stop is.
 const p=run.stops?.[run.index];
 if(p&&run.label&&!flight&&performance.now()>run.recheckAt&&performance.now()<run.checkUntil){
  run.recheckAt=performance.now()+(run.grounded?1600:450);
  const g=tiles?.getHeight?.(Cesium.Cartographic.fromDegrees(p.c[0],p.c[1]),scene);
  if(!Number.isFinite(run.lastSample)||Math.abs(g-run.lastSample)>45)run.sampleSince=performance.now();
  // Prefer a sourced elevation over a distant coarse mesh. The observed
  // surface can still differ from the source by a roof or a bridge deck.
  const plausible=!Number.isFinite(p.metres)||Math.abs(g-p.metres)<Math.max(220,Math.abs(p.metres)*.10);
  const confirmed=!run.single||plausible&&performance.now()-run.sampleSince>850;
  run.lastSample=g;
  if(confirmed&&Number.isFinite(g)&&g>-450&&g<9000&&(!run.grounded||Math.abs(run.ground-g)>18)&&
     !(p.metres>2800&&g<p.metres-1400)){
   dropBeam(run);
   run.grounded=true;run.ground=g;run.label.pos=Cesium.Cartesian3.fromDegrees(p.c[0],p.c[1],g+(p.exact?40:160));
   if(run.single&&mapFrameTarget?.sightKey===run.label.sightKey)run.settled=false;
   run.beam=viewer.entities.add({polyline:{positions:Cesium.Cartesian3.fromDegreesArrayHeights([p.c[0],p.c[1],g,p.c[0],p.c[1],g+(p.exact?40:150)]),
    width:10,arcType:Cesium.ArcType.NONE,material:new Cesium.PolylineGlowMaterialProperty({glowPower:.3,color:Cesium.Color.fromCssColorString('#ffd54f')})}});
   if(run.single&&!p.exact&&mapFrameTarget?.sightKey===run.label.sightKey)run.beam.show=false;
  }
 }
 // A far place's height is a guess until its ground loads: once there, settle ~450 m above the real ground.
 if(p&&run.grounded&&!run.settled&&!flight&&!panelOpen()){
  run.settled=true;
  // Never pull the pilot back after they started exploring on their own.
  const still=greatCircle(run.arrivalPoint,[st.lon,st.lat]).km<.04&&Math.abs(st.h-run.flight.to.h)<40&&
   (!run.single||mapFrameTarget?.sightKey===run.label.sightKey);
  const dest=run.flight.to;
  const floor=run.single&&Number.isFinite(dest.sample)&&performance.now()-dest.sampleSince>1200?dest.sample+50:25;
  const target=Math.max(floor,run.ground+run.clearance);
  if(still&&Math.abs(st.h-target)>(run.single?30:200)){
   const look=run.single&&dest.distance?-Math.atan2(target-run.ground,dest.distance):st.look;
   flyTo({...dest,sample:null,lon:st.lon,lat:st.lat,h:target,groundHint:run.ground,heading:st.heading,look});run.flight=flight;
   if(run.single)run.flight.duration=650;
  }
 }
},250);
function dropBeam(run){if(run?.beam){viewer.entities.remove(run.beam);run.beam=null;}}
{const b=document.createElement('button');b.textContent='🗺 جولة بدولة';b.title='جولة على أشهر أماكن دولة أو مدينة — J';b.onclick=()=>{togglePanel('city-tour-panel');renderTourResults();};$('tools').append(b);shortcuts.KeyJ=b.onclick;}
$('keys').append(' · J جولة بدولة');
