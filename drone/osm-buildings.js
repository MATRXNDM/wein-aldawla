// 3D buildings over the Arab world, where Google's tiles are only a flat photo (Mecca, Medina...).
// Source: Overture Maps buildings (OpenStreetMap + Microsoft ML Buildings...), ODbL, read straight from the public
// PMTiles file (range requests, no account). Each zoom-14 tile around the drone becomes one Cesium Primitive of
// extruded polygons standing on Google's ground (sampled on a grid, so hills are followed).
// Shown only while flying low (under ~4 km) inside an Arab country's box. Key: K toggles.
(function(){
const SRC='https://overturemaps-extras-us-west-2.s3.amazonaws.com/tiles/2026-11-18.0/buildings.pmtiles';
const ARAB=new Set(['DZA','BHR','COM','DJI','EGY','IRQ','JOR','KWT','LBN','LBY','MRT','MAR','OMN','PSE','QAT','SAU','SOM','SDN','SYR','TUN','ARE','YEM']);
const Z=14, MAX_AGL=4000, RADIUS=1, DEFAULT_H=9;   // 3x3 tiles (~7 km); buildings with no height: ~3 floors
const DEFAULT_COLOR=Cesium.Color.fromCssColorString('#d8ccb4');
let lib=null, src=null, boxes=null, busy=false;
const loaded=new Map();   // "x/y" -> {primitive, state}
// Off at start (owner, 11 Dec): the player turns them on. osm3dOn is a new key so older saved prefs (which stored
// osmBuildings:true by default) start off too.
prefs.osmBuildings=(()=>{try{return JSON.parse(localStorage.getItem('drone-prefs')||'{}').osm3dOn===true;}catch(_){return false;}})();prefs.osm3dOn=prefs.osmBuildings;

async function libs(){
  if(lib)return lib;
  const [pm,vt,pbf]=await Promise.all([
    import('https://cdn.jsdelivr.net/npm/pmtiles@3.2.1/+esm'),
    import('https://cdn.jsdelivr.net/npm/@mapbox/vector-tile@2.0.3/+esm'),
    import('https://cdn.jsdelivr.net/npm/pbf@4.0.1/+esm')]);
  src=new pm.PMTiles(SRC);
  return lib={VectorTile:vt.VectorTile,Pbf:pbf.default||pbf.Pbf};
}
async function arabBoxes(){
  if(boxes)return boxes;
  const idx=await (await fetch('selection-data/index.json')).json();
  return boxes=idx.filter(r=>ARAB.has(r.iso)&&r.bb).map(r=>r.bb);
}
const inArab=(lon,lat)=>boxes&&boxes.some(b=>lon>=b[0]&&lon<=b[2]&&lat>=b[1]&&lat<=b[3]);
const tileX=lon=>Math.floor((lon+180)/360*2**Z);
const tileY=lat=>{const r=lat*Math.PI/180;return Math.floor((1-Math.log(Math.tan(r)+1/Math.cos(r))/Math.PI)/2*2**Z);};
const tileLon=x=>x/2**Z*360-180;
const tileLat=y=>{const n=Math.PI-2*Math.PI*y/2**Z;return 180/Math.PI*Math.atan(.5*(Math.exp(n)-Math.exp(-n)));};

// Google's ground on a 9x9 grid over the tile; a building takes the lowest of its corners' grid heights,
// so it never floats on a slope. Returns null until the tiles there have loaded.
function groundGrid(x,y,force){
  const w=tileLon(x),e=tileLon(x+1),n=tileLat(y),s=tileLat(y+1),N=8,g=[];
  for(let j=0;j<=N;j++)for(let i=0;i<=N;i++){
    const h=tiles?.getHeight?.(Cesium.Cartographic.fromDegrees(w+(e-w)*i/N,n+(s-n)*j/N),scene);
    g.push(Number.isFinite(h)&&h>-450&&h<6000?h:null);
  }
  const ok=g.filter(v=>v!==null);
  // Parts of the tile behind the camera may never load: a few real samples are enough (the rest use their
  // mean); with none at all, after waiting, use the ground under the drone.
  if(ok.length<6){if(!force||!Number.isFinite(ground))return null;ok.push(ground);}
  const mean=ok.reduce((a,b)=>a+b,0)/ok.length;
  return {at(lon,lat){const i=Math.round((lon-w)/(e-w)*N),j=Math.round((lat-n)/(s-n)*N);
    const v=g[Math.max(0,Math.min(N,j))*(N+1)+Math.max(0,Math.min(N,i))];return v??mean;}};
}
function colorOf(p){
  try{if(p.facade_color)return Cesium.Color.fromCssColorString(p.facade_color)||DEFAULT_COLOR;}catch(_){}
  return DEFAULT_COLOR;
}
async function buildTile(x,y,rec){
  const {VectorTile,Pbf}=await libs();
  const t=await src.getZxy(Z,x,y);
  if(!t){rec.state='empty';return;}
  const vt=new VectorTile(new Pbf(new Uint8Array(t.data)));
  // Wait for the ground under this tile (up to ~20 s), then build.
  let grid=null;for(let i=0;i<20&&!rec.dropped&&!(grid=groundGrid(x,y,i===19));i++)await new Promise(r=>setTimeout(r,500));
  if(!grid||rec.dropped){rec.state=rec.dropped?'dropped':'noground';if(!rec.dropped)loaded.delete(x+'/'+y);return;}   // retried later
  const withParts=new Set(), inst=[];
  const parts=vt.layers.building_part, bl=vt.layers.building;
  rec.centers=[];
  if(parts)for(let i=0;i<parts.length;i++)withParts.add(parts.feature(i).properties.building_id);
  const add=(f,isPart)=>{
    const p=f.properties;if(p.is_underground)return;
    if(!isPart&&(p.has_parts||withParts.has(p.id)))return;   // its parts are drawn instead
    const gj=f.toGeoJSON(x,y,Z),polys=gj.geometry.type==='Polygon'?[gj.geometry.coordinates]:gj.geometry.type==='MultiPolygon'?gj.geometry.coordinates:[];
    const top=+p.height||(+p.num_floors?p.num_floors*3.2:DEFAULT_H), bottom=+p.min_height||(+p.min_floor?p.min_floor*3.2:0);
    if(!(top>bottom))return;
    for(const rings of polys){
      const outer=rings[0];if(!outer||outer.length<4)continue;
      const g0=Math.min(...outer.filter((_,k)=>k%3===0).map(c=>grid.at(c[0],c[1])));
      const hierarchy=new Cesium.PolygonHierarchy(Cesium.Cartesian3.fromDegreesArray(outer.flat()),
        rings.slice(1).map(h=>new Cesium.PolygonHierarchy(Cesium.Cartesian3.fromDegreesArray(h.flat()))));
      const center=outer.slice(1).reduce((s,p)=>[s[0]+p[0],s[1]+p[1]],[0,0]);
      rec.centers.push({lon:center[0]/(outer.length-1),lat:center[1]/(outer.length-1)});
      inst.push(new Cesium.GeometryInstance({id:inst.length,
        geometry:new Cesium.PolygonGeometry({polygonHierarchy:hierarchy,height:g0+bottom-(bottom?0:4),extrudedHeight:g0+top,
          vertexFormat:Cesium.PerInstanceColorAppearance.VERTEX_FORMAT}),
        attributes:{show:new Cesium.ShowGeometryInstanceAttribute(true),
          color:Cesium.ColorGeometryInstanceAttribute.fromColor(colorOf(p))}}));
    }
  };
  if(bl)for(let i=0;i<bl.length;i++)add(bl.feature(i),false);
  if(parts)for(let i=0;i<parts.length;i++)add(parts.feature(i),true);
  if(!inst.length||rec.dropped){rec.state='empty';return;}
  rec.primitive=scene.primitives.add(new Cesium.Primitive({geometryInstances:inst,asynchronous:true,
    appearance:new Cesium.PerInstanceColorAppearance({flat:false,translucent:false}),shadows:Cesium.ShadowMode.DISABLED}));
  rec.primitive.show=shown();rec.state='ready';rec.count=inst.length;
}
function drop(key){const r=loaded.get(key);if(!r)return;r.dropped=true;if(r.primitive)scene.primitives.remove(r.primitive);loaded.delete(key);}
let wasShown=false;
const shown=()=>prefs.osmBuildings&&!prefs.hideAll&&inArab(st.lon,st.lat)&&(st.h-(Number.isFinite(ground)?ground:0))<MAX_AGL;
async function tick(){
  if(document.hidden)return;
  await arabBoxes().catch(()=>null);
  const on=shown();
  if(on!==wasShown){wasShown=on;for(const r of loaded.values())if(r.primitive)r.primitive.show=on;}
  if(!on)return;
  // The optional Overture buildings are separate primitives, outside Google's clip mask.
  const damage=typeof AttackMode!=='undefined'&&AttackMode.record;
  for(const rec of loaded.values()){
    if(!rec.primitive?.ready||!rec.centers)continue;
    const now=Date.now();
    if(rec.pilot===damage&&rec.version===damage?.revision&&now<rec.nextFall)continue;
    if(!damage?.sites.length&&!rec.damaged)continue;
    rec.pilot=damage;rec.version=damage?.revision;rec.nextFall=Infinity;
    const hidden=new Set(),previous=rec.damaged||new Set();
    const sites=damage?.nearby(st,7000)||[];
    for(const site of sites){
      rec.centers.forEach((p,i)=>{const at=AttackRules.falls(site,p);if(at<=now)hidden.add(i);else rec.nextFall=Math.min(rec.nextFall,at);});
    }
    for(const i of new Set([...previous,...hidden]))if(hidden.has(i)!==previous.has(i)){
      const attr=rec.primitive.getGeometryInstanceAttributes(i);
      if(attr)attr.show=Cesium.ShowGeometryInstanceAttribute.toValue(!hidden.has(i));
    }
    rec.damaged=hidden;
  }
  const cx=tileX(st.lon),cy=tileY(st.lat),want=new Set();
  for(let dy=-RADIUS;dy<=RADIUS;dy++)for(let dx=-RADIUS;dx<=RADIUS;dx++)want.add((cx+dx)+'/'+(cy+dy));
  for(const k of [...loaded.keys()])if(!want.has(k)){const [x,y]=k.split('/').map(Number);if(Math.max(Math.abs(x-cx),Math.abs(y-cy))>RADIUS+1)drop(k);}
  // One new tile at a time, nearest first, so the frame rate stays steady.
  if(busy)return;
  const next=[...want].filter(k=>!loaded.has(k)).sort((a,b)=>{const d=k=>{const [x,y]=k.split('/').map(Number);return Math.hypot(x-cx,y-cy);};return d(a)-d(b);})[0];
  if(!next)return;
  const [x,y]=next.split('/').map(Number),rec={state:'loading'};loaded.set(next,rec);busy=true;
  try{await buildTile(x,y,rec);}catch(err){rec.state='error';console.warn('OSM buildings',next,err);}
  finally{busy=false;}
}
setInterval(()=>{tick();},700);
function toggle(){set(!prefs.osmBuildings);}
function set(on){prefs.osmBuildings=!!on;prefs.osm3dOn=prefs.osmBuildings;try{localStorage.setItem('drone-prefs',JSON.stringify(prefs));}catch(_){}
  wasShown=!shown();tick();if(typeof toast==='function')toast(prefs.osmBuildings?'المباني 3D (بالدول العربية): شغّالة':'المباني 3D: طافية');
  btn.textContent=(prefs.osmBuildings?'🏙 مباني 3D ✓':'🏙 مباني 3D');
  const box=document.getElementById('flat-buildings');if(box)box.checked=prefs.osmBuildings;}
const btn=document.createElement('button');btn.title='مباني 3D من OpenStreetMap/Overture بالدول العربية — K';btn.onclick=toggle;
btn.textContent=(prefs.osmBuildings?'🏙 مباني 3D ✓':'🏙 مباني 3D');
document.getElementById('tools')?.append(btn);
if(typeof shortcuts==='object')shortcuts.KeyK=toggle;
document.getElementById('keys')?.append(' · K مباني 3D');
window.osmBuildings={loaded,tick,set};
})();
