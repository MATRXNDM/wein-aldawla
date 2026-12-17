// C1 adds only a small catalogue at startup. Geometry is requested on approach or selection.
const lazyCountries=new Map(), lazyRequests=new Map();
const lazyControllers=new Map(), lazyUsed=new Map();
const failedLazyCountries=new Set();
const countryReleases=new Map();
const lazyWanted=new Set();
const LAZY_LIMIT=4;
let lazyTail=Promise.resolve(), lazyPinned=null;
const lazyCountryCodes=new Set(["AGO","BEN","BWA","BFA","BDI","CPV","CMR","CAF","COG","COD","CIV","GNQ","SWZ","GAB","GMB","GHA","GIN","GNB","KEN","LSO","LBR","MDG","MWI","MUS","MOZ","NAM","NGA","RWA","STP","SEN","SYC","SLE","ZAF","TZA","TGO","UGA","ZMB","ZWE","ATG","ARG","BHS","BRB","BLZ","BOL","BRA","CAN","CHL","COL","CRI","CUB","DMA","DOM","ECU","SLV","GRD","GTM","GUY","HTI","HND","JAM","MEX","NIC","PAN","PRY","PER","KNA","LCA","VCT","SUR","TTO","USA","URY","VEN","AUS","FJI","KIR","MHL","FSM","NRU","NZL","PLW","PNG","WSM","SLB","TON","TUV","VUT","ALB","AND","AUT","BLR","BEL","BIH","BGR","HRV","CZE","DNK","EST","FIN","FRA","DEU","GRC","HUN","ISL","IRL","ITA","LVA","LIE","LTU","LUX","MLT","MDA","MCO","MNE","NLD","MKD","NOR","POL","PRT","ROU","RUS","SMR","SRB","SVK","SVN","ESP","SWE","CHE","UKR","GBR","VAT","XKX","AFG","ARM","AZE","BGD","BTN","BRN","KHM","CHN","GEO","IND","IDN","JPN","KAZ","PRK","KOR","KGZ","LAO","MYS","MDV","MNG","MMR","NPL","PAK","PHL","SGP","LKA","TJK","THA","TLS","TKM","UZB","VNM","TWN",'DZA','COM','DJI','LBY','MAR','MRT','SOM','SDN','TUN','TUR','IRN','CYP','ETH','ERI','SSD','TCD','NER','MLI']);
const isLazyVisit=key=>lazyCountryCodes.has(key.split(':')[0]);
let lazyReady=false, lazyCheck=-Infinity, countryChoice=0;
const lazyStatus=document.createElement('p'); lazyStatus.setAttribute('role','status');
$('country-picker').after(lazyStatus);
const lazyName=p=>p.ar+(p.arMissing?' *':'');
function refreshCountryDestinations() {
  const list=$('destinations'); list.replaceChildren(); appendRegionDestinations(list,countryRegions.get($('country-picker').value)||[]);
  const buttons=new Map([...list.children].filter(b=>b.dataset.region).map(b=>[b.dataset.region,b]));
  for(const f of REG) {
    const button=buttons.get(f.properties.key);
    if(button) button.textContent=(visitedRegions.has(f.properties.key)?'✓ ':'')+lazyName(f.properties);
  }
  filterCountryDestinations();
}
async function ensureCountry(iso) {
  if(countryReleases.has(iso))await countryReleases.get(iso);
  if(!countrySelected(iso))throw new DOMException('Country not selected','AbortError');
  if(!lazyCountries.has(iso)) throw Error('Unknown country');
  if(lazyRequests.has(iso)){
    const pending=lazyRequests.get(iso);
    if(lazyControllers.get(iso)?.signal.aborted)return pending.catch(()=>{}).then(()=>ensureCountry(iso));
    return pending;
  }
  if(countryRegions.has(iso)){lazyUsed.set(iso,performance.now());return countryRegions.get(iso);}
  const controller=new AbortController();lazyControllers.set(iso,controller);
  const request=lazyTail.catch(()=>{}).then(async()=>{
    if(controller.signal.aborted||!countrySelected(iso))throw new DOMException('Cancelled','AbortError');
    await evictLazyCountries(iso);
    if(controller.signal.aborted)throw new DOMException('Cancelled','AbortError');
    const data=await loadCountryOverview(iso,controller.signal);
    if(!data.features?.length || data.features.some(f=>f.properties.iso!==iso || !data.colors[f.properties.key])) throw Error('Invalid country data');
    // One small region per step; worker retains the full-resolution spatial index.
    const features=[];
    try {
      await eachSlice(data.features,f=>{
        f.overview=true;f.color=Cesium.Color.fromCssColorString(data.colors[f.properties.key]);f.borders=[];
        regionLabel(f,data.colors[f.properties.key]);
        features.push(f); queueRegionGeometry(f);registerRegionLocation(f);
        if(!searchEntries.some(e=>e.key===f.properties.key))searchEntries.push({iso,key:f.properties.key,ar:lazyName(f.properties),en:f.properties.en,c:f.center,kind:'محافظة',text:searchText(f.properties.ar+' '+f.properties.en)});
      },controller.signal);
      if(typeof countryNameLabel==='function')countryNameLabel(iso,lazyCountries.get(iso)?.bb,COUNTRY[iso]);
      await loadFullGeometry(iso,controller.signal);
      if(controller.signal.aborted)throw new DOMException('Cancelled','AbortError');
    if(!countrySelected(iso))throw new DOMException('Country not selected','AbortError');
    REG.push(...features);countryRegions.set(iso,features);
    // City and transport files are optional. A missing file must never
    // evict already usable country and province geometry.
    try{
      if(typeof loadSelectedCities==='function'&&prefs.citiesLayer&&cityOn(iso))await loadSelectedCities(iso,controller.signal);
      else if(typeof loadSelectedPlaces==='function')await loadSelectedPlaces(iso,controller.signal);
    }catch(err){
      if(err.name==='AbortError')throw err;
      console.warn('Some places unavailable for',iso);
    }
    refreshCountryDestinations();renderVisits();
    lazyUsed.set(iso,performance.now());labelCursor=0;labelScan=-Infinity;
    return features;
    }catch(err){await releaseSelectedCountry(iso);throw err;}
  });
  lazyTail=request;
  lazyRequests.set(iso,request);
  failedLazyCountries.delete(iso);
  try { return await request; }
  catch(err){if(err.name!=='AbortError')failedLazyCountries.add(iso);throw err;}
  finally { lazyRequests.delete(iso);lazyControllers.delete(iso); }
}
async function removeCountryLabels(iso){
  unregisterRegionLocation(iso);
  const labels=countryLabels.get(iso)||[];countryLabels.delete(iso);
  await eachSlice(labels,removePlaceLabel);
  activeLabels=activeLabels.filter(L=>!L.removed);labelCandidates=labelCandidates.filter(L=>!L.removed);
}
function releaseSelectedCountry(iso){
  if(countryReleases.has(iso))return countryReleases.get(iso);
  const release=(async()=>{
    countryRegions.delete(iso);lazyUsed.delete(iso);dropFullGeometry(iso);
    REG=REG.filter(f=>f.properties.iso!==iso);
    await releaseCountryGeometry(iso);await removeCountryLabels(iso);
    if(typeof unloadSelectedPlaces==='function')await unloadSelectedPlaces(iso);
    if(cardRegion?.properties.iso===iso)showRegionCard(null);
    if(minimapCountry===iso){minimapCountry=null;miniPaths=[];mapProject=null;}
  })();
  countryReleases.set(iso,release);release.finally(()=>countryReleases.delete(iso)).catch(()=>{});return release;
}
async function evictLazyCountries(incoming){
  const loaded=[...countryRegions.keys()].filter(iso=>lazyCountries.has(iso));
  loaded.sort((a,b)=>Number(lazyWanted.has(a))-Number(lazyWanted.has(b))||(lazyUsed.get(a)||0)-(lazyUsed.get(b)||0));
  for(const iso of loaded){
    const count=[...countryRegions.keys()].filter(c=>lazyCountries.has(c)).length;
    const far=!countryNear(lazyCountries.get(iso).bb,st.lon,st.lat),selected=countrySelected(iso);
    if(selected&&(iso===incoming || iso===here.reg?.properties.iso || iso===lazyPinned))continue;
    if(selected&&count<=(incoming?LAZY_LIMIT-1:LAZY_LIMIT)&&(!far||performance.now()-(lazyUsed.get(iso)||0)<15000))continue;
    await releaseSelectedCountry(iso);
  }
}
async function selectLazyCountry(fly=false) {
  const iso=$('country-picker').value, choice=++countryChoice;
  if(!iso) return;
  if(!countrySelected(iso)){
    lazyStatus.textContent='هالدولة مو معلّمة صح؛ فعّلها من الإعدادات لتشوف حدودها وأساميها.';
    if(fly){const row=lazyCountries.get(iso);if(row?.center){try{localStorage.setItem('drone-country',iso);}catch(_){}flyTo({lon:row.center[0],lat:row.center[1],h:3000});}}
    return;
  }
  lazyPinned=iso;
  for(const [code,c] of lazyControllers)if(code!==iso)c.abort();
  filterCountryDestinations(); lazyStatus.textContent=countryRegions.has(iso)?'':'عم نحمّل محافظات هالدولة…';
  try {
    const features=await ensureCountry(iso);
    if(choice!==countryChoice || $('country-picker').value!==iso) return;
    lazyStatus.textContent='';refreshCountryDestinations(); filterCountryDestinations();
    if(fly) { const landing=countryLanding(features);if(!landing)return;const [lon,lat]=landing;rememberCountry(iso); flyTo({lon,lat,h:3000}); }
  } catch(err) {
    if(err.name==='AbortError')return;
    console.warn('Country unavailable:',iso,err);
    if(choice===countryChoice) lazyStatus.textContent='ما قدرنا نحمّل المحافظات؛ اختار الدولة أو اضغط طير لتجرّب كمان مرة.';
  }
}
let countryCatalogue=[];
async function loadStartCountry(iso){
 for(let attempt=0;attempt<3;attempt++){
  try{await ensureCountry(iso);rememberCountry(iso);return;}
  catch(err){if(err.name==='AbortError'||!countrySelected(iso))return;console.warn('Start country retry:',iso,err);await new Promise(r=>setTimeout(r,2000*(attempt+1)));}
 }
 lazyStatus.textContent='ما قدرنا نحمّل محافظات الدولة؛ طفّي الصح عنها بالإعدادات ورجّعه لتجرّب كمان مرة.';
}
initNavigation=async function(){
 let response;
 for(let attempt=0;;attempt++){
  try{response=await fetch('selection-data/index.json');if(response.ok)break;throw Error('Country catalogue unavailable');}
  catch(err){if(attempt>=3)throw err;await new Promise(r=>setTimeout(r,1500*(attempt+1)));}   // a slow or busy local server: try again
 }
 const rows=await response.json();await whenVisible();countryCatalogue=rows;
 for(const row of rows){lazyCountries.set(row.iso,row);COUNTRY[row.iso]=row.name;}
 let saved=null;try{saved=localStorage.getItem('drone-country');}catch(_){}
 const start=lazyCountries.has(saved)?saved:'PSE';
 if(!selectionRestored){selectedCountries.add(start);persistSelection();}
 renderCountryPicker(rows);$('country-picker').value=start;pickerChoice=start;
 $('country-picker').onchange=()=>selectLazyCountry();$('country-fly').onclick=()=>selectLazyCountry(true);
 renderSelectionList();lazyReady=true;
 // The first country loads in the background: missions, visits and the rest start even if it fails.
 if(countrySelected(start)&&!prefs.hideAll)loadStartCountry(start);
 else $('place').textContent='علّم الدولة من الإعدادات لتشوف أساميها';
 if(saved&&lazyCountries.has(saved)){const c=lazyCountries.get(saved).center;flyTo({lon:c[0],lat:c[1],h:3000});}
};
const baseRegionVisibility=updateRegionVisibility;
updateRegionVisibility=function(now) {
  if(document.hidden)return;
  // Entity creation runs between frames, never in the camera/render callback.
  scheduleRegionWork(now,baseRegionVisibility);
  if(!lazyReady || flight || prefs.hideAll || now-lazyCheck<1000) return;
  lazyCheck=now;
  if(lazyPinned && here.reg?.properties.iso===lazyPinned)lazyPinned=null;
  for(const [iso,c] of lazyControllers)if(!countrySelected(iso)||(iso!==lazyPinned&&!countryNear(lazyCountries.get(iso).bb,st.lon,st.lat)))c.abort();
  if(lazyRequests.size)return;
  evictLazyCountries().catch(err=>console.warn('Country release:',err));
  const distance=c=>{
    const [x0,y0,x1,y1]=c.bb,x=Math.max(x0,Math.min(x1,st.lon)),y=Math.max(y0,Math.min(y1,st.lat));
    return Math.hypot(x-st.lon,y-st.lat)+.001*Math.hypot((x0+x1)/2-st.lon,(y0+y1)/2-st.lat);
  };
  const candidates=[...lazyCountries.values()].filter(c=>countrySelected(c.iso)&&countryNear(c.bb,st.lon,st.lat));
  candidates.sort((a,b)=>distance(a)-distance(b));
  lazyWanted.clear();
  for(const iso of [lazyPinned,here.reg?.properties.iso])if(countrySelected(iso)&&lazyCountries.has(iso))lazyWanted.add(iso);
  for(const c of candidates){if(lazyWanted.size>=LAZY_LIMIT)break;lazyWanted.add(c.iso);}
  const row=candidates.find(c=>lazyWanted.has(c.iso)&&!countryRegions.has(c.iso)&&now>=(c.retryAt||0));
  if(row) ensureCountry(row.iso).catch(err=>{if(err.name==='AbortError')return;row.retryAt=now+30000;console.warn('Nearby country unavailable:',row.iso,err);});
};
const lazyLegend=document.createElement('p'); lazyLegend.textContent='* الاسم العربي مو متوفّر بالمصدر؛ معروض اسم المصدر. بس الدول المعلّمة صح بالإعدادات بتتحمّل؛ الطيران لدولة ما بيعلّمها لحاله.';
$('help-panel').append(lazyLegend);
