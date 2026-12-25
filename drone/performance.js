// Cooperative work runs outside preRender. Each slice leaves time for tile processing.
const WORK_SLICE_MS=2;
const workStats={maxSlice:0,steps:0,maxItems:0,pending:0};
async function eachSlice(items,visit,signal) {
  workStats.pending++;
  try {
  let i=0;
  while(i<items.length){
    await whenVisible();
    if(signal?.aborted)throw new DOMException('Cancelled','AbortError');
    const started=performance.now(),end=started+WORK_SLICE_MS;
    let count=0;
    do{visit(items[i],i++);count++;}while(i<items.length&&count<4&&performance.now()<end);
    workStats.maxItems=Math.max(workStats.maxItems,count);
    workStats.maxSlice=Math.max(workStats.maxSlice,performance.now()-started);workStats.steps++;
    if(i<items.length)await new Promise(resolve=>setTimeout(resolve,0));
  }
  } finally {workStats.pending--;}
}
let geometryWorker=null, geometryWorkerFailed=false, geometryRequest=0, geometryLoadTail=Promise.resolve();
const geometryReplies=new Map();
function stopGeometryWorker(){
  geometryWorker?.terminate();geometryWorker=null;geometryWorkerFailed=true;
  for(const reply of geometryReplies.values()){clearTimeout(reply.timer);reply.reject(Error('Geometry worker unavailable'));}geometryReplies.clear();
}
function workerGeometry(type,extra={}){
  if(geometryWorkerFailed || typeof Worker==='undefined')return Promise.reject(Error('Geometry worker unavailable'));
  if(!geometryWorker){try{geometryWorker=new Worker('geo-worker.js');}catch(err){geometryWorkerFailed=true;return Promise.reject(err);}
    geometryWorker.onerror=stopGeometryWorker;
    geometryWorker.onmessage=e=>{const r=geometryReplies.get(e.data.id);if(!r)return;geometryReplies.delete(e.data.id);clearTimeout(r.timer);e.data.error?r.reject(Error(e.data.error)):r.resolve(e.data.result);};
  }
  return new Promise((resolve,reject)=>{const id=++geometryRequest,timer=setTimeout(()=>{geometryReplies.delete(id);reject(Error('Geometry worker timeout'));},20000);geometryReplies.set(id,{resolve,reject,timer});geometryWorker.postMessage({id,type,...extra});});
}
function loadFullGeometry(iso,signal){
  const run=async()=>{
    if(signal?.aborted)return;
    const abort=()=>geometryWorker?.postMessage({type:'drop',iso});
    signal?.addEventListener('abort',abort,{once:true});
    const row=typeof lazyCountries==='undefined'?null:lazyCountries.get(iso);
    try{
      const ready=await workerGeometry('load',{iso,file:row?.file,liteFile:row?.liteFile||'regions-lite/'+iso+'.json',overviewFile:row?.overviewFile,bb:row?.bb});
      if(ready==='lite')console.warn('Using simplified region geometry for',iso);
    }
    catch(err){if(!signal?.aborted&&!geometryWorkerFailed){
      console.warn('Using local overview geometry:',err.message);
      const note=document.createElement('p');note.textContent='فحص الحدود بالخلفية مو متاح بهالمتصفّح؛ عم نستخدم الحدود المبسّطة، فالدقّة قرب الحدود والجزر الصغيرة أقل.';
      $('help-panel').append(note);
    }}
    finally{signal?.removeEventListener('abort',abort);}
  };
  const pending=geometryLoadTail.then(run,run);geometryLoadTail=pending;return pending;
}
function dropFullGeometry(iso){geometryWorker?.postMessage({type:'drop',iso});}
async function loadCountryOverview(iso,signal){
  const file=typeof lazyCountries==='undefined'?null:lazyCountries.get(iso)?.liteFile;
  const response=await fetch(file||'regions-lite/'+iso+'.json',{signal});if(!response.ok)throw Error('Country data: '+response.status);
  return response.json(); // Generated files are <= 150 KB; no heavy JSON parse on the UI thread.
}
let cityChunkIndex=null;
async function loadCityChunks(kind){
  if(!cityChunkIndex)cityChunkIndex=fetch('city-chunks/index.json').then(r=>{if(!r.ok)throw Error(r.status);return r.json();});
  const index=await cityChunkIndex,features=[];
  for(const url of index[kind]){
    await whenVisible();
    const response=await fetch(url);if(!response.ok)throw Error('City data: '+response.status);
    const part=await response.json();features.push(...part.features);
    await new Promise(resolve=>setTimeout(resolve,0));
  }return {features};
}

