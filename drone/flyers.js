// Load only the selected model. The small drone is also the recovery model.
const DEFAULT_FLYER = 'pdrone';
const FLYERS = [
  {id:'dragon', name:'تنين', url:'flyers/dragon.glb', size:8.2, yaw:-Math.PI/2, clip:'Fly', move:'flap', tone:.6,
   voice:'roar', voiceUrl:'flyers/sounds/dragon.mp3', credit:'"Fire Dragon" — vinish.dev، CC BY 4.0 (معدّل)'},
  {id:'mig23', name:'ميغ 23', url:'flyers/mig23.glb', size:16.7, yaw:-Math.PI/2, move:'jet', tone:1, jets:[[0,-7.76,1.435]],
   voice:'jet', credit:'"Mig-23 MLD" — Tim Samedov عبر AiZity، CC BY 4.0 (معدّل)'},
  {id:'soldier', name:'جندي', url:'flyers/soldier.glb', size:1.83, yaw:-Math.PI/2, move:'thrust', tone:.9,
   jets:[[-.118,-.285,1.152],[.118,-.285,1.152]], voice:'radio', credit:'"Infantry Soldier" — vinish.dev، CC BY 4.0 (معدّل)'},
  {id:'pdrone', name:'درون صغير', url:'flyers/poly-drone.glb', size:.5, yaw:-Math.PI/2, rotors:[['Rotor_FL',.255,.13],['Rotor_FR',-.25,.13],['Rotor_BL',.255,-.39],['Rotor_BR',-.25,-.39]],
   move:'rotor', voice:'beep', voiceUrl:'flyers/sounds/drone.mp3', tone:1.6, bank:25, climb:15, smooth:.25, credit:'Drone — NateGazzard (Poly Pizza), CC BY 3.0'},
  {id:'eagle', name:'نسر', url:'flyers/eagle.glb', size:2.13, yaw:-Math.PI/2, clip:'Fly', move:'flap', tone:1.4,
   voice:'screech', voiceUrl:'flyers/sounds/eagle.mp3', credit:'"Golden Eagle" — vinish.dev، CC BY 4.0 (معدّل)'},
];
function flyerById(id) {
  return FLYERS.find(f=>f.id===id) || FLYERS.find(f=>f.id===DEFAULT_FLYER);
}
function initialFlyer(saved,crashed) {
  return flyerById(crashed ? DEFAULT_FLYER : saved);
}

let flightRig=null, requestedFlyer=null;
const FLYER_KEY = 'drone-flyer';
let flyerCur = flyerById(DEFAULT_FLYER), flyerLoading = false;
const flyerPose = new Cesium.HeadingPitchRoll(), flyerJetWorld = new Cesium.Cartesian3();
let flyerJets = [], flyerRotors = [], flyerSpin = 0, flyerBaseScale = 1, flyerBasePx = 60;
let flyerUserSize = (() => { try { const v = parseFloat(localStorage.getItem('drone-flyer-size')); return v >= .4 && v <= 4 ? v : 1; } catch (_) { return 1; } })();
function applyFlyerSize(m) {
  if (!m || flightRig) return;
  m.scale = flyerBaseScale * flyerUserSize; m.minimumPixelSize = Math.round(flyerBasePx * flyerUserSize);
}
let flyerLastHeading = 0, flyerBank = 0, flyerPitch = 0;
const flyerSpinRot = new Cesium.Matrix3(), flyerSpinM = new Cesium.Matrix4();

// --- flame: one soft round sprite, coloured by speed
let flameSprite = null;
function flameImage() {
  if (flameSprite) return flameSprite;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), r = g.createRadialGradient(32,32,0,32,32,32);
  r.addColorStop(0,'rgba(255,255,255,1)'); r.addColorStop(.4,'rgba(255,255,255,.55)'); r.addColorStop(1,'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0,0,64,64);
  return flameSprite = c.toDataURL();
}
// The scene clock is stopped in this game, so Cesium particle systems would never emit. The flame is a
// short row of glowing sprites behind each jet instead, flickering and stretching with speed.
let flameBillboards = null;
const FLAME_PUFFS = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? 5 : 7;
function clearJets() {
  if (flameBillboards) flameBillboards.removeAll();
  flyerJets = [];
}
function makeJets(f) {
  clearJets();
  if (!(f.jets || []).length) return;
  if (!flameBillboards) flameBillboards = scene.primitives.add(new Cesium.BillboardCollection({blendOption: Cesium.BlendOption.TRANSLUCENT}));
  for (const offset of f.jets) {
    const puffs = [];
    for (let i = 0; i < FLAME_PUFFS; i++) puffs.push(flameBillboards.add({image: flameImage(), sizeInMeters: true, width: 1, height: 1, show: false}));
    flyerJets.push({offset, puffs});
  }
}

