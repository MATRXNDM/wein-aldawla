// Search (owner, 30 Nov). One "🔍 بحث" panel replaces تنقّل and the settings country list:
//  - type a country (Arabic/English) or a continent (أفريقيا, Asia...) -> list; pick one -> it is ticked (green),
//    shown in the top-left box (✕ removes it), the list folds into the picked name with "✈ طير لـ…";
//  - under it, every governorate of that country (▸ opens its cities), with a filter box; click = fly there;
//  - "−" beside a governorate / city hides its borders and name ("+" brings it back); "− الكل" hides every
//    governorate of every ticked country, so single ones can be brought back, even from different countries.
// Also trims the tool bar: Home, ?, old search, وين أنا، photo, info and تنقّل buttons are hidden (keys still work).
(function(){
// Top division name per country, as in the main game (src/atlas/template.html GOV_WORD).
const GOV_WORD={SAU:'منطقة',QAT:'بلدية',ARE:'إمارة',ISR:'قضاء'};
const CONTINENTS={af:['أفريقيا','Africa'],as:['آسيا','Asia'],eu:['أوروبا','Europe'],na:['أمريكا الشمالية','North America'],
 sa:['أمريكا الجنوبية','South America'],oc:['أوقيانوسيا','Oceania']};
const EXTRA={oc:['أستراليا','Australia'],na:['أمريكا','America'],sa:['أمريكا','America']};
let meta={},current=null,decorate=()=>{};const openGov=new Set();
fetch('selection-data/country-meta.json').then(r=>r.ok?r.json():{}).then(j=>{meta=j;renderCountries();}).catch(()=>{});

const panel=document.createElement('section');panel.id='find-panel';panel.className='box panel';panel.hidden=true;
panel.setAttribute('aria-label','بحث');
panel.innerHTML='<h2>بحث</h2><button data-close>سكّر</button>'+
 '<label for="find-country">دوّر على الدولة أو القارة (عربي أو إنجليزي)</label><input id="find-country" type="search" autocomplete="off" placeholder="مثلاً: السعودية، France، أفريقيا">'+
 '<div id="find-country-results" class="find-results"></div>'+
 '<div id="find-inside" hidden><button id="find-fly" class="find-fly"></button>'+
 '<div class="find-all"><button id="find-hide-all" title="خبّي حدود وأسامي كل المحافظات بكل الدول المختارة">− الكل</button><button id="find-show-all" title="رجّع كل المحافظات والمدن">+ رجّع الكل</button></div>'+
 '<label for="find-place" id="find-place-label"></label><input id="find-place" type="search" autocomplete="off" placeholder="فلتر: اسم المدينة أو المحافظة">'+
 '<p id="find-place-status" role="status"></p><div id="find-place-results" class="find-list"></div></div>';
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

const $f=id=>document.getElementById(id);
const nameOf=iso=>(typeof COUNTRY==='object'&&COUNTRY[iso])||countryCatalogue.find(r=>r.iso===iso)?.name||iso;
const norm=s=>searchText(String(s||''));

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
  for(const [code,names] of Object.entries(CONTINENTS)){
    const words=[...names,...(EXTRA[code]||[])].map(norm);
    if(q.length<3||!words.some(w=>w.startsWith(q)))continue;
    const h=document.createElement('h3');h.textContent=names[0]+' · '+names[1];box.append(h);
    rows.filter(r=>meta[r.iso]?.continents.includes(code)).sort((a,b)=>nameOf(a.iso).localeCompare(nameOf(b.iso),'ar'))
      .forEach(r=>{box.append(countryButton(r));shown.add(r.iso);});
  }
  const hits=rows.filter(r=>!shown.has(r.iso)&&norm(nameOf(r.iso)+' '+(meta[r.iso]?.en||'')+' '+r.iso).includes(q)).slice(0,30);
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
  const gov=await askYesNo('بدّك تبيّن حدود محافظات '+nameOf(iso)+'؟');
  const city=await askYesNo('بدّك تبيّن مدن '+nameOf(iso)+'؟');
  setCountryLayers(iso,gov,city);
  if(city&&countrySelected(iso)&&typeof loadSelectedCities==='function')loadSelectedCities(iso).catch(()=>{});
}
async function pickCountry(iso){
  if(!countrySelected(iso)){await askCountryLayers(iso);setCountrySelected(iso,true);}
  current=iso;openGov.clear();
  $f('find-country').value=nameOf(iso);$f('find-place').value='';
  renderCountries();showInside();
}
function flyToCountry(iso){
  const row=countryCatalogue.find(r=>r.iso===iso),bb=row?.bb;if(!row?.center&&!bb)return;
  // The middle of the country's box (its stored centre can sit off to one side, e.g. Saudi Arabia).
  const c=bb&&bb[2]-bb[0]<180?[(bb[0]+bb[2])/2,(bb[1]+bb[3])/2]:row.center;
  const km=bb?Math.max((bb[2]-bb[0])*111*Math.cos(c[1]*Math.PI/180),(bb[3]-bb[1])*111):300;
  // Look almost straight down from high up, so the whole country is in view, not the horizon.
  flyTo({lon:c[0],lat:c[1]-(bb?(bb[3]-bb[1])*.25:0),h:Math.min(2500000,Math.max(60000,km*750)),look:-1.25});
}

// --- inside the picked country ---
function showInside(){
  const wrap=$f('find-inside');wrap.hidden=!current;if(!current)return;
  $f('find-fly').textContent='✈ طير لـ'+nameOf(current);
  $f('find-place-label').textContent='جوّا '+nameOf(current)+': كبسة على الاسم بتطيّرك لعنده · − بيخبّي حدوده واسمه';
  renderPlaces();
}
function citiesOf(iso){   // governorate key -> [{name,en,c,key}]
  const by=new Map(),add=(gov,t)=>{if(!by.has(gov))by.set(gov,[]);by.get(gov).push(t);};
  for(const f of CITY){const p=f.properties;if(placeCountry(p)!==iso||!p.c)continue;add(p.region,{name:p.ar||p.en,en:p.en,c:p.anchor||p.c,key:p.key||p.region+'~'+p.en});}
  const pd=selectedPlaceData.get?.(iso);
  if(pd)for(const p of pd.places)if(p.kind==='city'&&p.wikidata)add(p.region,{name:p.ar||p.en,en:p.en,c:p.c,key:'point:'+p.wikidata});
  for(const list of by.values())list.sort((a,b)=>a.name.localeCompare(b.name,'ar'));
  return by;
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
  b.onclick=()=>flyTo({lon:c[0],lat:c[1],h:cls==='gov'?45000:tourHeight(c[0],c[1])+3000});
  r.append(b,pmButton(key,parentKey));if(opener)r.prepend(opener);return r;
}
function renderPlaces(){
  if(!current)return;
  decorate();   // keep the − / + of the top-left box in step
  const box=$f('find-place-results'),status=$f('find-place-status'),keep=box.scrollTop;box.replaceChildren();
  // Names cached by the side box (selection-ui.js): they stay after a far country's map data is released.
  cacheKeyNames(current);
  const govs=keyNames.get(current)?.govs||[];
  if(!govs.length){
    if(countrySelected(current)&&!countryRegions.has(current))ensureCountry(current).catch(()=>{});
    status.textContent=countrySelected(current)?'عم نحمّل محافظات ومدن '+nameOf(current)+'…':'';return;}
  status.textContent='';
  const q=norm($f('find-place').value);
  const last=(list,parent)=>[...list.filter(x=>!regionHidden(x.key,parent)),...list.filter(x=>regionHidden(x.key,parent))];   // hidden ones at the bottom
  for(const g of last(govs)){
    const P={key:g.key,en:g.en},gName=g.ar,list=g.cities,f={center:g.c};
    const govHit=!q||norm(gName+' '+P.en).includes(q),cityHits=q?list.filter(t=>norm(t.name+' '+t.en).includes(q)):list;
    if(q&&!govHit&&!cityHits.length)continue;
    let opener=null;
    if(list.length){opener=document.createElement('button');opener.className='find-open';const open=openGov.has(P.key)||(q&&cityHits.length);
      opener.textContent=open?'▾':'▸';opener.title='مدن '+gName;opener.onclick=()=>{openGov.has(P.key)?openGov.delete(P.key):openGov.add(P.key);renderPlaces();};}
    box.append(row('gov',gName,P.en,GOV_WORD[current]||'محافظة',P.key,null,f.center,opener));
    if(openGov.has(P.key)||(q&&cityHits.length))for(const t of last(cityHits,null))box.append(row('city',t.name,t.en,'مدينة',t.key,P.key,t.c));
  }
  if(!box.children.length)status.textContent='ما لقينا هالاسم جوّا '+nameOf(current)+'.';
  box.scrollTop=keep;
}
$f('find-country').oninput=()=>{current=null;$f('find-inside').hidden=true;renderCountries();};
// Enter picks the first country in the list (e.g. type إسرائيل, press Enter).
$f('find-country').onkeydown=e=>{if(e.key!=='Enter')return;e.preventDefault();if(current)return;renderCountries();$f('find-country-results').querySelector('button')?.click();};
$f('find-place').oninput=renderPlaces;
$f('find-fly').onclick=()=>{if(current)flyToCountry(current);};
$f('find-hide-all').onclick=()=>{
  const keys=[];for(const [iso,feats] of countryRegions)if(countrySelected(iso))for(const f of feats)keys.push(f.properties.key);
  setRegionsHidden(keys,true);renderPlaces();
};
$f('find-show-all').onclick=()=>{setRegionsHidden([...hiddenRegions],false);renderPlaces();};
// A newly ticked country's governorates and cities arrive in the background: refresh while the panel is open.
let lastSig='';
setInterval(()=>{if(panel.hidden||!current)return;const sig=(countryRegions.get(current)||[]).length+'/'+CITY.length;if(sig!==lastSig){lastSig=sig;renderPlaces();}},1000);

function openFind(){togglePanel('find-panel');if(!panel.hidden){renderCountries();showInside();setTimeout(()=>$f('find-country').focus(),0);}}
const btn=document.createElement('button');btn.textContent='🔍 بحث';btn.title='بحث عن دولة أو قارة، وجوّاها عن مدينة أو محافظة — / أو T';btn.onclick=openFind;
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
