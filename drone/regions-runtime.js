// Bounded, depth-tested overlays. Full source coordinates arrive from the geometry worker.
const regionJobs=[],regionCountries=new Map(),regionBorderPool=[];
const REGION_POOL_LIMIT=16, BORDER_LIMIT=192;
let regionVisibilityTime=-Infinity,regionCountryCursor=0,regionWorkPending=false,regionScheduleTime=-Infinity;
let regionShownIso=null,regionLow=false,borderQueryPending=false,borderQueryTime=-Infinity,borderEpoch=0;
let borderDesired=new Map(),borderLive=new Map(),borderRetry=new Map();
const borderStats={maxBatch:0,maxOps:0,samples:0,created:0};
const sameRegionGroup=iso=>countrySelected(iso);
function countryNear(bb,lon,lat){
 const y=Math.max(bb[1],Math.min(bb[3],lat)),d=Math.abs((bb[0]+bb[2])/2-lon);
 const dx=Math.max(0,Math.min(d,360-d)-(bb[2]-bb[0])/2);
 return Math.hypot(dx*111.32*Math.cos(Math.max(Math.abs(lat),Math.abs(y))*Math.PI/180),(y-lat)*111.32)<=800;
}
function queueRegionGeometry(f){
 const iso=f.properties.iso;
 if(!regionCountries.has(iso))regionCountries.set(iso,{bb:f.bb,jobs:[],shown:0,built:0});
}
function releaseRegionJob(job){
 const e=job.entities?.[0];if(!e)return;
 e.show=false;e.polyline=undefined;e.wall=undefined;
 if(regionBorderPool.length<REGION_POOL_LIMIT)regionBorderPool.push(e);else viewer.entities.remove(e);
 const f=job.f;if(f){const i=f.borders.indexOf(e);if(i>=0)f.borders.splice(i,1);}
 job.entities=null;job.active=false;borderLive.delete(job.id);
}
async function releaseCountryGeometry(iso){
 borderEpoch++;
 for(const [id,s] of borderDesired)if(s.iso===iso)borderDesired.delete(id);
 const jobs=[...borderLive.values()].filter(j=>j.iso===iso);
 await eachSlice(jobs,releaseRegionJob);regionCountries.delete(iso);
}
function scheduleRegionWork(now,run){
 if(regionWorkPending||now-regionScheduleTime<100||flight)return;
 regionScheduleTime=now;regionWorkPending=true;
 setTimeout(()=>{regionWorkPending=false;if(!document.hidden&&!flight)run(now);},0);
}
// Governorates and cities the owner switched off with "−" (search panel / side key): no borders, no names.
// A hidden governorate hides its cities too. Kept in this browser.
let hiddenRegions=new Set(),regionVisibilityVersion=0;
try{const s=JSON.parse(localStorage.getItem('drone-hidden-regions')||'[]');if(Array.isArray(s))hiddenRegions=new Set(s.filter(x=>typeof x==='string'));}catch(_){}
function regionHidden(key,region){return (key!=null&&hiddenRegions.has(key))||(region!=null&&hiddenRegions.has(region));}
function setRegionsHidden(keys,hide){
 regionVisibilityVersion++;
 for(const k of keys)if(hide)hiddenRegions.add(k);else hiddenRegions.delete(k);
 try{localStorage.setItem('drone-hidden-regions',JSON.stringify([...hiddenRegions]));}catch(_){}
 invalidateBorders();labelScan=-Infinity;
 for(const L of activeLabels)if(!labelEnabled(L))hideLabel(L);
}
// Per-country choice (owner, 11 Dec): picking a country asks whether to show its governorates and its cities.
// Missing answer = shown (as before). A country without cities is not even sent its city files.
let countryLayers={};
try{const s=JSON.parse(localStorage.getItem('drone-country-layers')||'{}');if(s&&typeof s==='object')countryLayers=s;}catch(_){}
function govOn(iso){return countryLayers[iso]?.gov!==false;}
function cityOn(iso){return countryLayers[iso]?.city!==false;}
function countryOn(iso){return countryLayers[iso]?.country!==false;}
function setCountryLayers(iso,gov,city,country=countryOn(iso)){
 countryLayers[iso]={gov:!!gov,city:!!city,country:!!country};
 try{localStorage.setItem('drone-country-layers',JSON.stringify(countryLayers));}catch(_){}
 invalidateBorders();labelScan=-Infinity;
 if(typeof activeLabels!=='undefined')for(const L of activeLabels)if(!labelEnabled(L))hideLabel(L);
}
function borderAllowed(s){return !prefs.hideAll&&countrySelected(s.iso)&&prefs[s.kind==='country'?'countryLayer':s.kind==='gov'?'governorateLayer':'citiesLayer']&&(s.kind!=='gov'||govOn(s.iso))&&(s.kind!=='city'||cityOn(s.iso))&&(s.kind!=='city'||s.region===here.reg?.properties.key)
 &&(s.kind!=='country'||countryOn(s.iso))&&!(s.kind==='gov'&&regionHidden(s.key))&&!(s.kind==='city'&&regionHidden(s.key,s.region));}
