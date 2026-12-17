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
 '<div class="explore-tabs"><button id="by-country" aria-pressed="true">الدول والمدن</button><button id="by-sight" aria-pressed="false">أماكن ومعالم</button></div><div id="country-pane">'+
 '<label for="find-country">دوّر على الدولة أو القارة (عربي أو إنجليزي)</label><input id="find-country" type="search" autocomplete="off" placeholder="مثلاً: السعودية، France، أفريقيا">'+
 '<div id="find-country-results" class="find-results"></div>'+
 '<div id="find-inside" hidden><div class="find-country-actions"><button id="find-fly" class="find-fly"></button><button id="find-sights">استكشف معالمها</button></div>'+
 '<div id="find-layers" role="group" aria-label="طبقات هالدولة"></div><p id="find-coverage"></p>'+
 '<div class="find-all"><button id="find-hide-all" title="خبّي حدود وأسامي كل المحافظات بكل الدول المختارة">− الكل</button><button id="find-show-all" title="رجّع كل المحافظات والمدن">+ رجّع الكل</button></div>'+
 '<label for="find-place" id="find-place-label"></label><input id="find-place" type="search" autocomplete="off" placeholder="فلتر: اسم المدينة أو المحافظة">'+
 '<p id="find-place-status" role="status"></p><div id="find-place-results" class="find-list"></div></div></div>'+
 '<div id="sight-pane" hidden><label for="sight-query">ابحث عن مكان أو معلم بالعربي أو الإنجليزي</label>'+
 '<input id="sight-query" type="search" autocomplete="off" placeholder="برج إيفل، شلالات، Toronto">'+
 '<div class="explore-tabs"><select id="sight-scope" aria-label="نطاق البحث"><option value="near">الأقرب إليّ</option><option value="">حول العالم</option></select>'+
 '<select id="sight-filter" aria-label="نوع المكان"><option value="">كل الأنواع</option><option>طبيعة</option><option>آثار</option><option>عمارة</option><option>ثقافة</option><option>مدن</option><option>معالم أخرى</option></select></div>'+
 '<button id="sight-origin" hidden></button><div id="sight-status" role="status"></div><div id="sight-results"></div></div>';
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
style.textContent+='.explore-tabs{display:flex;gap:6px;margin:8px 0}.explore-tabs>*{flex:1;min-width:0;border-radius:10px;padding:8px;font:inherit;color:#eefaff;border:1px solid #467181;background:#122e40}#find-panel .explore-tabs [aria-pressed=true]{color:#092430;background:#82e4df;border-color:#82e4df;font-weight:bold}#sight-status{color:#adceda;font-size:13px;margin:8px 0}#sight-results{overflow:auto;max-height:43vh;overscroll-behavior:contain}.sight-row{display:flex;align-items:center;gap:6px;margin:5px 0;padding:9px;background:#122f40;border-radius:10px;border-inline-start:3px solid #61c6c7}.sight-row>div{flex:1;min-width:0;overflow-wrap:anywhere}.sight-row span{display:block;font-size:12px;color:#bfdde5}#find-panel .sight-row button{padding:7px;min-height:36px;font-size:13px}#find-panel .sight-row .sight-fly{background:#ffda91;color:#172533;border-color:#ffda91;font-weight:700}';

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
  current=iso;openGov.clear();origin=null;
  $f('find-country').value=nameOf(iso);$f('find-place').value='';
  renderCountries();showInside();
}