// Place the selected model each frame. Only the small drone uses the rotor path.
function poseFlyer(modelPos, rollT, pitchT, dt, topSpeed, climb, physicalPos, side) {
  if (flightRig) {
    const motion=flightRig.place(physicalPos,dt,topSpeed,climb,flyerUserSize,side);
    updateFlyerSound(motion.power,motion);
    return;
  }
  // 0 standing still, 1 at full boost: plain W is about a third (orange), a double tap two thirds, a triple tap blue-white
  const t = Math.min(1, Math.hypot(vel.f, vel.s, vel.u) / Math.max(1, (topSpeed || 300) * 3));
  const forward = Math.max(0, Math.min(1, vel.f / 60));
  flyerPose.heading = st.heading + (flyerCur.yaw || 0);
  // Lean into turns (from how fast the heading changes), nose up when climbing and down when diving,
  // all eased so the body never snaps. bank/climb: the most it leans, in degrees (per character).
  let turn = st.heading - flyerLastHeading; flyerLastHeading = st.heading;
  turn = Math.atan2(Math.sin(turn), Math.cos(turn)) / Math.max(.001, dt);
  const deg = Math.PI / 180, bankMax = (flyerCur.bank ?? 30) * deg, climbMax = (flyerCur.climb ?? 18) * deg;
  const bankTo = Math.max(-1, Math.min(1, turn / 1.2)) * bankMax + rollT * 1.2;
  const climbTo = Math.max(-1, Math.min(1, vel.u / Math.max(1, (topSpeed || 300) * .5))) * climbMax;
  // pitchT is negative going forward: drones dip their nose, wings and jets only a little; people lie down (tilt)
  const pitchTo = pitchT * (flyerCur.move === 'rotor' ? 1.4 : .5) - (flyerCur.tilt || 0) * deg * forward + climbTo;
  const smooth = flyerCur.smooth || .35;
  flyerBank += (bankTo - flyerBank) * Math.min(1, dt / smooth);
  flyerPitch += (pitchTo - flyerPitch) * Math.min(1, dt / smooth);
  flyerPose.pitch = flyerPitch; flyerPose.roll = flyerBank;
  drone.modelMatrix = Cesium.Transforms.headingPitchRollToFixedFrame(modelPos, flyerPose, undefined, undefined, drone.modelMatrix);
  if (flyerRotors.length) {   // spin each rotor about its own up axis (glTF Y), keeping where it sits
    flyerSpin += dt * (40 + 40 * t);
    Cesium.Matrix4.fromRotation(Cesium.Matrix3.fromRotationY(flyerSpin, flyerSpinRot), flyerSpinM);
    for (const r of flyerRotors) {
      const m = Cesium.Matrix4.multiply(r.base, r.to, new Cesium.Matrix4());
      Cesium.Matrix4.multiply(m, flyerSpinM, m); r.node.matrix = Cesium.Matrix4.multiply(m, r.back, m);
    }
  }
  updateFlyerSound(t);
}