function invalidateBorders(){
 borderEpoch++;borderQueryTime=-Infinity;
 for(const job of borderLive.values())if(!borderAllowed(job)){job.entities[0].show=false;job.active=false;}
}
function updateRegionDetail(agl){regionLow=false;}
// Level of detail: the higher the drone, the wider the search, the longer each segment and the taller the wall,
// so governorates stay readable from every altitude with the same bounded number of entities.
const BORDER_STEPS=[400,1500,6000,24000,96000],BORDER_HEIGHTS=[120,300,900,3000,9000],BORDER_BOUNDS=[10000,40000,150000,600000];
let borderLevel=1;
const BORDER_COLORS={get country(){return Cesium.Color.fromCssColorString?.('#ff2d55')||Cesium.Color.WHITE;},get city(){return Cesium.Color.fromCssColorString?.('#35f0ff')||Cesium.Color.WHITE;}};
// Uses whichever is higher, the drone or the camera: the top-view camera sits far above a low drone.
function borderRadius(){
 const g=Number.isFinite(ground)?ground:0,cam=viewer.camera?.positionCartographic?.height||0;
 return Math.min(1500000,Math.max(8000,Math.max(st.h-g,cam-g)*12));
}
let vRate=0,vLastH=null,vLastT=0,vFastSince=0;
function verticalFast(){return vRate>25;}
function pickBorderLevel(r){
 let want=0;while(want<4&&r>BORDER_BOUNDS[want])want++;
 // Hold the current level during a fast climb/descent (up to 4 s), except the switch to/from the top-view lines.
 if(verticalFast()&&performance.now()-vFastSince<4000&&(want<3)===(borderLevel<3))return borderLevel;
 // 15% hysteresis so hovering at a boundary never swaps the walls back and forth.
 if(want===borderLevel+1&&r<BORDER_BOUNDS[borderLevel]*1.15)want=borderLevel;
 if(want===borderLevel-1&&r>BORDER_BOUNDS[want]*.85)want=borderLevel;
 return borderLevel=want;
}
function borderDistance(s){
 const p=s.coords[3]||s.coords[0];let dx=p[0]-st.lon;if(dx>180)dx-=360;if(dx< -180)dx+=360;
 return Math.hypot(dx*111320*Math.cos(st.lat*Math.PI/180),(p[1]-st.lat)*111320);
}
function localMapFrame(){
 if(typeof mapFrameTarget==='undefined'||!mapFrameTarget?.mapFrame||mapFrameTarget.h>200000)return null;
 return mapFrameTarget;
}
async function requestBorders(now){
 if(borderQueryPending||now-borderQueryTime<1000||prefs.hideAll||!tiles)return;
 borderQueryTime=now;borderQueryPending=true;const epoch=borderEpoch;
 const countries=[...countryRegions.keys()].filter(iso=>countrySelected(iso)&&(prefs.countryLayer&&countryOn(iso)||
  prefs.governorateLayer&&govOn(iso)||prefs.citiesLayer&&cityOn(iso))),radius=borderRadius();
 try{
  if(!countries.length||(!prefs.countryLayer&&!prefs.governorateLayer&&!prefs.citiesLayer)){borderDesired.clear();return;}
  const level=localMapFrame()?(borderLevel=3):pickBorderLevel(radius);
  // From high up the whole-country overview lines take over (updateOverview); walls seen from above have no width.
  if(level>=3){borderDesired.clear();return;}
  const enabled=Object.fromEntries(countries.map(iso=>[iso,{country:countryOn(iso),gov:govOn(iso),city:cityOn(iso)}]));
  const rows=await workerGeometry('borders',{countries,point:[st.lon,st.lat],radius,level,step:BORDER_STEPS[level],
    layers:{country:prefs.countryLayer,gov:prefs.governorateLayer,city:prefs.citiesLayer},enabled,
    hidden:[...hiddenRegions],region:here.reg?.properties.key});
  if(epoch!==borderEpoch||document.hidden)return;
  const next=new Map();
  // A 20% wider exit band keeps existing geometry steady at the distance boundary.
  for(const [id,j] of borderLive)if(borderAllowed(j)&&j.level===level&&borderDistance(j)<=radius*1.2&&next.size<BORDER_LIMIT)next.set(id,j);
  // Near the ground the walls are close and large on screen (translucent overdraw): keep only the nearest few.
  const caps=level<2?{gov:40,country:16,city:28}:{gov:96,country:32,city:64},used={gov:0,country:0,city:0};
  for(const j of next.values())used[j.kind]++;
  for(const row of rows)if(borderAllowed(row)&&next.size<BORDER_LIMIT&&!next.has(row.id)&&used[row.kind]<caps[row.kind]){used[row.kind]++;next.set(row.id,row);}
  borderDesired=next;
 }catch(err){if(!geometryWorkerFailed)console.warn('Border query unavailable:',err.message);}
 finally{borderQueryPending=false;}
}
function createBorder(spec){
 if(!tiles||!borderAllowed(spec))return null;
 const heights=[],flat=[],L=spec.level||0,H=BORDER_HEIGHTS[L]*(spec.kind==='country'?1.2:1);
 // getHeight is a ray pick (milliseconds each): long, tall segments take one sample, near ones follow the ground.
 let mid;if(L>=2){const p=spec.coords[Math.floor((spec.coords.length-1)/2)];mid=tiles.getHeight(Cesium.Cartographic.fromDegrees(p[0],p[1]),scene);borderStats.samples++;}
 // Near the ground: pick the two ends and the middle only, and interpolate the rest, so walls build ~2x faster.
 let approx=false;
 const picked=[],last=spec.coords.length-1,half=Math.floor(last/2);
 if(L<2)for(const i of new Set([0,half,last])){const p=spec.coords[i];picked[i]=tiles.getHeight(Cesium.Cartographic.fromDegrees(p[0],p[1]),scene);borderStats.samples++;}
 for(let i=0;i<spec.coords.length;i++){
  let h=L>=2?mid:i===0||i===half||i===last?picked[i]:i<half?picked[0]+(picked[half]-picked[0])*i/half:picked[half]+(picked[last]-picked[half])*(i-half)/(last-half);
  // Far segments have no loaded ground yet: from high up, the height under the drone is close enough.
  // Ground not loaded there (behind the camera, far tiles): never skip the border. Use the nearest known height
  // and mark it approximate; refreshApproxBorder() rebuilds it once the real ground is known.
  if(!Number.isFinite(h)||h< -500||h>9000){
   const known=picked.find(v=>Number.isFinite(v)&&v>-500&&v<9000),fb=Number.isFinite(known)?known:ground;
   if(!Number.isFinite(fb))return null;h=fb;approx=true;
  }
  heights.push(h);
 }
 const f=regionByKey.get(spec.key);
 const e=regionBorderPool.pop()||viewer.entities.add({show:false});
 // Every border is a vivid wall with a solid bright top edge, so crossing one near the ground is obvious.
 // Cities: lower cyan wall. Governorates: their own colour. Country: red (no yellow line).
 const c=spec.kind==='country'?(Cesium.Color.fromCssColorString?.(countryLineCss(spec.iso))||Cesium.Color.WHITE):spec.kind==='city'?regionLineColor(spec.region,.58):regionLineColor(spec.key,.24);
 const top=H*(spec.kind==='city'?.5:1),deep=L<2?60:H*.4;
 for(const h of heights)flat.push(0,0,h);let k=0;for(const p of spec.coords){flat[k]=p[0];flat[k+1]=p[1];k+=3;}
 e.wall={positions:Cesium.Cartesian3.fromDegreesArrayHeights(flat),minimumHeights:heights.map(h=>h-deep),maximumHeights:heights.map(h=>h+top),material:c.withAlpha(spec.kind==='city'?.19:.28),outline:false,granularity:Math.PI};
 for(let i=2;i<flat.length;i+=3)flat[i]+=top;
 e.polyline={positions:Cesium.Cartesian3.fromDegreesArrayHeights(flat),width:spec.kind==='city'?2:spec.kind==='gov'?2.6:3.5,material:c.withAlpha(.98),arcType:Cesium.ArcType.NONE,clampToGround:false};
 // Terrain occludes every wall and line; no depth-fail material or ground classification.
 e.show=true;const job={...spec,f,entities:[e],active:true,approx:approx&&L<2,midH:heights[half],built:performance.now()};if(f)f.borders.push(e);
 borderLive.set(spec.id,job);borderStats.created++;return job;
}
// Overview: above ~12 km the full outline of every ticked country, all its governorates and (if on) all its
// cities are drawn as screen-width lines at a fixed height, so they read from straight above at any altitude.
const overview=new Map();
// High-contrast on sand and sea alike: each line has a dark edge.
const OVERVIEW_STYLE={country:{h:13000,w:3.5},gov:{h:9500,w:2.5},city:{h:9200,w:1.55}};
// One colour per governorate everywhere: its name card's bar, its cities' name chips, its border and its
// cities' borders (lighter and thinner). Country outline stays red.
function regionLineColor(key,light){
 const css=typeof cityNameBackground==='function'?cityNameBackground(key):null;
 const base=css&&Cesium.Color.fromCssColorString?Cesium.Color.fromCssColorString(css):(regionByKey.get(key)?.color||Cesium.Color.WHITE);
 return Cesium.Color.lerp?Cesium.Color.lerp(base,Cesium.Color.WHITE,light,new Cesium.Color()):base;
}
// Two governorates share each inner border: each gets its own height step, so the same one is always on top
// and the shared line never flickers between two colours.
const overviewOrder=new Map();
// Each ticked country gets its own strong colour: thick outline, its name tag, and the frame of its
// governorates' name cards. On a border shared by two countries the later one is drawn thinner on top,
// so both colours show as a stripe inside a stripe.
const COUNTRY_LINE_PALETTE=['#f0c57c','#75d9bb','#80bef3','#c9a2e8','#ff9686','#8de1eb','#c0e588','#f19dc0'];
const countryLineOrder=new Map();
function countryLineIndex(iso){if(!countryLineOrder.has(iso))countryLineOrder.set(iso,countryLineOrder.size);return countryLineOrder.get(iso);}
function countryLineCss(iso){return COUNTRY_LINE_PALETTE[countryLineIndex(iso)%COUNTRY_LINE_PALETTE.length];}
function overviewHeight(r){
 if(r.kind==='country')return OVERVIEW_STYLE.country.h+(countryLineIndex(r.iso)%8)*150;
 if(r.kind!=='gov')return OVERVIEW_STYLE[r.kind].h;
 if(!overviewOrder.has(r.key))overviewOrder.set(r.key,overviewOrder.size);
 return OVERVIEW_STYLE.gov.h+(overviewOrder.get(r.key)%24)*120;
}
function overviewMaterial(r){
 if(r.kind==='city')return regionLineColor(r.region||r.key,.62);
 return new Cesium.PolylineOutlineMaterialProperty(r.kind==='country'
  ?{color:Cesium.Color.fromCssColorString(countryLineCss(r.iso)),outlineWidth:1,outlineColor:Cesium.Color.BLACK.withAlpha(.78)}
  :{color:regionLineColor(r.key,.32),outlineWidth:.85,outlineColor:Cesium.Color.BLACK.withAlpha(.72)});
}
// Straight 3D chords can disappear under the Earth on long straight borders.
// Interpolate these in lon/lat to preserve parallels such as the 49th.
function overviewPath(line,h){
 const flat=[line[0],line[1],h];
 for(let i=2;i<line.length;i+=2){
  const x=line[i-2],y=line[i-1],dx=line[i]-x,dy=line[i+1]-y;
  const steps=Math.ceil(Math.max(Math.abs(dx),Math.abs(dy))/1.4);
  for(let j=1;j<steps;j++)flat.push(x+dx*j/steps,y+dy*j/steps,h);
  flat.push(line[i],line[i+1],h);
 }
 return Cesium.Cartesian3.fromDegreesArrayHeights(flat);
}
function overviewVisible(e,mask){
 return !!(mask&e.layerBit)&&!regionHidden(e.regionKey,e.parentRegion);
}
function dropOverview(iso){const o=overview.get(iso);if(!o)return;for(const e of o.entities)viewer.entities.remove(e);overview.delete(iso);}
function updateOverview(){
 const frame=localMapFrame(),active=!prefs.hideAll&&(borderLevel>=3||!!frame);
 const end=performance.now()+2;
 for(const iso of [...overview.keys()])if(!countrySelected(iso)||!countryRegions.has(iso))dropOverview(iso);
 for(const iso of countryRegions.keys()){
  if(!countrySelected(iso))continue;
  const mask=active?((prefs.countryLayer&&countryOn(iso)?1:0)|(prefs.governorateLayer&&govOn(iso)?2:0)|(prefs.citiesLayer&&cityOn(iso)?4:0)):0;
  const key=typeof cityOutlinesReady!=='undefined'&&cityOutlinesReady.has(iso)?'cities':'plain';
  let o=overview.get(iso);
  const elevation=frame&&Number.isFinite(ground)?Math.max(0,Math.round(ground/250)*250):0;
  if(mask&&(!o||o.frame!==frame||(o.key!==key&&!o.pending)||frame&&!o.pending&&Math.abs(elevation-o.elevation)>450)){
   if(o)dropOverview(iso);
   const fresh=o={key,frame,elevation,entities:[],queue:[],deferred:[],pending:true};overview.set(iso,o);
   const request=frame?{iso,point:[frame.lon,frame.lat],radius:Math.max(12000,frame.h*1.5)}:{iso};
   workerGeometry('overview',request).then(rows=>{
    fresh.pending=false;
    if(overview.get(iso)===fresh&&rows)fresh.queue=rows.reverse();
    else if(overview.get(iso)===fresh)fresh.retryAt=performance.now()+3000;
   }).catch(err=>{fresh.pending=false;fresh.retryAt=performance.now()+3000;console.warn('Overview:',err.message);});
  }
  if(!o)continue;
  if(o.retryAt&&performance.now()>=o.retryAt){dropOverview(iso);continue;}
  if(mask!==o.mask||regionVisibilityVersion!==o.revision){
   if(mask&&o.deferred.length){o.queue.push(...o.deferred);o.deferred.length=0;}
   for(const e of o.entities){
    const show=overviewVisible(e,mask);
    if(e.show!==show)e.show=show;
   }
   o.mask=mask;o.revision=regionVisibilityVersion;
  }
  while(mask&&o.queue.length&&performance.now()<end){
   const r=o.queue.pop();r.iso=iso;
   const bit=r.kind==='country'?1:r.kind==='gov'?2:4;
   if(!(mask&bit)){o.deferred.push(r);continue;}
   // A line 10 km up has visible parallax over a city. Keep the local
   // lines just above the sampled surface, still occluded by distant hills.
   const h=frame?o.elevation+310+overviewHeight(r)*.012:overviewHeight(r);
   const e=viewer.entities.add({show:false,polyline:{positions:overviewPath(r.line,h),width:OVERVIEW_STYLE[r.kind].w+(frame&&r.kind==='city'?.65:0),
     material:overviewMaterial(r),arcType:Cesium.ArcType.NONE}});
   e.layerBit=bit;
   e.overviewKind=r.kind;e.regionKey=r.kind==='country'?null:r.key;e.parentRegion=r.region;
   e.show=overviewVisible(e,mask);o.entities.push(e);
  }
 }
}
// One ground pick per pass: a border built on a guessed height is rebuilt when the real ground differs.
function refreshApproxBorder(){
 const now=performance.now();
 for(const job of borderLive.values()){
  if(!job.approx||now-job.built<3000)continue;
  const p=job.coords[Math.floor((job.coords.length-1)/2)],h=tiles.getHeight(Cesium.Cartographic.fromDegrees(p[0],p[1]),scene);
  if(!Number.isFinite(h)){job.built=now;return;}
  if(Math.abs(h-job.midH)>25)releaseRegionJob(job);else job.approx=false;
  return;
 }
}
function updateRegionVisibility(now){
 if(document.hidden||now-regionVisibilityTime<100)return;regionVisibilityTime=now;
 if(vLastH!==null&&now>vLastT){const r=Math.abs(st.h-vLastH)*1000/(now-vLastT);if(r>25&&vRate<=25)vFastSince=now;vRate=vRate*.5+r*.5;}vLastH=st.h;vLastT=now;
 regionShownIso=here.reg?.properties.iso||null;requestBorders(now);updateOverview();
 // Near the ground the nearest walls must be up before the drone reaches them: a little more time per pass there.
 const started=performance.now(),end=started+(borderLevel<2?4:2);let ops=0;
 for(const [id,job] of borderLive){
  if(!borderAllowed(job)||!borderDesired.has(id)){releaseRegionJob(job);if(++ops>=4||performance.now()>=end)break;}
  else if(!job.active){job.entities[0].show=true;job.active=true;if(++ops>=4||performance.now()>=end)break;}
 }
 if(ops<4&&performance.now()<end&&!verticalFast())for(const [id,s] of borderDesired){
  if(borderLive.has(id)||!borderAllowed(s)||now<(borderRetry.get(id)||0))continue;
  if(!createBorder(s))borderRetry.set(id,now+1500);else borderRetry.delete(id);
  if(++ops>=4||performance.now()>=end)break;
 }
 if(ops<4&&performance.now()<end)refreshApproxBorder();
 for(const id of borderRetry.keys())if(!borderDesired.has(id))borderRetry.delete(id);
 borderStats.maxBatch=Math.max(borderStats.maxBatch,performance.now()-started);borderStats.maxOps=Math.max(borderStats.maxOps,ops);
}
function appendRegionDestinations(list,features=REG) {
  const compare=new Intl.Collator('ar').compare;
  const sorted=[...features].sort((a,b)=>compare(COUNTRY[a.properties.iso],COUNTRY[b.properties.iso]) || compare(a.properties.ar,b.properties.ar));
  let iso=null;
  for (const f of sorted) {
    if (iso!==f.properties.iso) {
      iso=f.properties.iso;
      const heading=document.createElement('h3'); heading.textContent=COUNTRY[iso]; heading.dataset.country=iso; list.append(heading);
    }
    const b=document.createElement('button'); b.textContent=f.properties.ar; b.dataset.region=f.properties.key; b.dataset.country=f.properties.iso;
    b.onclick=()=>flyTo({lon:f.center[0],lat:f.center[1],h:3000}); list.append(b);
  }
}
