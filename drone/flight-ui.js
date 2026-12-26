// UI state is bounded; map redraws and the single shadow update run at most 5 Hz.
const motionPreference = matchMedia("(prefers-reduced-motion: reduce)");
const prefs = { invertMouseY: false, labelSize: "normal", reduceMotion: motionPreference.matches, sensitivity: 1, speed: 1, cityNames: true, officialNames: true, transportNames: true, streetNames: false, tint: true, helpSeen: false, nightMode: false, mapScale: false, mapRotate: false, cameraDistance: 1 };
try {
  const saved = JSON.parse(localStorage.getItem('drone-prefs') || '{}');
  if (['small','normal','large'].includes(saved.labelSize)) prefs.labelSize = saved.labelSize;
  for (const k of Object.keys(prefs)) {
    if (typeof prefs[k] === 'boolean' && typeof saved[k] === 'boolean') prefs[k] = saved[k];
  }
  for (const [k,min,max] of [['sensitivity',.3,3],['speed',.5,3]]) if (Number.isFinite(saved[k])) prefs[k] = Math.max(min,Math.min(max,saved[k]));
} catch (_) {}
// Street names start off for everyone (owner, 25 Dec), also where an older version had saved them on.
try { if (localStorage.getItem('drone-street-names') !== '2') { prefs.streetNames = false; const old = JSON.parse(localStorage.getItem('drone-prefs') || '{}'); old.streetNames = false; localStorage.setItem('drone-prefs',JSON.stringify(old)); localStorage.setItem('drone-street-names','2'); } } catch (_) {}
// The wheel's camera distance is for this visit only: one stray scroll used to change the view for good, with nothing on
// screen to undo it. Mouse direction and sensitivity go back to normal once (owner, 26 Dec: view and mouse were off).
try { if (localStorage.getItem('drone-view-reset') !== '1') { prefs.invertMouseY = false; prefs.sensitivity = 1; const old = JSON.parse(localStorage.getItem('drone-prefs') || '{}'); old.invertMouseY = false; old.sensitivity = 1; localStorage.setItem('drone-prefs',JSON.stringify(old)); localStorage.setItem('drone-view-reset','1'); } } catch (_) {}
const coarse = matchMedia('(pointer: coarse)').matches;
const touch = { f:0, s:0, u:0 };
const startPoint = {...st};
let flight = null, cardTimer = 0, provinceData = {}, uiTime = -Infinity, miniPaths = [];
fetch('../info/prov-data.json').then(r => { if (!r.ok) throw Error(r.status); return r.json(); }).then(async data => {
  await whenVisible();
  provinceData = data;
  if (!$('reg-card').hidden) renderRegionCard();
}).catch(err => console.warn('Governorate information unavailable:', err));
let cardRegion = null, cardFactLimit = 2;
function renderRegionCard() {
  const box = $('reg-card'); box.replaceChildren();
  if (!cardRegion) return;
  // Always closable by touch: opened from the menu the card has focus, so it does not time out by itself (owner, 26 Dec).
  const close = document.createElement('button'); close.type = 'button'; close.className = 'card-close'; close.textContent = '×';
  close.setAttribute('aria-label','سكّر المعلومات'); close.onclick = hideRegionCard; box.append(close);
  const p = cardRegion.properties, d = provinceData[p.key];
  const name = document.createElement('strong'); name.textContent = p.ar + (p.arMissing ? ' *' : ''); box.append(name);
  if (!d) return;
  const country = document.createElement('p'); country.textContent = COUNTRY[p.iso] || ''; box.append(country);
  if (d.cap) { const cap = document.createElement('p'); cap.textContent = 'مركز المحافظة: ' + d.cap; box.append(cap); }
  const facts = document.createElement('ul');
  (Array.isArray(d.f) ? d.f : []).filter(f => typeof f === 'string').slice(0,cardFactLimit).forEach(f => { const li = document.createElement('li'); li.textContent = f; facts.append(li); }); box.append(facts);
}
function showRegionCard(region = here.reg, factLimit = 2) {
  cardRegion = region; cardFactLimit = factLimit;
  clearVisibleTimeout(cardTimer); renderRegionCard(); $('reg-card').hidden = !region;
  if (region) cardTimer = visibleTimeout(() => $('reg-card').hidden = true,8000);
}
function hideRegionCard() { clearVisibleTimeout(cardTimer); $('reg-card').hidden = true; }
function toggleInfo() { if ($('reg-card').hidden) showRegionCard(); else hideRegionCard(); }
const panelIds = ['teleport-panel','settings-panel','help-panel','search-panel','facility-panel'];
function panelOpen() { for(const id of panelIds)if(!$(id).hidden)return true;return false; }
const touchResets = [];
// stick speed gear 1-3 (two quick taps on the stick's middle; used by flight.js moveBoost)
let touchGear=(()=>{try{const g=parseInt(localStorage.getItem('drone-gear'),10);return g>=1&&g<=3?g:1;}catch(_){return 1;}})();
const GEAR_SPEED=[0,1,2,6];
function resetInput() {
  touchResets.forEach(reset=>reset());
  keys.clear();boost.clear();lastTap.clear();syncBoostBadge();
  touch.f=touch.s=touch.u=0;vel.f=vel.s=vel.u=0;
  if(typeof flyTurn==='number')flyTurn=0;
  $('stick').style.transform='';
}
let panelReturnFocus = null;
function closePanels(restore = true) {
  const wasOpen = panelOpen();
  panelIds.forEach(id => $(id).hidden = true);
  if (restore && wasOpen) {
    let target = panelReturnFocus; panelReturnFocus = null;
    if(target?.closest?.('#phone-tools'))target=document.getElementById('phone-more');
    if (target?.isConnected && target.matches('button,input,select,textarea,a[href],[tabindex]') && target.getClientRects().length) target.focus();
    else $('teleport-button').focus();
  }
}
function togglePanel(id) { if(prefs.hideAll)return;const open = $(id).hidden; if (open && !panelOpen()) panelReturnFocus = document.activeElement; closePanels(!open); if (open) { document.exitPointerLock?.(); resetInput(); $(id).hidden = false; $(id).querySelector('button').focus(); } }
const shortcuts = { KeyI:toggleInfo, KeyT:() => togglePanel('teleport-panel'), KeyO:() => togglePanel('settings-panel'), KeyR:() => flyTo(startPoint) };
$('teleport-button').onclick = shortcuts.KeyT; $('settings-button').onclick = shortcuts.KeyO;
$('info-button').onclick = toggleInfo; $('home-button').onclick = shortcuts.KeyR;
document.querySelectorAll('[data-close]').forEach(b => b.onclick = closePanels);
for (const k of Object.keys(prefs)) {
  const input = $(k), isBool = typeof prefs[k] === 'boolean', isChoice = k === 'labelSize';
  if (!input) continue;
  if (isBool) input.checked = prefs[k]; else { input.value = prefs[k]; if (!isChoice) $(k+'-value').textContent = prefs[k]+'×'; }
  input.addEventListener('input', () => {
    prefs[k] = isBool ? input.checked : isChoice ? input.value : Number(input.value);
    if (!isBool && !isChoice) $(k+'-value').textContent = prefs[k]+'×';
    if (k === 'labelSize' || k === 'reduceMotion') applyComfort();
    if (k === 'officialNames') OFFICIAL.forEach(b => { if (b.entity) b.entity.show = prefs.officialNames; });
    try { localStorage.setItem('drone-prefs',JSON.stringify(prefs)); } catch (_) {}
  });
}
function labelEnabled(L,camHigh=0) {
  if(L.p.kind==='pin')return !prefs.hideAll&&(!L.sightKey||L.exact||typeof mapFrameTarget==='undefined'||mapFrameTarget?.sightKey!==L.sightKey);
  if(L.p.kind==='street')return prefs.streetNames&&!prefs.hideAll;
  if(prefs.hideAll||!countrySelected(L.iso||placeCountry(L.p)))return false;
  const k=L.p.kind;
  // Switched off with "−" (regions-runtime.js): its name goes too.
  if(k==='govname'&&regionHidden(L.region?.properties.key))return false;
  if((k==='city'||k==='town')&&regionHidden(L.p.key||(L.p.wikidata?'point:'+L.p.wikidata:L.p.region+'~'+L.p.en),L.p.region||L.p.gov))return false;
  // Only the lowest switched-on level is written on the map; the levels above it are in the side key (#map-key).
  // per-country governorates / cities choice (regions-runtime.js countryLayers)
  const li=L.iso||placeCountry(L.p),g=prefs.governorateLayer&&govOn(li),c=prefs.citiesLayer&&cityOn(li);
  if(k==='country'||k==='govname'){
    const row=lazyCountries.get(li);
    // A checked cities switch must not suppress all names if there are no
    // points yet. At country altitude give province names first claim.
    const citiesVisible=c&&!!(row?.cityCount||row?.pointCount)&&selectedCityReady.has(li);
    if(k==='country')return prefs.countryLayer&&countryOn(li)&&!g&&!citiesVisible;
    return g&&(!citiesVisible||camHigh>=80000);
  }
  if(k==='city'||k==='town')return c;   // the cities switch shows their names too
  if(k==='airport'||k==='port'||k==='train')return prefs.transportNames;
  return prefs.officialNames;
}
function flyTo(target) {
  if (!target || !Number.isFinite(target.lon) || !Number.isFinite(target.lat) || !Number.isFinite(target.h) ||
      Math.abs(target.lon)>180 || Math.abs(target.lat)>90 || target.h<25 || target.h>3000000) return false;
  closePanels(); document.exitPointerLock?.(); resetInput();
  if(typeof resetGuideTrack==='function')resetGuideTrack();
  if(typeof clearMapFrame==='function')clearMapFrame();
  const from = {...st}; from.heading = Math.atan2(Math.sin(st.heading),Math.cos(st.heading));
  const distance=typeof greatCircle==='function'?greatCircle([from.lon,from.lat],[target.lon,target.lat]).km:0;
  // On intercity hops avoid streaming street-level scenery all along a
  // fast transition. Keep short camera moves at their requested heights.
  const arc=distance>20?Math.min(1800000,(distance-20)*240):0;
  flight = { from, to: {...target, heading:Number.isFinite(target.heading)?target.heading:0, look:Number.isFinite(target.look)?target.look:-.32}, time:performance.now(),arc };
  if(typeof prefs!=='undefined'&&prefs.reduceMotion&&distance>20)flight.duration=1;
  return true;
}
function advanceFlight(now) {
  if (!flight) return;
  if (!Number.isFinite(now)) return;
  const t = Math.max(0,Math.min(1,(now-flight.time)/(flight.duration || 1500))), a = t*t*(3-2*t);
  const deltaLon=flight.to.lon-flight.from.lon;
  st.lon=t===1?flight.to.lon:flight.from.lon+((deltaLon+540)%360-180)*a;
  st.lat=flight.from.lat+(flight.to.lat-flight.from.lat)*a;
  st.h=Math.min(3000000,flight.from.h+(flight.to.h-flight.from.h)*a+(flight.arc||0)*4*a*(1-a));
  const turn=flight.to.heading-flight.from.heading;
  st.heading=t===1?flight.to.heading:flight.from.heading+Math.atan2(Math.sin(turn),Math.cos(turn))*a;
  st.look=flight.from.look+(flight.to.look-flight.from.look)*a;
  aim.heading = st.heading; aim.look = st.look;
  if (t === 1) {
    // The last terrain sample on a long hop belongs to another city. Do
    // not let that city's hill lift the camera while the new tiles arrive.
    if((flight.arc||flight.to.sightKey)&&typeof ground!=='undefined'){
      ground=Number.isFinite(flight.to.groundHint)?flight.to.groundHint:0;
      groundSampleTime=-Infinity;groundSampleValue=null;
    }
    if((flight.to.mapFrame||flight.to.sightKey)&&typeof setMapFrame==='function')setMapFrame(flight.to);
    flight = null; sampleT = 1; updatePlace();
  }
}
let mapProject = null, mapPixelsPerKm = 0;
function initNavigation() {
  const list = $('destinations'); list.replaceChildren();
  appendRegionDestinations(list);
  initCountryPicker();
}
function setMinimapCountry(iso) {
  if (iso === minimapCountry || !countryRegions.has(iso)) return;
  minimapCountry = iso;
  const features = countryRegions.get(iso);
  $('minimap').setAttribute('aria-label','خريطة محافظات ' + COUNTRY[iso] + ' ومكان الدرون');
  const bounds = features.reduce((b,f) => [Math.min(b[0],f.bb[0]),Math.min(b[1],f.bb[1]),Math.max(b[2],f.bb[2]),Math.max(b[3],f.bb[3])],[180,90,-180,-90]);
  const cos = Math.cos((bounds[1]+bounds[3])/2*Math.PI/180), scale = 328/Math.max((bounds[2]-bounds[0])*cos,bounds[3]-bounds[1]);
  mapPixelsPerKm = scale / 111.32;
  mapProject = (lon,lat) => [180+(lon-(bounds[0]+bounds[2])/2)*cos*scale,180-(lat-(bounds[1]+bounds[3])/2)*scale];
  miniPaths = features.map(f => {
    const path = new Path2D();
    polysOf(f.geometry).forEach(poly => poly.forEach(r => { r.forEach(([lon,lat],i) => { const [x,y] = mapProject(lon,lat); if (i) path.lineTo(x,y); else path.moveTo(x,y); }); path.closePath(); }));
    return {f,path};
  });
}
const compassNames = ['ش','ق','ج','غ'];
for (let deg=-360;deg<=720;deg+=30) {
  const mark = document.createElement('span'); mark.style.left = (deg*2)+'px';
  if(deg%90!==0)mark.className='bearing-tick';
  mark.textContent = deg%90 === 0 ? compassNames[((deg/90)%4+4)%4] : '·'; $('compass-track').append(mark);
}
const shadowScratch = { ground:new Cesium.Cartographic(), pos:new Cesium.Cartesian3(), delta:new Cesium.Cartesian3(), screen:new Cesium.Cartesian2() };
let groundSampleTime=-Infinity, groundSampleValue=null, groundSpike=null;
let launchSurface={lon:st.lon,lat:st.lat};
function sampleGroundHeight(now){
  if(now-groundSampleTime>=200){
    groundSampleTime=now;
    // Cesium's own height query opens every tile near the ray: 10-48 ms, five times a
    // second, over a city. The attack ray checks the tile boxes first (about 1 ms).
    const g=tiles && (typeof AttackWorld!=='undefined'&&tiles._selectedTiles ? AttackWorld.solid({lon:st.lon,lat:st.lat,h:8000}) :
      tiles.getHeight(Cesium.Cartographic.fromDegrees(st.lon,st.lat,0,shadowScratch.ground),scene));
    groundSampleValue=Number.isFinite(g)&&g>-450&&g<9000?g:null;
    // An unfinished parent tile can briefly report a surface several kilometres
    // above the launch point. Once pushed up, the pilot would never descend.
    // Keep the known launch floor only until detail arrives or we leave the area.
    if(launchSurface){
      if(Math.abs(st.lon-launchSurface.lon)>.012 || Math.abs(st.lat-launchSurface.lat)>.012 ||
          (typeof mapFrameTarget!=='undefined' && mapFrameTarget?.sightKey)) launchSurface=null;
      else if(groundSampleValue!==null){
        if(tiles.tilesLoaded!==false) launchSurface=null;
        else if(g>ground+300 && g>st.h-25) groundSampleValue=null;
      }
    }
    // The same parent tiles turn up after a jump to another city (Manhattan to
    // Ramallah put the pilot at 4029 m). Wait for detail before believing them.
    if(groundSampleValue!==null && tiles.tilesLoaded===false && g>ground+300 && g>st.h-25){
      if(!groundSpike || Math.abs(g-groundSpike.g)>45)groundSpike={g,since:now};
      if(now-groundSpike.since<8000)groundSampleValue=null;
    }else groundSpike=null;
    // A single coarse tile can put the ocean hundreds of metres in the air.
    // A locked camera can wait a second for repeatable surface readings.
    if(typeof mapFrameTarget!=='undefined'&&mapFrameTarget?.sightKey){
      const target=mapFrameTarget,previous=target.sample;
      target.sample=groundSampleValue;
      if(!Number.isFinite(previous)||Math.abs(g-previous)>45)target.sampleSince=now;
      if(groundSampleValue!==null&&g>st.h-25){
        if(now-target.sampleSince<1200)groundSampleValue=null;
        else{
          target.h=st.h=g+50;
          if(target.distance)target.look=aim.look=st.look=-Math.atan2(st.h-target.groundHint,target.distance);
        }
      }
    }
  }
  return groundSampleValue;
}
// World small map (owner's request): with no ticked country on the small map, show the world's coasts and borders
// around the drone (world-mini.json from make-world-mini.mjs), the drone in the middle.
let worldMini=null,worldMiniAsked=false,worldMiniRetryAt=0,worldMiniDelay=5000;
function worldMiniPaths(){
  if(!worldMiniAsked&&performance.now()<worldMiniRetryAt)return;
  if(!worldMiniAsked){worldMiniAsked=true;fetch('world-mini.json').then(r=>{if(!r.ok)throw Error(r.status);return r.json();}).then(j=>{
    const lines=new Path2D(),land=new Path2D();
    const add=(path,a,close)=>{for(let i=0;i<a.length;i+=2){if(i&&Math.abs(a[i]-a[i-2])>180)path.moveTo(a[i],a[i+1]);else if(i)path.lineTo(a[i],a[i+1]);else path.moveTo(a[i],a[i+1]);}if(close)path.closePath();};
    for(const a of j.land)add(land,a,true);for(const a of j.lines)add(lines,a,false);
    worldMini={lines,land};uiTime=-Infinity;
  }).catch(()=>{
    worldMiniAsked=false;
    worldMiniRetryAt=performance.now()+worldMiniDelay;
    worldMiniDelay=Math.min(60000,worldMiniDelay*2);
  });}
}
const WORLD_MINI_SPAN=30;   // degrees of latitude across the small map
let miniProjection=null;
function drawWorldMini(ctx){
  const w=worldMini;if(!w)return;
  const scale=360/WORLD_MINI_SPAN,xScale=scale*Math.max(.2,Math.cos(st.lat*Math.PI/180));
  // Turns and east/west motion only move the canvas. Keep line widths in map pixels.
  if(!miniProjection||miniProjection.xScale!==xScale){
    const matrix=new DOMMatrix([xScale,0,0,-scale,0,0]);
    const land=new Path2D(),lines=new Path2D();
    land.addPath(w.land,matrix);lines.addPath(w.lines,matrix);
    miniProjection={xScale,land,lines};
  }
  ctx.translate(180-st.lon*xScale,180+st.lat*scale);
  ctx.fillStyle='#51675f';ctx.fill(miniProjection.land,'evenodd');
  ctx.strokeStyle='#e7dfcaad';ctx.lineWidth=1.9;ctx.stroke(miniProjection.lines);
}
let lastMiniView = null;
// Read settings rather than layout (offsetParent forces a synchronous reflow
// just after the label transforms). The screen picker loads after this file.
function showsFlightPart(part) {
  return !prefs.hideAll && !(typeof photoMode!=='undefined' && photoMode) &&
    (typeof screenParts==='undefined' || screenParts[part]);
}
function drawMinimap(force) {
  if (!showsFlightPart('minimap')) {
    lastMiniView=miniProjection=null;
    return;
  }
  const canvas = $('minimap');
  const worldMode = !mapProject || prefs.governorateLayer === false || (miniPaths.length > 0 && !miniPaths.some(p => countrySelected(p.f.properties.iso)));
  // Retry only on a visible map tick. An unchanged placeholder needs no repaint.
  if(worldMode&&!worldMini)worldMiniPaths();
  if(!worldMode)miniProjection=null;
  // The canvas keeps its pixels when hovering. The only change to the visited set
  // during play is a new visit. New country paths and world data have new identities.
  const view = [st.lon,st.lat,st.heading,prefs.mapRotate,prefs.mapScale,canvas.width,canvas.height,
    worldMode,worldMode ? worldMini : miniPaths,here.reg,visitedRegions.size];
  if (!force && lastMiniView && view.every((value,i)=>value===lastMiniView[i])) return;
  lastMiniView = view;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(canvas.width/360,0,0,canvas.height/360,0,0); ctx.clearRect(0,0,360,360);
  const mapAngle = prefs.mapRotate ? -st.heading : 0, mapFit = prefs.mapRotate ? Math.SQRT1_2 : 1;
  ctx.save(); ctx.translate(180,180); ctx.rotate(mapAngle); ctx.scale(mapFit,mapFit); ctx.translate(-180,-180);
  if (worldMode) drawWorldMini(ctx);
  else for (const {f,path} of miniPaths) {
    if(!countrySelected(f.properties.iso)||!prefs.governorateLayer)continue;
    ctx.strokeStyle = f.color.toCssColorString(); ctx.lineWidth = 2;
    const visited = visitedRegions.has(f.properties.key);
    if (f === here.reg || visited) { ctx.fillStyle = f.color.withAlpha(f === here.reg ? (visited ? .38 : .25) : .18).toCssColorString(); ctx.fill(path,'evenodd'); } ctx.stroke(path);
  }
  ctx.restore();
  if (worldMode || mapProject) {
    let [x,y] = worldMode ? [180,180] : mapProject(st.lon,st.lat);
    const dx=x-180, dy=y-180;
    x=180+mapFit*(dx*Math.cos(mapAngle)-dy*Math.sin(mapAngle));
    y=180+mapFit*(dx*Math.sin(mapAngle)+dy*Math.cos(mapAngle));
    const outside = x<10 || x>350 || y<10 || y>350;
    x=Math.max(10,Math.min(350,x)); y=Math.max(10,Math.min(350,y));
    ctx.save(); ctx.translate(x,y); ctx.rotate(st.heading+mapAngle); ctx.beginPath(); ctx.moveTo(0,-17); ctx.lineTo(11,11); ctx.lineTo(0,6); ctx.lineTo(-11,11); ctx.closePath(); ctx.fillStyle=outside?'#ffad78':'#ffe1a6'; ctx.strokeStyle='#171917';ctx.lineWidth=4;ctx.stroke();ctx.fill();ctx.restore();
  }
  ctx.fillStyle='#f1ddb6'; ctx.font='500 22px Alexandria,system-ui'; ctx.textAlign='center';
  ctx.fillText('ش',180+155*Math.sin(mapAngle),180-155*Math.cos(mapAngle));
  if (prefs.mapScale && mapPixelsPerKm && !worldMode) {
    // Approximate scale at the projection's central latitude, in logical canvas pixels.
    const px=mapPixelsPerKm*mapFit, raw=90/px, power=10**Math.floor(Math.log10(raw));
    const km=([5,2,1].find(n => n*power<=raw) || 1)*power, width=km*px;
    ctx.fillStyle='#101a26dd';ctx.fillRect(10,308,Math.max(150,width+20),44);
    ctx.strokeStyle='white';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(20,332);ctx.lineTo(20,340);ctx.lineTo(20+width,340);ctx.lineTo(20+width,332);ctx.stroke();
    ctx.textAlign='left';ctx.font='20px Alexandria,system-ui';ctx.fillStyle='#eee7d9';ctx.fillText(km.toLocaleString('ar')+' كم تقريباً',20,329);
  }
}
// Only a current, measured surface can back the lift hint. Never cast another ray.
let liftHint=null,liftReading=-1,liftNumbers=null;
function refreshLiftHint(now,clear=false){
  if(!liftHint)return;
  const held=keys.has('TouchRise')||keys.has('TouchFall');
  if(!held&&liftReading===-1)return;
  const height=st.h-groundSampleValue;
  const valid=held&&!clear&&!flight&&!document.hidden&&!panelOpen()&&!photoMode&&
    !showsFlightPart('altimeter')&&!showsFlightPart('hud')&&
    Number.isFinite(groundSampleValue)&&now-groundSampleTime<=400&&height>=0;
  const metres=valid?Math.round(height):-1;
  if(metres===liftReading)return;
  liftReading=metres;liftHint.hidden=metres<0;
  if(metres>=0){
    liftNumbers??=new Intl.NumberFormat('ar',{maximumFractionDigits:1});
    liftHint.textContent='≈ '+(metres>=10000?liftNumbers.format(metres/1000)+' كم':liftNumbers.format(metres)+' م');
  }
}
function updateNavigation(now) {
  if (document.hidden) return;
  if (now-uiTime < 200) return;
  drawMinimap(uiTime===-Infinity);
  uiTime = now;
  if (showsFlightPart('compass')) {
    const heading = ((st.heading*180/Math.PI)%360+360)%360;
    $('compass-track').style.transform = `translateX(${-heading*2}px)`;
  }
  // Keep selected coordinates stable for copying.
  if (showsFlightPart('hud') && document.activeElement !== $('coordinates')) {
    const value = st.lat.toFixed(5)+', '+st.lon.toFixed(5);
    if ($('coordinates').value!==value) $('coordinates').value=value;
  }
  const shadow = $('shadow');
  // The interpolator hides the shadow. Sampling here would undo the long-hop
  // terrain guard in flight.js and spend time probing cities we fly over.
  if (typeof flight!=='undefined' && flight) {
    if(shadow.style.display!=='none')shadow.style.display='none';
    return;
  }
  // Never project a guessed ground height: hide the shadow until a tile supplies it.
  const g = sampleGroundHeight(now);
  if(liftHint)refreshLiftHint(now);
  if (!Number.isFinite(g) || g < -450 || g > 9000 || st.h-g >= 600 || st.h-g < 0) { if(shadow.style.display!=='none')shadow.style.display='none'; return; }
  const pos = Cesium.Cartesian3.fromDegrees(st.lon,st.lat,g+.5,undefined,shadowScratch.pos);
  const delta = Cesium.Cartesian3.subtract(pos,viewer.camera.positionWC,shadowScratch.delta);
  const screen = Cesium.Cartesian3.dot(delta,viewer.camera.directionWC)>0 && toWin(scene,pos,shadowScratch.screen);
  if (!screen || screen.x<0 || screen.y<0 || screen.x>scene.canvas.clientWidth || screen.y>scene.canvas.clientHeight) { shadow.style.display='none'; return; }
  shadow.style.display='block'; shadow.style.opacity=String(.8*(1-(st.h-g)/600));
  shadow.style.transform=`translate(${screen.x}px,${screen.y}px) translate(-50%,-50%)`;
}
if (coarse) {
  function bindDrag(el,move,end,control) {
    let id = null;
    el.addEventListener('pointerdown',e => {
      if(id!==null||document.hidden||photoMode||panelOpen()||flight)return;
      e.preventDefault();
      try{el.setPointerCapture(e.pointerId);}catch(_){end(null);return;}
      id=e.pointerId;if(control)pressMovement(control);move(e,true);
    });
    el.addEventListener('pointermove',e => { if(e.pointerId===id) move(e,false); });
    const finish = e => { if(e.pointerId===id) { id=null;if(control)releaseMovement(control,e.type !== 'pointerup');end(e.type==='pointerup'?e:null); } };
    touchResets.push(() => { const old=id; id=null; if(old !== null && el.hasPointerCapture(old))el.releasePointerCapture(old); end(null); });
    for(const event of ['pointerup','pointercancel','lostpointercapture']) el.addEventListener(event,finish);
  }
  // Speed gear (owner, 11 Dec): two quick taps on the middle of the stick switch 1 → 2 → 3 → 1; the badge beside the
  // stick (#gear-badge) shows it. Gear 2 doubles the stick's speed, gear 3 is the ×6 speed (flight.js, moveBoost).
  let tapStart=-Infinity,lastGearTap=-Infinity,downX,downY,stickX,stickY;
  const showGear=()=>{const el=$('gear-badge');if(el)el.textContent='سرعة \u2066×'+'٠١٢٣٤٥٦'[GEAR_SPEED[touchGear]]+'\u2069';};showGear();
  const nextGear=()=>{
    lastGearTap=tapStart=-Infinity;lastTap.delete('TouchMove');
    touchGear=touchGear%3+1;showGear();
    try{localStorage.setItem('drone-gear',String(touchGear));}catch(_){}
  };
  $('gear-badge')?.addEventListener('click',nextGear);   // the badge itself is a button too (owner, 11 Dec)
  bindDrag($('joystick'),(e,first) => {
    if(first){
      const b=$('joystick').getBoundingClientRect();stickX=b.left+b.width/2;stickY=b.top+b.height/2;
      downX=e.clientX;downY=e.clientY;
      tapStart=Math.hypot(downX-stickX,downY-stickY)<=22?performance.now():-Infinity;
    }
    const dx=e.clientX-stickX,dy=e.clientY-stickY;
    if(Math.hypot(e.clientX-downX,e.clientY-downY)>10)tapStart=-Infinity;
    // Filter a resting thumb radially. Keep the original full throw and diagonal.
    const distance=Math.hypot(dx,dy);
    if(distance<=3){
      touch.s=touch.f=0;$('stick').style.transform='';return;
    }
    const scale=Math.min(1,(distance-3)/37)/distance;
    touch.s=dx*scale;touch.f=-dy*scale;
    $('stick').style.transform=`translate(${touch.s*36}px,${-touch.f*36}px)`;
  },e=>{
    touch.s=touch.f=0;$('stick').style.transform='';
    const now=performance.now(),tap=e&&now-tapStart<300&&Math.hypot(e.clientX-downX,e.clientY-downY)<=10;
    tapStart=-Infinity;
    if(!tap){lastGearTap=-Infinity;return;}
    if(now-lastGearTap<450)nextGear();
    else {
      // A centre tap belongs to the gear gesture, never to a directional boost.
      lastTap.delete('TouchMove');lastGearTap=now;
    }
  },'TouchMove');
  // Look around: drag anywhere on the 3D view (owner's request: no separate «اسحب لتلفّ» box). One finger only; the
  // joystick and the arrows capture their own touches, so they never turn the camera.
  let lookId=null,lx=0,ly=0;
  const view=$('c');view.style.touchAction='none';
  view.addEventListener('pointerdown',e=>{
   if(lookId!==null||e.pointerType==='mouse'||document.hidden||photoMode||panelOpen()||flight)return;
   // Capture can fail when the OS has already taken this contact. Leave the next drag free.
   try{view.setPointerCapture(e.pointerId);}catch(_){return;}
   lookId=e.pointerId;lx=e.clientX;ly=e.clientY;
  });
  view.addEventListener('pointermove',e=>{
   if(e.pointerId!==lookId)return;
   if(!flight&&!panelOpen()){st.heading+=(e.clientX-lx)*.006*prefs.sensitivity;st.look=Math.max(LOOK_DOWN,Math.min(LOOK_UP,st.look-(e.clientY-ly)*.006*prefs.sensitivity));aim.heading=st.heading;aim.look=st.look;}
   lx=e.clientX;ly=e.clientY;
  });
  for(const event of ['pointerup','pointercancel','lostpointercapture'])view.addEventListener(event,e=>{if(e.pointerId===lookId)lookId=null;});
  touchResets.push(()=>{
    const old=lookId;lookId=null;
    if(old!==null&&view.hasPointerCapture?.(old))view.releasePointerCapture(old);
  });
  const liftDown=(_,first)=>{if(first&&typeof DEVICE!=='undefined'&&DEVICE==='phone'){
    if(!liftHint){
      liftHint=document.createElement('span');liftHint.id='lift-height';liftHint.hidden=true;
      liftHint.setAttribute('aria-label','الارتفاع التقريبي فوق الأرض');$('lift').append(liftHint);
    }
    refreshLiftHint(performance.now());
  }};
  const liftUp=e=>{if(typeof liftHint!=='undefined'&&liftHint)refreshLiftHint(performance.now(),!e);};
  bindDrag($('touch-rise'),liftDown,liftUp,'TouchRise');bindDrag($('touch-fall'),liftDown,liftUp,'TouchFall');
  // Rotation moves the stick's centre. Ignore moves from the old contacts until
  // fingers land again, without cancelling the player's guide or changing gear.
  // flight.js already calls resetInput on blur and when the page is hidden.
  addEventListener('orientationchange',resetInput);
  if(typeof matchMedia==='function')matchMedia('(orientation:portrait)').addEventListener?.('change',resetInput);
}
