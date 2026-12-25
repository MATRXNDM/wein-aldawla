// Owns startup, drone model, input state and the per-frame flight loop.
// Keep startup here so async map loading cannot run before flight bindings exist.
loadMapData().catch(err => { console.error(err); if (!loadFailed) showLoadFailure("ما قدرنا نحمّل بيانات الخريطة؛ تأكّد من الاتصال وحدّث الصفحة."); $("destinations").textContent = "ما قدرنا نحمّل الخريطة؛ جرّب تحدّث الصفحة."; });

// --- the drone: a model primitive moved every frame, with its four propellers spinning ---
const scratch = {
  modelPosition: new Cesium.Cartesian3(), position: new Cesium.Cartesian3(), delta: new Cesium.Cartesian3(), screen: new Cesium.Cartesian2(),
  ground: new Cesium.Cartographic(), camera: new Cesium.HeadingPitchRange()
};
scratch.view={destination:null,orientation:{heading:0,pitch:0,roll:0}};
const dronePos = () => Cesium.Cartesian3.fromDegrees(st.lon, st.lat, st.h, undefined, scratch.position);
let drone = null, hoverTime = 0, hoverAmount = 0; // flyers.js loads the selected model.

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
let tabbing = false;
addEventListener("keydown", e => {
  if (document.hidden || e.defaultPrevented) return;
  if(e.code==='KeyX'&&!/INPUT|TEXTAREA/.test(e.target.tagName)){e.preventDefault();if(!e.repeat)shortcuts.KeyX();return;}
  if (photoMode && e.code !== "KeyP") return;
  if (e.code === "F3") { e.preventDefault(); if (!e.repeat) debugBox.hidden = !debugBox.hidden; return; }
  if (e.code === "Escape") { closePanels(); return; }
  // A clicked button keeps the focus, and a closed panel hands it back to its button. Space
  // then pressed that button again and what was just closed came back. Only Tab means it.
  if (e.code === 'Tab') tabbing = true;
  if (!tabbing && !panelOpen() && e.target.tagName === 'BUTTON' && ['Space','Enter'].includes(e.code)) {
    e.preventDefault(); e.target.blur();
    if (!flight && !e.repeat && movementKeys.has(e.code)) pressMovement(e.code);
    return;
  }
  if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName) || (e.target.tagName === "BUTTON" && ["Space","Enter"].includes(e.code))) return;
  if (panelOpen()) return;
  if (!e.repeat && shortcuts[e.code]) { e.preventDefault(); shortcuts[e.code](); return; }
  if (e.target.closest?.('#reg-card')) return;
  if (panelOpen() || flight) return;
  if (!movementKeys.has(e.code) || e.altKey || e.ctrlKey || e.metaKey || e.target.isContentEditable) return;
  e.preventDefault();
  if (!e.repeat) pressMovement(e.code);
});
addEventListener("pointerdown", () => { tabbing = false; }, true);
addEventListener("keyup", e => releaseMovement(e.code));
addEventListener("blur", resetInput); // Clear held controls and tap history outside the window.
$("c").addEventListener("click", () => { if (coarse || panelOpen() || flight) return; try { document.body.requestPointerLock?.()?.catch?.(() => {}); } catch (e) {} });
// Smooth only the rigged pilots. Keep the original free-look for the other models.
const aim = { heading: st.heading, look: st.look };
let pendingTurn=0, pendingLook=0;
function resetFlightLook() {pendingTurn=pendingLook=0;}
document.addEventListener('pointerlockchange',resetFlightLook);
addEventListener('blur',resetFlightLook);
// Straight down to well above the horizon. It used to stop at the horizon, which felt stuck.
const LOOK_DOWN=-1.55, LOOK_UP=.6;
function adjustFlightLook(dx,dy) {
  st.heading+=dx; aim.heading=st.heading;
  aim.look=st.look=Math.max(LOOK_DOWN,Math.min(LOOK_UP,st.look+dy));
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
  const dx=e.movementX*.003*prefs.sensitivity, dy=-e.movementY*.003*prefs.sensitivity*(prefs.invertMouseY?-1:1);
  if(typeof flightRig!=='undefined' && flightRig) { pendingTurn+=dx; pendingLook+=dy; }
  else adjustFlightLook(dx,dy);
});

let flyTurn = 0;   // flying characters on a touch joystick: current turn rate (rad/s)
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
  const up = Math.max(movementAmount('Space',5),movementAmount('KeyE',5)) - descent + movementAmount('TouchRise',5) - movementAmount('TouchFall',5);
  const agl = Math.max(20, st.h - ground);
  const speed = 2 * Math.min(15000, 40 + agl * 0.55) * prefs.speed; // Double the entire base curve, including its high-altitude cap.
  const climb = Math.max(60, agl * 0.9) * prefs.speed;
  const rigged=typeof flightRig!=='undefined' && !!flightRig;
  const turner=rigged || (typeof flyerCur!=='undefined' && flyerCur && flyerCur.move!=='rotor');
  // A/D slide left and right for everyone; the mouse turns. A phone has no mouse and
  // no spare finger while firing, so the joystick still steers flying characters. They
  // lean and point their body into the slide (flyer-motion.js).
  // Nobody flies backwards at full speed: S is a back-pedal, not a rewind.
  vel.f = ease(vel.f, fwd * speed * (turner && fwd < 0 ? .5 : 1), fwd < 0 ? 2.4 : 3, dt);
  const steer = turner ? Math.max(-1, Math.min(1, touch.s * moveBoost)) : 0, turnTo = steer * (fwd > 0 ? .85 : .6);
  flyTurn = ease(flyTurn, turnTo, Math.abs(turnTo) > Math.abs(flyTurn) ? 2.2 : 3.2, dt);
  if (!flight && !panelOpen() && Math.abs(flyTurn) > 1e-4) { st.heading += flyTurn * dt; aim.heading = st.heading; }
  vel.s = ease(vel.s, (steer ? side - touch.s * moveBoost : side) * speed * .8, turner ? 3.4 : 3, dt);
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
  if (typeof AttackMode!=='undefined') AttackMode.advance(dt,pos);
  updateRichVisuals(dt);

  hoverTime += dt;
  const idle = !flight && !fwd && !side && !up && Math.hypot(vel.f,vel.s,vel.u) < .5;
  hoverAmount = prefs.reduceMotion ? 0 : ease(hoverAmount, idle ? .18 : 0, 4, dt);
  if (drone) {
    const modelPos = Cesium.Cartesian3.fromDegrees(st.lon,st.lat,st.h + Math.sin(hoverTime*2.4)*hoverAmount,undefined,scratch.modelPosition);
    poseFlyer(modelPos, roll + windX, pitchTilt + windY, dt, speed, climb, pos, side);
  }
  if (typeof AttackMode!=='undefined') AttackMode.draw(dt,pos);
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