// Cesium reads a tile's triangles back from the graphics card on every ray (camera
// check, height, aim). Each read waits for the card to finish the frame, which froze
// the picture on every shot. Map tiles never change, so keep the last ones read.
(()=>{
  const proto=Cesium.Buffer?.prototype;
  if(!proto?.getBufferData)return;
  const kept=new Map(),limit=(matchMedia('(pointer: coarse)').matches?16:64)*1048576,read=proto.getBufferData;
  let bytes=0;
  const drop=buffer=>{const e=kept.get(buffer);if(e){bytes-=e.copy.byteLength;kept.delete(buffer);}};
  proto.getBufferData=function(view,source=0,destination=0,length){
    const still=this.usage===undefined||this.usage===35044;   // STATIC_DRAW
    if(!still||destination||!ArrayBuffer.isView(view))return read.call(this,view,source,destination,length);
    const e=kept.get(this);
    if(e&&e.source===source&&e.length===length&&e.copy.constructor===view.constructor&&e.copy.length===view.length){
      view.set(e.copy);kept.delete(this);kept.set(this,e);return;   // newest last
    }
    read.call(this,view,source,destination,length);
    drop(this);
    if(view.byteLength>limit/4)return;
    kept.set(this,{source,length,copy:view.slice()});bytes+=view.byteLength;
    for(const old of kept.keys()){if(bytes<=limit)break;drop(old);}
  };
  for(const name of ['copyFromArrayView','copyFromBuffer','destroy']){
    const original=proto[name];
    if(original)proto[name]=function(...args){drop(this);return original.apply(this,args);};
  }
})();

// While the map loads, over a thousand waiting tiles build a full web request on every
// frame only to hear that every download slot is taken. Ask about the slot first.
(()=>{
  const proto=Cesium.Cesium3DTile?.prototype,S=Cesium.RequestScheduler;
  if(!proto?.requestContent||!S?.serverHasOpenSlots||!S.statistics)return;
  const request=proto.requestContent;
  proto.requestContent=function(){
    const key=this._serverKey,stats=this._tileset?._statistics;
    if(key&&stats&&S.throttleRequests&&!this.hasEmptyContent&&!this.hasMultipleContents&&
      (S.statistics.numberOfActiveRequests>=S.maximumRequests||!S.serverHasOpenSlots(key)||window.TileWork?.waiting>30)){
      ++stats.numberOfAttemptedRequests;   // keeps tilesLoaded honest
      return undefined;
    }
    return request.call(this);
  };
})();
// Cesium recomputes every bone of a posed model once per part (103 times a frame for the
// dragon). Only the last pass counts, so run it once, after all parts have moved.
function poseBonesOnce(model){
  const graph=model?._sceneGraph;
  if(!graph||typeof graph.update!=='function'||typeof graph.updateJointMatrices!=='function'||graph.posedOnce)return;
  const update=graph.update,pose=graph.updateJointMatrices;
  let inside=false,wanted=false;
  graph.posedOnce=true;
  graph.updateJointMatrices=function(){if(inside)wanted=true;else pose.call(this);};
  graph.update=function(...args){
    inside=true;wanted=false;
    try{return update.apply(this,args);}finally{inside=false;if(wanted)pose.call(this);}
  };
}

