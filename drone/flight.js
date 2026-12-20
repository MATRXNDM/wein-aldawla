// Owns startup, drone model, input state and the per-frame flight loop.
// Keep startup here so async map loading cannot run before flight bindings exist.
loadMapData().catch(err => { console.error(err); if (!loadFailed) showLoadFailure("ما قدرنا نحمّل بيانات الخريطة؛ تأكّد من الاتصال وحدّث الصفحة."); $("destinations").textContent = "ما قدرنا نحمّل الخريطة؛ جرّب تحدّث الصفحة."; });

// --- the drone: a model primitive moved every frame, with its four propellers spinning ---
const scratch = {
  modelPosition: new Cesium.Cartesian3(), position: new Cesium.Cartesian3(), delta: new Cesium.Cartesian3(), screen: new Cesium.Cartesian2(),
  ground: new Cesium.Cartographic(), rotation: new Cesium.HeadingPitchRoll(),
  camera: new Cesium.HeadingPitchRange(), model: new Cesium.Matrix4(),
  propRotation: new Cesium.Matrix3(), propMatrix: new Cesium.Matrix4()
};
scratch.view={destination:null,orientation:{heading:0,pitch:0,roll:0}};
const dronePos = () => Cesium.Cartesian3.fromDegrees(st.lon, st.lat, st.h, undefined, scratch.position);
let drone = null, props = [], spin = 0, hoverTime = 0, hoverAmount = 0;
Cesium.Model.fromGltfAsync({ url: "model/scene.gltf", scale: 0.0035, minimumPixelSize: 90, maximumScale: 20000 })   // the file is ~800 units wide: about 3 m real size
  .then(async m => {
    await whenVisible();
    if (drone) { m.destroy(); return; } // A quick picker selection already loaded.
    drone = scene.primitives.add(m); drone.show = !OPT.has("nodrone");
    // brighter light and soft reflections on the drone so its metal, plastic and details read well
    m.lightColor = new Cesium.Cartesian3(2.6, 2.6, 2.6);
    m.imageBasedLighting.imageBasedLightingFactor = new Cesium.Cartesian2(1.0, 1.0);
    m.imageBasedLighting.luminanceAtZenith = 0.9;
    m.shadows = Cesium.ShadowMode.DISABLED;
    m.readyEvent.addEventListener(() => { if (drone !== m) return; props = [1, 2, 3, 4].map(i => m.getNode(`quadrocopter_propeller_${i}_object_Material_0`)).filter(Boolean); });
  }).catch(err => { console.warn("Drone model unavailable:",err); showLoadFailure("ما قدرنا نحمّل شكل الدرون؛ فيك تكمّل الطيران وتجرّب تحدّث الصفحة."); });

let toastT = 0;

