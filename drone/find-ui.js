// Search (owner, 30 Nov). One "🔍 بحث" panel replaces تنقّل and the settings country list:
//  - type a country (Arabic/English) or a continent (أفريقيا, Asia...) -> list; pick one -> it is ticked (green),
//    shown in the top-left box (✕ removes it), the list folds into the picked name with "✈ طير لـ…";
//  - under it, every governorate of that country (▸ opens its cities), with a filter box; click = fly there;
//  - "−" beside a governorate / city hides its borders and name ("+" brings it back); "− الكل" hides every
//    governorate of every ticked country, so single ones can be brought back, even from different countries.
// Also trims the tool bar: Home, ?, old search, وين أنا، photo, info and تنقّل buttons are hidden (keys still work).
(function(){
// Top division name per country, as in the main game (src/atlas/template.html GOV_WORD).
const GOV_WORD={SAU:'منطقة',QAT:'بلدية',ARE:'إمارة',ISR:'قضاء',CAN:'مقاطعة أو إقليم',USA:'ولاية أو إقليم'};
const CONTINENTS={af:['أفريقيا','Africa'],as:['آسيا','Asia'],eu:['أوروبا','Europe'],na:['أمريكا الشمالية','North America'],
 sa:['أمريكا الجنوبية','South America'],oc:['أوقيانوسيا','Oceania']};
const EXTRA={oc:['أستراليا','Australia'],na:['أمريكا','America'],sa:['أمريكا','America']};
let meta={},current=null,decorate=()=>{};const openGov=new Set();
fetch('selection-data/country-meta.json').then(r=>r.ok?r.json():{}).then(j=>{meta=j;renderCountries();}).catch(()=>{});

const panel=document.createElement('section');panel.id='find-panel';panel.className='box panel';panel.hidden=true;
panel.setAttribute('aria-label','بحث');
panel.innerHTML='<h2>بحث</h2><button data-close>سكّر</button>'+
 '<div class="explore-tabs"><button id="by-country" aria-pressed="true">الدول والمدن</button><button id="by-sight" aria-pressed="false">أماكن ومعالم</button><button id="by-address" aria-pressed="false">بحث الخرائط</button></div><div id="country-pane">'+
 '<label for="find-country">دوّر على الدولة أو القارة (عربي أو إنجليزي)</label><input id="find-country" type="search" autocomplete="off" placeholder="مثلاً: السعودية، France، أفريقيا">'+
 '<div id="find-country-results" class="find-results"></div>'+
 '<div id="find-inside" hidden><div class="find-country-actions"><button id="find-fly" class="find-fly"></button><button id="find-sights">استكشف معالمها</button></div>'+
 '<div id="find-layers" role="group" aria-label="طبقات هالدولة"></div><p id="find-coverage"></p>'+
 '<div class="find-all"><button id="find-hide-all" title="خبّي حدود وأسامي كل المحافظات بكل الدول المختارة">− الكل</button><button id="find-show-all" title="رجّع كل المحافظات والمدن">+ رجّع الكل</button></div>'+
 '<label for="find-place" id="find-place-label"></label><input id="find-place" type="search" autocomplete="off" placeholder="فلتر: اسم المدينة أو المحافظة">'+
  '<button id="find-unvisited" aria-pressed="false" hidden></button><p id="find-place-status" role="status"></p><div id="find-place-results" class="find-list"></div></div></div>'+
 '<div id="sight-pane" hidden><label for="sight-query">ابحث عن مكان أو معلم بالعربي أو الإنجليزي</label>'+
 '<input id="sight-query" type="search" autocomplete="off" placeholder="برج إيفل، شلالات، Toronto">'+
 '<div class="explore-tabs"><select id="sight-scope" aria-label="نطاق البحث"><option value="near">الأقرب إليّ</option><option value="">حول العالم</option></select>'+
 '<select id="sight-filter" aria-label="نوع المكان"><option value="">كل الأنواع</option><option>طبيعة</option><option>آثار</option><option>عمارة</option><option>ثقافة</option><option>مدن</option><option>معالم أخرى</option></select></div>'+
 '<button id="sight-origin" hidden></button><div id="sight-status" role="status"></div><div id="sight-results"></div></div>'+
 '<form id="address-pane" hidden><label for="address-query">مسجد، محل، شارع، عنوان، إحداثيات، أو رابط من خرائط Google</label>'+
 '<input id="address-query" type="search" dir="auto" enterkeyhint="search" autocomplete="off" maxlength="600" aria-controls="address-results" placeholder="دوّر متل خرائط Google">'+
 '<button id="address-go" class="find-fly" type="submit">دوّر</button><div id="address-near" role="group" aria-label="قريب من هون"></div><div id="address-status" role="status"></div><div id="address-results"></div></form>';
document.body.append(panel);panelIds.push('find-panel');
panel.querySelector('[data-close]').onclick=()=>closePanels();
const style=document.createElement('style');
style.textContent='#find-panel input{box-sizing:border-box;width:100%;padding:8px;background:#24394b;color:#fff;border:1px solid #9cb1c5;border-radius:6px;margin:4px 0 8px}'+
 '.find-results{display:flex;flex-direction:column;gap:3px;max-height:40vh;overflow:auto;margin-bottom:8px}.find-results:empty{display:none}.find-results button{text-align:right;padding:5px 8px}'+
 '.find-results h3{margin:8px 0 2px;font-size:14px;color:#ffe082}.find-results .country-ticked{color:#7dffa4;border-color:#45d977;background:#16422b}'+
 '#find-panel small{opacity:.7;margin-inline-start:6px;font-size:11px}.find-fly{width:100%;margin:0 0 8px;font-weight:800}'+
 '.find-all{display:flex;gap:6px;margin-bottom:6px}.find-all button{flex:1}'+
 '.find-list{display:flex;flex-direction:column;gap:2px;max-height:46vh;overflow:auto}'+
 '.find-row{display:flex;align-items:center;gap:4px}.find-row .find-name{flex:1;text-align:right;padding:4px 8px;min-width:0}'+
 '.find-row.city{padding-inline-start:22px}.find-row.city .find-name{font-size:13px}.find-row.off .find-name{opacity:.45;text-decoration:line-through}'+
 '.find-row .find-pm,.find-row .find-open{width:28px;padding:2px 0;flex:none;font-weight:800}.find-row .find-open{background:none;border:0;color:#9cd2ff}'+
 '#map-key .key-x,#map-key .key-pm{margin-inline-start:auto;padding:0 6px;line-height:1.2;font-size:13px;background:#00000055;border:1px solid #ffffff66;border-radius:4px;color:#fff;cursor:pointer}'+
 '#map-key .key-row.off{opacity:.45}#map-key .key-country{cursor:pointer}#map-key .key-city{padding-right:30px;font-size:13px}#map-key .key-city i{display:none}'+
 '#map-key .key-open{background:none;border:0;color:#9cd2ff;padding:0 2px;font-size:13px;cursor:pointer;flex:none}#map-key{max-width:260px}';
document.head.append(style);
style.textContent+='.explore-tabs{display:flex;gap:6px;margin:8px 0}.explore-tabs>*{flex:1;min-width:0;border-radius:10px;padding:8px;font:inherit;color:#eefaff;border:1px solid #467181;background:#122e40}#find-panel .explore-tabs [aria-pressed=true]{color:#092430;background:#82e4df;border-color:#82e4df;font-weight:bold}#address-pane[hidden]{display:none}#address-near{display:flex;gap:6px;overflow-x:auto;padding:2px 0 8px;scrollbar-width:thin}#find-panel #address-near button{flex:none;min-height:36px;padding:5px 11px;border-radius:18px;font-size:13px;white-space:nowrap}#find-panel .guess{display:flex;width:100%;gap:9px;align-items:center;text-align:start;min-height:46px;padding:7px 9px;background:transparent;border:0;border-bottom:1px solid var(--rule,#ffffff22);border-radius:0;font-size:14.5px}#find-panel .guess>span{flex:1;min-width:0;overflow-wrap:anywhere}#find-panel .guess small{display:block;margin:0}#find-panel .show-all{width:100%;min-height:43px;margin:0 0 8px}#address-pane #address-go{min-height:43px}#address-results{overflow:auto;max-height:43vh}#sight-status,#address-status{color:#adceda;font-size:13px;margin:8px 0}#sight-results{overflow:auto;max-height:43vh;overscroll-behavior:contain}.sight-row{display:flex;align-items:center;gap:6px;margin:5px 0;padding:9px;background:#122f40;border-radius:10px;border-inline-start:3px solid #61c6c7}.sight-row>div{flex:1;min-width:0;overflow-wrap:anywhere}.sight-row span{display:block;font-size:12px;color:#bfdde5}#find-panel .sight-row button{padding:7px;min-height:36px;font-size:13px}#find-panel .sight-row .sight-fly{background:#ffda91;color:#172533;border-color:#ffda91;font-weight:700}';

const $f=id=>document.getElementById(id);
const nameOf=iso=>(typeof COUNTRY==='object'&&COUNTRY[iso])||countryCatalogue.find(r=>r.iso===iso)?.name||iso;
const norm=s=>searchText(String(s||'')).replace(/ة/g,'ه').replace(/ٱ/g,'ا');
const matches=(name,q)=>{const v=norm(name);return v.includes(q)||v.replaceAll(' ','').includes(q.replaceAll(' ',''));};

// --- countries ---
function countryButton(row){
  const b=document.createElement('button'),on=countrySelected(row.iso),en=meta[row.iso]?.en;
  b.className=on?'country-ticked':'';b.textContent=(on?'✓ ':'')+nameOf(row.iso);
  if(en){const s=document.createElement('small');s.textContent=en;b.append(s);}
  b.onclick=()=>pickCountry(row.iso);return b;
}
function renderCountries(){
  const box=$f('find-country-results');box.replaceChildren();
  if(current)return;   // a picked country folds the list away
  const q=norm($f('find-country').value);if(!q)return;
  const rows=typeof countryCatalogue!=='undefined'?countryCatalogue:[],shown=new Set();
  // Exact country codes and names must beat incidental matches ("CAN" in
  // "Central African Republic") and a continent of the same name.
  const ranked=[];
  for(const r of rows){
    const names=[r.iso,nameOf(r.iso),meta[r.iso]?.en].map(norm);
    const score=names.includes(q)?0:names.some(n=>n.startsWith(q))?1:names.some(n=>n.includes(q))?2:3;
    if(!score){box.append(countryButton(r));shown.add(r.iso);}
    else if(score<3)ranked.push({r,score});
  }
  for(const [code,names] of Object.entries(CONTINENTS)){
    const words=[...names,...(EXTRA[code]||[])].map(norm);
    if(q.length<3||!words.some(w=>w.startsWith(q)))continue;
    const h=document.createElement('h3');h.textContent=names[0]+' · '+names[1];box.append(h);
    rows.filter(r=>!shown.has(r.iso)&&meta[r.iso]?.continents?.includes(code)).sort((a,b)=>nameOf(a.iso).localeCompare(nameOf(b.iso),'ar'))
      .forEach(r=>{box.append(countryButton(r));shown.add(r.iso);});
  }
  const hits=ranked.filter(x=>!shown.has(x.r.iso)).sort((a,b)=>a.score-b.score).slice(0,30).map(x=>x.r);
  if(hits.length&&shown.size){const h=document.createElement('h3');h.textContent='دول';box.append(h);}
  hits.forEach(r=>box.append(countryButton(r)));
  if(!box.children.length){const p=document.createElement('p');p.textContent='ما لقينا دولة أو قارة بهالاسم.';box.append(p);}
}
// Two questions before a new country loads (owner, 11 Dec): its governorates' borders, then its cities. The answers
// are kept per country (regions-runtime.js setCountryLayers); "no" to cities means their files are never fetched.
function askYesNo(text){
  return new Promise(resolve=>{
    const back=document.createElement('div');back.className='ask-back';
    const box=document.createElement('div');box.className='ask-box box';box.setAttribute('role','dialog');box.setAttribute('aria-modal','true');
    const p=document.createElement('p');p.textContent=text;
    const yes=document.createElement('button'),no=document.createElement('button');yes.textContent='إيه';no.textContent='لا';yes.className='ask-yes';
    const done=v=>{back.remove();resolve(v);};yes.onclick=()=>done(true);no.onclick=()=>done(false);
    const row=document.createElement('div');row.className='ask-row';row.append(yes,no);
    box.append(p,row);back.append(box);document.body.append(back);yes.focus();
  });
}
async function askCountryLayers(iso){
  const gov=await askYesNo('بدّك تبيّن '+(iso==='CAN'?'حدود مقاطعات وأقاليم ':iso==='USA'?'حدود ولايات ':'حدود محافظات ')+nameOf(iso)+'؟');
  const city=await askYesNo('بدّك تبيّن مدن '+nameOf(iso)+'؟');
  setCountryLayers(iso,gov,city,true);
  if(city&&countrySelected(iso)&&typeof loadSelectedCities==='function')loadSelectedCities(iso).catch(()=>{});
}
async function pickCountry(iso){
  if(!countrySelected(iso)){await askCountryLayers(iso);setCountrySelected(iso,true);}
  lazyPinned=iso;
  if(!countryRegions.has(iso))ensureCountry(iso).catch(()=>{});
  current=iso;openGov.clear();origin=null;unvisitedOnly=false;
  $f('find-country').value=nameOf(iso);$f('find-place').value='';
  renderCountries();showInside();
}

// --- inside the picked country ---
let infoOpen=0;
function localNote(key){
 const region=here.reg?.properties;
 if(!region||region.key!==key||region.iso!==current)return '';
 const d=provinceData?.[key];if(!d)return '';
 const centre=typeof d.cap==='string'&&d.cap.trim()?'المركز · '+d.cap:'';
 // Keep a complete short sentence. Longer source text remains on the region card.
 const facts=Array.isArray(d.f)?d.f.filter(f=>typeof f==='string'&&f.trim()&&f.length<=140):[];
 const fact=facts.length?facts[infoOpen%facts.length]:'';
 return centre&&fact?centre+'\n'+fact:centre||fact;
}
function showInside(){
  const wrap=$f('find-inside');wrap.hidden=!current;if(!current)return;
  infoOpen++;
  $f('find-fly').textContent='طير لـ'+nameOf(current);
  $f('find-place-label').textContent='اختار اسم لتطير لعنده، أو − لتخبّيه';
  renderLayers();
  renderPlaces();
}
function renderLayers(){
 const iso=current,row=lazyCountries.get(iso);if(!row)return;
 const group=$f('find-layers');group.replaceChildren();
 const layerInfo=[['country','حدود الدولة','countryLayer',countryOn],
  ['gov',iso==='CAN'?'المقاطعات':iso==='USA'?'الولايات':'المحافظات','governorateLayer',govOn],
  ['city','المدن','citiesLayer',cityOn]];
 function refresh(){
  for(const [i,[,name,master,get]] of layerInfo.entries()){
   const b=group.children[i],enabled=prefs[master]&&get(iso);
   b.textContent=(enabled?'✓ ':'')+name;b.setAttribute('aria-pressed',String(enabled));
   b.title=(!prefs[master]?'فعّل هالطبقة من الإعدادات لكل الدول':enabled?'خبّي ':'بيّن ')+(!prefs[master]?'':name+' بهالدولة');
  }
  const summary=[];
  if(row.cityCount)summary.push(row.cityCount.toLocaleString('ar')+' مدينة بحدودها');
  if(row.pointCount)summary.push(row.pointCount.toLocaleString('ar')+' موقع مدينة بلا حدود');
  $f('find-coverage').textContent=summary.join(' · ');
 }
 for(const [id,name,master,get] of layerInfo){
  const b=action(name,async()=>{
   if(current!==iso)return;
   if(!prefs[master]){
    const yes=await askYesNo('طبقة '+name+' مطفّية بكل الدول. تشغّلها وترجع لخيارات كل دولة؟');
    if(!yes||current!==iso)return;
    const input=$f(master);input.checked=true;input.dispatchEvent(new Event('input'));
   }else if(get(iso)){
    setCountryLayers(iso,id==='gov'?false:govOn(iso),id==='city'?false:cityOn(iso),id==='country'?false:countryOn(iso));
    refresh();renderPlaces();return;
   }
   setCountryLayers(iso,id==='gov'||govOn(iso),id==='city'||cityOn(iso),id==='country'||countryOn(iso));
   refresh();
   if(id==='city'){
    try{await ensureCountry(iso);await loadSelectedCities(iso);}
    catch(err){if(current===iso&&err.name!=='AbortError')$f('find-place-status').textContent='ما قدرنا نحمّل المدن. جرّب كمان مرة.';return;}
   }
   if(current===iso)renderPlaces();
  });b.dataset.layer=id;group.append(b);
 }
 refresh();
}
function pmButton(key,parentKey){
  const b=document.createElement('button'),off=regionHidden(key,parentKey);
  b.className='find-pm';b.textContent=off?'+':'−';b.title=off?'رجّع حدوده واسمه':'خبّي حدوده واسمه عن الخريطة';
  b.onclick=e=>{e.stopPropagation();setRegionsHidden([key],!hiddenRegions.has(key));renderPlaces();renderMapKey();};
  if(parentKey&&hiddenRegions.has(parentKey))b.disabled=true;   // the whole governorate is hidden
  return b;
}
let unvisitedOnly=false;
const unvisited=$f('find-unvisited');
unvisited.onclick=()=>{unvisitedOnly=!unvisitedOnly;$f('find-place-results').scrollTop=0;renderPlaces();};
function visitChoices(govs){
  let remaining=0;
  for(const g of govs)if(!visitedRegions.has(g.key))remaining++;
  unvisited.hidden=!remaining||remaining===govs.length;
  if(unvisited.hidden)unvisitedOnly=false;
  unvisited.setAttribute('aria-pressed',String(unvisitedOnly));
  if(!unvisited.hidden)unvisited.textContent=unvisitedOnly?'فرجيني الكل':'اللي ما زرتها · '+remaining.toLocaleString('ar');
  return unvisitedOnly?govs.filter(g=>!visitedRegions.has(g.key)):govs;
}
function row(cls,name,en,kind,key,parentKey,c,opener){
  const r=document.createElement('div');r.className='find-row '+cls+(regionHidden(key,parentKey)?' off':'');
  const b=document.createElement('button');b.className='find-name';b.textContent=name;
  if(cls==='gov'){
   if(visitedRegions.has(key))b.textContent='✓ '+name;
   if(here.reg?.properties.key===key){kind='إنت هون · '+kind;b.setAttribute('aria-current','location');}
  }
  const s=document.createElement('small');s.textContent=kind+(en&&en!==name?' · '+en:'');b.append(s);
  if(cls==='gov'&&here.reg?.properties.key===key){
   const note=localNote(key);
   if(note){const line=document.createElement('small');line.className='local-note';line.textContent=note;b.append(line);}
  }
  b.onclick=()=>flyAreaView(cls,key,c);
  r.append(b,pmButton(key,parentKey));if(opener)r.prepend(opener);return r;
}
function renderPlaces(){
  if(!current)return;
  decorate();   // keep the − / + of the top-left box in step
  const box=$f('find-place-results'),status=$f('find-place-status'),keep=box.scrollTop;box.replaceChildren();
  // Names cached by the side box (selection-ui.js): they stay after a far country's map data is released.
  cacheKeyNames(current);
  const govs=keyNames.get(current)?.govs||[];
  unvisited.hidden=true;
  const iso=current;
  function retry(message,load){
    const b=action('جرّب مرة تانية',async()=>{
      b.disabled=true;status.textContent='عم نحمّل…';
      try{await load(iso);}catch{}
      if(current===iso)renderPlaces();
    });
    status.replaceChildren(message+' ',b);
  }
  if(failedLazyCountries.has(iso)&&countrySelected(iso)){
    retry('ما قدرنا نحمّل خريطة '+nameOf(iso)+'.',ensureCountry);return;
  }
  if(!govs.length){
    if(countrySelected(current)&&!countryRegions.has(current))ensureCountry(current).catch(()=>{});
    status.textContent=countrySelected(current)?'عم نحمّل محافظات ومدن '+nameOf(current)+'…':'';return;}
  status.textContent='';
  const q=norm($f('find-place').value);
  const last=(list,parent)=>[...list.filter(x=>!regionHidden(x.key,parent)),...list.filter(x=>regionHidden(x.key,parent))];   // hidden ones at the bottom
  for(const g of last(visitChoices(govs))){
    const P={key:g.key,en:g.en},gName=g.ar,list=g.cities,f={center:g.c};
    const govHit=!q||matches(gName+' '+P.en,q)||g.aliases?.some(n=>matches(n,q));
    const cityHits=q?list.filter(t=>matches(t.name+' '+t.en,q)||t.aliases?.some(n=>matches(n,q))):list;
    if(q&&!govHit&&!cityHits.length)continue;
    let opener=null;
    if(list.length){opener=document.createElement('button');opener.className='find-open';const open=openGov.has(P.key)||(q&&cityHits.length);
      opener.textContent=open?'▾':'▸';opener.title='مدن '+gName;opener.onclick=()=>{openGov.has(P.key)?openGov.delete(P.key):openGov.add(P.key);renderPlaces();};}
    box.append(row('gov',gName,P.en,GOV_WORD[current]||'محافظة',P.key,null,f.center,opener));
    if(openGov.has(P.key)||(q&&cityHits.length))for(const t of last(cityHits,null))box.append(row('city',t.name,t.en,t.point?'موقع مدينة':'مدينة بحدودها',t.key,P.key,t.c));
  }
  if(!box.children.length)status.textContent='ما لقينا هالاسم جوّا '+nameOf(current)+'.';
  if(cityLoadFailures.has(iso)&&prefs.citiesLayer&&cityOn(iso))retry('ما اكتمل تحميل المدن.',loadSelectedCities);
  else if(selectedCityLoads.has(iso))status.textContent='عم نحمّل المدن…';
  box.scrollTop=keep;
}
$f('find-country').oninput=()=>{current=null;$f('find-inside').hidden=true;renderCountries();};
// A phone search key dismisses the keyboard. Picking a result stays a separate tap.
function finishFilter(e){
 if(e.key!=='Enter'||e.isComposing||e.keyCode===229||e.repeat)return;
 e.preventDefault();
 if(coarse){e.currentTarget.blur();return;}
 if(current)return;
 renderCountries();$f('find-country-results').querySelector('button')?.click();
}
$f('find-country').onkeydown=finishFilter;
if(coarse)for(const id of ['find-country','find-place','sight-query','city-tour-search']){
 const input=$f(id);
 input.type='search';input.enterKeyHint='search';input.autocapitalize='off';
 input.onkeydown=finishFilter;
}
$f('find-place').oninput=()=>{unvisitedOnly=false;renderPlaces();};
$f('find-fly').onclick=()=>{if(current)flyCountryView(current);};
$f('find-hide-all').onclick=()=>{
  const keys=[];for(const [iso,feats] of countryRegions)if(countrySelected(iso))for(const f of feats)keys.push(f.properties.key);
  setRegionsHidden(keys,true);renderPlaces();
};
$f('find-show-all').onclick=()=>{setRegionsHidden([...hiddenRegions],false);renderPlaces();};
// A newly ticked country's governorates and cities arrive in the background: refresh while the panel is open.
let lastSig='';
setInterval(()=>{
 if(panel.hidden||!current||$f('country-pane').hidden)return;
 const sig=[current,(countryRegions.get(current)||[]).length,CITY.length,visitedRegions.size,here.reg?.properties.key,!!provinceData?.[here.reg?.properties.key],
   selectedPlaceData.get(current)?.places.length||0,selectedCityReady.has(current),lazyRequests.has(current),selectedCityLoads.has(current),
   failedLazyCountries.has(current),cityLoadFailures.has(current)].join('/');
 if(sig!==lastSig){lastSig=sig;renderPlaces();}
},600);

const scope=$f('sight-scope'),filter=$f('sight-filter'),query=$f('sight-query'),results=$f('sight-results'),status=$f('sight-status');
const originButton=$f('sight-origin'),pageSize=16;
let worker,seq=0,timer,offset=0,origin=null,lastScopeCountry=null,sleepTimer;
function action(text,fn){const b=document.createElement('button');b.type='button';b.textContent=text;b.onclick=fn;return b;}
function distanceText(km){
 return km<1?Math.round(km*1000).toLocaleString('ar')+' م':km.toLocaleString('ar',{maximumFractionDigits:km<20?1:0})+' كم';
}
function fromPlace(p){
 origin=p;scope.value='near';query.value='';filter.value='';searchSights();
}
originButton.onclick=()=>fromPlace(null);
function sightActions(p,box){
 const name=p.ar||p.en;
 const names=document.createElement('bdi');names.textContent=p.ar&&p.en?p.en:name;
 const info=document.createElement('p');info.textContent=p.desc||'';
 const actions=document.createElement('div');actions.className='sight-actions';
 const isSaved=pins.some(a=>a.lon===p.c[0]&&a.lat===p.c[1]);
 const save=action(isSaved?'محفوظ ✓':'احفظ بأماكني',()=>{
  if(pins.length>=200){info.textContent='قائمة أماكنك مليانة. امسح نقطة قديمة إذا بدّك تضيف هالمكان.';return;}
  const item={name,where:p.kind+' · '+p.country,lon:p.c[0],lat:p.c[1],h:Math.max(500,(p.metres||0)+1300),at:Date.now(),
   sight:{id:p.id,iso:p.iso,ar:p.ar,en:p.en,kind:p.kind,c:p.c,country:p.country,metres:p.metres,desc:p.desc,category:p.category,wide:p.wide}};
  pins.unshift(item);pinLabel(item);renderPins();
  const saved=savePins();save.disabled=true;save.textContent=saved?'محفوظ ✓':'لهالجلسة بس';
  if(!saved)info.textContent='التخزين مسكّر بالمتصفّح. المكان رح يضلّ بس لهالجلسة.';
 });save.disabled=isSaved;
 actions.append(action('شو حواليه؟',()=>fromPlace(p)),action('🧭 الطريق لهون',()=>Roads.showForm(p)),action('👁 الشارع الحقيقي',()=>{closePanels();Roads.streetView(p.c,0);}),save);
 if(p.id){
  const more=action('نبذة',async()=>{
   more.disabled=true;more.textContent='لحظة…';
   const data=await placeInfo(p.id);if(!box.isConnected)return;
   more.disabled=false;more.textContent='نبذة';
   const text=data?.text||data?.desc||p.desc;
   info.dir='auto';info.textContent=text||'النبذة مو متوفّرة حالياً.';
   if(text){
    const src=document.createElement('small');src.textContent='ويكي داتا · ويكيبيديا';info.append(src);
    more.hidden=true;
   }
  });
  actions.append(more);
 }
 if(p.ar&&p.en)box.append(names);
 box.append(info,actions);
}
function sightCard(p,km){
 const card=document.createElement('article'),row=document.createElement('div'),body=action('',null),name=document.createElement('bdi');
 const detail=document.createElement('span'),extra=document.createElement('div');
 card.className='sight-card';card.dataset.category=p.category;row.className='sight-row';body.className='sight-name';name.textContent=p.ar||p.en;
 const kind=p.kind==='مدينة'?(p.outline?'مدينة بحدودها':'موقع مدينة'):p.kind;
 detail.textContent=[kind,p.country,distanceText(km)].join(' · ');
 body.append(name,detail);body.setAttribute('aria-expanded','false');body.title='تفاصيل وحفظ وأماكن قريبة';
 extra.hidden=true;extra.className='sight-extra';
 body.onclick=()=>{
  extra.hidden=!extra.hidden;body.setAttribute('aria-expanded',String(!extra.hidden));
  if(!extra.hidden){if(!extra.childElementCount)sightActions(p,extra);card.scrollIntoView({block:'nearest'});}
 };
 const fly=action('طير',()=>explorePlace(p,false)),guide=action('دلّني',()=>explorePlace(p,true));
 fly.className='sight-fly';fly.setAttribute('aria-label','طير إلى '+name.textContent);guide.setAttribute('aria-label','دلّني على '+name.textContent);
 row.append(body,fly,guide);card.append(row,extra);return card;
}
// A first flight is an explicit search. Changing tab, query or panel cancels it.
let firstTripSeq=0,lastTripKey=null,postedSightSeq=0;
function nearbyStop(items){
 const choices=items.filter(({p,km})=>p.kind!=='مدينة'&&km>=2&&km<=15);
 if(!choices.length)return;
 const last=choices.findIndex(({p})=>sightKey(p)===lastTripKey);
 return choices[(last+1)%choices.length].p;
}
function startNearby(p){
 lastTripKey=sightKey(p);
 explorePlace(p,true);
}
function showSights({data}){
 if(data.seq!==seq||panel.hidden||$f('sight-pane').hidden)return;
 results.replaceChildren();results.removeAttribute('aria-busy');
 const launch=data.seq===firstTripSeq&&!document.hidden;
 if(data.error){
  status.textContent='تعذّر تحميل دليل الأماكن.';
  results.append(action('جرّب مرة ثانية',()=>{if(data.seq===seq)searchSights(offset,launch);}));return;
 }
 const stop=!origin&&scope.value==='near'&&!query.value.trim()&&nearbyStop(data.items);
 if(launch){
  firstTripSeq=0;
  if(stop){startNearby(stop);return;}
 }
 const here=origin?origin.ar||origin.en:'الدرون';
 status.textContent=data.total?data.total.toLocaleString('ar')+' نتيجة · المسافة من '+here:'ما لقينا مكان مطابق. جرّب اسم تاني أو غيّر النوع.';
 if(launch&&data.total)status.textContent='ما في مشوار قصير هون. اختار مكان من اللائحة.';
 if(stop){
  const trip=action('مشوار قريب · '+(stop.ar||stop.en)+' · '+distanceText(data.items.find(hit=>hit.p===stop).km),()=>{
   if(data.seq===seq&&!panel.hidden)startNearby(stop);
  });
  trip.className='nearby-trip';results.append(trip);
 }
 if(!data.total)results.append(action('صفّر البحث',()=>fromPlace(null)));
 for(const {p,km} of data.items)results.append(sightCard(p,km));
 if(data.total>pageSize){
  const nav=document.createElement('div');nav.className='sight-pager';
  const back=action('السابقة',()=>searchSights(offset-pageSize)),next=action('التالية',()=>searchSights(offset+pageSize));
  back.disabled=!offset;next.disabled=offset+pageSize>=data.total;
  nav.append(back,(offset/pageSize+1).toLocaleString('ar')+' من '+Math.ceil(data.total/pageSize).toLocaleString('ar'),next);results.append(nav);
 }
 results.scrollTop=0;
}
function searchSights(start=0,firstTrip=false){
 if(panel.hidden||$f('sight-pane').hidden)return;
 clearTimeout(timer);clearTimeout(sleepTimer);seq++;offset=start;
 firstTripSeq=firstTrip?seq:0;
 originButton.hidden=!origin;if(origin)originButton.textContent='حوالين '+(origin.ar||origin.en)+' ×';
 status.textContent='عم ندوّر…';results.setAttribute('aria-busy','true');results.replaceChildren();
 try{
  if(!worker){
   const active=worker=new Worker('discover-worker.js');
   active.onmessage=e=>{if(worker===active)showSights(e);};
   active.onerror=()=>{
    if(worker!==active)return;
    active.terminate();worker=null;showSights({data:{seq:postedSightSeq,error:true}});
   };
  }
  const [lon,lat]=origin?.c||[st.lon,st.lat];
  postedSightSeq=seq;
  worker.postMessage({seq,q:query.value,scope:scope.value,filter:filter.value,lon,lat,offset,limit:pageSize,
    exclude:origin?{id:origin.id,c:origin.c}:null});
 }catch{worker?.terminate();worker=null;showSights({data:{seq,error:true}});}
}
function releaseSearch(){
 if(!panel.hidden&&!$f('sight-pane').hidden)return;
 clearTimeout(timer);clearTimeout(sleepTimer);seq++;firstTripSeq=0;
 if(!worker)return;
 sleepTimer=setTimeout(()=>{worker?.terminate();worker=null;results.replaceChildren();},lowMemory?0:45000);
}
new MutationObserver(releaseSearch).observe(panel,{attributes:true,attributeFilter:['hidden']});
query.oninput=()=>{seq++;clearTimeout(timer);results.replaceChildren();status.textContent='عم ندوّر…';timer=setTimeout(()=>searchSights(),150);};
filter.onchange=()=>searchSights();
scope.onchange=()=>{origin=null;searchSights();};
// --- a street, an address or coordinates, like the box in Google Maps ---
// Coordinates and full map links are read here; only names go out, once per Enter, to the
// Google geocoder that comes with our Cesium key.
const COORD='([-+]?\\d{1,3}(?:\\.\\d+)?)';
function readCoordinates(text){
 let t=String(text).trim();
 try{t=decodeURIComponent(t);}catch{}
 t=t.replace(/[٠-٩]/g,d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/٫/g,'.').replace(/[،؛;]/g,',').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,'').replace(/−/g,'-');
 const good=(lat,lon)=>{lat=+lat;lon=+lon;if(Math.abs(lat)>90&&Math.abs(lon)<=90)[lat,lon]=[lon,lat];return Math.abs(lat)<=90&&Math.abs(lon)<=180?{lat,lon}:null;};
 if(/^(https?:\/\/|www\.|maps\.|goo\.gl)/i.test(t)){
  // The pin itself first, then the point asked for, then the middle of the screen.
  for(const re of [new RegExp('!3d'+COORD+'!4d'+COORD),new RegExp('[?&](?:q|query|ll|destination|daddr|center|viewpoint)=(?:loc:)?'+COORD+',[+\\s]*'+COORD),new RegExp('/(?:place|search|dir/[^/]*)/'+COORD+',[+\\s]*'+COORD),new RegExp('@'+COORD+','+COORD)]){const m=re.exec(t);if(m)return good(m[1],m[2]);}
  return null;
 }
 let m=new RegExp('^\\(?'+COORD+'\\s*[,\\s]\\s*'+COORD+'\\)?$').exec(t);
 if(m)return good(m[1],m[2]);
 // 31°54'18"N 35°12'14"E, or 31.9N 35.2E
 const part='(\\d{1,3}(?:\\.\\d+)?)\\s*°?\\s*(?:(\\d{1,2}(?:\\.\\d+)?)\\s*[\'’′])?\\s*(?:(\\d{1,2}(?:\\.\\d+)?)\\s*(?:["”″]|\'\'))?\\s*';
 m=new RegExp('^'+part+'([NS])[,\\s]*'+part+'([EW])$','i').exec(t);
 if(!m)return null;
 const v=(d,a,b,s)=>(+d+(+a||0)/60+(+b||0)/3600)*(/[SW]/i.test(s)?-1:1);
 return good(v(m[1],m[2],m[3],m[4]),v(m[5],m[6],m[7],m[8]));
}
const address=$f('address-query'),addressStatus=$f('address-status'),addressResults=$f('address-results'),found=new Map();
let addressSeq=0,guessTimer,guessing=null;
// Things people look for by kind. Open places come from OpenStreetMap through Photon (no key);
// exact addresses from Google.
const KINDS=[
 {id:'mosque',icon:'🕌',name:'مساجد',words:'مسجد مساجد جامع جوامع mosque mosques',tags:['amenity:place_of_worship'],only:/مسجد|جامع|مصل|mosque|masjid|cami|mosqu/i},
 {id:'food',icon:'🍽',name:'مطاعم',words:'مطعم مطاعم اكل restaurant restaurants food',tags:['amenity:restaurant','amenity:fast_food']},
 {id:'cafe',icon:'☕',name:'قهوة',words:'قهوه كافيه كافيهات مقهي مقاهي cafe cafes coffee',tags:['amenity:cafe']},
 {id:'pharmacy',icon:'💊',name:'صيدليات',words:'صيدليه صيدليات pharmacy pharmacies',tags:['amenity:pharmacy']},
 {id:'hospital',icon:'🏥',name:'مستشفيات',words:'مستشفي مستشفيات عياده عيادات hospital hospitals clinic',tags:['amenity:hospital','amenity:clinic']},
 {id:'shop',icon:'🛒',name:'سوبرماركت',words:'سوبرماركت بقاله بقالات ماركت دكان supermarket market grocery',tags:['shop:supermarket','shop:convenience']},
 {id:'fuel',icon:'⛽',name:'بنزين',words:'بنزين كازيه كازيات وقود fuel gas petrol',tags:['amenity:fuel']},
 {id:'hotel',icon:'🏨',name:'فنادق',words:'فندق فنادق اوتيل hotel hotels',tags:['tourism:hotel']},
 {id:'school',icon:'🏫',name:'مدارس',words:'مدرسه مدارس school schools',tags:['amenity:school']},
 {id:'uni',icon:'🎓',name:'جامعات',words:'جامعات university universities',tags:['amenity:university']},
 {id:'bank',icon:'🏧',name:'بنوك وصرّاف',words:'بنك بنوك صراف bank banks atm',tags:['amenity:bank','amenity:atm']},
 {id:'park',icon:'🌳',name:'حدائق',words:'حديقه حدائق منتزه park parks',tags:['leisure:park']},
 {id:'church',icon:'⛪',name:'كنائس',words:'كنيسه كنائس church churches',tags:['amenity:place_of_worship'],only:/كنيس|دير|كاتدرائ|church|cathedral|chapel|monaster|saint|\bst\b/i},
 {id:'police',icon:'🚓',name:'شرطة',words:'شرطه police',tags:['amenity:police']}];
const plain=t=>norm(t).replace(/[أإآ]/g,'ا').replace(/ى/g,'ي').replace(/[^\p{L}\p{N} ]/gu,' ').replace(/ +/g,' ').trim();
for(const k of KINDS)k.set=new Set(k.words.split(' ').map(plain));
// "صيدلية قريبة", "مطاعم في نابلس", "hotels near me" -> what, and where.
function readKind(text){
 const words=text.trim().split(/ +/),first=plain(words[0]||''),k=KINDS.find(k=>k.set.has(first)||first.startsWith('ال')&&k.set.has(first.slice(2)));
 if(!k)return null;
 let rest=words.slice(1),asked=false;
 while(rest.length&&/^(في|ب|قريب|قريبه|جنبي|جنب|حوالي|حوالين|حول|عندي|مني|من|هون|هنا|near|nearby|in|around|me|here|station)$/.test(plain(rest[0]))){rest.shift();asked=true;}
 return {k,where:rest.join(' '),asked};
}
// Where the player is looking, rather than the spot under the aircraft.
function lookedAt(){
 const agl=Math.max(0,st.h-(Number.isFinite(ground)?ground:0)),d=Math.min(4000,st.look<-.05?agl/Math.tan(-st.look):4000);
 return [st.lon+Math.sin(st.heading)*d/(111320*Math.max(.05,Math.cos(st.lat*Math.PI/180))),st.lat+Math.cos(st.heading)*d/111320];
}
const language=c=>c[0]>-18&&c[0]<61&&c[1]>11&&c[1]<38?'default':'en';
async function openPlaces(path,signal){
 for(let turn=0;;turn++){
  const reply=await fetch('https://photon.komoot.io/'+path,{signal:signal||AbortSignal.timeout?.(12000)});
  if(reply.ok)return (await reply.json()).features||[];
  if(turn||reply.status!==503)throw Object.assign(Error('places '+reply.status),{statusCode:reply.status});
  await new Promise(done=>setTimeout(done,450));
 }
}
const KIND_NAME={highway:'شارع',place:'منطقة',shop:'محل',tourism:'سياحة',building:'مبنى',leisure:'ترفيه',railway:'محطة',aeroway:'مطار',natural:'طبيعة',office:'مكتب',historic:'أثري',boundary:'منطقة'};
function openPlace(f){
 const q=f.properties,c=f.geometry?.coordinates,x=q.extent;if(!c||!(q.name||q.street))return null;
 const kind=KINDS.find(k=>k.tags.includes(q.osm_key+':'+q.osm_value)&&(!k.only||k.only.test(q.name||'')));
 const size=x?greatCircle([x[0],x[1]],[x[2],x[3]]).km:0,area=size>4&&/^(place|boundary|natural)$/.test(q.osm_key);
 const land=q.country==='الأراضي الفلسطينية'||q.countrycode==='PS'?'فلسطين':/[\u0600-\u06ffA-Za-z]/.test(q.country||'')?q.country:'';
 return {ar:q.name||[q.street,q.housenumber].filter(Boolean).join(' '),en:null,c,kind:area?'مدينة':kind?kind.name:KIND_NAME[q.osm_key]||'مكان',town:q.osm_key==='place'&&/^(city|town)$/.test(q.osm_value),icon:kind?.icon||(q.osm_key==='highway'?'🛣':'📍'),
  country:[...new Set([q.name?q.street:'',q.city||q.county,land])].filter(v=>v&&v!==q.name).join('، ')||'OpenStreetMap',exact:!area,box:area&&size>45?[x[0],Math.min(x[1],x[3]),x[2],Math.max(x[1],x[3])]:null};
}
const once=list=>{const seen=[];return list.filter(p=>{if(!p||seen.some(o=>o.ar===p.ar&&greatCircle(o.c,p.c).km<.6))return false;seen.push(p);return true;});};
// The open search always answers something: keep only what shares a word with the question.
const sameName=(p,text)=>{const words=plain(p.ar+' '+p.country).split(' ');return plain(text).split(' ').some(w=>w.length>2&&words.some(v=>v.startsWith(w)||w.startsWith(v)&&v.length>3));};
async function googlePlaces(text){
 let hits=found.get(text);if(hits)return hits;
 const reply=await fetch('https://api.cesium.com/v1/geocode/search?geocoder=google&text='+encodeURIComponent(text),
  {headers:{Authorization:'Bearer '+window.CESIUM_TOKEN},signal:AbortSignal.timeout?.(12000)});
 if(!reply.ok)throw Object.assign(Error('geocode '+reply.status),{statusCode:reply.status});
 hits=((await reply.json()).features||[]).map(x=>placeFrom(x,text)).filter(Boolean);
 if(found.size>60)found.clear();found.set(text,hits);return hits;
}
function placeFrom(hit,text){
 const b=hit.bbox,g=hit.geometry?.coordinates;if(!b&&!g)return null;
 const c=b?[b[0]+((b[2]-b[0]+360)%360)/2,(b[1]+b[3])/2]:[g[0],g[1]];if(c[0]>180)c[0]-=360;
 const size=b?greatCircle([b[0],b[1]],[b[2],b[3]]).km:0,label=hit.properties?.label||'';
 // Google answers with the postal address; the name is what the player typed. A town needs
 // a wider view than a house, and a country a map view.
 return {ar:size>4&&label||text,en:null,c,kind:size>4?'مدينة':'عنوان',icon:'📍',country:size>4?'بحث Google':label||'بحث Google',exact:size<=4,box:size>45?b:null};
}
let cameFrom=null; // where the player was before a result took them away
function goAddress(p){
 clearPins();const was=MapSearch.target();if(greatCircle(was,p.c).km>.4)cameFrom=was;
 if(!p.box){explorePlace(p,false);return;}
 if(typeof stopTour==='function')stopTour();stopCityTour();
 // The box as a ring of points, so a country across the 180° line keeps its shape.
 const [w,s,e,n]=p.box,wide=(e-w+360)%360||360,ring=[];
 for(let i=0;i<=12;i++)ring.push([w+wide*i/12,s],[w+wide*i/12,n]);
 flyToFrame(DroneFrame.frame([{geometry:{type:'Polygon',coordinates:[ring]}}]));
}
// Results by kind stand on the map as pins until the player clears them.
const pinBox=navBox();let mapPins=[];
pinBox.arrow.textContent='📍';pinBox.x.title='امسح العلامات';pinBox.x.onclick=()=>clearPins();
function clearPins(){for(const L of mapPins)dropMarker(L);mapPins=[];pinBox.box.hidden=true;}
function showPins(list,k){
 clearPins();if(typeof stopTour==='function')stopTour();stopCityTour();
 const shown=list.slice(0,15);let w=180,e=-180,s=90,n=-90;
 for(const p of shown){w=Math.min(w,p.c[0]);e=Math.max(e,p.c[0]);s=Math.min(s,p.c[1]);n=Math.max(n,p.c[1]);}
 const c=[(w+e)/2,(s+n)/2],span=Math.max(greatCircle([w,c[1]],[e,c[1]]).km/Math.max(.6,innerWidth/innerHeight),greatCircle([c[0],s],[c[0],n]).km)*1000;
 flyTo({lon:c[0],lat:c[1],h:tourHeight(...c)-450+Math.max(500,Math.min(120000,span*1.15+250)),heading:0,look:-1.5});
 mapPins=shown.map(p=>markerLabel(k.icon+' '+p.ar,p.c[0],p.c[1],'found'));
 pinBox.text.textContent=k.name+' · '+shown.length.toLocaleString('ar')+' عالخريطة';pinBox.box.hidden=false;
}
// Their heights are known only after the ground under them has loaded.
setInterval(()=>{
 if(!mapPins.length||document.hidden||flight)return;
 for(const L of mapPins){const m=Cesium.Cartographic.fromCartesian(L.pos),g=tiles?.getHeight?.(new Cesium.Cartographic(m.longitude,m.latitude),scene);
  if(Number.isFinite(g)&&g>-450&&g<9000&&Math.abs(m.height-g-12)>6)L.pos=Cesium.Cartesian3.fromRadians(m.longitude,m.latitude,g+12);}
},1500);
async function searchKind(k,c,where){
 const mine=++addressSeq;stopGuessing();addressResults.replaceChildren();
 addressStatus.textContent='عم ندوّر على '+k.name+(where?' حوالين '+where:' قريبة')+'…';
 let list=[];
 try{
  for(const radius of [3,12,40]){
   const features=await openPlaces('reverse?lon='+c[0].toFixed(5)+'&lat='+c[1].toFixed(5)+'&radius='+radius+'&limit='+(k.only?50:25)+'&lang='+language(c)+k.tags.map(t=>'&osm_tag='+t).join(''));
   if(mine!==addressSeq)return;
   list=once(features.filter(f=>f.properties.name&&(!k.only||k.only.test(f.properties.name))).map(openPlace));
   if(list.length>=5)break;
  }
 }catch(error){if(mine===addressSeq)addressStatus.textContent=failure(error);return;}
 if(panel.hidden||$f('address-pane').hidden)return;
 if(!list.length){addressStatus.textContent='ما لقينا '+k.name+' مسجّلة'+(where?' حوالين '+where:' قريبة من هون')+'.';return;}
 for(const p of list)p.km=greatCircle(p.c,c).km;list.sort((a,b)=>a.km-b.km);list=list.slice(0,25);
 addressStatus.textContent=k.name+(where?' حوالين '+where:' قريبة من المكان اللي قدّامك')+' · الأقرب أول';
 const all=action('📍 فرجيني إياهم عالخريطة',()=>showPins(list,k));all.className='find-fly show-all';addressResults.append(all);
 for(const p of list)addressResults.append(resultCard(p,p.km));
}
function resultCard(p,km){const card=sightCard(p,km);card.querySelector('.sight-fly').onclick=()=>goAddress(p);return card;}
const failure=error=>error?.statusCode===429?'وصلنا حد البحث لهلأ. جرّب بعد شوي، أو استعمل إحداثيات.':'ما قدرنا نوصل لخدمة البحث. تأكّد من الاتصال وجرّب كمان مرة.';
function stopGuessing(){clearTimeout(guessTimer);guessing?.abort();guessing=null;}
// Remember a close even if the same tab is open again when the reply arrives.
function leaveAddress(){
 ++addressSeq;stopGuessing();
 if(!addressResults.childElementCount)addressStatus.textContent='';
}
const addressVisibility=new MutationObserver(changes=>{
 if(changes.some(change=>change.oldValue===null))leaveAddress();
});
for(const node of [panel,$f('address-pane')])
 addressVisibility.observe(node,{attributes:true,attributeFilter:['hidden'],attributeOldValue:true});
function pauseSearch(){
 if(!document.hidden)return;
 // Keep the results available, but don't start flying after an interruption.
 firstTripSeq=0;leaveAddress();
}
document.addEventListener('visibilitychange',pauseSearch);
// Suggestions while typing, the closest first.
function guess(){
 stopGuessing();const text=address.value.trim(),mine=++addressSeq;
 addressResults.replaceChildren();addressStatus.textContent='';
 if(text.length<3||readCoordinates(text)||/^https?:|goo\.gl|^www\./i.test(text))return;
 guessTimer=setTimeout(async()=>{
  const c=lookedAt(),stop=guessing=new AbortController();
  try{
   const list=once((await openPlaces('api/?limit=9&lon='+c[0].toFixed(3)+'&lat='+c[1].toFixed(3)+'&lang='+(/[\u0600-\u06ff]/.test(text)?'default':language(c))+'&q='+encodeURIComponent(text),stop.signal)).map(openPlace)).slice(0,6);
   if(mine!==addressSeq)return;
   const k=readKind(text),rows=[];
   if(k&&!k.where)rows.push(guessRow(k.k.icon,k.k.name+' قريبة','حوالين المكان اللي قدّامك',()=>searchKind(k.k,lookedAt())));
   for(const p of list)rows.push(guessRow(p.icon,p.ar,p.country+' · '+distanceText(greatCircle(p.c,[st.lon,st.lat]).km),()=>goAddress(p)));
   addressResults.replaceChildren(...rows);
  }catch{} // Enter still searches
 },260);
}
function guessRow(icon,name,note,run){
 const b=action('',run),i=document.createElement('i'),t=document.createElement('span'),n=document.createElement('bdi'),d=document.createElement('small');
 b.className='guess';i.textContent=icon;i.setAttribute('aria-hidden','true');i.style.fontStyle='normal';n.textContent=name;d.textContent=note;t.append(n,d);b.append(i,t);return b;
}
async function searchAddress(){
 stopGuessing();const text=address.value.trim(),mine=++addressSeq;addressResults.replaceChildren();
 if(!text){addressStatus.textContent='اكتب اسم مكان أو شارع، أو الصق إحداثيات.';return;}
 const at=readCoordinates(text);
 if(at){addressStatus.textContent='';goAddress({ar:'\u2066'+at.lat.toFixed(5)+', '+at.lon.toFixed(5)+'\u2069',en:null,c:[at.lon,at.lat],kind:'إحداثيات',country:'نقطة محدّدة',exact:true});return;}
 if(/^https?:|goo\.gl|^www\./i.test(text)){addressStatus.textContent='هالرابط ما فيه إحداثيات. افتحه بالمتصفّح وانسخ الرابط الطويل، أو اكتب اسم المكان.';return;}
 const ask=readKind(text);
 if(ask&&!ask.where){searchKind(ask.k,lookedAt());return;}
 addressStatus.textContent='عم ندوّر…';
 let hits=[];
 try{
  if(ask){
   // "مسجد النصر نابلس" is one mosque, "صيدلية رام الله" is any pharmacy there. Google
   // guesses wildly at the second kind, so its answer must be near the place named.
   const [there,named]=await Promise.all([googlePlaces(ask.where),ask.asked?[]:googlePlaces(text)]);
   if(mine!==addressSeq)return;
   hits=named.filter(p=>p.exact&&(!there.length||greatCircle(p.c,there[0].c).km<60));
   if(!hits.length&&there.length){
    // The middle of a big city's outline can be its harbour: take its marked centre.
    if(there[0].kind==="مدينة"){const c=(await openPlaces('api/?limit=1&lang=en&osm_tag=place:city&osm_tag=place:town&lon='+there[0].c[0].toFixed(3)+'&lat='+there[0].c[1].toFixed(3)+'&q='+encodeURIComponent(there[0].ar.split(',')[0])).catch(()=>[]))[0]?.geometry?.coordinates;if(mine!==addressSeq)return;if(c&&greatCircle(c,there[0].c).km<150)there[0].c=c;}
    searchKind(ask.k,there[0].c,ask.where);return;}
  }else hits=await googlePlaces(text);
  if(mine!==addressSeq)return;
  if(!hits.length){const c=lookedAt();hits=once((await openPlaces('api/?limit=8&lon='+c[0].toFixed(3)+'&lat='+c[1].toFixed(3)+'&lang='+(/[\u0600-\u06ff]/.test(text)?'default':'en')+'&q='+encodeURIComponent(text))).map(openPlace)).filter(p=>sameName(p,text));}
 }catch(error){if(mine===addressSeq)addressStatus.textContent=failure(error);return;}
 if(mine!==addressSeq||panel.hidden||$f('address-pane').hidden)return;
 if(!hits.length){addressStatus.textContent='ما لقينا هالمكان. اكتب اسمه كامل مع المدينة، مثلاً: مسجد النصر نابلس.';return;}
 addressStatus.textContent='نتائج البحث';
 for(const p of hits.slice(0,8))addressResults.append(resultCard(p,greatCircle(p.c,[st.lon,st.lat]).km));
 if(hits.length===1)goAddress(hits[0]);
}
for(const k of KINDS)$f('address-near').append(action(k.icon+' '+k.name,()=>{address.value='';searchKind(k,lookedAt());}));
// For the route form and the Street View button (roads.js).
window.MapSearch={
 get before(){return cameFrom;},
 target:()=>{const p=typeof cityTour!=='undefined'&&cityTour?.single&&cityTour.stops[0];return p&&greatCircle(p.c,[st.lon,st.lat]).km<2.5?p.c:lookedAt();},
 open:()=>{if(panel.hidden)togglePanel('find-panel');showAddress(true);},
 guess:async text=>{const c=lookedAt();return once((await openPlaces('api/?limit=8&lon='+c[0].toFixed(3)+'&lat='+c[1].toFixed(3)+'&lang='+(/[\u0600-\u06ff]/.test(text)?'default':language(c))+'&q='+encodeURIComponent(text))).map(openPlace)).slice(0,6);},
 row:(p,run)=>guessRow(p.icon,p.ar,p.country+' · '+distanceText(greatCircle(p.c,[st.lon,st.lat]).km),run),
 // One place for a typed name. "عمان" is Amman to someone in Ramallah, not Oman: a place of
 // exactly that name close by beats a far one.
 lookup:async (text,near=lookedAt())=>{
  const at=readCoordinates(text);if(at)return {ar:text,c:[at.lon,at.lat]};
  const far=(await googlePlaces(text))[0];if(far&&greatCircle(far.c,near).km<600)return far;
  const list=(await openPlaces('api/?limit=8&lon='+near[0].toFixed(3)+'&lat='+near[1].toFixed(3)+'&lang='+(/[\u0600-\u06ff]/.test(text)?'default':language(near))+'&q='+encodeURIComponent(text)).catch(()=>[])).map(openPlace).filter(p=>p&&sameName(p,text));
  return list.find(p=>p.town&&plain(p.ar)===plain(text)&&greatCircle(p.c,near).km<400)||far||list[0]||null;}};
$f('address-pane').onsubmit=e=>{e.preventDefault();searchAddress();};
address.oninput=guess;
address.onkeydown=e=>{if(e.key==='ArrowDown'){const b=addressResults.querySelector('button');if(b){e.preventDefault();b.focus();}}};
addressResults.onkeydown=e=>{
 if(e.key!=='ArrowDown'&&e.key!=='ArrowUp')return;
 const all=[...addressResults.querySelectorAll('.guess')],i=all.indexOf(document.activeElement);if(i<0)return;
 e.preventDefault();(e.key==='ArrowDown'?all[i+1]:all[i-1]||address)?.focus();
};

function showAddress(on){
 const routes=document.getElementById('route-pane');if(routes)routes.hidden=true;
 $f('address-pane').hidden=!on;$f('by-address').setAttribute('aria-pressed',String(on));
 if(!on)return;
 $f('country-pane').hidden=$f('sight-pane').hidden=true;
 $f('by-country').setAttribute('aria-pressed','false');$f('by-sight').setAttribute('aria-pressed','false');
 releaseSearch();if(!coarse){address.focus();address.select();}
}
$f('by-address').onclick=()=>showAddress(true);
function switchFind(sights,reset=false,firstTrip=false){
 showAddress(false);
 $f('country-pane').hidden=sights;$f('sight-pane').hidden=!sights;
 $f('by-country').setAttribute('aria-pressed',String(!sights));$f('by-sight').setAttribute('aria-pressed',String(sights));
 if(sights){
  if(scope.options.length!==countryCatalogue.length+2){
   const keep=scope.value;scope.length=2;
   for(const r of [...countryCatalogue].sort((a,b)=>nameOf(a.iso).localeCompare(nameOf(b.iso),'ar')))scope.add(new Option(nameOf(r.iso),r.iso));
   scope.value=keep;
  }
  if(reset||current!==lastScopeCountry){
   scope.value=current||'near';lastScopeCountry=current;query.value=filter.value='';origin=null;
  }
  searchSights(0,firstTrip);
 }else{releaseSearch();renderCountries();showInside();}
 // Don't pop up a soft keyboard over the results when browsing by type.
 if(!coarse)(sights?query:$f('find-country')).focus();
}
$f('find-sights').onclick=()=>switchFind(true,true);
$f('by-country').onclick=()=>switchFind(false);$f('by-sight').onclick=()=>switchFind(true);
if(coarse){
 const trip=action('مشوار قريب',()=>{
  togglePanel('find-panel');
  if(panel.hidden)return;
  lastScopeCountry=current;origin=null;scope.value='near';query.value=filter.value='';
  switchFind(true,false,true);
 });
 trip.id='first-trip';$('help-panel').append(trip);
}
function openFind(){
 togglePanel('find-panel');if(panel.hidden)return;
 if(!$f('address-pane').hidden)showAddress(true);else switchFind(!$f('sight-pane').hidden);
}
const btn=document.createElement('button');btn.textContent='🔍 بحث';btn.title='بحث عن دولة أو مدينة أو معلم أو شارع أو إحداثيات — / أو T';btn.onclick=openFind;
document.getElementById('tools').prepend(btn);
shortcuts.Slash=openFind;shortcuts.KeyT=openFind;

// Top-left box: ✕ beside each country removes it; − / + beside each governorate hides / shows it.
const key=document.getElementById('map-key');
if(key){
  decorate=()=>{
    for(const r of key.querySelectorAll('.key-country'))if(!r.querySelector('.key-x')){
      const x=document.createElement('button');x.type='button';x.className='key-x';x.textContent='✕';x.title='شيل هالدولة';
      x.setAttribute('aria-label','شيل '+nameOf(r.dataset.key));
      x.onclick=e=>{e.stopPropagation();e.preventDefault();const iso=r.dataset.key;if(current===iso){current=null;showInside();}setCountrySelected(iso,false);renderCountries();};
      x.ondblclick=e=>e.stopPropagation();r.append(x);
    }
    for(const r of key.querySelectorAll('.key-gov[data-key],.key-city')){
      const k=r.dataset.key,parent=r.dataset.parent,off=regionHidden(k,parent);r.classList.toggle('off',off);
      let b=r.querySelector('.key-pm');
      if(!b){b=document.createElement('button');b.type='button';b.className='key-pm';
        b.onclick=e=>{e.stopPropagation();e.preventDefault();setRegionsHidden([k],!hiddenRegions.has(k));renderMapKey();decorate();renderPlaces();};
        b.ondblclick=e=>e.stopPropagation();r.append(b);}
      b.textContent=off?'+':'−';b.title=off?'رجّعه عالخريطة':'خبّيه عن الخريطة';
      b.setAttribute('aria-label',b.title+' · '+r.dataset.name);
      b.disabled=!!(parent&&hiddenRegions.has(parent));   // the whole governorate is hidden
    }
  };
  new MutationObserver(decorate).observe(key,{childList:true});
}

// --- trim the tool bar and settings (owner's lists). Features stay on their keys: R home, H help, L overview,
// P photo, I info; T now opens this search.
const hide=b=>{if(b)b.style.display='none';};
for(const id of ['home-button','info-button','teleport-button','visible-country-search','visible-countries'])hide(document.getElementById(id));
hide(document.querySelector('label[for="visible-country-search"]'));
for(const b of document.querySelectorAll('#tools button')){
  const t=b.textContent.trim();
  if(b!==btn&&(t==='بحث'||t==='؟'||t==='وين أنا؟'||t==='تصوير'||t==='جولة'||t==='طيران مستقيم'||t==='مهمة'))hide(b);
}
})();
