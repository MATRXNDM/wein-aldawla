// Flight helpers and bounded ground effects. No geography or external assets.
let cruise = null, altitudeTarget = null, groundSpeed = 0, cameraBank = 0, bankHeading = st.heading;
function cancelCruise() { cruise = null; }
function applyCruise() {
  if (!cruise) return;
  st.heading = cruise.heading;
  vel.f = cruise.f; vel.s = cruise.s; vel.u = 0;
}
function toggleCruise() {
  if (document.hidden || flight || panelOpen()) return;
  if (cruise) { cancelCruise(); return; }
  const f = vel.f, s = vel.s, heading = st.heading;
  resetInput();
  cruise = {f,s,heading};
}
function setAltitude(height) {
  if (document.hidden || panelOpen() || flight) return;
  resetInput(); altitudeTarget = height;
}
function advanceAltitude(dt) {
  if (altitudeTarget === null) return;
  const target = ground + altitudeTarget;
  st.h = ease(st.h,target,3,dt);
  if (Math.abs(st.h-target)<.1) { st.h=target; altitudeTarget=null; }
}
function surfaceSpeed(lon1,lat1,lon2,lat2,dt) {
  if (!(dt>0)) return 0;
  const r=Math.PI/180, a=(lat2-lat1)*r, b=(lon2-lon1)*r;
  const h=Math.sin(a/2)**2+Math.cos(lat1*r)*Math.cos(lat2*r)*Math.sin(b/2)**2;
  return 12742000*Math.asin(Math.sqrt(Math.min(1,Math.max(0,h))))/dt;
}
const richResetInput = resetInput;
resetInput = function() { cancelCruise(); altitudeTarget=null; richResetInput(); };
Object.assign(shortcuts,{KeyG:toggleCruise});
for (const [i,height] of [300,1500,8000,40000].entries()) shortcuts['Digit'+(i+1)]=()=>setAltitude(height);
// Store new booleans through the same guarded preferences path as all controls.
for (const [key,label,value] of [['cameraBank','ميلان خفيف للكاميرا باللفّ',true],['officialGlow','ضوّ حول المباني الرسمية القريبة',false]]) {
  prefs[key]=value;
  try { const saved=JSON.parse(localStorage.getItem('drone-prefs')||'{}'); if(typeof saved[key]==='boolean') prefs[key]=saved[key]; } catch (_) {}
  const row=document.createElement('label'), input=document.createElement('input');
  input.type='checkbox'; input.id=key; input.checked=prefs[key]; row.append(input,' '+label); $('settings-panel').append(row);
  input.oninput=()=>{prefs[key]=input.checked;saveFlightPrefs();if(key==='officialGlow')updateOfficialGlow();};
}
const cruiseButton=document.createElement('button');
cruiseButton.textContent='طيران مستقيم'; cruiseButton.title='طيران مستقيم — G'; cruiseButton.onclick=toggleCruise; $('tools').append(cruiseButton);
const richHelp=document.createElement('p');
richHelp.textContent='G أو «طيران مستقيم»: ثبّت سرعتك الأفقية الحالية واتجاهك؛ أي زر حركة أو لمسة حركة بيلغيه، وG بيوقفه. 1 / 2 / 3 / 4: ارتفاع سلس لـ٣٠٠ / ١٥٠٠ / ٨٠٠٠ / ٤٠٠٠٠ متر فوق الأرض المقدّرة من البلاطات. الحركة بتلغي الارتفاع الجاهز. السرعة المعروضة هي المسافة المقطوعة فوق الأرض. بالإعدادات في ميلان كاميرا وضوّ للمباني الرسمية الموجودة بالبيانات.';
$('help-panel').append(richHelp); $('keys').append(' · G طيران مستقيم · 1–4 ارتفاع');
let pulseRegion=null, cityFade=1, richTick=0;
function beginGroundArrival(entered,cityEntered,reg) {
  // Arrival changes the text only. Never reset all city lines to transparent.
  pulseRegion=null;cityFade=1;
}
let officialGlowCursor=0;
function updateOfficialGlow() {
  if(document.hidden) return;
  let budget=2;
  for(let n=0;n<Math.min(8,OFFICIAL.length);n++) {
    const b=OFFICIAL[officialGlowCursor++%OFFICIAL.length];
    const near=Math.hypot((b.o.c[0]-st.lon)*111320*Math.cos(st.lat*Math.PI/180),(b.o.c[1]-st.lat)*111320)<3500;
    const show=!prefs.hideAll && countrySelected(placeCountry(b.o)) && prefs.officialGlow && prefs.officialNames && near && st.h-ground<5000;
    if(show && !b.glow && b.done && b.o.ring && budget>0) {
      budget--;
      const polyline=lineAt(b.o.ring,b.groundHeight,b.col,5);
      polyline.material=new Cesium.PolylineGlowMaterialProperty({glowPower:.2,color:b.col});
      b.glow=viewer.entities.add({polyline});
    }
    if(b.glow) b.glow.show=!!show;
  }
}
let cruiseDisplayed=null;
function updateRichVisuals(dt) {
  if(document.hidden) return;
  const turn=Math.atan2(Math.sin(st.heading-bankHeading),Math.cos(st.heading-bankHeading))/Math.max(.001,dt);
  bankHeading=st.heading;
  const enabled=prefs.cameraBank && !prefs.reduceMotion && !flight && !panelOpen() && cameraMode!==1 && overviewRemaining===0;
  cameraBank=enabled?ease(cameraBank,Math.max(-.035,Math.min(.035,-turn*.018)),5,dt):0;
  if(cameraBank) viewer.camera.twistRight(cameraBank);
  if((richTick+=dt)<.1) return; richTick=0;
  if(scene.skyAtmosphere) {const high=Math.min(1,Math.max(0,(st.h-20000)/60000));scene.skyAtmosphere.brightnessShift=-.25*high;scene.skyAtmosphere.saturationShift=.15*high;}
  if(cruiseDisplayed!==!!cruise){
    cruiseDisplayed=!!cruise;
    cruiseButton.textContent=cruise?'وقّف الطيران المستقيم':'طيران مستقيم';
    cruiseButton.setAttribute('aria-pressed',String(cruiseDisplayed));
  }
}
