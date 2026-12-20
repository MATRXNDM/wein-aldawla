// Optional missions and bounded model/camera/audio effects; no map entities are added.
const missionButton = document.createElement('button');
missionButton.textContent = 'مهمة'; missionButton.setAttribute('aria-pressed','false');
$('tools').append(missionButton);
const missionBox = document.createElement('div'), missionText = document.createElement('div'), missionArrow = document.createElement('span');
missionBox.hidden = true; missionArrow.textContent = '↑';
missionArrow.style.cssText = 'display:inline-block;font-size:22px;margin:0 8px';
missionArrow.setAttribute('aria-label','اتجاه الهدف بالنسبة لاتجاه الدرون');
missionBox.append(missionText,missionArrow); $('hud').append(missionBox);
const missionToast = document.createElement('div'); missionToast.className = 'box'; missionToast.hidden = true;
missionToast.setAttribute('role','status'); noticeStack.append(missionToast);
let mission = null, missionEnabled = false, missionElapsed = 0, missionTick = 0, missionNext = 0, missionLast = 0;
let missionPool = [], missionBest = Object.create(null);
try {
  const saved = JSON.parse(localStorage.getItem('drone-mission-best') || '{}');
  for (const [key,value] of Object.entries(saved)) if (Number.isFinite(value) && value > 0) missionBest[key] = value;
} catch (_) {}
function missionContains(f) {
  const p = [st.lon,st.lat];
  return holds(f,p) && polysOf(f.geometry).some(poly => inRing(p,poly[0]) && !poly.slice(1).some(h => inRing(p,h)));
}
function initMissions() {
  missionPool = [...REG.map(f => ({f,id:'reg:'+f.properties.key,c:f.center})),
    ...CITY.map(f => ({f,id:'city:'+cityVisitKey(f),c:f.properties.c}))]
    .filter(t => t.f.properties.ar && t.c && t.c.every(Number.isFinite));
}
function nextMission() {
  const choices = missionPool.filter(t => t !== mission && !missionContains(t.f));
  mission = choices.length ? choices[Math.floor(Math.random()*choices.length)] : null;
  missionElapsed = 0; missionLast = performance.now();
  missionText.textContent = mission ? 'طير لـ ' + (mission.f.properties.ar + (mission.f.properties.arMissing ? ' *' : '')) : 'لسه ما في هدف متاح؛ جرّب بعد ما تجهز البيانات.';
  missionArrow.hidden = !mission;
}
missionButton.onclick = () => {
  missionEnabled = !missionEnabled; missionBox.hidden = !missionEnabled;
  missionButton.textContent = missionEnabled ? 'وقّف المهمة' : 'مهمة';
  missionButton.setAttribute('aria-pressed',String(missionEnabled));
  clearVisibleTimeout(missionNext); missionNext = 0; missionToast.hidden = true;
  if (missionEnabled) nextMission(); else mission = null;
};
function updateMission(dt) {
  if (!missionEnabled || document.hidden) return;
  if (!mission && !missionNext && missionPool.length) nextMission();
  if (!mission) return;
  const now = performance.now();
  missionElapsed += Math.max(0,(now-missionLast)/1000); missionLast = now;
  if ((missionTick += dt) < .2) return; missionTick = 0;
  if (!flight && missionContains(mission.f)) {
    const seconds = Math.max(.01,missionElapsed), old = missionBest[mission.id];
    if (!old || seconds < old) {
      missionBest[mission.id] = seconds;
      try { localStorage.setItem('drone-mission-best',JSON.stringify(missionBest)); } catch (_) {}
    }
    missionToast.textContent = 'وصلت لـ ' + (mission.f.properties.ar + (mission.f.properties.arMissing ? ' *' : '')) + ' ✓ · وقتك ' + seconds.toFixed(1) + ' ث · أحسن وقت ' + missionBest[mission.id].toFixed(1) + ' ث';
    missionToast.hidden = false; missionText.textContent = 'كفو! المهمة الجاية بعد شوي…'; missionArrow.hidden = true;
    mission = null;
    missionNext = visibleTimeout(() => { missionNext = 0; missionToast.hidden = true; if (missionEnabled) nextMission(); },3000);
    return;
  }
  const rad = Math.PI/180, a = st.lat*rad, b = mission.c[1]*rad, dl = (mission.c[0]-st.lon)*rad;
  const h = Math.sin((b-a)/2)**2 + Math.cos(a)*Math.cos(b)*Math.sin(dl/2)**2;
  const km = 12742*Math.asin(Math.sqrt(Math.max(0,Math.min(1,h))));
  const bearing = Math.atan2(Math.sin(dl)*Math.cos(b),Math.cos(a)*Math.sin(b)-Math.sin(a)*Math.cos(b)*Math.cos(dl));
  missionText.textContent = 'طير لـ ' + (mission.f.properties.ar + (mission.f.properties.arMissing ? ' *' : '')) + ' · ' + km.toFixed(1) + ' كم لنقطة الهدف · ' + missionElapsed.toFixed(1) + ' ث';
  missionArrow.style.transform = 'rotate(' + (bearing-st.heading) + 'rad)';
}
// Teleporting cancels the timed attempt; ordinary flight remains unchanged.
const missionFlyTo = flyTo;
flyTo = function(target) { if (missionEnabled) missionButton.onclick(); return missionFlyTo(target); };
const missionHelp = document.createElement('p');
missionHelp.textContent = 'زر «مهمة»: طير لمحافظة أو مدينة عشوائية. السهم بالنسبة لاتجاهك والمسافة لنقطة الهدف؛ الوصول ضمن الحدود بيكفّي. الوقت بيوقف لما تخفي التبويب. التنقّل أو الرجعة للبداية بيلغوا المهمة. بتتحكّم بالموسيقى والمؤثّرات من «الصوت» بالإعدادات، والتسريع بيوسّع مجال الرؤية شوي.';
$('help-panel').append(missionHelp);
$('legend').append(document.createElement('br'),'مهمة: هدف طيران وسهم باتجاهه');
const soundLabel = document.createElement('label'), soundInput = document.createElement('input'), soundStatus = document.createElement('small');
soundInput.type = 'checkbox'; soundLabel.append(soundInput,' صوت الحركة والشخصية');
$('settings-panel').append(soundLabel,soundStatus);
let hum = null, soundOn = false, musicOn = false;
function flightAudioEnabled() {
  return typeof FlightAudio!=='undefined' ? FlightAudio.enabled() : soundOn || musicOn;
}
async function enableHum() {
  if (!flightAudioEnabled() || document.hidden) return;
  try {
    if (!hum) {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) throw Error('Audio unavailable');
      const ctx = new Audio(), gain = ctx.createGain(), oscillator = ctx.createOscillator();
      gain.gain.value = 0; oscillator.type = 'sine'; oscillator.frequency.value = 85;
      oscillator.connect(gain); gain.connect(ctx.destination); oscillator.start();
      hum = {ctx,gain,oscillator};
      if (typeof FlightAudio!=='undefined') FlightAudio.attach(hum);
    }
    await hum.ctx.resume();
    if (!flightAudioEnabled() || document.hidden) await hum.ctx.suspend();
  } catch (_) { soundStatus.textContent = 'ما اشتغل الصوت هلق. جرّب شغّله من جديد.'; }
}
soundInput.addEventListener('change',() => {
  soundOn = soundInput.checked; soundStatus.textContent = '';
  if (typeof FlightAudio!=='undefined') { FlightAudio.apply(); return; }
  if (soundOn) enableHum(); else if (hum) { hum.gain.gain.value = 0; hum.ctx.suspend().catch(()=>{}); }
});
document.addEventListener('visibilitychange',() => {
  if (!document.hidden) missionLast = performance.now();
  if (document.hidden && hum) {
    if (typeof FlightAudio!=='undefined') FlightAudio.stop();
    hum.gain.gain.value = 0; hum.ctx.suspend().catch(()=>{});
  } else if (hum && flightAudioEnabled()) enableHum();
});
let windX = 0, windY = 0, windTargetX = 0, windTargetY = 0, windTime = 0, audioTime = 0;
const baseFlightFov = viewer.camera.frustum.fov;
function updateGameFeel(dt,agl,boosting) {
  if (document.hidden) return;
  if ((windTime -= dt) <= 0) {
    windTime = 1+Math.random()*2; windTargetX = Math.random()*2-1; windTargetY = Math.random()*2-1;
  }
  const strength = .003 + .009*Math.min(1,agl/10000);
  windX = prefs.reduceMotion ? 0 : ease(windX,windTargetX*strength,1.4,dt); windY = prefs.reduceMotion ? 0 : ease(windY,windTargetY*strength,1.4,dt);
  const frustum = viewer.camera.frustum;
  if (Number.isFinite(baseFlightFov) && Number.isFinite(frustum.fov)) frustum.fov = prefs.reduceMotion ? baseFlightFov : ease(frustum.fov,baseFlightFov+(boosting ? .07 : 0),4,dt);
  if ((audioTime += dt) >= .1) {
    audioTime = 0;
    if (hum && typeof FlightAudio!=='undefined') {
      const speed = typeof flightRig!=='undefined' && flightRig ? flightRig.state.power : Math.min(1,Math.hypot(vel.f,vel.s,vel.u)/2500);
      FlightAudio.tick(speed);
    }
    // A flying character other than the drone plays its own movement sound (flyers.js).
    if (hum && soundOn && hum.ctx.state === 'running' && typeof flyerOwnsSound === 'function' && flyerOwnsSound()) hum.gain.gain.setTargetAtTime(0,hum.ctx.currentTime,.1);
    else if (hum && soundOn && hum.ctx.state === 'running') {
      hum.oscillator.frequency.setTargetAtTime(85+65*Math.min(1,Math.hypot(vel.f,vel.s,vel.u)/2500),hum.ctx.currentTime,.15);
      hum.gain.gain.setTargetAtTime(.025,hum.ctx.currentTime,.15);
    }
  }
  updateMission(dt);
}
