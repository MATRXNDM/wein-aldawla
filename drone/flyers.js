// Pick what you fly as: the drone, other aircraft, birds or armoured characters. Each one has its own
// movement sound and a short call, and the ones with jets get a flame that goes orange -> yellow ->
// blue-white as they speed up. Only the flyer in use is loaded (phones and iPads run short of memory).
// flight.js asks poseFlyer() to place the model; game-feel.js asks flyerOwnsSound() before its drone hum.
// A character is listed only once its file is in drone/flyers/ (see FLYERS below).
const FLYERS = [
  // the drone the game always had (flight.js loads and poses it)
  {id:'quad', name:'الدرون', url:'model/scene.gltf', fixedScale:0.0035, move:'rotor', voice:'beep', voiceUrl:'flyers/sounds/drone.mp3',
   credit:'Quadrocopter 2 — yanix, CC BY 4.0'},
  {id:'cdrone', name:'درون سيزيوم', url:'flyers/cesium-drone.glb', size:1.2, yaw:-Math.PI/2, clip:'Fly', move:'rotor', voice:'beep', voiceUrl:'flyers/sounds/robot.mp3',
   tone:1.3, bank:25, climb:15, smooth:.3, credit:'Cesium Drone — Ed Mackey / AGI, CC BY 4.0'},
  {id:'pdrone', name:'درون صغير', url:'flyers/poly-drone.glb', size:.5, yaw:-Math.PI/2, rotors:[['Rotor_FL',.255,.13],['Rotor_FR',-.25,.13],['Rotor_BL',.255,-.39],['Rotor_BR',-.25,-.39]],
   move:'rotor', voice:'beep', voiceUrl:'flyers/sounds/drone.mp3', tone:1.6, bank:25, climb:15, smooth:.25, credit:'Drone — NateGazzard (Poly Pizza), CC BY 3.0'},
  // found by Instinct (direct downloads, licences checked on their pages); textures cut to 1024 px and compressed here.
  // clips: animation when still / slow / fast; speeds: how fast it plays slow / fast; bank, climb, tilt in degrees;
  // smooth: seconds to ease into a new lean (Instinct's movement table, 16 Dec).
  {id:'pteranodon', name:'بتيرانيودون', url:'flyers/pteranodon.glb', size:6.2, yaw:-Math.PI/2, clips:{still:'Flap', slow:'Glide', fast:'Flap'}, speeds:[.9,2],
   bank:40, climb:22, smooth:.35, move:'flap', tone:.85,
   voice:'screech', voiceUrl:'flyers/sounds/pteranodon.mp3', credit:'"Pteranodon" — vinish.dev، CC BY 4.0 (معدّل)'},
  {id:'eagle', name:'نسر', url:'flyers/eagle.glb', size:2.13, yaw:-Math.PI/2, clips:{still:'Fly', slow:'Glide', fast:'Fly'}, speeds:[.8,1.9],
   bank:45, climb:25, smooth:.35, move:'flap', tone:1.4,
   voice:'screech', voiceUrl:'flyers/sounds/eagle.mp3', credit:'"Golden Eagle" — vinish.dev، CC BY 4.0 (معدّل)'},
  {id:'dragon', name:'تنين', url:'flyers/dragon.glb', size:8.2, yaw:-Math.PI/2, clips:{still:'Fly', slow:'Fly', fast:'Fly'}, speeds:[.7,1.4],
   bank:35, climb:20, smooth:.45, move:'flap', tone:.6,
   voice:'roar', voiceUrl:'flyers/sounds/dragon.mp3', credit:'"Fire Dragon" — vinish.dev، CC BY 4.0 (معدّل)'},
  {id:'mig23', name:'ميغ 23', url:'flyers/mig23.glb', size:16.7, yaw:-Math.PI/2, bank:55, climb:30, smooth:.2, move:'jet', tone:1, jets:[[0,-8.2,0]], flame:1.1,
   voice:'boom', voiceUrl:'flyers/sounds/jet.mp3', credit:'"Mig-23 MLD" — Tim Samedov عبر AiZity، CC BY 4.0 (معدّل)'},
  {id:'cyborg', name:'سايبورغ', url:'flyers/cyborg.glb', size:1.88, yaw:-Math.PI/2, tilt:77, bank:25, climb:15, smooth:.3, move:'thrust', tone:1.2,
   jets:[[-.12,-.95,0],[.12,-.95,0],[-.3,.75,0],[.3,.75,0]], flame:.22,
   voice:'beep', voiceUrl:'flyers/sounds/robot.mp3', credit:'"Cyber Male Character" — AiZity، CC0'},
  {id:'soldier', name:'جندي', url:'flyers/soldier.glb', size:1.83, yaw:-Math.PI/2, clips:{still:'Idle', slow:'Idle', fast:'Run'}, speeds:[1,1.6],
   tilt:25, bank:18, climb:12, smooth:.3, move:'thrust', tone:.9,
   jets:[[-.12,-.95,0],[.12,-.95,0]], flame:.22, voice:'radio', credit:'"Infantry Soldier" — vinish.dev، CC BY 4.0 (معدّل)'},
  {id:'astronaut', name:'رائد فضاء', url:'flyers/astronaut.glb', size:1.87, yaw:-Math.PI/2, clips:{still:'Idle', slow:'Idle', fast:'Run'}, speeds:[1,1.5],
   tilt:15, bank:20, climb:14, smooth:.4, move:'thrust', tone:1.1, jets:[[-.15,-.95,0],[.15,-.95,0]], flame:.25,
   voice:'radio', voiceUrl:'flyers/sounds/astronaut.mp3', credit:'"Spacewalk Astronaut" — vinish.dev، CC BY 4.0 (معدّل)'},
  {id:'knight', name:'فارس', url:'flyers/knight.glb', size:1.73, yaw:-Math.PI/2, clips:{still:'Idle', slow:'Idle', fast:'Run'}, speeds:[1,1.5],
   tilt:22, bank:16, climb:10, smooth:.35, move:'thrust', tone:.8, jets:[[-.12,-.9,0],[.12,-.9,0]], flame:.22,
   voice:'clank', voiceUrl:'flyers/sounds/knight.mp3', credit:'"Knight Commander" — vinish.dev، CC BY 4.0 (معدّل)'},
];
// size: real length in metres (the file is measured and scaled to it); yaw: turn so its nose faces forward;
// tilt: lean forward when moving (people fly lying down); jets: [right, forward, up] in metres of the real size;
// move: rotor | jet | flap | thrust; voice: beep | screech | roar | boom | radio | clank, or voiceUrl (a sound file).