// --- loading: the new model first, then the old one goes, so the screen never shows nothing
async function setFlyer(id, save) {
  const f = flyerById(id);
  // Keep one pending GLB at most. Only commit the last choice, including its sound and saved ID.
  requestedFlyer = {f,save};
  if (flyerLoading) { syncFlyerButtons(f.id); return; }
  if (f === flyerCur && drone) { requestedFlyer=null; syncFlyerButtons(); return; }
  flyerLoading = true; syncFlyerButtons(f.id);
  let m = null;
  try {
    // The new model loads hidden while the old one keeps flying; it only takes over once it is ready.
    // smallest size on screen grows with the real size, so a jet stays far bigger than a bird or a person
    const minPx = Math.round(Math.max(50, Math.min(360, 120 * Math.sqrt((f.size || 2) / 2))));
    m = await Cesium.Model.fromGltfAsync({url: f.url, scale: 1, minimumPixelSize: minPx, maximumScale: 20000});
    await whenVisible();
    m.show = false; m.shadows = Cesium.ShadowMode.DISABLED;
    m.imageBasedLighting.imageBasedLightingFactor = new Cesium.Cartesian2(.3, .55); m.imageBasedLighting.luminanceAtZenith = .3;
    if (drone) m.modelMatrix = Cesium.Matrix4.clone(drone.modelMatrix);
    scene.primitives.add(m);
    await new Promise((ok, fail) => { if (m.ready) ok(); else { m.readyEvent.addEventListener(ok); m.errorEvent?.addEventListener(fail); } });
    if (requestedFlyer.f!==f) { scene.primitives.remove(m); return; }
    const nextRig=createFlightRig(m,f,flyerUserSize);
    if(nextRig && flightRig && !panelOpen()) FlyerMotion.carry(nextRig.state,flightRig.state);
    if (f.clip) {
      m.activeAnimations.animateWhilePaused = true;
      m.activeAnimations.add({name:f.clip, loop:Cesium.ModelAnimationLoop.REPEAT, animationTime:nextRig.clipPhase});
    }
    const old = drone;
    flightRig=nextRig; resetFlightLook();
    if (flightRig) m.minimumPixelSize=0;
    flyerBank=flyerPitch=0; flyerLastHeading=st.heading;
    drone = m; drone.show = old ? old.show : !OPT.has('nodrone');
    if (old) drone.modelMatrix = Cesium.Matrix4.clone(old.modelMatrix);
    // real size first; the player's size slider multiplies it (and the smallest size on screen)
    flyerBaseScale = (f.size || 1) / Math.max(.001, m.boundingSphere.radius * 2);
    flyerBasePx = minPx; applyFlyerSize(m);
    // each rotor: [part name, x, z] of its hub in the file, so it turns in place
    flyerRotors = (f.rotors || []).map(([n, x, z]) => ({node: m.getNode(n), x, z})).filter(r => r.node)
      .map(r => ({node: r.node, base: Cesium.Matrix4.clone(r.node.originalMatrix), to: Cesium.Matrix4.fromTranslation(new Cesium.Cartesian3(r.x, 0, r.z)), back: Cesium.Matrix4.fromTranslation(new Cesium.Cartesian3(-r.x, 0, -r.z))}));
    if (old) { scene.primitives.remove(old); }
    flyerCur = f; makeJets(f); stopFlyerSound();
    if (requestedFlyer.save) {
      try { localStorage.setItem(FLYER_KEY,f.id); } catch (_) {}
      playFlyerVoice();
    }
  } catch (err) {
    console.warn('Flyer unavailable:', err);
    if (m && m !== drone) try { scene.primitives.remove(m); } catch (_) {}
    if (!drone && requestedFlyer.f===f && f.id!==DEFAULT_FLYER) {
      requestedFlyer={f:flyerById(DEFAULT_FLYER),save:false};
    } else if (!drone) showLoadFailure('ما قدرنا نحمّل شكل الدرون، جرّب تختار شخصية تانية.');
    else if (typeof toast === 'function') toast('ما قدرنا نحمّل هالشكل، رجعنا للي قبله.');
  } finally {
    const next=requestedFlyer; requestedFlyer=null; flyerLoading=false;
    if (next && next.f!==f) await setFlyer(next.f.id,next.save);
    else syncFlyerButtons();
  }
}

// One context and one voice for the selected character, shared with the music mixer.
function stopFlyerSound() { FlightAudio.stop(); }
function updateFlyerSound(t,motion) { FlightAudio.move(flyerCur,t,motion); }
function playFlyerVoice() { FlightAudio.cue(flyerCur); }

