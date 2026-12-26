// Owns map loading, place labels, building tints and location borders/toasts.
// Definitions only: flight.js starts loading after every helper is ready.
// Cesium asks for the height under the camera on every frame and opens every tile near
// the ray for it: a third of the frame time low over a city. Use the attack ray (tile
// boxes first, nearest surface), and answer again from memory while barely moving.
function quickGroundHeight(tileset){
  const slow=tileset.getHeight;
  if(typeof slow!=='function'||typeof AttackWorld==='undefined'||!AttackWorld.height)return;
  let lon=NaN,lat=NaN,at=-Infinity,last;
  tileset.getHeight=function(place,scene3d){
    if(!this._selectedTiles?.length)return slow.call(this,place,scene3d);
    const now=performance.now();
    if(now-at<150&&Math.abs(place.latitude-lat)<1.6e-7&&Math.abs(place.longitude-lon)<1.6e-7)return last;   // 1 m
    const h=AttackWorld.solid({lon:Cesium.Math.toDegrees(place.longitude),lat:Cesium.Math.toDegrees(place.latitude),h:8000});
    lon=place.longitude;lat=place.latitude;at=now;last=h;
    return h;
  };
}
async function loadMapData() {
  await whenVisible();
  if (typeof window.CESIUM_TOKEN !== 'string' || !window.CESIUM_TOKEN.trim()) {
    showLoadFailure('مفتاح الخريطة مو موجود؛ ما قدرنا نحمّل المنظر.'); return;
  }
  try { tiles = await Cesium.createGooglePhotorealistic3DTileset(); }
  catch (err) {
    showLoadFailure('ما قدرنا نحمّل بلاطات الخريطة؛ تأكّد من الاتصال وصلاحية مفتاح الخريطة وحدّث الصفحة.');
    throw err;
  }
  await whenVisible();
  // a bit less detail far away and fewer tile requests: much smoother flight, the view stays sharp up close
  tiles.maximumScreenSpaceError = 24;
  tiles.dynamicScreenSpaceError = false;
  tiles.dynamicScreenSpaceErrorFactor = 10;   // default 24 melts the tiles toward the horizon when flying low
  tiles.foveatedScreenSpaceError = true;
  tiles.foveatedConeSize = 0.3;
  tiles.foveatedTimeDelay = 0.6;   // edge tiles wait until the camera settles (default 0.2 s)   // the priority cone covers the ground under the drone, not just the screen centre
  // Phones and tablets have less bandwidth: skip tiles the camera is racing past (desktop keeps them).
  tiles.cullRequestsWhileMoving = matchMedia('(pointer: coarse)').matches;
  tiles.cullRequestsWhileMovingMultiplier = 120;
  tiles.preloadFlightDestinations = true;   // a jump (search, tour) starts loading the place it lands on
  tiles.preloadWhenHidden = false;
  // Places already seen this session stay in memory and are not downloaded again. 512 MB on computers
  // (23 Dec: 1 GB grew to several GB of real memory and Windows ran out on the owner's 16 GB laptop); phones and tablets get less (1.25 GB is more than iPad Safari can hold safely).
  const smallDevice = matchMedia('(pointer: coarse)').matches, phoneSize = smallDevice && Math.min(screen.width, screen.height) < 600;
  // 11 Dec: 400 MB on the iPad still closed the page after ~20 s of flying; after a sudden close (lowMemory) even less.
  tiles.cacheBytes = (phoneSize ? (lowMemory ? 128 : 192) : smallDevice ? (lowMemory ? 160 : 256) : 512) * 1024 * 1024;
  tiles.maximumCacheOverflowBytes = (smallDevice ? 32 : 128) * 1024 * 1024;
  quickGroundHeight(tiles);
  scene.primitives.add(tiles);
  if (typeof addLocalModels === 'function') addLocalModels();   // our Blender areas (local-models.js)
  // Each failure is kept (without keys) for the «فحص الخريطة» section in the settings (screen-parts.js).
  window.mapFailures = [];
  tiles.tileFailed.addEventListener(e => {
    const msg=String(e?.message||'').replace(/https?:\/\/\S+|[?&#](?:key|token|session|access_token)=\S+|[a-z0-9._-]{40,}/gi,'…').slice(0,160);
    let host='';try{host=new URL(e?.url).hostname;}catch(_){}
    mapFailures.push({time:new Date().toLocaleTimeString('ar'),msg,url:host});
    if (mapFailures.length > 20) mapFailures.shift();
    showLoadFailure('في أجزاء من الخريطة ما تحمّلت؛ تأكّد من الاتصال وصلاحية المفتاح. رح نكمّل بالأجزاء المتاحة. (السبب بالإعدادات ← فحص الخريطة)');
    clearTimeout(window.mapFailureHide);   // a partial failure: the notice goes away by itself
    window.mapFailureHide = setTimeout(() => { if (typeof loadNotice !== 'undefined') loadNotice.hidden = true; }, 12000);
  });
  // Reveal only after selected tile content has reached a completed render.
  let tileSeen = false;
  const stopTileWatch = tiles.tileVisible.addEventListener(tile => { if (tile.content) tileSeen = true; });
  const stopRenderWatch = scene.postRender.addEventListener(() => {
    if (document.hidden || !tileSeen) return;
    $('loading').classList.add('done'); stopTileWatch(); stopRenderWatch();
    showFirstHelp();
  });
  if (OPT.has("bare")) return;
  await initNavigation();
  initVisitInfo();initMissions();
}

// Index once; location checks and white borders visit only the current governorate.
const selectedPlaceData=new Map(),selectedCityLoads=new Map(),selectedCityReady=new Set();
const cityLoadFailures=new Set(),cityOutlinesReady=new Set();
let cityDataTail=Promise.resolve();
async function loadSelectedPlaces(iso,signal){
 const row=lazyCountries.get(iso);if(!row?.placesFile||!countrySelected(iso))return;
 if((row.pointLayer||iso==='USA')&&(!prefs.citiesLayer||!cityOn(iso)))return;
 if(selectedPlaceData.get(iso)?.baseReady)return;
 const response=await fetch(row.placesFile,{signal});if(!response.ok)throw Error('Places unavailable');
 const data=await response.json();
 if(signal?.aborted||!countrySelected(iso))throw new DOMException('Cancelled','AbortError');
 await labelPoints(iso,data.places.concat(data.transport),signal);
 const old=selectedPlaceData.get(iso);
 if(old?.centresReady){data.places.push(...old.places);data.centresReady=true;}
 data.baseReady=true;selectedPlaceData.set(iso,data);
 if(!OPT.has('noofficial'))await eachSlice(data.official,o=>{
  if(!countrySelected(iso))return;
  const col=Cesium.Color.fromCssColorString(o.kind==='embassy'?'#3d8bff':'#f2b233');
  const L=addPlaceLabel({iso,p:o,text:sourcePlaceName(o),className:'plabel tp '+(o.kind==='embassy'?'emb':'gov'),pos:null,max:3500,near:0});
  if(L)OFFICIAL.push({o,col,L,done:false});
 },signal);
 await refreshSelectedSearch();
}
function labelPoints(iso,points,signal){
 const icons={airport:'✈',port:'⚓',train:'🚆'};
 return eachSlice(points,p=>{
  if(!countrySelected(iso))return;
  const name=sourcePlaceName(p);if(!name)return;
  const icon=icons[p.kind];
  addPlaceLabel({iso,p,bg:p.kind==='city'&&p.region?cityNameBackground(p.region):undefined,
   text:icon?icon+' '+name:name,className:'plabel '+(icon?'tp '+p.kind:'big'),
   pos:Cesium.Cartesian3.fromDegrees(p.c[0],p.c[1],700),max:50000});
 },signal);
}
async function addCityCentres(iso,file,signal){
 if(selectedPlaceData.get(iso)?.centresReady)return;
 const response=await fetch(file,{signal});if(!response.ok)throw Error('City centres unavailable');
 const {places}=await response.json();
 if(signal.aborted||!countrySelected(iso))throw new DOMException('Cancelled','AbortError');
 await labelPoints(iso,places,signal);
 const data=selectedPlaceData.get(iso)||{places:[],transport:[],official:[]};
 data.places.push(...places);data.centresReady=true;
 selectedPlaceData.set(iso,data);
}
async function loadSelectedCities(iso,signal){
 if(!countrySelected(iso)||!prefs.citiesLayer||!cityOn(iso)||selectedCityReady.has(iso))return;
 if(selectedCityLoads.has(iso))return selectedCityLoads.get(iso).promise;
 const controller=new AbortController(),abort=()=>controller.abort();signal?.addEventListener('abort',abort,{once:true});
 const promise=cityDataTail.catch(()=>{}).then(async()=>{
  const row=lazyCountries.get(iso);
  cityLoadFailures.delete(iso);
  let failed=null;
  const attempt=async fn=>{
   try{await fn();}catch(err){
    if(err.name==='AbortError'||controller.signal.aborted)throw err;
    failed=err;
   }
  };
  if(row?.placesFile)await attempt(()=>loadSelectedPlaces(iso,controller.signal));
  if(row?.extraPlacesFile)await attempt(()=>addCityCentres(iso,row.extraPlacesFile,controller.signal));
  if(row?.cityFiles?.length&&!cityOutlinesReady.has(iso))await attempt(()=>addCityOutlines(iso,row,controller.signal));
  if(!countrySelected(iso)||controller.signal.aborted)throw new DOMException('Cancelled','AbortError');
  if(row?.extraPlacesFile||row?.cityFiles?.length)await refreshSelectedSearch();
  labelScan=borderQueryTime=-Infinity;
  if(failed){cityLoadFailures.add(iso);throw failed;}
  selectedCityReady.add(iso);
 });
 cityDataTail=promise;
 selectedCityLoads.set(iso,{controller,promise});
 try{return await promise;}finally{signal?.removeEventListener('abort',abort);selectedCityLoads.delete(iso);}
}
async function addCityOutlines(iso,row,signal){
  const features=[];
  for(const url of row.cityFiles){
   if(!countrySelected(iso)||signal.aborted)throw new DOMException('Cancelled','AbortError');
   const response=await fetch(url,{signal});if(!response.ok)throw Error('Cities unavailable');
   features.push(...(await response.json()).features);await new Promise(resolve=>setTimeout(resolve,0));
  }
  if(!countrySelected(iso)||signal.aborted)throw new DOMException('Cancelled','AbortError');
  await workerGeometry('cities',{iso,features}).catch(()=>{});
  await eachSlice(features,f=>{
   if(!countrySelected(iso))return;
   f.bb=bboxOf(f.geometry);const p=f.properties,key=p.region;
   if(!citiesByRegion.has(key))citiesByRegion.set(key,[]);citiesByRegion.get(key).push(f);CITY.push(f);
   const name=sourcePlaceName(p);if(name)addPlaceLabel({iso,p:{...p,kind:'city'},text:name,className:'plabel big',bg:cityNameBackground(p.region||p.gov),pos:Cesium.Cartesian3.fromDegrees(...(p.anchor||p.c),700),max:50000});   // anchor: the town itself (make-city-anchors.mjs)
  },signal);
  if(countrySelected(iso)){cityOutlinesReady.add(iso);cityLocationIndexes.clear();invalidatePlaceLookup();}
}
async function refreshSelectedSearch(){
 const data=[...selectedPlaceData].filter(([iso])=>countrySelected(iso)).map(([,data])=>data);
 await initSearch(data.flatMap(d=>d.places),data.flatMap(d=>d.official),data.flatMap(d=>d.transport),true);
}
async function unloadSelectedPlaces(iso){
 invalidatePlaceLookup();
 cityOutlinesReady.delete(iso);cityLoadFailures.delete(iso);
 selectedCityLoads.get(iso)?.controller.abort();selectedCityReady.delete(iso);selectedPlaceData.delete(iso);
 CITY=CITY.filter(f=>placeCountry(f.properties)!==iso);
 for(const key of citiesByRegion.keys())if(key.startsWith(iso+':')){citiesByRegion.delete(key);cityLocationIndexes.delete(key);}
 await eachSlice(OFFICIAL.filter(b=>placeCountry(b.o)===iso),b=>{if(b.entity)viewer.entities.remove(b.entity);if(b.glow)viewer.entities.remove(b.glow);});
 OFFICIAL=OFFICIAL.filter(b=>placeCountry(b.o)!==iso);await refreshSelectedSearch();
}
const citiesByRegion = new Map();
const regionLocationIndex={grid:new Map(),last:null}, cityLocationIndexes=new Map();
const regionByKey=new Map();
let placeRequest=0, placePending=false;
let locatedLon=NaN,locatedLat=NaN,locatedCount=-1,locatedUntil=0;
function invalidatePlaceLookup(){
  placeRequest++;locatedUntil=0;
}
function registerRegionLocation(f){
  invalidatePlaceLookup();
  regionByKey.set(f.properties.key,f);
  const index=DroneGeo.index([f]);
  for(const [key,entries] of index.grid){if(!regionLocationIndex.grid.has(key))regionLocationIndex.grid.set(key,[]);regionLocationIndex.grid.get(key).push(...entries);}
}
function unregisterRegionLocation(iso){
  invalidatePlaceLookup();
  regionLocationIndex.last=null;
  for(const [key,entries] of regionLocationIndex.grid){const kept=entries.filter(e=>e.f.properties.iso!==iso);if(kept.length)regionLocationIndex.grid.set(key,kept);else regionLocationIndex.grid.delete(key);}
  for(const [key,f] of regionByKey)if(f.properties.iso===iso)regionByKey.delete(key);
}
function initCityData(original, additional, incremental=false) {
  invalidatePlaceLookup();
  CITY = original.concat(additional);
  citiesByRegion.clear();
  const add=f=>{
    f.bb = bboxOf(f.geometry);
    const key = f.properties.region;
    if (!citiesByRegion.has(key)) citiesByRegion.set(key, []);
    citiesByRegion.get(key).push(f);
  };
  if(incremental)return eachSlice(CITY,add);
  CITY.forEach(add);
}

// a border as a plain line at the city's ground height, drawn through hills too (lines glued to the 3D tiles were too heavy)
function cityGround(f) {
  const c = f.properties.c, g = tiles && tiles.getHeight(Cesium.Cartographic.fromDegrees(c[0], c[1]), scene);
  return (Number.isFinite(g) && g > -450 && g < 2850) ? g : ground;
}
function lineAt(coords, h, color, width) {
  const a = []; coords.forEach(p => a.push(p[0], p[1], h + 30));
  return { positions: Cesium.Cartesian3.fromDegreesArrayHeights(a), width, material: color, arcType: Cesium.ArcType.NONE };
}
// paint official buildings near the drone: a short volume from just under its ground to above its roof
let officialPaintCursor=0;
function paintNear() {
  if (!tiles) return;
  if (typeof updateOfficialGlow === "function") updateOfficialGlow();
  if (!prefs.officialNames || prefs.hideAll) return;
  for (let n=0;n<Math.min(8,OFFICIAL.length);n++) {
    const B=OFFICIAL[officialPaintCursor++%OFFICIAL.length];
    if (!countrySelected(placeCountry(B.o)) || B.done || Math.abs(B.o.c[0] - st.lon) > 0.04 || Math.abs(B.o.c[1] - st.lat) > 0.04) continue;
    let g = tiles.getHeight(Cesium.Cartographic.fromDegrees(B.o.c[0], B.o.c[1]), scene);
    // tiles not loaded yet: try again later; after a few tries use the ground under the drone (close by anyway)
    if (!Number.isFinite(g) || g < -450 || g > 2850) { if ((B.tries = (B.tries || 0) + 1) < 8) continue; g = ground; }
    B.done = true; B.groundHeight = g;
    B.L.pos = Cesium.Cartesian3.fromDegrees(B.o.c[0], B.o.c[1], g + 25);
    if (B.o.ring) B.entity = viewer.entities.add({ show: prefs.officialNames, polygon: { hierarchy: ring(B.o.ring), height: g - 60, extrudedHeight: g + 40,   /* the sample is the roof: reach down to the street */ material: B.col.withAlpha(0.6), classificationType: Cesium.ClassificationType.CESIUM_3D_TILE } });
  }
}

// City names take a background colour of their own per governorate: hues spaced by the golden angle,
// so neighbouring governorates never share one (the 7-colour border palette repeats).
const cityNameColors=new Map();
// Twelve clearly different, equally strong colours that all carry white text.
const CITY_NAME_PALETTE=['#873f47','#295779','#296348','#674978','#8a4f27','#196471','#864364','#74503e','#424c83','#716027','#39566b','#22665b'];
function cityNameBackground(key){
  if(!cityNameColors.has(key))cityNameColors.set(key,CITY_NAME_PALETTE[cityNameColors.size%CITY_NAME_PALETTE.length]);
  return cityNameColors.get(key);
}
// --- where am I: the city whose border holds the drone, else just the governorate ---
let cityBorderGeneration=0, regionCityGeneration=0;
function queueCityBorders(reg,city,localCities,regionChanged,cityChanged){
  // The shared source-border queue owns one white line per segment; no duplicate highlight.
  if(regionChanged){borderEpoch++;borderQueryTime=-Infinity;}
}
function updatePlace() {
  if(placePending||document.hidden||flight)return;
  const count=typeof countryRegions==='undefined'?0:countryRegions.size;
  // Do not cache a candidate during the border confirmation window. Exact
  // coordinates let even a tiny move across a boundary trigger a fresh lookup.
  if(pendingPlaceKey===null&&st.lon===locatedLon&&st.lat===locatedLat&&
      count===locatedCount&&performance.now()<locatedUntil)return;
  locatedUntil=0;
  const p=[st.lon,st.lat],request=++placeRequest;
  const accept=reg=>{
    if(request!==placeRequest||document.hidden||flight||Math.hypot(st.lon-p[0],st.lat-p[1])>.05)return;
    applyPlace(reg);
    if(st.lon===p[0]&&st.lat===p[1]&&pendingPlaceKey===null){
      locatedLon=p[0];locatedLat=p[1];locatedCount=count;locatedUntil=performance.now()+15000;
    }
  };
  if(typeof workerGeometry==='function'&&!geometryWorkerFailed){
    placePending=true;
    const countries=[...countryRegions.keys()].filter(countrySelected);
    workerGeometry('locate',{point:p,countries}).then(result=>{
      accept(result.ready ? regionByKey.get(result.key)||null : DroneGeo.locate(regionLocationIndex,p));
    },()=>accept(DroneGeo.locate(regionLocationIndex,p))).finally(()=>{placePending=false;});
    return;
  }
  accept(typeof DroneGeo==='undefined' ? (here.reg&&holds(here.reg,p)?here.reg:REG.find(f=>holds(f,p))||null) : DroneGeo.locate(regionLocationIndex,p));
}
let pendingPlaceKey=null,pendingPlaceSince=0;
function applyPlace(reg,immediate=false) {
  if(reg&&!countrySelected(reg.properties.iso))reg=null;
  const p=[st.lon,st.lat];
  const localCities = reg && prefs.citiesLayer && (typeof cityOn!=='function'||cityOn(reg.properties.iso)) ? citiesByRegion.get(reg.properties.key) || [] : [];
  let city;
  if(typeof DroneGeo!=='undefined'){
    if(localCities.length){
      let index=cityLocationIndexes.get(reg.properties.key);
      if(!index){index=DroneGeo.index(localCities);cityLocationIndexes.set(reg.properties.key,index);}
      city=DroneGeo.locate(index,p);
    }else city=null;
  }else city=localCities.find(f=>holds(f,p))||null;
  const key=(reg?.properties.key||'')+'|'+(city?.properties.key||city?.properties.en||'');
  const current=(here.reg?.properties.key||'')+'|'+(here.city?.properties.key||here.city?.properties.en||'');
  if(!immediate&&key!==current){
    const now=performance.now();
    if(pendingPlaceKey!==key){pendingPlaceKey=key;pendingPlaceSince=now;return;}
    if(now-pendingPlaceSince<750)return;
  }
  pendingPlaceKey=null;
  // Swap only current-area city borders; governorate borders keep their fixed colours.
  // entering a governorate: its cities get thin white borders (the previous governorate's go away)
  if(typeof eachSlice==='function' && (reg!==here.reg||city!==here.city))queueCityBorders(reg,city,localCities,reg!==here.reg,city!==here.city);
  const changed = reg !== here.reg || city !== here.city;
  const entered = reg !== here.reg;
  const cityEntered = city !== here.city;
  here = { reg, city };
  if (typeof beginGroundArrival === "function") beginGroundArrival(entered,cityEntered,reg);
  if (entered) {
    if (reg && !flight) rememberCountry(reg.properties.iso);
    showRegionCard();
  }
  if (!changed) return;
  recordVisit(reg, city);
  const regName = reg ? (reg.properties.ar + (reg.properties.arMissing ? ' *' : '')) + " · " + COUNTRY[reg.properties.iso] : "";
  const cityName = city ? (city.properties.ar || city.properties.en || "") : "";
  const place = $("place"); place.textContent = cityName || (reg ? (reg.properties.ar + (reg.properties.arMissing ? ' *' : '')) : "برّا الحدود");
  if (reg) { const detail = document.createElement("small"); detail.textContent = cityName ? regName : COUNTRY[reg.properties.iso]; place.append(detail); }
  if(typeof mapFrameTarget!=='undefined'&&mapFrameTarget?.countryView)return;
  if ((entered && reg) || (cityEntered && city)) {
    // Simultaneous arrivals keep both names and their own colours.
    const toast = $('toast'); toast.replaceChildren();
    const arrival = (name, color) => {
      const row = document.createElement('div'); row.textContent = 'دخلت: ' + name;
      row.style.color = color; row.style.borderRight = '3px solid ' + color;
      row.style.paddingRight = '8px'; toast.append(row);
    };
    if (entered && reg) arrival((reg.properties.ar + (reg.properties.arMissing ? ' *' : '')), reg.color.toCssColorString());
    if (cityEntered && city) arrival(cityName, '#fff');
    toast.style.background = 'rgba(18,26,38,.9)'; toast.style.opacity = 1;
    clearVisibleTimeout(toastT); toastT = visibleTimeout(() => toast.style.opacity = 0, 2200);
  }
}