const FLYER_KEY = 'drone-flyer';
let flyerCur = FLYERS[0], flyerAnimTime = 0, flyerLoading = false;
const flyerPose = new Cesium.HeadingPitchRoll(), flyerEnu = new Cesium.Matrix4(), flyerTmp = new Cesium.Cartesian3();
const flyerJetWorld = new Cesium.Cartesian3(), flyerEmitter = new Cesium.Matrix4(), flyerRot = new Cesium.Matrix3();
let flyerJets = [], flyerRotors = [], flyerSpin = 0, flyerBaseScale = 0.0035, flyerBasePx = 90;   // start values: the default drone (flight.js)
let flyerUserSize = (() => { try { const v = parseFloat(localStorage.getItem('drone-flyer-size')); return v >= .4 && v <= 4 ? v : 1; } catch (_) { return 1; } })();
function applyFlyerSize(m) {
  if (!m) return;
  m.scale = flyerBaseScale * flyerUserSize; m.minimumPixelSize = Math.round(flyerBasePx * flyerUserSize);
}
// Animation per state: clips:{still, slow, fast}; a plain clip is used for all three.
let flyerClip = null, flyerState = 'still', flyerStateTime = 0, flyerLastHeading = 0, flyerBank = 0, flyerPitch = 0;
function clipFor(f, state) { return (f.clips && (f.clips[state] || f.clips.still)) || f.clip || null; }
function playClip(m, name) {
  if (!name || name === flyerClip) return;
  m.activeAnimations.removeAll(); flyerClip = name;
  try { m.activeAnimations.add({name, loop: Cesium.ModelAnimationLoop.REPEAT, animationTime: d => flyerAnimTime % d}); } catch (_) {}
}
const flyerSpinRot = new Cesium.Matrix3(), flyerSpinM = new Cesium.Matrix4();   // particle systems of the current flyer