// Frame intervals include render and scheduling time; the window covers two seconds.
const frameSamples = [];
const frameSamplePool=Array.from({length:512},()=>({time:0,ms:0}));
let frameSampleCursor=0;
let framePrevious = 0, debugUpdated = 0;
const debugBox = document.createElement('div');
debugBox.className = 'box'; debugBox.hidden = true;
debugBox.style.cssText = 'position:absolute;left:240px;top:14px;padding:10px;z-index:20;pointer-events:none;white-space:pre-line;font-size:12px';
document.body.append(debugBox);
const perfMeter = $('performance-meter');
const meterFps = $('meter-fps'), meterMs = $('meter-ms'), meterMemory = $('meter-memory');
// One sample window for the small meter, F3 and the copyable report. FPS is
// completed intervals / elapsed time, so even a single long pause is counted.
function performanceSnapshot() {
  let total = 0, worst = 0;
  for (const f of frameSamples) { total += f.ms; worst = Math.max(worst, f.ms); }
  const avg = frameSamples.length ? total / frameSamples.length : 0;
  const mb = bytes => Number.isFinite(bytes) ? Math.round(bytes / 1048576) : '…';
  return {fps:avg ? (1000/avg).toFixed(1) : '…', ms:avg ? avg.toFixed(1) : '…',
    worst:worst ? worst.toFixed(1) : '…', used:mb(tiles?.totalMemoryUsageInBytes), budget:mb(tiles?.cacheBytes)};
}
function paintMeter(s) {
  const memory = s.budget === '…' ? String(s.used) : s.used + ' / ' + s.budget;
  if (meterFps.textContent !== s.fps) meterFps.textContent = s.fps;
  if (meterMs.textContent !== s.ms) meterMs.textContent = s.ms;
  if (meterMemory.textContent !== memory) meterMemory.textContent = memory;
}
// Adaptive quality: the page is GPU-bound on integrated graphics (4x MSAA at full HD halves the frame rate).
// Keep the same adaptive ladder in each user-selected preset.
// Ground detail is given up first; the picture's resolution only as a last resort (lower resolution is what
// makes the drone look pixelated). FXAA smooths the drone's edges cheaply while resolution is full.
const QUALITY_LEVELS = [{scale:1,sse:0,aa:true},{scale:1,sse:8,aa:true},{scale:1,sse:16,aa:true},{scale:.87,sse:20,aa:false},{scale:.75,sse:24,aa:false}];
const quality = {profile:'auto',tone:'natural',level:0, scale:1, sse:0, checked:0, slow:0, fast:0, holdUntil:0, raisedAt:-Infinity};
// Phones and tablets: 1.25 device pixels per CSS pixel looked pixelated on 3x phone screens; 2 (11 Dec) was sharp but
// slowed the iPad down.
const touchScreen = matchMedia('(pointer: coarse)').matches;
// Cesium's default (useBrowserRecommendedResolution) ignores the screen's pixel density, so on a phone or iPad the
// resolution below counted CSS points, not real pixels: 57% on a 2.8x phone was about a fifth of its pixels across,
// the blocky picture the owner saw (11 Dec). Touch screens now use real pixels, as these numbers were meant.
// Same on computers (11 Dec): Windows laptops at 125-150% scaling drew a half to two thirds of their real pixels.
viewer.useBrowserRecommendedResolution = false;
// 1.6 on touch screens (11 Dec) dropped frames once pixels became real; 1.4 keeps it sharp and lighter.
function baseResolution() {
  const dpr=Math.max(.5,window.devicePixelRatio||1);
  const normal=touchScreen?(lowMemory?1.15:1.4):1.25;
  if(quality.profile==='light')return Math.min(.9,(touchScreen?1.05:1)/dpr);
  // A detail preference cannot override the recovery cap or a struggling GPU.
  if(quality.profile==='detail'&&!lowMemory&&quality.level<2){
    const area=(window.innerWidth||1)*(window.innerHeight||1);
    const extra=Math.min(touchScreen?1.65:1.6,Math.sqrt((touchScreen?2500000:4400000)/area));
    return Math.min(1,Math.max(normal,extra)/dpr);
  }
  return Math.min(1,normal/dpr);
}
function terrainError(agl,speed,travelling){
  const high=Math.max(0,Math.min(1,(agl-1500)/8500));
  let goal=16+4*high;
  if(quality.profile==='light')goal+=7;
  if(quality.profile==='detail'&&!lowMemory&&quality.level<2&&!travelling){
    // Spend extra triangles on nearby scenery once the pilot slows down.
    goal-=(touchScreen?2:4)*(1-high)*Math.max(0,1-speed/170);
  }
  return goal+quality.sse;
}
function applyViewPreferences(profile,tone,reset=false){
  if(!['auto','detail','light'].includes(profile))profile='auto';
  if(!['natural','clear','warm'].includes(tone))tone='natural';
  quality.profile=profile;quality.tone=tone;
  // Only the 3D view is graded. Leave names, panels and attribution alone.
  scene.canvas.style.filter=tone==='clear'?'saturate(1.13) contrast(1.05) brightness(1.02)':
    tone==='warm'?'sepia(.16) saturate(1.12) contrast(1.025)':'';
  if(reset){
    quality.fast=quality.slow=0;quality.holdUntil=0;
    quality.checked=performance.now()+1200;
  }
  setQuality(reset?Math.min(1,quality.level):quality.level);
  viewer.resize();scene.requestRender();
}
function setQuality(level, save) {
  quality.level = Math.max(0, Math.min(QUALITY_LEVELS.length-1, level));
  const q = QUALITY_LEVELS[quality.level]; quality.scale = q.scale; quality.sse = q.sse;
  scene.msaaSamples = 1; if (scene.postProcessStages?.fxaa) scene.postProcessStages.fxaa.enabled = !!q.aa;
  // slow frames give up far detail first, then pixels down to 75% (the lowest level is no longer kept for later visits)
  viewer.resolutionScale = baseResolution()*q.scale;
  if (save) try { localStorage.setItem('drone-quality2', String(quality.level)); } catch (e) {}
}
// A slow moment used to save the lowest level for good, so every later visit started blurry. Start at most one
// step down; the game steps down again by itself only if this visit is really slow.
try { const saved = parseInt(localStorage.getItem('drone-quality2'), 10); setQuality(Number.isFinite(saved) ? Math.min(saved, 1) : 0); } catch (e) { setQuality(0); }
function adaptQuality(now) {
  if (now-quality.checked < 1000) return; quality.checked = now;
  if (frameSamples.length < 8 || frameSamples[0].time > now-1500) return;   // need a full window of frames
  const ms = frameSamples.map(f => f.ms).sort((a,b) => a-b), median = ms[ms.length>>1];   // median ignores single hitches
  if (median > 200) return;   // a throttled or background tab, not a slow GPU
  if (median > 20) {
    quality.fast = 0;
    if (++quality.slow >= 2) {
      quality.slow = 0;
      if (now-quality.raisedAt < 8000) quality.holdUntil = now+600000;   // the last step up was too much: stay down
      if (quality.level < QUALITY_LEVELS.length-1) setQuality(quality.level+1, true);
    }
  } else if (median < 17.5) {
    quality.slow = 0;
    if (++quality.fast >= 10 && now > quality.holdUntil && quality.level > 0) { quality.fast = 0; quality.raisedAt = now; setQuality(quality.level-1, true); }
  } else quality.slow = quality.fast = 0;
}
function measureFrame(now) {
  if (framePrevious) {
    const sample=frameSamplePool[frameSampleCursor++%frameSamplePool.length];
    if(frameSamples.length===frameSamplePool.length)frameSamples.shift();
    sample.time=now;sample.ms=now-framePrevious;frameSamples.push(sample);
  }
  framePrevious = now;
  while (frameSamples.length && frameSamples[0].time < now-2000) frameSamples.shift();
  adaptQuality(now);
  if ((debugBox.hidden && perfMeter.hidden) || now-debugUpdated < 250) return;
  debugUpdated = now;
  const s = performanceSnapshot();
  if (!perfMeter.hidden) paintMeter(s);
  if (debugBox.hidden) return;
  const stats = tiles && tiles.statistics;
  const pending = stats && stats.numberOfPendingRequests;
  const processing = stats && stats.numberOfTilesProcessing;
  debugBox.textContent = `أداء آخر ثانيتين\nإطارات بالثانية: ${s.fps}\nوقت الإطار: متوسط ${s.ms} ملّي ثانية · أسوأ ${s.worst}\nذاكرة الخريطة: ${s.used} / ${s.budget} ميغا\nمستوى الجودة: ${quality.level} (دقّة ${Math.round(quality.scale*100)}%)\nالعناصر: ${viewer.entities.values.length}\nطلبات البلاطات: ${Number.isFinite(pending) ? pending : 'مش متاح'} · قيد المعالجة: ${Number.isFinite(processing) ? processing : 'مش متاح'}`;
}
function whenVisible() {
  if (!document.hidden) return Promise.resolve();
  return new Promise(resolve => {
    const resume = () => { if (!document.hidden) { document.removeEventListener('visibilitychange',resume); resolve(); } };
    document.addEventListener('visibilitychange',resume);
  });
}
// UI deadlines use active frame time, so no timeout mutates the hidden page.
let activeTime = 0;
const visibleTimers = new Map();
let nextVisibleTimer = 0;
function visibleTimeout(fn,ms) { const id = ++nextVisibleTimer; visibleTimers.set(id,{fn,end:activeTime+ms}); return id; }
function clearVisibleTimeout(id) { visibleTimers.delete(id); }
function advanceVisibleTimers(dt) {
  activeTime += dt*1000;
  if(!visibleTimers.size)return;
  for (const [id,timer] of visibleTimers) if (activeTime >= timer.end) { visibleTimers.delete(id); timer.fn(); }
}