// --- inside the picked country ---
function showInside(){
  const wrap=$f('find-inside');wrap.hidden=!current;if(!current)return;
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
function row(cls,name,en,kind,key,parentKey,c,opener){
  const r=document.createElement('div');r.className='find-row '+cls+(regionHidden(key,parentKey)?' off':'');
  const b=document.createElement('button');b.className='find-name';b.textContent=name;
  const s=document.createElement('small');s.textContent=kind+(en&&en!==name?' · '+en:'');b.append(s);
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
  for(const g of last(govs)){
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
// Enter picks the first country in the list (e.g. type إسرائيل, press Enter).
$f('find-country').onkeydown=e=>{if(e.key!=='Enter')return;e.preventDefault();if(current)return;renderCountries();$f('find-country-results').querySelector('button')?.click();};
$f('find-place').oninput=renderPlaces;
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
 const sig=[current,(countryRegions.get(current)||[]).length,CITY.length,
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
 actions.append(action('شو حواليه؟',()=>fromPlace(p)),save);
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
function showSights({data}){
 if(data.seq!==seq)return;
 results.replaceChildren();results.removeAttribute('aria-busy');
 if(data.error){
  status.textContent='تعذّر تحميل دليل الأماكن.';results.append(action('جرّب مرة ثانية',()=>searchSights()));return;
 }
 const here=origin?origin.ar||origin.en:'الدرون';
 status.textContent=data.total?data.total.toLocaleString('ar')+' نتيجة · المسافة من '+here:'ما لقينا مكان مطابق. جرّب اسم تاني أو غيّر النوع.';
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
function searchSights(start=0){
 clearTimeout(timer);clearTimeout(sleepTimer);seq++;offset=start;
 originButton.hidden=!origin;if(origin)originButton.textContent='حوالين '+(origin.ar||origin.en)+' ×';
 status.textContent='عم ندوّر…';results.setAttribute('aria-busy','true');results.replaceChildren();
 try{
  if(!worker){
   worker=new Worker('discover-worker.js');worker.onmessage=showSights;
   worker.onerror=()=>{worker?.terminate();worker=null;showSights({data:{seq,error:true}});};
  }
  const [lon,lat]=origin?.c||[st.lon,st.lat];
  worker.postMessage({seq,q:query.value,scope:scope.value,filter:filter.value,lon,lat,offset,limit:pageSize,
    exclude:origin?{id:origin.id,c:origin.c}:null});
 }catch{showSights({data:{seq,error:true}});}
}
function releaseSearch(){
 if(!worker||(!panel.hidden&&!$f('sight-pane').hidden))return;
 clearTimeout(timer);clearTimeout(sleepTimer);seq++;
 sleepTimer=setTimeout(()=>{worker?.terminate();worker=null;results.replaceChildren();},lowMemory?0:45000);
}
new MutationObserver(releaseSearch).observe(panel,{attributes:true,attributeFilter:['hidden']});
query.oninput=()=>{seq++;clearTimeout(timer);timer=setTimeout(()=>searchSights(),150);};
filter.onchange=()=>searchSights();
scope.onchange=()=>{origin=null;searchSights();};
function switchFind(sights,reset=false){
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
  searchSights();
 }else{releaseSearch();renderCountries();showInside();}
 // Don't pop up a soft keyboard over the results when browsing by type.
 if(!coarse)(sights?query:$f('find-country')).focus();
}
$f('find-sights').onclick=()=>switchFind(true,true);
$f('by-country').onclick=()=>switchFind(false);$f('by-sight').onclick=()=>switchFind(true);
function openFind(){
 togglePanel('find-panel');if(panel.hidden)return;
 switchFind(!$f('sight-pane').hidden);
}
const btn=document.createElement('button');btn.textContent='🔍 بحث';btn.title='بحث عن دولة أو قارة أو مدينة أو معلم — / أو T';btn.onclick=openFind;
document.getElementById('tools').prepend(btn);
shortcuts.Slash=openFind;shortcuts.KeyT=openFind;

// Top-left box: ✕ beside each country removes it; − / + beside each governorate hides / shows it.
const key=document.getElementById('map-key');
if(key){
  decorate=()=>{
    for(const r of key.querySelectorAll('.key-country'))if(!r.querySelector('.key-x')){
      const x=document.createElement('button');x.type='button';x.className='key-x';x.textContent='✕';x.title='شيل هالدولة';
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