function flyerById(id) { return FLYERS.find(f => f.id === id) || FLYERS[0]; }
function flyerOwnsSound() { return flyerCur.id !== 'quad'; }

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
const FLAME_SLOW = new Cesium.Color(1,.45,.1,.9), FLAME_MID = new Cesium.Color(1,.92,.55,.95), FLAME_FAST = new Cesium.Color(.55,.82,1,1);
function mixColor(a, b, t, out) {
  out.red = a.red+(b.red-a.red)*t; out.green = a.green+(b.green-a.green)*t; out.blue = a.blue+(b.blue-a.blue)*t; out.alpha = 1; return out;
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

// --- placing the model every frame (called by flight.js); returns false for the default drone
function poseFlyer(modelPos, rollT, pitchT, dt, topSpeed) {
  if (flyerCur.id === 'quad') { for (const j of flyerJets) for (const p of j.puffs) p.show = false; return false; }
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
  const state = t < .04 ? 'still' : t < .4 ? 'slow' : 'fast';
  if (state !== flyerState) { if ((flyerStateTime += dt) > .35) { flyerState = state; flyerStateTime = 0; playClip(drone, clipFor(flyerCur, state)); } }
  else flyerStateTime = 0;
  flyerAnimTime += dt * (flyerCur.speeds ? flyerCur.speeds[flyerState === 'fast' ? 1 : 0] : .6 + 1.8 * t);
  if (flyerRotors.length) {   // spin each rotor about its own up axis (glTF Y), keeping where it sits
    flyerSpin += dt * (40 + 40 * t);
    Cesium.Matrix4.fromRotation(Cesium.Matrix3.fromRotationY(flyerSpin, flyerSpinRot), flyerSpinM);
    for (const r of flyerRotors) {
      const m = Cesium.Matrix4.multiply(r.base, r.to, new Cesium.Matrix4());
      Cesium.Matrix4.multiply(m, flyerSpinM, m); r.node.matrix = Cesium.Matrix4.multiply(m, r.back, m);
    }
  }
  // flames: placed at each jet point, pointing backwards; sized up as much as the model is (minimumPixelSize)
  if (flyerJets.length) {
    const cam = viewer.camera, fovy = cam.frustum.fovy || 1;
    const dist = Math.max(1, Cesium.Cartesian3.distance(cam.positionWC, modelPos));
    const sizePx = (flyerCur.size || 1) * scene.canvas.clientHeight / (2 * dist * Math.tan(fovy / 2));
    const k = Math.max(1, (drone.minimumPixelSize || 90) / Math.max(.01, sizePx));
    Cesium.Transforms.eastNorthUpToFixedFrame(modelPos, undefined, flyerEnu);
    const h = st.heading, sh = Math.sin(h), ch = Math.cos(h);
    const color = t < .5 ? mixColor(FLAME_SLOW, FLAME_MID, t * 2, new Cesium.Color()) : mixColor(FLAME_MID, FLAME_FAST, (t - .5) * 2, new Cesium.Color());
    const on = drone.show && t > .05, base = (flyerCur.flame || .25) * k * (1 + 1.2 * t), length = base * (1.2 + 2.5 * t);
    for (const j of flyerJets) {
      const [r, f, u] = j.offset, n = j.puffs.length;
      for (let i = 0; i < n; i++) {
        const p = j.puffs[i], a = i / (n - 1), back = a * length + (Math.random() - .5) * base * .2;
        // along the jet's line, backwards (minus forward) and slightly down
        const fb = f - back / k, ub = u - back * .15 / k;
        flyerTmp.x = (r * ch + fb * sh) * k; flyerTmp.y = (-r * sh + fb * ch) * k; flyerTmp.z = ub * k;
        p.position = Cesium.Matrix4.multiplyByPoint(flyerEnu, flyerTmp, flyerJetWorld);
        const size = base * (1 - .65 * a) * (.85 + Math.random() * .3);
        p.width = p.height = size; p.show = on;
        p.color = new Cesium.Color(color.red + (1 - color.red) * (1 - a) * .6, color.green + (1 - color.green) * (1 - a) * .6,
          color.blue + (1 - color.blue) * (1 - a) * .6, (1 - a) * .9);
      }
    }
  }
  updateFlyerSound(t);
  return true;
}

// --- loading: the new model first, then the old one goes, so the screen never shows nothing
async function setFlyer(id, save) {
  const f = flyerById(id);
  if (save) try { localStorage.setItem(FLYER_KEY, f.id); } catch (_) {}
  if (f === flyerCur && drone) { syncFlyerButtons(); return; }
  if (flyerLoading) return;   // one swap at a time: fast double taps must not race
  flyerLoading = true; syncFlyerButtons(f.id);
  let m = null;
  try {
    // The new model loads hidden while the old one keeps flying; it only takes over once it is ready.
    // smallest size on screen grows with the real size, so a jet stays far bigger than a bird or a person
    const minPx = f.fixedScale ? 90 : Math.round(Math.max(50, Math.min(360, 120 * Math.sqrt((f.size || 2) / 2))));
    m = await Cesium.Model.fromGltfAsync({url: f.url, scale: f.fixedScale || 1, minimumPixelSize: minPx, maximumScale: 20000});
    m.show = false; m.shadows = Cesium.ShadowMode.DISABLED;
    m.imageBasedLighting.imageBasedLightingFactor = new Cesium.Cartesian2(.3, .55); m.imageBasedLighting.luminanceAtZenith = .3;
    if (drone) m.modelMatrix = Cesium.Matrix4.clone(drone.modelMatrix);
    scene.primitives.add(m);
    await new Promise((ok, fail) => { if (m.ready) ok(); else { m.readyEvent.addEventListener(ok); m.errorEvent?.addEventListener(fail); } });
    const old = drone;
    drone = m; drone.show = old ? old.show : !OPT.has('nodrone');
    if (old) drone.modelMatrix = Cesium.Matrix4.clone(old.modelMatrix);
    // real size first; the player's size slider multiplies it (and the smallest size on screen)
    flyerBaseScale = f.fixedScale || (f.size || 1) / Math.max(.001, m.boundingSphere.radius * 2);
    flyerBasePx = minPx; applyFlyerSize(m);
    // each rotor: [part name, x, z] of its hub in the file, so it turns in place
    flyerRotors = (f.rotors || []).map(([n, x, z]) => ({node: m.getNode(n), x, z})).filter(r => r.node)
      .map(r => ({node: r.node, base: Cesium.Matrix4.clone(r.node.originalMatrix), to: Cesium.Matrix4.fromTranslation(new Cesium.Cartesian3(r.x, 0, r.z)), back: Cesium.Matrix4.fromTranslation(new Cesium.Cartesian3(-r.x, 0, -r.z))}));
    props = f.id === 'quad' ? [1, 2, 3, 4].map(i => m.getNode(`quadrocopter_propeller_${i}_object_Material_0`)).filter(Boolean) : [];
    m.activeAnimations.animateWhilePaused = true; flyerClip = null; flyerState = 'still'; flyerStateTime = 0;
    playClip(m, clipFor(f, 'still'));
    if (old) { scene.primitives.remove(old); }
    flyerCur = f; makeJets(f); stopFlyerSound();
    playFlyerVoice();
  } catch (err) {
    console.warn('Flyer unavailable:', err);
    if (m && m !== drone) try { scene.primitives.remove(m); } catch (_) {}
    if (typeof toast === 'function') toast('ما قدرنا نحمّل هالشكل؛ رجعنا للي قبله.');
  } finally { flyerLoading = false; syncFlyerButtons(); }
}

// --- sounds: built in code on the game's one audio context (game-feel.js hum), so nothing to download
let flyerSound = null;
function stopFlyerSound() {
  if (!flyerSound) return;
  try { flyerSound.out.gain.setTargetAtTime(0, flyerSound.ctx.currentTime, .05); for (const n of flyerSound.sources) n.stop(flyerSound.ctx.currentTime + .3); } catch (_) {}
  flyerSound = null;
}
function noiseBuffer(ctx, seconds) {
  const b = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}
function buildMoveSound(ctx, kind, tone) {
  const out = ctx.createGain(); out.gain.value = 0; out.connect(ctx.destination);
  const s = {ctx, out, kind, tone, sources: []};
  const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.connect(out); s.filter = filter;
  if (kind === 'rotor') {
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 110 * tone; o.connect(filter); o.start();
    s.osc = o; s.sources.push(o);
  } else {
    const n = ctx.createBufferSource(); n.buffer = noiseBuffer(ctx, 2); n.loop = true; n.connect(filter); n.start(); s.sources.push(n);
    if (kind === 'flap') {   // wing beats: open and close the filter in rhythm
      const lfo = ctx.createOscillator(), depth = ctx.createGain(); lfo.frequency.value = 2.5 / tone; depth.gain.value = 500;
      lfo.connect(depth).connect(filter.frequency); lfo.start(); s.lfo = lfo; s.sources.push(lfo);
    } else {                 // jets and thrusters: add a whine above the roar
      const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o.frequency.value = (kind === 'jet' ? 900 : 300) * tone;
      g.gain.value = kind === 'jet' ? .25 : .15; o.connect(g).connect(out); o.start(); s.osc = o; s.sources.push(o);
    }
  }
  return s;
}
let flyerSoundT = 0;
function updateFlyerSound(t) {
  if (typeof hum === 'undefined' || !hum || !soundOn || hum.ctx.state !== 'running' || document.hidden) { stopFlyerSound(); return; }
  if ((flyerSoundT += 1) % 6) return;   // every few frames is plenty
  if (!flyerSound) flyerSound = buildMoveSound(hum.ctx, flyerCur.move || 'rotor', flyerCur.tone || 1);
  const s = flyerSound, now = s.ctx.currentTime;
  s.out.gain.setTargetAtTime(.03 + .12 * t, now, .15);
  if (s.kind === 'rotor') { s.osc.frequency.setTargetAtTime((90 + 120 * t) * s.tone, now, .15); s.filter.frequency.setTargetAtTime(700 + 1800 * t, now, .15); }
  else {
    s.filter.frequency.setTargetAtTime(300 + 2600 * t, now, .15);
    if (s.lfo) s.lfo.frequency.setTargetAtTime((1.5 + 4 * t) / s.tone, now, .2);
    if (s.osc) s.osc.frequency.setTargetAtTime((s.kind === 'jet' ? 700 + 900 * t : 200 + 250 * t) * s.tone, now, .2);
  }
}
// the call: a sound file when the character has one, otherwise a short sound made in code
const voiceCache = new Map();
async function playFlyerVoice() {
  if (typeof hum === 'undefined' || !hum || !soundOn || hum.ctx.state !== 'running') return;
  const ctx = hum.ctx, f = flyerCur, now = ctx.currentTime, out = ctx.createGain(); out.connect(ctx.destination);
  if (f.voiceUrl) {
    try {
      if (!voiceCache.has(f.voiceUrl)) voiceCache.set(f.voiceUrl, await ctx.decodeAudioData(await (await fetch(f.voiceUrl)).arrayBuffer()));
      const src = ctx.createBufferSource(); src.buffer = voiceCache.get(f.voiceUrl); out.gain.value = .5; src.connect(out); src.start(); return;
    } catch (_) {}
  }
  const v = f.voice || 'beep', tone = f.tone || 1;
  const osc = (type, a, b, start, len, vol) => {
    const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type;
    o.frequency.setValueAtTime(a * tone, now + start); o.frequency.exponentialRampToValueAtTime(b * tone, now + start + len);
    g.gain.setValueAtTime(0, now + start); g.gain.linearRampToValueAtTime(vol, now + start + .03); g.gain.exponentialRampToValueAtTime(.001, now + start + len);
    o.connect(g).connect(out); o.start(now + start); o.stop(now + start + len + .05);
  };
  const noise = (from, to, start, len, vol) => {
    const n = ctx.createBufferSource(), fl = ctx.createBiquadFilter(), g = ctx.createGain(); n.buffer = noiseBuffer(ctx, len + .1);
    fl.type = 'bandpass'; fl.frequency.setValueAtTime(from, now + start); fl.frequency.exponentialRampToValueAtTime(to, now + start + len);
    g.gain.setValueAtTime(vol, now + start); g.gain.exponentialRampToValueAtTime(.001, now + start + len);
    n.connect(fl).connect(g).connect(out); n.start(now + start); n.stop(now + start + len + .05);
  };
  if (v === 'screech') { osc('sawtooth', 2600, 1300, 0, .45, .12); osc('sine', 3200, 1800, .05, .4, .08); }
  else if (v === 'roar') { osc('sawtooth', 95, 55, 0, 1.1, .3); noise(900, 200, 0, 1.1, .5); }
  else if (v === 'boom') { noise(3000, 300, 0, 1.2, .6); osc('sine', 120, 50, 0, .8, .3); }
  else if (v === 'radio') { noise(2500, 2400, 0, .15, .25); osc('square', 1200, 1200, .18, .12, .06); osc('square', 900, 900, .34, .12, .06); }
  else if (v === 'clank') { osc('triangle', 520, 480, 0, .5, .25); osc('triangle', 780, 760, .02, .4, .12); noise(4000, 3000, 0, .08, .3); }
  else { osc('square', 880, 1320, 0, .12, .07); osc('square', 1320, 1760, .15, .12, .07); }
}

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
  note.textContent = 'كل شكل إلو صوت حركة وصوت خاص فيه (شغّل «صوت الحركة والشخصية» تحت «الصوت»). كبسة على الشكل اللي إنت فيه بتسمّعك صوته، وكمان زر V.';
  const row = document.createElement('div'); row.className = 'view-options flyer-options'; row.setAttribute('role', 'group'); row.setAttribute('aria-label', 'شو بدك تطير');
  for (const f of FLYERS) {
    const b = document.createElement('button'); b.type = 'button'; b.dataset.id = f.id; b.textContent = f.name;
    b.onclick = () => { if (f === flyerCur) playFlyerVoice(); else setFlyer(f.id, true); };
    row.append(b); flyerButtons.push(b);
  }
  flyerCreditLine = document.createElement('p'); flyerCreditLine.className = 'set-note';
  // size slider: half to three times, for every character
  const sizeRow = document.createElement('label'), sizeInput = document.createElement('input'), sizeOut = document.createElement('output');
  sizeInput.type = 'range'; sizeInput.min = '0.4'; sizeInput.max = '4'; sizeInput.step = '0.1'; sizeInput.value = String(flyerUserSize);
  sizeInput.setAttribute('aria-label', 'حجم الشخصية'); sizeRow.className = 'flyer-size';
  const showSize = () => { sizeOut.textContent = '×' + flyerUserSize.toFixed(1); };
  sizeInput.oninput = () => {
    flyerUserSize = parseFloat(sizeInput.value); showSize(); applyFlyerSize(drone);
    try { localStorage.setItem('drone-flyer-size', String(flyerUserSize)); } catch (_) {}
  };
  showSize(); sizeRow.append('الحجم ', sizeInput, ' ', sizeOut);
  box.append(sum, note, row, sizeRow, flyerCreditLine);
  const panel = $('settings-panel'), first = panel.querySelector('details.set-group');
  if (first) panel.insertBefore(box, first); else panel.append(box);
  syncFlyerButtons();
}
addEventListener('keydown', e => {
  if (e.code !== 'KeyV' || e.repeat || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')) return;
  playFlyerVoice();
});
// back to the saved one once the default drone is in place
{
  let saved = null; try { saved = localStorage.getItem(FLYER_KEY); } catch (_) {}
  // after the browser closed the game for memory, start on the light default drone instead
  const crashed = typeof recoveredFromCrash !== 'undefined' && recoveredFromCrash;
  if (saved && saved !== 'quad' && !crashed && FLYERS.some(f => f.id === saved)) {
    const wait = setInterval(() => { if (drone) { clearInterval(wait); setFlyer(saved, false); } }, 500);
  }
}
// the toolbar button: opens settings straight on the character list, other sections folded
$('flyer-button')?.addEventListener('click', () => {
  const panel = $('settings-panel'), box = $('flyer-picker');
  if (panel.hidden || !panel.classList.contains('open')) $('settings-button').click();
  for (const d of panel.querySelectorAll('details.set-group')) d.open = d === box;
  box.scrollIntoView({block: 'start'});
});
// the saved size also applies to the default drone once flight.js has loaded it
{ const w = setInterval(() => { if (drone) { clearInterval(w); if (flyerCur.id === 'quad' && flyerUserSize !== 1) applyFlyerSize(drone); } }, 500); }
