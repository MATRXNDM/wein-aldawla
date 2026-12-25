// Three things from ordinary maps: the real street in Google Street View, a route between
// two places, and street names on the ground.
//  - Street View opens in its own tab through Google's public map links (no key).
//  - Routes: OSRM on the FOSSGIS servers, over OpenStreetMap roads (no key).
//  - Names: OpenFreeMap vector tiles, OpenStreetMap data (no key).
(function(){
const A=v=>v*Math.PI/180,inArabic=/[\u0600-\u06ff]/;

// --- the real street ----------------------------------------------------------------
// Google gives no way to ask "is there a picture here?" without a key, and a page that opens
// only to say no is worse than no page. So look first: a mapped road for cars right by the
// point, in a country Google has driven through. Where it only drove the main roads, only those.
const DRIVEN=new Set('AD AL AR AU AT BE BG BR CA CH CL CO CZ DE DK DO EC EE ES FI FR GB GR GT HK HR HU ID IE IL IS IT JO JP KR LT LU LV MC ME MK MO MT MX MY NL NO NZ PE PH PL PR PT RO RS SE SG SI SK SM TH TR TW UA US UY ZA AE QA'.split(' ')),
  MAIN=new Set('PS TN IN BD LK KH LA VN KG KZ MN BO PA SN GH NG KE UG RW BW LS SZ RU BT CR'.split(' '));
const looks=new Map();
async function findStreet(c){
  const key=c.map(v=>v.toFixed(4)).join();if(looks.has(key))return looks.get(key);
  const x=tx(c[0]),y=ty(c[1]),[roads,near]=await Promise.all([loaded.get(x+'/'+y)?.near||read(x,y).then(l=>l.near),
    fetch('https://photon.komoot.io/reverse?lon='+c[0].toFixed(5)+'&lat='+c[1].toFixed(5)+'&radius=5&limit=1',{signal:AbortSignal.timeout?.(9000)}).then(r=>{if(!r.ok)throw Error('where '+r.status);return r.json();})]);
  const land=near.features?.[0]?.properties.countrycode,least=DRIVEN.has(land)?3:MAIN.has(land)?5:99;
  const mx=111320*Math.cos(A(c[1])),my=111320;let best=null;
  for(const q of roads)if(q.k>=least&&q.k<8)for(let i=0;i+3<q.p.length;i+=2){
    const ax=(q.p[i]-c[0])*mx,ay=(q.p[i+1]-c[1])*my,dx=(q.p[i+2]-c[0])*mx-ax,dy=(q.p[i+3]-c[1])*my-ay,t=Math.max(0,Math.min(1,-(ax*dx+ay*dy)/(dx*dx+dy*dy||1))),d=Math.hypot(ax+dx*t,ay+dy*t);
    if(!best||d<best.d)best={d,c:[c[0]+(ax+dx*t)/mx,c[1]+(ay+dy*t)/my],along:Math.atan2(dx,dy)};
  }
  const found=best&&best.d<(least>3?320:160)?best:null;if(looks.size>60)looks.clear();looks.set(key,found);return found;
}
let looking=false;
async function streetView(c=MapSearch.target(),heading=st.heading){
  if(looking)return;looking=true;const agl=st.h-(Number.isFinite(ground)?ground:0);
  try{
    if(greatCircle(c,[st.lon,st.lat]).km<5&&agl>6000){say('انزل أوطى شوي لنعرف أي شارع بدّك.');return;}
    say('عم نشوف إذا الشارع مصوّر…');
    const s=await findStreet(c);
    if(!s){say('ما في تجوّل افتراضي مؤكّد هون. جرّب فوق شارع رئيسي بمدينة.');return;}
    // Look along the street, whichever way is closer to the way the player faces.
    const way=Math.cos(s.along-heading)<0?s.along+Math.PI:s.along,turn=Math.round((way*180/Math.PI%360+360)%360);
    const url='https://www.google.com/maps/@?api=1&map_action=pano&viewpoint='+s.c[1].toFixed(6)+','+s.c[0].toFixed(6)+'&heading='+turn+'&pitch=0&fov=80',page=open(url,'_blank');
    if(page){page.opener=null;say('');}
    else say('الشارع جاهز',url);   // the browser held the new tab back: one more press opens it
  }catch(_){say('ما قدرنا نفحص الشارع. تأكّد من الاتصال وجرّب كمان مرة.');}
  finally{looking=false;}
}
const note=navBox();note.arrow.textContent='👁';note.x.title='سكّر';note.x.onclick=()=>say('');
const go=document.createElement('a');go.target='_blank';go.rel='noopener';go.textContent='افتحه';go.hidden=true;go.style.cssText='color:var(--sand);font-weight:700';go.onclick=()=>say('');note.text.after(go);
let noteEnd=0;
function say(text,url){note.box.hidden=!text;note.text.textContent=text;go.hidden=!url;if(url)go.href=url;const mine=++noteEnd;if(text)visibleTimeout(()=>{if(mine===noteEnd)note.box.hidden=true;},url?15000:6000);}
const streetButton=document.createElement('button');streetButton.dataset.part='t-street';streetButton.textContent='الشارع الحقيقي';
streetButton.title='افتح Google Street View للمكان اللي قدّامك — Y';streetButton.onclick=()=>streetView();
document.getElementById('tools').append(streetButton);
shortcuts.KeyY=()=>streetView();document.getElementById('keys')?.append(' · Y الشارع الحقيقي');

// --- a route between two places -------------------------------------------------------
const pane=document.getElementById('address-pane'),form=document.createElement('section');form.id='route-pane';form.hidden=true;
form.innerHTML='<div class="route-top"><b>الطريق بين مكانين</b><button type="button" id="route-back">رجوع للبحث</button></div>'+
  '<label for="route-from">من</label><input id="route-from" type="search" dir="auto" autocomplete="off" enterkeyhint="next" maxlength="600" placeholder="المكان اللي قدّامي">'+
  '<label for="route-to">إلى</label><input id="route-to" type="search" dir="auto" autocomplete="off" enterkeyhint="search" maxlength="600" placeholder="وين بدّك توصل؟">'+
  '<div class="explore-tabs route-how" role="group" aria-label="كيف بدّك تروح"><button type="button" data-how="car" aria-pressed="true">🚗 سيارة</button><button type="button" data-how="foot" aria-pressed="false">🚶 مشي</button><button type="button" id="route-swap" title="بدّل بين البداية والنهاية">⇅ اعكس</button></div>'+
  '<button type="button" id="route-go" class="find-fly">ارسم الطريق</button><div id="route-status" role="status"></div><div id="route-results"></div>';
pane.after(form);
const $r=id=>document.getElementById(id),ends={from:null,to:null},status=$r('route-status'),results=$r('route-results');
const opener=document.createElement('button');opener.type='button';opener.id='route-open';opener.textContent='🧭 الطريق بين مكانين';opener.onclick=()=>showForm();
$r('address-go').after(opener);
let how='car',seq=0,drawn=null,timer;
const style=document.createElement('style');
style.textContent='#route-pane[hidden]{display:none}#find-panel #route-open{width:100%;min-height:40px;margin:0 0 8px}.route-top{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:4px 0 6px}#route-status{color:#adceda;font-size:13px;margin:8px 0;line-height:1.6}#route-results{overflow:auto;max-height:38vh}#route-results ol{margin:0;padding-inline-start:26px;font-size:13.5px;line-height:1.75}#route-results li small{opacity:.7}'+
  'body #labels .plabel.street{background:none;border:0;box-shadow:none;padding:0 2px;color:#fff;font-weight:600;font-size:calc(12.5px * var(--label-scale,1));text-shadow:0 0 3px #000,0 0 3px #000,0 1px 4px #000,0 0 7px #000a;pointer-events:none}body #labels .plabel.street.main{font-size:calc(14.5px * var(--label-scale,1));color:#ffe9b0}';
document.head.append(style);
function showForm(to){
  MapSearch.open();pane.hidden=true;form.hidden=false;
  if(to){
    ends.to=to;$r('route-to').value=to.ar;
    // Already standing at the destination: start from where the search began.
    if(!$r('route-from').value.trim()&&greatCircle(MapSearch.target(),to.c).km<.4&&MapSearch.before){ends.from={ar:'المكان اللي كنت فوقه',c:MapSearch.before};$r('route-from').value=ends.from.ar;}
  }
  if(!coarse)$r(ends.to?'route-from':'route-to').focus();
}
$r('route-back').onclick=()=>MapSearch.open();
for(const side of ['from','to']){
  const input=$r('route-'+side);
  input.oninput=()=>{
    ends[side]=null;clearTimeout(timer);const mine=++seq,text=input.value.trim();status.textContent='';
    if(text.length<3){results.replaceChildren();return;}
    timer=setTimeout(async()=>{
      const list=await MapSearch.guess(text).catch(()=>[]);if(mine!==seq)return;
      results.replaceChildren(...list.map(p=>MapSearch.row(p,()=>{ends[side]=p;input.value=p.ar;results.replaceChildren();seq++;(side==='from'&&!ends.to?$r('route-to'):$r('route-go')).focus();})));
    },260);
  };
  input.onkeydown=e=>{if(e.key!=='Enter')return;e.preventDefault();if(side==='from'&&!$r('route-to').value.trim())$r('route-to').focus();else route();};
}
$r('route-swap').onclick=()=>{
  // "Where I am" has no text: give it its coordinates before it moves to the other side.
  const now=!$r('route-from').value.trim()?here0():null;
  if(now){ends.from=now;$r('route-from').value=now.ar;}
  [ends.from,ends.to]=[ends.to,ends.from];[$r('route-from').value,$r('route-to').value]=[$r('route-to').value,$r('route-from').value];
  if(drawn)route();
};
for(const b of form.querySelectorAll('[data-how]'))b.onclick=()=>{how=b.dataset.how;for(const o of form.querySelectorAll('[data-how]'))o.setAttribute('aria-pressed',String(o===b));if(drawn)route();};
$r('route-go').onclick=()=>route();
const here0=()=>{const c=MapSearch.target();return {ar:'\u2066'+c[1].toFixed(5)+', '+c[0].toFixed(5)+'\u2069',c};};
const long=m=>m<950?Math.round(m/10)*10+' م':(m/1000).toLocaleString('ar',{maximumFractionDigits:m<20000?1:0})+' كم';
const count=(n,one,two,few)=>n===1?one:n===2?two:n.toLocaleString('ar')+' '+(n<11?few:one);
function lasting(s){const m=Math.max(1,Math.round(s/60)),h=Math.floor(m/60),d=Math.floor(h/24),H=n=>count(n,'ساعة','ساعتين','ساعات'),M=n=>count(n,'دقيقة','دقيقتين','دقايق');
  return d?count(d,'يوم','يومين','أيام')+(h%24?' و'+H(h%24):''):h?H(h)+(m%60?' و'+M(m%60):''):M(m);}
const SIDE={left:'يسار',right:'يمين','slight left':'يسار خفيف','slight right':'يمين خفيف','sharp left':'يسار حادّ','sharp right':'يمين حادّ'};
function told(s){
  const m=s.maneuver,on=s.name?' على '+s.name:s.ref?' على طريق '+s.ref:'',side=SIDE[m.modifier];
  if(m.type==='depart')return 'انطلق'+on;
  if(m.type==='arrive')return 'وصلت';
  if(/roundabout|rotary/.test(m.type))return /^exit/.test(m.type)?null:'ادخل الدوّار'+(m.exit?' واطلع من المخرج '+m.exit.toLocaleString('ar'):'')+on;
  if(m.modifier==='uturn')return 'ارجع لورا'+on;
  if(m.type==='merge')return 'ادخل'+on;
  if(m.type==='on ramp')return 'خود المدخل'+(side?' '+side:'')+on;
  if(m.type==='off ramp')return 'خود المخرج'+(side?' '+side:'')+on;
  if(m.type==='fork')return 'ضلّ '+(side?'على الـ'+side:'دغري')+on;
  if(!side||m.type==='new name'||m.type==='continue'&&m.modifier==='straight')return on?'كمّل دغري'+on:null;
  return 'لفّ '+side+on;
}
async function route(){
  clearTimeout(timer);const mine=++seq;results.replaceChildren();
  if(!$r('route-to').value.trim()){status.textContent='اكتب وين بدّك توصل.';$r('route-to').focus();return;}
  status.textContent='عم ندوّر على الطريق…';
  try{
    for(const side of ['from','to'])if(!ends[side]){
      const text=$r('route-'+side).value.trim(),other=ends[side==='from'?'to':'from'],p=text?await MapSearch.lookup(text,other?.c):here0();
      if(mine!==seq)return;
      if(!p){status.textContent='ما لقينا «'+text+'». جرّب تضيف اسم المدينة، أو اختار من الاقتراحات.';return;}
      ends[side]=p;
    }
    const a=ends.from,b=ends.to,km=greatCircle(a.c,b.c).km;
    if(km<.03){status.textContent='المكانين نفس النقطة.';return;}
    if(how==='foot'&&km>300){status.textContent='المسافة كبيرة عالمشي. جرّب بالسيارة.';return;}
    const reply=await fetch('https://routing.openstreetmap.de/routed-'+how+'/route/v1/driving/'+[a,b].map(p=>p.c[0].toFixed(6)+','+p.c[1].toFixed(6)).join(';')+
      '?geometries=geojson&steps='+(km<400)+'&overview='+(km<150?'full':'simplified'),{signal:AbortSignal.timeout?.(20000)});
    const data=await reply.json().catch(()=>null);
    if(mine!==seq)return;
    if(!reply.ok&&reply.status!==400)throw Error('route '+reply.status);
    const r=data?.routes?.[0],off=data?.waypoints?.map(w=>w.distance)||[];
    if(!r||r.geometry.coordinates.length<2){status.textContent='ما في طريق بينهم، ممكن في بحر بالنص.';return;}
    if(Math.max(...off)>20000){clear();status.textContent='ما في طريق بري مسجّل بينهم.';return;}
    draw(r,a,b);
    status.textContent=(how==='car'?'🚗 ':'🚶 ')+long(r.distance)+' · '+lasting(r.duration)+'. الوقت تقديري، بدون زحمة ولا حواجز.'+
      (Math.max(...off)>1500?' انتبه: أقرب شارع مسجّل بعيد '+long(Math.max(...off))+' عن المكان.':'');
    const show=document.createElement('button');show.type='button';show.className='find-fly show-all';show.textContent='🗺 فرجيني الطريق عالخريطة';show.onclick=view;results.append(show);
    const list=document.createElement('ol');let gone=0;
    for(const s of r.legs[0]?.steps||[]){const t=told(s);if(t){const li=document.createElement('li'),d=document.createElement('small');li.textContent=t;if(s.distance>=5){d.textContent=' · '+long(s.distance);li.append(d);}list.append(li);if(++gone>=60)break;}}
    if(list.children.length>1)results.append(list);
  }catch(error){if(mine===seq)status.textContent='ما قدرنا نوصل لخدمة الطرق. تأكّد من الاتصال وجرّب كمان مرة.';}
}
const box=navBox();box.arrow.textContent='🧭';box.x.title='امسح الطريق';box.x.onclick=()=>clear();
const again=document.createElement('button');again.type='button';again.textContent='التفاصيل';again.onclick=()=>showForm();box.text.after(again);
function clear(){
  if(!drawn)return;viewer.entities.remove(drawn.line);dropMarker(drawn.a);dropMarker(drawn.b);drawn=null;box.box.hidden=true;results.replaceChildren();status.textContent='';
}
function draw(r,a,b){
  if(drawn){viewer.entities.remove(drawn.line);dropMarker(drawn.a);dropMarker(drawn.b);}
  const p=r.geometry.coordinates;
  drawn={points:p,a:markerLabel('🟢 '+a.ar,...p[0],'found'),b:markerLabel('🏁 '+b.ar,...p.at(-1),'found'),
    line:viewer.entities.add({polyline:{positions:Cesium.Cartesian3.fromDegreesArray(p.flat()),width:9,zIndex:20,...onTiles,
      material:new Cesium.PolylineOutlineMaterialProperty({color:Cesium.Color.fromCssColorString(how==='car'?'#3d8bff':'#19c2a0'),outlineColor:Cesium.Color.fromCssColorString('#0b2148'),outlineWidth:2.5})}})};
  box.text.textContent=(how==='car'?'🚗 ':'🚶 ')+long(r.distance)+' · '+lasting(r.duration);box.box.hidden=false;
}
function view(){
  if(!drawn)return;if(typeof stopTour==='function')stopTour();stopCityTour();
  const p=drawn.points,xs=p.map(q=>q[0]),ys=p.map(q=>q[1]),w=Math.min(...xs),e=Math.max(...xs),s=Math.min(...ys),n=Math.max(...ys),c=[(w+e)/2,(s+n)/2];
  const wide=greatCircle([w,c[1]],[e,c[1]]).km*1000,tall=greatCircle([c[0],s],[c[0],n]).km*1000,fov=viewer.camera.frustum.fovy||.8;
  const h=Math.max(tall,wide/Math.min(1.9,innerWidth/innerHeight))/2/Math.tan(fov/2)*1.35;
  flyTo({lon:c[0],lat:c[1],h:Math.min(2900000,tourHeight(...c)-450+Math.max(450,h)),heading:0,look:-1.55});
}
window.Roads={raw,streetView,findStreet,showForm,clear,get drawn(){return drawn;},get names(){return shown.size;}};

// --- street names ---------------------------------------------------------------------
const Z=14,LOW=1700,loaded=new Map(),shown=new Map();let lib=null,url=null,busy=false,wait=0;
const cols=2**Z,tx=lon=>Math.floor((lon+180)/360*cols),ty=lat=>Math.floor((1-Math.asinh(Math.tan(A(lat)))/Math.PI)/2*cols);
const RANK={motorway:9,trunk:8,primary:7,secondary:6,tertiary:5,minor:3,service:1,path:1,track:0};
const lonOf=x=>x/cols*360-180,latOf=y=>Math.atan(Math.sinh(Math.PI*(1-2*y/cols)))*180/Math.PI;
function nameOf(p){
  const own=p.name||'';if(/^[\p{Script=Latin}\p{N}\p{P}\p{Zs}]+$/u.test(own)&&!(p['name:ar']&&inArabic.test(p['name:ar'])&&arabLand()))return own;
  return p['name:ar']||(inArabic.test(own)?own:'')||p['name:latin']||p['name_int']||own;
}
const arabLand=()=>st.lon>-18&&st.lon<61&&st.lat>11&&st.lat<38;
// One map tile as it comes, kept for the names, the lamps, the city lights and the bombed ground.
const raws=new Map();
function raw(x,y,z=Z){
  const key=z+'/'+x+'/'+y;let p=raws.get(key);
  if(p){raws.delete(key);raws.set(key,p);return p;}
  p=fetchRaw(x,y,z);raws.set(key,p);p.catch(()=>raws.delete(key));
  if(raws.size>(coarse?10:40))raws.delete(raws.keys().next().value);
  return p;
}
async function fetchRaw(x,y,z){
  lib||=await Promise.all([import('https://cdn.jsdelivr.net/npm/@mapbox/vector-tile@2.0.3/+esm'),import('https://cdn.jsdelivr.net/npm/pbf@4.0.1/+esm')]);
  url||=(await (await fetch('https://tiles.openfreemap.org/planet')).json()).tiles[0];
  const reply=await fetch(url.replace('{z}',z).replace('{x}',x).replace('{y}',y),{signal:AbortSignal.timeout?.(15000)});
  if(!reply.ok)throw Error('streets '+reply.status);
  return new lib[0].VectorTile(new (lib[1].default||lib[1].Pbf)(new Uint8Array(await reply.arrayBuffer()))).layers;
}
async function read(x,y){
  const all=await raw(x,y),layer=all.transportation_name,out=[];
  out.lines=streetLines(all.transportation,x,y,coarse?5:3);out.near=streetLines(all.transportation,x,y,3,true);
  if(!layer){out.lines||=[];out.near||=[];return out;}
  const size=layer.extent,m=40075016*Math.cos(A(latOf(y+.5)))/cols/size,by=new Map();
  for(let i=0;i<layer.length;i++){
    const f=layer.feature(i),q=f.properties,name=nameOf(q).trim();if(f.type!==2||!name||!(q.class in RANK)||q.class==='track')continue;
    for(const line of f.loadGeometry()){
      let len=0;for(let k=1;k<line.length;k++)len+=Math.hypot(line[k].x-line[k-1].x,line[k].y-line[k-1].y);
      // A long street carries its name more than once.
      const times=Math.max(1,Math.min(7,Math.round(len*m/330)));
      for(let t=0;t<times;t++){
        let go=len*(t+.5)/times,k=1;for(;k<line.length-1;k++){const d=Math.hypot(line[k].x-line[k-1].x,line[k].y-line[k-1].y);if(go<=d)break;go-=d;}
        const a=line[k-1],b=line[k]||a,d=Math.hypot(b.x-a.x,b.y-a.y)||1,px=a.x+(b.x-a.x)*Math.min(1,go/d),py=a.y+(b.y-a.y)*Math.min(1,go/d);
        if(px<0||py<0||px>=size||py>=size)continue;
        const spots=by.get(name)||by.set(name,[]).get(name);if(spots.some(s=>Math.hypot(s[0]-px,s[1]-py)*m<210))continue;
        spots.push([px,py]);out.push({name,rank:RANK[q.class],len:len*m,lon:lonOf(x+px/size),lat:latOf(y+py/size)});
      }
    }
  }
  const best=out.sort((a,b)=>b.rank-a.rank||b.len-a.len).slice(0,coarse?200:450);best.lines=out.lines;best.near=out.near;return best;
}
// Lamps along the streets, for the night (sky.js lets their colour shine through the dark).
function streetLines(layer,x,y,least,every){
  const list=[];if(!layer||lowMemory&&!every)return list;const size=layer.extent;
  for(let i=0;i<layer.length;i++){
    const f=layer.feature(i),k=RANK[f.properties.class];if(f.type!==2||!(k>=least)||f.properties.brunnel==='tunnel')continue;
    for(const line of f.loadGeometry()){const p=[];let a=null;for(const q of line){if(q.x<0||q.y<0||q.x>size||q.y>size)continue;if(a&&Math.hypot(q.x-a.x,q.y-a.y)<size/900)continue;a=q;p.push(lonOf(x+q.x/size),latOf(y+q.y/size));}if(p.length>3)list.push({p,k});}
  }
  return list.sort((a,b)=>b.k-a.k).slice(0,every?4000:coarse?160:900);
}
function light(r){
  if(r.lamps||!r.lines?.length)return;
  const make=(list,width,glow)=>list.length&&scene.groundPrimitives.add(new Cesium.GroundPolylinePrimitive({classificationType:Cesium.ClassificationType.CESIUM_3D_TILE,asynchronous:true,allowPicking:false,
    geometryInstances:list.map(l=>new Cesium.GeometryInstance({geometry:new Cesium.GroundPolylineGeometry({positions:Cesium.Cartesian3.fromDegreesArray(l.p),width})})),
    appearance:new Cesium.PolylineMaterialAppearance({material:Cesium.Material.fromType('PolylineGlow',{glowPower:glow,taperPower:1,color:new Cesium.Color(1,.70,.30,1)})})}));
  r.lamps=[make(r.lines.filter(l=>l.k>4),9,.30),make(r.lines.filter(l=>l.k<=4),5,.28)].filter(Boolean);
}
function unlight(r){for(const p of r.lamps||[])scene.groundPrimitives.remove(p);r.lamps=null;}
function drop(key){const r=loaded.get(key);if(!r)return;unlight(r);for(const L of r.labels||[]){removePlaceLabel(L);STREET_LABELS.delete(L);shown.delete(L);}loaded.delete(key);}
// The city first, its street names after it (owner, 25 Dec). They used to share the line with the
// buildings and won. After every jump the names wait until the map has little left to fetch.
let calm=0,since=0,from=null;
function settled(){
  const now=performance.now();
  if(!from||greatCircle(from,[st.lon,st.lat]).km>4){calm=0;since=now;}
  from=[st.lon,st.lat];
  if(calm>=3)return true;
  const s=tiles?._statistics,left=s?s.numberOfPendingRequests+s.numberOfTilesProcessing:0;
  calm=tiles&&(tiles.tilesLoaded||left<8)&&tiles._selectedTiles?.length?calm+1:0;
  return calm>=3||now-since>14000;
}
async function names(){
  if(document.hidden)return;const quiet=!flight&&settled();
  const agl=st.h-(Number.isFinite(ground)?ground:0),night=false,on=(prefs.streetNames&&!prefs.hideAll||night)&&agl<LOW&&tiles;
  // One tile of lamps at a time: building them is the costly part.
  if(!night)for(const r of loaded.values())unlight(r);
  else if(agl<LOW*2&&!flight){for(const r of loaded.values())if(!r.lamps&&r.lines?.length&&![...loaded.values()].some(o=>o.lamps?.some(p=>!p.ready))){light(r);break;}}
  if(!on){if(agl>LOW*3||!prefs.streetNames&&!night)for(const k of [...loaded.keys()])drop(k);return;}
  if(busy||!quiet||performance.now()<wait||Math.hypot(vel.f,vel.s)>260)return;
  const c=MapSearch.target(),want=[];
  for(const p of [c,[st.lon,st.lat]])for(const [i,j] of [[0,0],[.35,0],[-.35,0],[0,.35],[0,-.35]]){const x=Math.floor((p[0]+180)/360*cols+i),y=Math.floor((1-Math.asinh(Math.tan(A(p[1])))/Math.PI)/2*cols+j),k=x+'/'+y;if(!want.includes(k))want.push(k);}
  for(const k of [...loaded.keys()]){const [x,y]=k.split('/').map(Number);if(Math.max(Math.abs(x-tx(c[0])),Math.abs(y-ty(c[1])))>2)drop(k);}
  const next=want.find(k=>!loaded.has(k));if(!next)return;
  busy=true;loaded.set(next,{});
  try{
    const list=await read(...next.split('/').map(Number)),r=loaded.get(next);
    if(r){r.lines=list.lines;r.near=list.near;}
    if(r){const g=Number.isFinite(ground)?ground:0;
      r.labels=list.map(s=>addPlaceLabel({p:{kind:'street',prominence:s.rank*1e4+Math.min(9999,s.len)},text:s.name,className:'plabel street'+(s.rank>5?' main':''),near:0,max:s.rank>6?3200:s.rank>4?2300:s.rank>2?1300:600,lon:s.lon,lat:s.lat,pos:Cesium.Cartesian3.fromDegrees(s.lon,s.lat,g+3)}));
      for(const L of r.labels){STREET_LABELS.add(L);shown.set(L,1);}}
  }catch(error){window.Roads.trouble=String(error?.message||error);loaded.delete(next);wait=performance.now()+5000;}
  finally{busy=false;}
}
setInterval(names,350);
})();