const toWin = (Cesium.SceneTransforms.worldToWindowCoordinates || Cesium.SceneTransforms.wgs84ToWindowCoordinates).bind(Cesium.SceneTransforms);
// --- controls ---
const keys = new Set();
// Each physical key or touch control owns its tap history and held boost.
const lastTap = new Map(), boost = new Map();
const movementKeys = new Set(['KeyW','KeyS','KeyA','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space','ShiftLeft','ShiftRight']);
function pressMovement(code) {
  if (typeof cancelCruise === "function") { cancelCruise(); altitudeTarget = null; }
  if (keys.has(code)) return;
  const now = performance.now(), previous = lastTap.get(code);
  const count = previous && now - previous.time < 320 ? Math.min(3,previous.count + 1) : 1;
  if (count > 1) boost.set(code,count); else boost.delete(code);
  lastTap.set(code,{time:now,count}); keys.add(code); syncBoostBadge();
}
function releaseMovement(code, cancelled = false) {
  keys.delete(code); boost.delete(code);
  if (cancelled) lastTap.delete(code);
  syncBoostBadge();
}
function movementAmount(code, superMultiplier) { return keys.has(code) ? (boost.get(code) === 3 ? superMultiplier : boost.has(code) ? 2 : 1) : 0; }
// Each binding can be held and boosted independently. Pressing both for the
// same direction must not double speed, and releasing one leaves the other held.
function horizontalAmount(letter,arrow) {
  return Math.max(movementAmount(letter,6),movementAmount(arrow,6));
}
function syncBoostBadge() {
  const badge = $('boost-badge');
  badge.hidden = boost.size === 0;
  badge.textContent = [...boost.values()].includes(3) ? '⚡⚡ سرعة فائقة' : '⚡ سريع';
}
addEventListener("keydown", e => {
  if (document.hidden || e.defaultPrevented) return;
  if(e.code==='KeyX'&&!/INPUT|TEXTAREA/.test(e.target.tagName)){e.preventDefault();if(!e.repeat)shortcuts.KeyX();return;}
  if (photoMode && e.code !== "KeyP") return;
  if (e.code === "F3") { e.preventDefault(); if (!e.repeat) debugBox.hidden = !debugBox.hidden; return; }
  if (e.code === "Escape") { closePanels(); return; }
  if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName) || (e.target.tagName === "BUTTON" && ["Space","Enter"].includes(e.code))) return;
  if (panelOpen()) return;
  if (!e.repeat && shortcuts[e.code]) { e.preventDefault(); shortcuts[e.code](); return; }
  if (e.target.closest?.('#reg-card')) return;
  if (panelOpen() || flight) return;
  if (!movementKeys.has(e.code) || e.altKey || e.ctrlKey || e.metaKey || e.target.isContentEditable) return;
  e.preventDefault();
  if (!e.repeat) pressMovement(e.code);
});
addEventListener("keyup", e => releaseMovement(e.code));
addEventListener("blur", resetInput); // Clear held controls and tap history outside the window.
$("c").addEventListener("click", () => { if (coarse || panelOpen() || flight) return; try { document.body.requestPointerLock?.()?.catch?.(() => {}); } catch (e) {} });
// Smooth only the rigged pilots. Keep the original free-look for the other models.
const aim = { heading: st.heading, look: st.look };
let pendingTurn=0, pendingLook=0;
function resetFlightLook() {pendingTurn=pendingLook=0;}
document.addEventListener('pointerlockchange',resetFlightLook);
addEventListener('blur',resetFlightLook);
function adjustFlightLook(dx,dy) {
  st.heading+=dx; aim.heading=st.heading;
  aim.look=st.look=Math.max(-1.55,Math.min(-.05,st.look+dy));
}
function advanceFlightLook(dt) {
  if(!pendingTurn&&!pendingLook) return;
  if(document.pointerLockElement!==document.body || flight || panelOpen() || document.hidden) {
    resetFlightLook(); return;
  }
  // Integrate all events once per frame; retain the remaining angle, never the pointer velocity.
  const t=-Math.expm1(-26*dt);
  const turn=Math.abs(pendingTurn)<.0001?pendingTurn:pendingTurn*t;
  const look=Math.abs(pendingLook)<.0001?pendingLook:pendingLook*t;
  adjustFlightLook(turn,look);
  pendingTurn-=turn; pendingLook-=look;
}
addEventListener("mousemove", e => {
  if (document.hidden || document.pointerLockElement !== document.body || flight || panelOpen()) return;
  const dx=e.movementX*.003*prefs.sensitivity, dy=-e.movementY*.002*prefs.sensitivity*(prefs.invertMouseY?-1:1);
  if(typeof flightRig!=='undefined' && flightRig) { pendingTurn+=dx; pendingLook+=dy; }
  else adjustFlightLook(dx,dy);
});