// --- the picker, in settings, and V to hear the call again
let flyerButtons = [];
function syncFlyerButtons(loadingId) {
  for (const b of flyerButtons) {
    b.setAttribute('aria-pressed', String(b.dataset.id === flyerCur.id));
    b.classList.toggle('loading', b.dataset.id === loadingId);
  }
  if (flyerCreditLine) flyerCreditLine.textContent = flyerCur.credit || '';
}
let flyerCreditLine = null;
{
  const box = document.createElement('details'); box.className = 'set-group'; box.id = 'flyer-picker';
  const sum = document.createElement('summary'); sum.textContent = 'شو بدك تطير';
  const note = document.createElement('p'); note.className = 'set-note';
  note.textContent = 'اكبس عالشخصية المختارة لتسمع صوتها، أو اضغط V.';
  const audioLink=document.createElement('button'); audioLink.type='button'; audioLink.className='flyer-mix';
  audioLink.textContent='الموسيقى والمؤثّرات'; audioLink.setAttribute('aria-controls','flight-audio');
  const play=document.createElement('button'), back=document.createElement('button'), actions=document.createElement('div');
  actions.className='flyer-actions';
  play.type=back.type='button'; play.className='flyer-play'; back.className='flyer-back';
  play.textContent='كمّل الطيران'; back.textContent='ارجع للشخصيات';
  play.onclick=()=>closePanels();
  back.onclick=()=>showFlyerView('pick');
  $('flight-audio').append(back);
  actions.append(play,audioLink);
  audioLink.onclick=()=>{
    const audio=$('flight-audio'); audio.open=true;
    if(panel.dataset.flyerView) { showFlyerView('mix'); return; }
    audio.querySelector('summary').focus({preventScroll:true}); audio.scrollIntoView({block:'start'});
  };
  const row = document.createElement('div'); row.className = 'view-options flyer-options'; row.setAttribute('role', 'group'); row.setAttribute('aria-label', 'شو بدك تطير');
  for (const f of FLYERS) {
    const b = document.createElement('button'); b.type = 'button'; b.dataset.id = f.id; b.textContent = f.name;
    b.title=f.name; b.onclick = () => { returnToFlight(); if (drone && !flyerLoading && f === flyerCur) playFlyerVoice(); else setFlyer(f.id, true); };
    row.append(b); flyerButtons.push(b);
  }
  flyerCreditLine = document.createElement('p'); flyerCreditLine.className = 'set-note';
  // One stored size for all characters. The flight rigs smooth this value in their frame loop.
  const sizeRow = document.createElement('label'), sizeInput = document.createElement('input'), sizeOut = document.createElement('output');
  sizeInput.type = 'range'; sizeInput.min = '0.4'; sizeInput.max = '4'; sizeInput.step = '0.1'; sizeInput.value = String(flyerUserSize);
  sizeInput.setAttribute('aria-label', 'حجم الشخصية'); sizeRow.className = 'flyer-size';
  const showSize = () => { sizeOut.textContent = '×' + flyerUserSize.toFixed(1); };
  sizeInput.oninput = () => {
    flyerUserSize = parseFloat(sizeInput.value); showSize(); applyFlyerSize(drone);
    try { localStorage.setItem('drone-flyer-size', String(flyerUserSize)); } catch (_) {}
  };
  showSize(); sizeRow.append('الحجم ', sizeInput, ' ', sizeOut);
  box.append(sum, note, row, sizeRow, actions, flyerCreditLine);
  const panel = $('settings-panel'), first = panel.querySelector('details.set-group');
  if (first) panel.insertBefore(box, first); else panel.append(box);
  syncFlyerButtons();
}
addEventListener('keydown', e => {
  if (e.code !== 'KeyV' || e.repeat || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')) return;
  playFlyerVoice();
});
// Resolve old preferences before starting any model request.
{
  let saved = null;
  try { saved = localStorage.getItem(FLYER_KEY); } catch (_) {}
  const crashed = typeof recoveredFromCrash !== 'undefined' && recoveredFromCrash;
  const initial = initialFlyer(saved,crashed);
  if (saved && !crashed && saved!==initial.id) {
    try { localStorage.setItem(FLYER_KEY,initial.id); } catch (_) {}
  }
  setFlyer(initial.id,false);
}
// Keep the active model visible when changing the character or size from the toolbar.
function returnToFlight() {
  const view=$('c');
  view.tabIndex=-1;
  panelReturnFocus=view; // The next Space should lift off instead of clicking a toolbar button.
}
function showFlyerView(mode) {
  const panel=$('settings-panel'), target=$(mode==='pick'?'flyer-picker':'flight-audio');
  if (panel.hidden) $('settings-button').click();
  panel.dataset.flyerView=mode;
  const title=mode==='pick'?'شخصية الطيران':'الصوت';
  panel.querySelector('h2').textContent=title;
  panel.setAttribute('aria-label',title);
  target.open=true;
  panel.scrollTop=0;
  returnToFlight();
  const focus=mode==='pick'?target.querySelector('button[aria-pressed="true"]'):$('flight-effects');
  focus?.focus({preventScroll:true});
}
$('flyer-button')?.addEventListener('click',()=>showFlyerView('pick'));
{
  const panel=$('settings-panel'), title=panel.querySelector('h2'), normal=title.textContent;
  new MutationObserver(()=>{
    if(!panel.hidden || !panel.dataset.flyerView) return;
    delete panel.dataset.flyerView;
    title.textContent=normal;
    panel.setAttribute('aria-label',normal);
    $('flight-audio').open=$('flyer-picker').open=false;
  }).observe(panel,{attributes:true,attributeFilter:['hidden']});
}
