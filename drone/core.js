// Owns Cesium setup, shared flight/map state and geometry helpers.
// Classic scripts share these bindings; load before the UI and flight modules.

if (!window.Cesium) { showLoadFailure("ما قدرنا نحمّل محرّك الخريطة؛ تأكّد من اتصالك وحدّث الصفحة."); throw Error("Cesium unavailable"); }
// Drone flight over Palestine and Israel on Google Photorealistic 3D Tiles (Cesium).
// Places: governorates (game data), city borders and names + official buildings (OpenStreetMap, built by make-*.js).
Cesium.Ion.defaultAccessToken = window.CESIUM_TOKEN || "";
const COUNTRY = { PSE: "فلسطين", ISR: "إسرائيل" };
const $ = id => document.getElementById(id);
const viewer = new Cesium.Viewer("c", { globe: false, timeline: false, animation: false, baseLayerPicker: false, geocoder: false,
  homeButton: false, sceneModePicker: false, navigationHelpButton: false, fullscreenButton: false, infoBox: false, selectionIndicator: false,
  skyAtmosphere: new Cesium.SkyAtmosphere(), showRenderLoopErrors: false,
  // Ask for the strong graphics card on laptops with two (honoured on macOS/Linux; on Windows the desktop
  // launcher also sets the browser to "High performance" in Windows' own graphics settings).
  contextOptions: { webgl: { powerPreference: "high-performance" } } });
const scene = viewer.scene;
viewer.resolutionScale = Math.min(1, 1.25 / (window.devicePixelRatio || 1));   // high-DPI screens: draw fewer pixels
// a frame that fails while tiles are still loading should not freeze the flight: log it and keep rendering
window.__errs = 0; const OPT = new URLSearchParams(location.search);
const renderErrors = new Set();
let renderRestartPending = false;
scene.renderError.addEventListener((s, err) => {
  window.__errs++;
  const key=String(err?.name||'Error')+': '+String(err?.message||err);
  if(!renderErrors.has(key)){renderErrors.add(key);showRenderNotice();console.warn('render error, continuing:',err);}
  if(renderRestartPending)return;
  renderRestartPending=true;
  whenVisible().then(()=>{renderRestartPending=false;viewer.useDefaultRenderLoop=true;});
});
scene.screenSpaceCameraController.enableInputs = false;   // the drone drives the camera
scene.fog.enabled = true;
scene.fog.renderable = false; // Retain tile culling without painting fog over photographic ground.
scene.light = new Cesium.SunLight();
viewer.clock.currentTime = Cesium.JulianDate.fromIso8601('2026-06-21T09:00:00Z');
viewer.clock.shouldAnimate = false;

// --- drone state: start in Ramallah and Al-Bireh, heading north towards Nablus ---
const st = { lon: 35.205, lat: 31.905, h: 1250, heading: 0, look: -0.32 };
// Ignore invalid startup heights before they reach the camera or model.
const initialHeight = Number(OPT.get("h"));
if (OPT.get("h")?.trim() && Number.isFinite(initialHeight)) st.h = Math.max(875,Math.min(3000000,initialHeight));
let ground = 850;   // ground height under the drone (sampled from the 3D tiles)

const ring = c => { let a = []; c.forEach(p => { if(Number.isFinite(p[0])&&Number.isFinite(p[1]))a.push(p[0], p[1]); }); return Cesium.Cartesian3.fromDegreesArray(a); };
const inRing = (p, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > p[1]) !== (yj > p[1]) && p[0] < (xj - xi) * (p[1] - yi) / (yj - yi) + xi) c = !c; } return c; };
const polysOf = g => g.type === "Polygon" ? [g.coordinates] : g.coordinates;
function bboxOf(g) { let b = [180, 90, -180, -90]; polysOf(g).forEach(p => p[0].forEach(([x, y]) => { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); })); return b; }
const holds = (f, p) => p[0] >= f.bb[0] && p[0] <= f.bb[2] && p[1] >= f.bb[1] && p[1] <= f.bb[3] && polysOf(f.geometry).some(q => inRing(p, q[0]) && !q.slice(1).some(hole => inRing(p,hole)));
const onTiles = { clampToGround: true, classificationType: Cesium.ClassificationType.CESIUM_3D_TILE };

// Bound network pressure before the first tileset request; these caps do not bound GPU decode time.
Cesium.RequestScheduler.maximumRequests=24;
Cesium.RequestScheduler.maximumRequestsPerServer=8;
// Google tiles are served over HTTP/2 (one connection, many streams): more parallel tile requests there
// fill the landing area sooner. Decoding runs in workers, so the frame rate is not touched.
Cesium.RequestScheduler.maximumRequests=40;
Cesium.RequestScheduler.requestsByServer['tile.googleapis.com:443']=24;
// A map tile request that drops (a phone's network blip: "Request has failed.") is not retried by Cesium, and that
// patch of the map then stays empty for the whole visit. Retry Google tile requests up to 4 times, waiting a little
// longer each time; real refusals (4xx: key or quota) are not retried.
{
  const retryOnError = Cesium.Resource.prototype.retryOnError;
  Cesium.Resource.prototype.retryOnError = function (error) {
    const status = error?.statusCode;
    if (/tile\.googleapis\.com/.test(this.url) && !(status >= 400 && status < 500) && (this._tileRetries || 0) < 4) {
      this._tileRetries = (this._tileRetries || 0) + 1;
      const wait = 600 * this._tileRetries;
      return new Promise(resolve => setTimeout(() => resolve(true), wait));
    }
    return retryOnError.call(this, error);
  };
}
// Sudden closes (owner, 11 Dec: the game restarted by itself after ~20 s). iPad / iPhone Safari closes a page that
// uses too much memory and opens it again. A run that ended without 'pagehide' was such a close: from then on this
// browser uses less memory (lowMemory), and screen-parts.js puts the drone back where it was.
const recoveredFromCrash = (() => { try {
  const wasRunning = sessionStorage.getItem('drone-alive') === '1', cleanExit = sessionStorage.getItem('drone-clean') === '1';
  sessionStorage.setItem('drone-alive', '1'); sessionStorage.removeItem('drone-clean');
  const crashed = wasRunning && !cleanExit;
  if (crashed) localStorage.setItem('drone-lowmem', '1');
  return crashed;
} catch (_) { return false; } })();
const lowMemory = (() => { try { return localStorage.getItem('drone-lowmem') === '1'; } catch (_) { return false; } })();
if (typeof addEventListener === 'function') addEventListener('pagehide', () => { try { sessionStorage.setItem('drone-clean', '1'); } catch (_) {} });
let tiles = null, OFFICIAL = [];
let REG = [], CITY = [], PLACES = [], here = { reg: null, city: null };
let hiReg = [], hiCity = [];