let flyTurn = 0;   // flying characters: current turn rate (rad/s) from A/D
const vel = { f: 0, s: 0, u: 0 };   // current speeds (forward, sideways, up), eased towards what the keys ask
const ease = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
let last = performance.now(), sampleT = 0, placeT = 0, hudT = 0, roll = 0, pitchTilt = 0;
let lastAltitude = -1;
const flightFields = ['flight-height','flight-speed','flight-agl','flight-heading'].map(id=>document.getElementById(id));
const flightValues = [];
function writeFlightValue(index,value) {
  if (value === flightValues[index]) return;
  flightValues[index] = value;
  const field = flightFields[index];
  if (!field) return;
  field.textContent = index===0 ? value.toLocaleString('en-US') : index===3 ? String(value).padStart(3,'0')+'°' : String(value);
}
// Cesium also picks the surface under the camera on every move. It is
// separate from our direct 5 Hz drone height sample. Space those extra
// camera checks out only with fresh ground and plenty of clearance.
let lastCameraCheck = -Infinity;
function updateCameraSampling(now) {
  const cameraHeight = viewer.camera.positionCartographic?.height;
  const high = !flight && groundSpeed < 900 && Math.abs(vel.u) < 150 &&
    Number.isFinite(groundSampleValue) && now-groundSampleTime < 300 &&
    Math.min(st.h,cameraHeight)-Math.max(groundSampleValue,ground) > 300;
  tiles.enableCollision = !high || now-lastCameraCheck >= 120;
  if (tiles.enableCollision) lastCameraCheck = now;
}
let hiddenAt = document.hidden ? performance.now() : null;
viewer.useDefaultRenderLoop = !document.hidden;
document.addEventListener('visibilitychange', () => {
  const now = performance.now();
  if (document.hidden) {
    hiddenAt = now; viewer.useDefaultRenderLoop = false; resetInput(); document.exitPointerLock?.();
  } else {
    if (flight && hiddenAt !== null) flight.time += now-hiddenAt;
    hiddenAt = null; last = now; framePrevious = 0; frameSamples.length = 0;
    viewer.useDefaultRenderLoop = true;
  }
});
scene.preRender.addEventListener(() => {
  if (document.hidden) return;
  const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now;
  measureFrame(now); advanceVisibleTimers(dt);
  advanceFlightLook(dt);
  const moveBoost = keys.has('TouchMove') ? Math.max(movementAmount('TouchMove',6), GEAR_SPEED[touchGear] || 1) : 0;   // stick gear (flight-ui.js)
  const fwd = touch.f * moveBoost + horizontalAmount('KeyW','ArrowUp') - horizontalAmount('KeyS','ArrowDown');
  const side = touch.s * moveBoost + horizontalAmount('KeyD','ArrowRight') - horizontalAmount('KeyA','ArrowLeft');
  const descent = Math.max(movementAmount('ShiftLeft',5),movementAmount('ShiftRight',5));
  const up = movementAmount('Space',5) - descent + movementAmount('TouchRise',5) - movementAmount('TouchFall',5);
  const agl = Math.max(20, st.h - ground);
  const speed = 2 * Math.min(15000, 40 + agl * 0.55) * prefs.speed; // Double the entire base curve, including its high-altitude cap.
  const climb = Math.max(60, agl * 0.9) * prefs.speed;
  const rigged=typeof flightRig!=='undefined' && !!flightRig;
  // Every flying character (not the drones, which can slide sideways) turns its body on A/D.
  const turner=rigged || (typeof flyerCur!=='undefined' && flyerCur && flyerCur.move!=='rotor');
  vel.f = ease(vel.f, fwd * speed, 3, dt);
  if (turner) {
    // Flying characters turn like a bird or plane: A/D bank and swing the heading
    // (the body and wings follow the turn rate in flyer-motion.js) instead of sliding sideways.
    const steer = Math.max(-1, Math.min(1, side)), target = steer * (fwd > 0 ? .85 : .6);
    flyTurn = ease(flyTurn, target, Math.abs(target) > Math.abs(flyTurn) ? 2.2 : 3.2, dt);
    if (!flight && !panelOpen() && Math.abs(flyTurn) > 1e-4) { st.heading += flyTurn * dt; aim.heading = st.heading; }
    vel.s = ease(vel.s, 0, 4, dt);
  } else {
    flyTurn = 0;
    vel.s = ease(vel.s, side * speed * .8, 3, dt);
  }
  vel.u = ease(vel.u, up * climb, rigged ? 4.6 : 4, dt);
  if (!fwd && !side && !up && Math.hypot(vel.f,vel.s,vel.u) < .05) vel.f = vel.s = vel.u = 0;
  if (typeof applyCruise === "function") applyCruise();
  const oldLon = st.lon, oldLat = st.lat, wasFlight = !!flight;
  const latM = 111320, lonM = latM * Math.max(.0001,Math.cos(st.lat * Math.PI / 180));
  if (!flight && !panelOpen()) {
  if((fwd||side||up)&&typeof clearMapFrame==='function')clearMapFrame();
  st.lat += (Math.cos(st.heading) * vel.f - Math.sin(st.heading) * vel.s) * dt / latM;
  st.lon += (Math.sin(st.heading) * vel.f + Math.cos(st.heading) * vel.s) * dt / lonM;
  st.h = Math.min(3000000, Math.max(ground + 25, st.h + vel.u * dt));   // up to 3000 km: the whole region, then the Earth
  } else { vel.f = vel.s = vel.u = 0; }
  advanceFlight(now);
  st.lat = Math.max(-89.9999,Math.min(89.9999,st.lat));
  st.lon = ((st.lon+180)%360+360)%360-180;
  advanceAltitude(dt);
  groundSpeed = wasFlight ? 0 : surfaceSpeed(oldLon,oldLat,st.lon,st.lat,dt);
  advanceTour(dt);
  updateGameFeel(dt,agl,!flight && !panelOpen() && boost.size > 0);
  roll = ease(roll, Math.max(-1,Math.min(1,vel.s / Math.max(1, speed))) * 0.3, 6, dt);
  pitchTilt = ease(pitchTilt, -Math.max(-1,Math.min(1,vel.f / Math.max(1, speed))) * 0.2, 6, dt);
  // ground height under the drone (Google tiles only); coarse tiles can report wild heights, keep only real ones
  if ((sampleT += dt) >= 0.2 && (!flight||!flight.arc)) {
    sampleT = 0;
    const g = sampleGroundHeight(now);
    if (Number.isFinite(g) && g > -450 && g < 9000) ground = g;
    paintNear();
  }
  // the drone model: placed and turned, propellers spinning
  const pos = dronePos();
  // Use this frame’s camera and visibility for scaling, anchoring and attached jets.
  updateCamera(pos, agl, dt);
  updateRichVisuals(dt);

  hoverTime += dt;
  const idle = !flight && !fwd && !side && !up && Math.hypot(vel.f,vel.s,vel.u) < .5;
  hoverAmount = prefs.reduceMotion ? 0 : ease(hoverAmount, idle ? .18 : 0, 4, dt);
  if (drone) {
    const modelPos = Cesium.Cartesian3.fromDegrees(st.lon,st.lat,st.h + Math.sin(hoverTime*2.4)*hoverAmount,undefined,scratch.modelPosition);
    // Another flying character (flyers.js) places itself; the default drone keeps the code below.
    if (typeof poseFlyer === "function" && poseFlyer(modelPos, roll + windX, pitchTilt + windY, dt, speed, climb, pos, side)) {}
    else {
    scratch.rotation.heading = st.heading + Math.PI / 2; scratch.rotation.pitch = roll + windX; scratch.rotation.roll = pitchTilt + windY;
    drone.modelMatrix = Cesium.Transforms.headingPitchRollToFixedFrame(modelPos, scratch.rotation, undefined, undefined, scratch.model);
    }
    spin += dt * 60;
    Cesium.Matrix3.fromRotationZ(spin, scratch.propRotation);
    Cesium.Matrix4.fromRotation(scratch.propRotation, scratch.propMatrix);
    for (const n of props) n.matrix = scratch.propMatrix;
  }
  if ((placeT += dt) > 0.25) { placeT = 0; updatePlace(); }
  updateRegionDetail(agl);
  updateRegionVisibility(now);
  updateLabels(now, agl);
  if (tiles) {
    updateCameraSampling(now);
    const error=terrainError(agl,groundSpeed+Math.abs(vel.u),!!flight);
    if(Math.abs(tiles.maximumScreenSpaceError-error)>.04)tiles.maximumScreenSpaceError=ease(tiles.maximumScreenSpaceError,error,2,dt);
    // 16 is Cesium's normal detail. It was 8 below 1.5 km (about 4x the ground triangles and textures), which
    // is what dragged the frame rate down near the ground; and the automatic quality relief was scaled away
    // there (x agl/8000), so it could not help exactly where it was needed. Now it applies in full everywhere.
  }
  updateNavigation(now);
  if ((hudT += dt) < 0.15) return; hudT = 0;
  if (showsFlightPart('hud')) {
    writeFlightValue(0, Math.round(st.h));
    writeFlightValue(1, Math.round(groundSpeed * 3.6));
    writeFlightValue(2, Math.round(agl));
    writeFlightValue(3, (Math.round(st.heading * 180 / Math.PI) % 360 + 360) % 360);
    $('speed-fill').style.transform = 'scaleX(' + Math.min(1,Math.hypot(vel.f,vel.s)/(speed*6*Math.hypot(1,.8))) + ')';
  }
  if (showsFlightPart('altimeter')) {
    $('altitude-fill').style.transform = 'scaleY(' + Math.min(1,agl/10000) + ')';
    if (lastAltitude!==Math.round(agl)) {
      lastAltitude=Math.round(agl);
      $('altitude-value').textContent = lastAltitude.toLocaleString('ar') + ' م';
    }
  }
});
initViewport();