let labelScan = -Infinity, activeLabels = [];
let labelCursor=0, labelCandidates=[];
let regionLabelCursor=0;
const LABEL_SCAN_LIMIT=96, LABEL_VISIBLE_LIMIT=72;
let labelAltScale=1;
const labelRects=new Float32Array(4*LABEL_VISIBLE_LIMIT),labelExclusions=[];
let labelRectCount=0;
const labelMeasure=document.createElement('canvas').getContext?.('2d');
// Text metrics are cached at 100% scale. No layout reads from the moving DOM.
function reserveLabel(L,s,width,height,size){
 const kind=L.p.kind,city=kind==='city',province=kind==='govname',pin=kind==='pin';
 const font=province?16:city?17:kind==='country'?24:15;
 if(!L.textWidth){
  const text=L.text||L.el?.textContent||'';
  if(labelMeasure){
   labelMeasure.font=(province?'700 ':city?'600 ':'650 ')+font+'px Alexandria, system-ui, "Segoe UI", Tahoma, sans-serif';
   L.textWidth=labelMeasure.measureText(text).width;
  }else L.textWidth=text.length*font;
 }
 const scale=size*(city?Math.max(.71,labelAltScale):province?Math.max(.81,labelAltScale):1);
 const w=Math.ceil(L.textWidth*scale)+(kind==='country'?42:24),h=Math.ceil(1.4*font*scale)+(province||pin?12:9);
 const left=s.x-w/2,right=s.x+w/2,top=s.y-h,bottom=s.y+2;
 if(!pin&&(left<0||right>width||top<0||bottom>height))return false;
 if(!pin)for(const b of labelExclusions)if(b.left<right&&b.right>left&&b.top<bottom&&b.bottom>top)return false;
 const gap=L.on?0:3;
 for(let i=0;i<labelRectCount;i+=4){
  if(labelRects[i]<right+gap&&labelRects[i+1]>left-gap&&labelRects[i+2]<bottom+gap&&labelRects[i+3]>top-gap)return false;
 }
 if(labelRectCount>=labelRects.length)return false;
 labelRects[labelRectCount++]=left;labelRects[labelRectCount++]=right;labelRects[labelRectCount++]=top;labelRects[labelRectCount++]=bottom;
 return true;
}
const candidateSet=new Set(), labelNodePool=[], countryLabels=new Map();
let labelNodesCreated=0, labelNodesThisScan=0;
let labelRank=0, nameLabelsDirty=false;
const nameLabels=new Map(), PIN_LABELS=[], STREET_LABELS=new Set();   // saved points (selection-ui.js) are scanned every time
function sourcePlaceName(p){
  for(const value of [p.ar,p.en,p.name])if(typeof value==='string' && value.trim() &&
    !/الاسم العربي مو (?:موجود|متوفّر)/.test(value))return value.trim();
  return '';
}
function addPlaceLabel(L){
  if(!L.text)return null;
  L.index=PLACES.length;PLACES.push(L);
  // Fixed rank + a per-country list of governorate/city names: every scan considers all of them in the same
  // order, so the same names win at every altitude instead of a rotating sample swapping them in and out.
  L.rank=labelRank++;
  if(L.iso&&(L.p.kind==='govname'||L.p.kind==='city'||L.p.kind==='country')){if(!nameLabels.has(L.iso))nameLabels.set(L.iso,[]);nameLabels.get(L.iso).push(L);}
  if(L.iso){if(!countryLabels.has(L.iso))countryLabels.set(L.iso,[]);countryLabels.get(L.iso).push(L);}
  return L;
}
function regionLabel(f,css){
  return addPlaceLabel({p:{kind:'govname'},region:f,iso:f.properties.iso,
    text:f.properties.ar+(f.properties.arMissing?' *':''),className:'plabel gname',color:css,
    pos:Cesium.Cartesian3.fromDegrees(f.center[0],f.center[1],800),max:600000,near:0});
}
// The country's own name, in its colour, at the middle of its box: shown from high up only.
function countryNameLabel(iso,bb,name){
  if(!bb||!name)return null;
  const center=typeof lazyCountries!=='undefined'&&lazyCountries.get(iso)?.frame;
  return addPlaceLabel({p:{kind:'country'},iso,text:name,className:'plabel cname',
    pos:Cesium.Cartesian3.fromDegrees(center?center[0]:(bb[0]+bb[2])/2,center?center[1]:(bb[1]+bb[3])/2,1500),max:Infinity,near:0});
}
function ensureLabelNode(L){
  if(L.el)return true;
  if(labelNodesThisScan>=4)return false;
  labelNodesThisScan++;
  let slot=labelNodePool.pop();
  if(!slot){
    if(labelNodesCreated>=LABEL_VISIBLE_LIMIT)return false;
    const el=document.createElement('div');slot={el,L:null};labelNodesCreated++;
    bindInfoLabel(el,()=>{
      const current=slot.L;if(!current)return;
      if(current.region){showRegionCard(current.region,5);clearVisibleTimeout(cardTimer);$('reg-card').focus();}
      else if(typeof facilityKinds!=='undefined' && facilityKinds[current.p.kind])showFacility(current.p);
    });
    slot.restore=bindRegionHover(el,()=>slot.L?.region);
    $('labels').appendChild(el);
  }
  slot.L=L;L.slot=slot;L.el=slot.el;
  const clickable=!!L.region || (typeof facilityKinds!=='undefined' && !!facilityKinds[L.p.kind]);
  L.el.className=(L.className||'plabel')+(clickable?' clickable':'');
  L.el.tabIndex=clickable?0:-1;L.el.setAttribute('role',clickable?'button':'presentation');
  L.el.textContent=L.text;
  // Governorate names: one fixed background (CSS). City names: the colour of their governorate.
  // Governorate: white card with a thick bottom bar in the colour of its own cities. City: a chip in that colour.
  L.el.style.borderColor=L.p.kind==='govname'?'':L.color||'';L.el.style.background=L.bg||'';
  const countryCss=typeof countryLineCss==='function'&&L.iso?countryLineCss(L.iso):'';
  if(L.p.kind==='country')L.el.style.background=countryCss;
  if(L.p.kind==='govname'){
    L.el.style.borderColor=countryCss;   // frame in the country's colour: tells which country the governorate is in
    if(typeof cityNameBackground==='function')L.el.style.borderBottomColor=cityNameBackground(L.region.properties.key);
  }
  L.el.title=L.region?.properties.arMissing?'الاسم العربي مو متوفّر بالمصدر':'';
  L.x=L.y=undefined;
  return true;
}
function recycleLabelNode(L){
  if(!L.slot)return;
  const slot=L.slot;slot.restore?.();slot.L=null;labelNodePool.push(slot);
  L.el=null;L.slot=null;
}
function removePlaceLabel(L){
  L.removed=true;nameLabelsDirty=true;hideLabel(L);recycleLabelNode(L);
  const i=L.index;if(PLACES[i]!==L)return;
  const last=PLACES.pop();if(i<PLACES.length){PLACES[i]=last;last.index=i;}
}
function hideLabel(L) {
  if (L.on) { L.el.classList.remove('is-visible'); L.on = false; }
  recycleLabelNode(L);
}
function labelReach(L, agl, camHigh) {
  const kind=L.p.kind;
  if (kind==='pin') return Math.max(300000,camHigh*3);
  if (kind==='country') return Math.max(600000,camHigh*3);
  if (kind==='govname') return Math.max(120000,camHigh*2.5);
  const local=Math.min(L.max,50000,20000+agl*3);
  return kind==='city' ? Math.max(local,camHigh*1.6) : local;
}
function updateLabels(now, agl) {
  if (document.hidden) return;
  // Full discovery is capped at 4 Hz. Other frames visit only displayed labels.
  const scan = now-labelScan >= 250;
  if (scan) labelScan = now;
  if (!scan && !activeLabels.length) return;
  const camPos = viewer.camera.positionWC, camDir = viewer.camera.directionWC;
  const camHigh = Math.max(agl, (viewer.camera.positionCartographic?.height||0)-(typeof ground==='number'&&Number.isFinite(ground)?ground:0));
  // Always recheck visible labels (including their wider exit distance). For
  // new ones, reject distant points before sorting or checking layer rules.
  if(scan){
    labelNodesThisScan=0;labelCandidates.length=0;candidateSet.clear();
    for(const L of activeLabels){labelCandidates.push(L);candidateSet.add(L);}
    const consider=L=>{
      if(!L.pos || L.removed || candidateSet.has(L))return;
      if(L.p.kind==='country' && camHigh<60000)return;
      const reach=labelReach(L,agl,camHigh);
      if(Math.abs(L.pos.x-camPos.x)>=reach || Math.abs(L.pos.y-camPos.y)>=reach || Math.abs(L.pos.z-camPos.z)>=reach)return;
      candidateSet.add(L);labelCandidates.push(L);
    };
    if(nameLabelsDirty){nameLabelsDirty=false;for(const [iso,list] of nameLabels){const live=list.filter(L=>!L.removed);if(live.length)nameLabels.set(iso,live);else nameLabels.delete(iso);}}
    for(const L of PIN_LABELS)consider(L);
    if(agl<2600)for(const L of STREET_LABELS)consider(L);   // roads.js
    for(const [iso,list] of nameLabels){
      if(typeof countrySelected==='function'&&!countrySelected(iso))continue;
      for(const L of list)consider(L);
    }
    const local=countryLabels.get(typeof regionShownIso==='undefined'?null:regionShownIso);
    let scanned=0;
    if(local?.length)for(;scanned<Math.min(32,local.length);scanned++){
      consider(local[regionLabelCursor++%local.length]);
    }
    for(let i=0;i<Math.min(LABEL_SCAN_LIMIT-scanned,PLACES.length);i++){
      consider(PLACES[labelCursor++%PLACES.length]);
    }
    const kindOrder=L=>L.p.kind==='pin'?-2:L.p.kind==='country'?-1:L.p.kind==='govname'?0:L.p.kind==='city'?1:2;
    labelCandidates.sort((a,b)=>kindOrder(a)-kindOrder(b)||(b.p.prominence||0)-(a.p.prominence||0)||a.rank-b.rank);
  }
  const candidates = scan ? labelCandidates : activeLabels;
  if (!candidates.length) return;
  // Climbing packs the places closer on screen. City names shrink with altitude (down to 60%) so they keep
  // fitting side by side instead of being dropped for overlapping.
  const altScale = Math.max(.6,Math.min(1,1-.27*Math.log10(Math.max(1,camHigh/20000))));
  if(Math.abs(altScale-labelAltScale)>.02){
    labelAltScale=altScale;
    $('labels').style.setProperty('--alt-scale',Math.max(.71,altScale).toFixed(2));
    $('labels').style.setProperty('--province-scale',Math.max(.81,altScale).toFixed(2));
  }
  const width = scene.canvas.clientWidth, height = scene.canvas.clientHeight;
  if(scan)labelRectCount=0;
  const size=scan?labelSizeScale():1;
  const maxCities=camHigh>750000?Math.max(4,Math.round(width*height/105000)):camHigh>200000?18:LABEL_VISIBLE_LIMIT;
  let cityLabels=0,streets=0;const maxStreets=typeof touchScreen!=='undefined'&&touchScreen?9:26;
  let kept = 0, groundChecked = false;
  for (const L of candidates) {
    if (kept>=LABEL_VISIBLE_LIMIT || L.removed) {hideLabel(L);continue;}
    if (!L.pos || !labelEnabled(L,camHigh)) { hideLabel(L); continue; }
    if(L.p.kind==='city'&&cityLabels>=maxCities){hideLabel(L);continue;}
    // At orbital distances a screen projection alone also returns places
    // behind the Earth. Reject them before they can crowd out visible names.
    if(camHigh>80000){
      const p=L.pos;
      if((camPos.x-p.x)*p.x+(camPos.y-p.y)*p.y+(camPos.z-p.z)*p.z < -1.4e11){hideLabel(L);continue;}
    }
    const big = L.p.kind === 'city' || L.p.kind === 'airport' || L.p.kind === 'port' || L.p.kind === 'govname' || L.p.kind === 'country' || L.p.kind === 'pin';
    if(L.p.kind==='country'&&camHigh<(L.on?50000:60000)){hideLabel(L);continue;}
    const d = Cesium.Cartesian3.distance(camPos,L.pos);
    // Names follow the layer switches at every altitude: the reach grows with the camera height, so governorate
    // names (and city names, when the cities layer is on) also show from the top view. Overlaps are dropped below.
    // Continuous in altitude (no jump at any height), and a name already on screen keeps a 20% wider reach,
    // so climbing or descending a little never makes names blink.
    const far = labelReach(L,agl,camHigh)*(L.on?1.2:1);
    if ((!big && agl>12000) || d <= (L.near ?? 1500) || d >= far ||
        Cesium.Cartesian3.dot(Cesium.Cartesian3.subtract(L.pos,camPos,scratch.delta),camDir)<=0) { hideLabel(L); continue; }
    const s = toWin(scene,L.pos,scratch.screen);
    if (!s || !Number.isFinite(s.x) || !Number.isFinite(s.y) || s.x<0 || s.y<0 || s.x>width || s.y>height) { hideLabel(L); continue; }
    // Reserve the whole text box, not just its anchor cell; no layout reads per frame.
    if(scan&&!reserveLabel(L,s,width,height,size)){hideLabel(L);continue;}
    if(L.p.kind==='street'&&++streets>maxStreets){hideLabel(L);continue;}
    if(L.p.kind==='city')cityLabels++;
    if(!L.el && (!scan || !ensureLabelNode(L)))continue;
    // Only pick terrain for a visible label. Ray picks can cost several ms.
    // A missing tile can take seconds: space retries out instead of exhausting
    // them in the first few frames and leaving the name floating forever.
    if (!groundChecked && !L.grounded && d<40000 && L.p.kind!=='country' && L.p.kind!=='pin' &&
        now >= (L.retryGroundAt || 0) && typeof tiles!=='undefined' && tiles) {
      groundChecked = true;
      const cg = L.ll || (L.ll = Cesium.Cartographic.fromCartesian(L.pos));
      const g = tiles.getHeight(cg, scene) ?? scene.globe?.getHeight(cg);
      if (Number.isFinite(g) && g > -450 && g < 9000) {
        L.pos = Cesium.Cartesian3.fromRadians(cg.longitude, cg.latitude, g + (L.p.kind==='street'?3:30));
        L.grounded = true;
      } else {
        L.groundDelay = Math.min(2000, (L.groundDelay || 0) + 250);
        L.retryGroundAt = now + L.groundDelay;
      }
    }
    const x = Math.round(s.x), y = Math.round(s.y);
    if (x !== L.x || y !== L.y) { L.el.style.transform = `translate(${x}px,${y}px) translate(-50%,-100%)`; L.x=x; L.y=y; }
    if (!L.on) { L.el.classList.add('is-visible'); L.on=true; }
    activeLabels[kept++] = L;
  }
  activeLabels.length = kept;
}
