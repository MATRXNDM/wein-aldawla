// Real time of day and real weather over the photographed ground.
//  - The sun stands where it really is, so every city has its own hour, and from high up the
//    line between day and night crosses the map. At night streets and windows light up.
//  - Weather comes from Open-Meteo (no key), for the place under the player.
// It is all one picture filter (a post-process stage), switched off on a clear day.
// Both are off until the player turns them on (owner, 24 Dec), each with its own switch.
(function(){
const V=Cesium.Cartesian3,M=Cesium.Matrix4,KEY='drone-sky2',saved=(()=>{try{return JSON.parse(localStorage.getItem(KEY))||{};}catch(_){return {};}})();
const mode={timeOn:saved.timeOn===true||prefs.nightMode,airOn:saved.airOn===true,time:['real','day','night'].includes(saved.time)?saved.time:prefs.nightMode?'night':'real',air:['real','clear','cloud','rain','snow','fog'].includes(saved.air)?saved.air:'real'};
// This replaces the old night switch.
if(prefs.nightMode){prefs.nightMode=false;$('nightMode').checked=false;applyNightMode();}
const keep=()=>{try{localStorage.setItem(KEY,JSON.stringify(mode));}catch(_){}};

const u={center:new V(),sun:new V(),up:new V(),east:new V(),north:new V(),local:new M(),force:-9,agl:0,high:0,cloud:0,rain:0,snow:0,fog:0,slant:0,time:0,near:40};
const home={mx:0,my:0,v:new Cesium.Cartesian4()},boxes=[0,1,2,3,4,5].map(()=>new Cesium.Cartesian4()).concat(new Cesium.Cartesian3());
const booms=[0,1,2].map(()=>new Cesium.Cartesian4()),boomHue=new V(1,.52,.22),boomAt=new V();let fires=0;
// Cesium sets the alpha of the finished picture back to 1, but the picture it was made from still has it.
const marks=()=>{try{const t=scene._view?.globeDepth?.framebuffer?.getColorTexture(0);if(t)return t;}catch(_){}fires=0;return CityLights.far;};
const stage=new Cesium.PostProcessStage({name:'drone_sky',fragmentShader:`
uniform sampler2D colorTexture;uniform sampler2D depthTexture;in vec2 v_textureCoordinates;
uniform vec3 u_center;uniform vec3 u_sun;uniform vec3 u_up;uniform vec3 u_east;uniform vec3 u_north;uniform mat4 u_local;
uniform float u_force;uniform float u_agl;uniform float u_high;uniform float u_cloud;uniform float u_rain;uniform float u_snow;uniform float u_fog;uniform float u_slant;uniform float u_time;uniform float u_near;
uniform sampler2D u_s0;uniform vec4 u_b0;uniform vec3 u_o0;uniform sampler2D u_s1;uniform vec4 u_b1;uniform vec3 u_o1;uniform sampler2D u_s2;uniform vec4 u_b2;uniform vec3 u_o2;uniform sampler2D u_s3;uniform vec4 u_b3;uniform vec3 u_o3;uniform sampler2D u_s4;uniform vec4 u_b4;uniform vec3 u_o4;uniform sampler2D u_s5;uniform vec4 u_b5;uniform vec3 u_o5;uniform sampler2D u_far;uniform vec3 u_farBox;uniform float u_farOn;uniform vec4 u_boom[3];uniform sampler2D u_marks;uniform vec3 u_boomHue;uniform float u_fires;
// Web-mercator place of a point in the picture, 0 to 1.
uniform vec4 u_home;   // the player: mercator place, and what a metre is there
// The same, measured from the player. Close by it comes from metres: the plain way steps in 2 m stairs.
vec2 place(vec3 eye);
vec2 nearby(vec3 eye,vec3 q,float far){
  if(far>25000.)return place(eye)-u_home.xy;
  float north=q.y/6367000.-q.x*q.x*u_home.w/(2.*6378137.*6367000.);
  float east=q.x*u_home.z*(1.+north*u_home.w);
  return vec2(east,-(north*(1.+north*u_home.w*.5))*u_home.z*6367000.);
}
vec2 place(vec3 eye){vec3 w=(czm_inverseView*vec4(eye,1.)).xyz;float t=w.z/max(length(w.xy),1.)/.99330562;return vec2(atan(w.y,w.x)/6.28318531+.5,.5-log(t+sqrt(1.+t*t))/6.28318531);}
float h1(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float h3(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
float vn(vec2 p){vec2 i=floor(p),f=p-i;f=f*f*(3.-2.*f);return mix(mix(h1(i),h1(i+vec2(1.,0.)),f.x),mix(h1(i+vec2(0.,1.)),h1(i+vec2(1.,1.)),f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*vn(p);p=p*2.03+17.;a*=.5;}return s/.97;}
// One picture of lit streets lying on the map: the band itself, and the light it spills beside it.
// box: left, top, size, pixels; roll: where the ring buffer starts, and how far it has faded in. pixel: map size of
// a pixel on the screen. A picture blown up too far would flood whole districts with light: it bows out.
vec4 streets(sampler2D s,vec4 box,vec3 roll,vec2 g,float level,float pixel){
  vec2 a=(g-box.xy)/box.z,r=min(a,1.-a);float edge=min(r.x,r.y);if(edge<=0.||roll.z<.01)return vec4(0.);
  // The level of detail by hand: looked up the usual way, Direct3D took minutes to compile this.
  vec2 t=a+roll.xy;float blown=box.z/box.w/max(pixel,1e-12),lod=max(0.,-log2(max(blown,1e-6))-.35);vec4 x=textureLod(s,t,lod);
  float w=smoothstep(0.,.05,edge)*roll.z*smoothstep(.3,.8,x.a)*(1.-smoothstep(9.,20.,blown));
  return vec4(x.rgb*1.35*mix(.12,1.,level)+(textureLod(s,t,max(1.5,lod+.6)).rgb*.55+textureLod(s,t,max(3.2,lod+1.2)).rgb*.20)*mix(.38,1.,level)*(1.-smoothstep(2.,8.,blown)*.75),w);
}
void main(){
  vec4 src=texture(colorTexture,v_textureCoordinates);vec3 c=src.rgb;
  // Fire and smoke leave their share in the alpha (attack-world.js), ruins a mark of their own (attack-ground.js).
  float mark=u_fires>.5?texture(u_marks,v_textureCoordinates).a:1.,ruin=step(mark,.99),cover=clamp(1.-mark/.98,0.,1.),flame=smoothstep(.10,.42,c.r-c.b)*smoothstep(.30,.72,c.r)+smoothstep(.86,.98,min(c.g,c.r));float low=1.-smoothstep(25000.,90000.,u_high);
  float depth=czm_unpackDepth(texture(depthTexture,v_textureCoordinates));bool sky=depth<=0.||depth>=1.;
  vec4 e4=czm_windowToEyeCoordinates(gl_FragCoord.xy,sky?.5:depth);vec3 p=e4.xyz/e4.w,ray=normalize(p);float far=length(p);
  vec3 up=sky?u_up:normalize(p-u_center);float s=u_force>-5.?u_force:dot(up,u_sun);
  float day=smoothstep(-.13,.10,s),gold=exp(-pow((s-.03)/.095,2.));
  float lowSky=1.-smoothstep(2500.,9000.,u_agl),grey=u_cloud*lowSky;
  vec3 dayFog=mix(vec3(.74,.80,.87),vec3(.66,.69,.72),grey),nightFog=vec3(.045,.055,.085);
  vec3 air=mix(nightFog,mix(dayFog,vec3(.86,.62,.46),gold*.55*(1.-grey)),day);
  if(sky){
    if(low>0.){
      float z=dot(ray,u_up),toSun=u_force>-5.?0.:max(dot(ray,normalize(u_sun-u_up*(dot(u_sun,u_up)-.02))),0.);vec3 n=mix(vec3(.050,.066,.125),vec3(.010,.015,.042),smoothstep(0.,.55,z));
      // Stars stay with the sky as the camera turns.
      vec3 d=vec3(dot(ray,u_east),dot(ray,u_north),z);vec3 g=floor(d*150.),f=fract(d*150.)-.5;float st=h3(g);
      n+=vec3(.85,.9,1.)*step(.9935,st)*smoothstep(.42,.05,length(f))*(.35+.65*h3(g+7.))*smoothstep(.02,.25,z)*(1.-u_cloud);
      float band=exp(-max(z,0.)*5.5);vec3 dusk=mix(n,vec3(.98,.52,.24),gold*band*(.30+.70*pow(toSun,3.)));dusk+=vec3(.45,.16,.20)*gold*exp(-pow((z-.16)/.14,2.))*.35;
      vec3 k=mix(dusk,c,day*(1.-gold*.35*band));
      if(u_cloud>.02&&z>-.05){
        vec2 q=d.xy/(max(z,0.)+.16)*1.15+vec2(u_time*.004,0.);float m=fbm(q*1.5),cov=smoothstep(.72-.52*u_cloud,.92-.42*u_cloud,m);
        float shade=fbm(q*1.5+.18);vec3 w=mix(vec3(.96,.97,.99),vec3(.56,.60,.65),clamp(u_cloud*1.15-.25+shade*.35,0.,1.));
        w=mix(vec3(.055,.065,.095),mix(w,vec3(1.,.66,.45),gold*.5),day);k=mix(k,w,mix(cov,1.,smoothstep(.55,.95,u_cloud)*exp(-max(z,0.)*9.))*lowSky*.96);
      }
      k=mix(k,air,clamp((u_fog*1.25+u_rain*.35+u_snow*.45)*exp(-max(z,0.)*mix(7.,1.2,u_fog))*lowSky,0.,1.));
      c=mix(c,k,low);
    }
    if(cover>.01)c=mix(c,mix(src.rgb*vec3(.15,.16,.21)+src.rgb*min(1.,flame)*vec3(1.,.95,.88),src.rgb,day),smoothstep(0.,.30,cover));
  }else{
    float lum=dot(c,vec3(.3,.59,.11));
    vec3 k=mix(c,vec3(lum)*vec3(.96,1.,1.05),grey*.38)*(1.-grey*.20);           // flat light under clouds
    k=mix(k,k*vec3(1.16,.96,.74),gold*day*(1.-grey)*.85);                        // low sun
    vec3 n=pow(c,vec3(1.12))*mix(vec3(.19,.22,.33),vec3(.22,.27,.42),smoothstep(300.,1500.,far))+vec3(.008,.011,.024);            // moonlight
    // Lamps drawn along the streets (and fire) shine through the dark.
    float lamp=smoothstep(.30,.60,c.r-c.b)*smoothstep(.62,.95,c.r)*(1.-smoothstep(1400.,mix(9000.,60000.,ruin*step(.02,cover)),far));n=mix(n,c*vec3(1.,.93,.82),lamp*u_fires);
    float dark=1.-day;
    // Which way the surface faces. Outside the branches: derivatives inside them are undefined.
    vec3 q=(u_local*vec4(p,1.)).xyz,qx=dFdx(q),qy=dFdy(q),nn=normalize(cross(qx,qy)+vec3(0.,0.,1e-9));float level=smoothstep(.30,.75,abs(nn.z));
    if(far>7000.)level=1.;
    vec2 g=nearby(p,q,far),gx=dFdx(g),gy=dFdy(g);float pixel=sqrt(length(gx)*length(gy));
    // Only the streets are lit (owner, 25 Dec): the same bands of light from space down to the pavement.
    // A blast lights the whole district, then the fires keep a dull glow over it.
    if(u_fires>.5&&dark>.05)for(int i=0;i<3;i++)if(u_boom[i].w>.002){float d=length(p-u_boom[i].xyz);n+=(c*.85+.02)*mix(u_boomHue,vec3(1.,.95,.86),clamp(u_boom[i].w-1.,0.,1.))*min(1.6,u_boom[i].w*1.7e6/(d*d+1.7e6))*step(u_near,far)*(1.-cover)*dark;}
    if(dark>.05&&far>u_near){
      n*=mix(1.,.52,smoothstep(300.,2500.,far));
      vec2 b=(g-u_farBox.xy)/u_farBox.z;
      vec3 light=vec3(0.);
      {vec4 l=streets(u_s5,u_b5,u_o5,g,level,pixel);light=mix(light,l.rgb*.6,l.a);}
      {vec4 l=streets(u_s4,u_b4,u_o4,g,level,pixel);light=mix(light,l.rgb,l.a);}
      {vec4 l=streets(u_s3,u_b3,u_o3,g,level,pixel);light=mix(light,l.rgb,l.a);}
      {vec4 l=streets(u_s2,u_b2,u_o2,g,level,pixel);light=mix(light,l.rgb,l.a);}
      {vec4 l=streets(u_s1,u_b1,u_o1,g,level,pixel);light=mix(light,l.rgb,l.a);}
      {vec4 l=streets(u_s0,u_b0,u_o0,g,level,pixel);light=mix(light,l.rgb,l.a);}
      // How bright the place really is at night (NASA) only turns its streets up or down.
      vec2 rb=min(b,1.-b);float town=smoothstep(.25,.95,dot(textureLod(u_far,vec2(b.x,1.-b.y),0.).rgb,vec3(.4,.45,.15)))*smoothstep(0.,.03,min(rb.x,rb.y))*u_farOn;
      light*=mix(1.,mix(.50,1.35,town),u_farOn)*mix(1.55,1.,smoothstep(300.,2600.,far))*mix(1.,1.5,smoothstep(15000.,120000.,u_agl));
      float peak=max(light.r,max(light.g,light.b));light*=(1.-exp(-peak*1.15))/max(peak,.001);   // like a camera: busy roads level off and keep their colour
      float dim=dot(c,vec3(.3,.59,.11));vec3 ground=mix(vec3(dim),c,.45);
      n+=light*(ground*.95+.20)*(1.-cover)*(1.-ruin)*dark;
      // From high up a town is also a faint warm haze between its streets, stronger where it is known to be bright.
      n+=vec3(1.,.72,.44)*town*town*(dim*.42+.045)*smoothstep(5000.,60000.,u_agl)*.75*(1.-cover)*dark;
    }
    // Smoke is a dark shape under the moon; what burns in it keeps its own light.
    n=mix(n,c*(vec3(.15,.16,.21)+vec3(1.,.50,.24)*min(.17,u_boom[0].w*.45))+c*min(1.,flame)*vec3(1.,.95,.88),smoothstep(0.,.30,cover)*dark);
    float craft=1.-smoothstep(u_near*.9,u_near,far);n=mix(n,min(c*vec3(.80,.85,1.)+vec3(.030,.034,.045),vec3(1.)),craft);            // the player's own craft
    k=mix(n,k,day);
    float seen=1.-exp(-far*(u_fog*.0011+u_rain*.00010+u_snow*.00016)*(1.-smoothstep(1500.,7000.,u_agl)));k=mix(k,air,seen);
    vec3 globe=n;
    c=mix(k,mix(globe,c,smoothstep(-.16,.12,s)),smoothstep(60000.,200000.,u_high));
  }
  float wet=(1.-smoothstep(2200.,5000.,u_agl))*low;
  if(u_rain>.01&&wet>0.){
    vec2 r=v_textureCoordinates*vec2(czm_viewport.z/czm_viewport.w,1.);float tilt=dot(ray,u_up);r.x+=r.y*u_slant;float sum=0.;
    for(int i=0;i<3;i++){float fi=float(i),z=22.+fi*17.;vec2 q=vec2(r.x*z*1.9,r.y*(2.1+fi*.55)+u_time*(3.1-fi*.45));q.y+=h1(vec2(floor(q.x),fi))*9.;vec2 id=floor(q),f=fract(q);
      float drop=step(1.-.55*u_rain,h1(id+fi*31.)),x=abs(f.x-.5-.25*(h1(id+5.)-.5));sum+=drop*smoothstep(.11,.0,x)*smoothstep(0.,.10,f.y)*smoothstep(.62,.12,f.y)*(1.-fi*.24);}
    c+=mix(vec3(.10,.12,.16),vec3(.30,.33,.37),day)*sum*wet*(1.-.5*abs(tilt));
  }
  if(u_snow>.01&&wet>0.){
    vec2 r=v_textureCoordinates*vec2(czm_viewport.z/czm_viewport.w,1.);float sum=0.;
    for(int i=0;i<4;i++){float fi=float(i),z=7.+fi*6.;vec2 q=r*z+vec2(sin(u_time*.5+fi*2.+r.y*3.)*.35+u_slant*u_time*1.5,u_time*(1.05+fi*.12));vec2 id=floor(q),f=fract(q)-.5;
      vec2 o=vec2(h1(id+fi*11.),h1(id+fi*23.+4.))*.6-.3;sum+=step(1.-.75*u_snow,h1(id+fi*47.))*smoothstep(.12,.03,length(f-o))*(.95-fi*.15);}
    c=mix(c,mix(vec3(.42,.46,.55),vec3(.97,.98,1.),day),min(1.,sum)*wet*.85);
  }
  out_FragColor=vec4(c,1.);
}`,uniforms:{...Object.fromEntries(Object.keys(u).map(k=>['u_'+k,()=>u[k]])),
  ...Object.fromEntries(CityLights.LEVELS.flatMap((L,i)=>[['u_s'+i,()=>CityLights.picture(i)],['u_b'+i,()=>{const b=boxes[i];b.x=L.box.x-home.mx;b.y=L.box.y-home.my;b.z=L.box.z;b.w=L.box.w;return b;}],['u_o'+i,()=>L.shift]])),
  u_far:()=>CityLights.far,u_farBox:()=>{const b=boxes[6],a=CityLights.base.box;b.x=a.x-home.mx;b.y=a.y-home.my;b.z=a.z;return b;},u_home:()=>home.v,u_farOn:()=>CityLights.base.on,u_boom:()=>booms,u_marks:marks,u_boomHue:()=>boomHue,u_fires:()=>fires,u_farOn:()=>CityLights.base.on}});
stage.enabled=false;scene.postProcessStages.add(stage);

// --- the sun ---------------------------------------------------------------------------
const sunWC=new V(0,0,1),spin=new Cesium.Matrix3(),basis=new M(),anchor={lon:999,lat:999,m:new M()},inverse=new M(),here3=new V(),axis=new V();
let sunAt=-1e9;
function placeSun(){
  if(performance.now()-sunAt<2000)return;sunAt=performance.now();
  const now=Cesium.JulianDate.now(),v=Cesium.Simon1994PlanetaryPositions.computeSunPositionInEarthInertialFrame(now);
  Cesium.Transforms.computeTemeToPseudoFixedMatrix(now,spin);V.normalize(Cesium.Matrix3.multiplyByVector(spin,v,sunWC),sunWC);
}
const height=(lon,lat)=>{const a=lon*Math.PI/180,b=lat*Math.PI/180;return sunWC.x*Math.cos(b)*Math.cos(a)+sunWC.y*Math.cos(b)*Math.sin(a)+sunWC.z*Math.sin(b);};
// 0 in daylight, 1 at night, where the player is.
function darkness(){if(!mode.timeOn)return 0;const s=mode.time==='day'?.8:mode.time==='night'?-.5:height(st.lon,st.lat);return 1-Math.max(0,Math.min(1,(s+.13)/.23));}

// --- the weather -------------------------------------------------------------------------
const seen=new Map();let now=null,asking=false,retry=0,rest=0,lastAt=[0,0];
const cell=()=>(Math.round(st.lat*5)/5).toFixed(1)+','+(Math.round(st.lon*5)/5).toFixed(1);
async function ask(){
  const key=cell(),old=seen.get(key);
  if(old&&Date.now()-old.at<15*60000){if(now!==old){now=old;draw();}return;}
  if(asking||performance.now()<retry)return;asking=true;
  try{
    const [lat,lon]=key.split(','),r=await fetch('https://api.open-meteo.com/v1/forecast?latitude='+lat+'&longitude='+lon+'&current=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,cloud_cover,visibility,wind_speed_10m,wind_direction_10m&daily=sunrise,sunset&forecast_days=1&timezone=auto',{signal:AbortSignal.timeout?.(12000)});
    if(!r.ok)throw Error('weather '+r.status);
    const j=await r.json(),c=j.current;
    const w={at:Date.now(),offset:j.utc_offset_seconds,temp:c.temperature_2m,feels:c.apparent_temperature,wet:c.relative_humidity_2m,mm:c.precipitation,code:c.weather_code,cloud:c.cloud_cover,sight:c.visibility,wind:c.wind_speed_10m,from:c.wind_direction_10m,rise:j.daily?.sunrise?.[0]?.slice(11),set:j.daily?.sunset?.[0]?.slice(11)};
    if(seen.size>80)seen.clear();seen.set(key,w);now=w;draw();
  }catch(_){retry=performance.now()+40000;if(now&&now!==old&&!seen.has(key)){now=null;draw();}}
  finally{asking=false;}
}
const SAY=c=>c===0?['☀️','صافي']:c===1?['🌤','صافي تقريباً']:c===2?['⛅','غيوم متفرّقة']:c===3?['☁️','غايم']:c<=48?['🌫','ضباب']:c<=57?['🌦','رذاذ']:c<=67?['🌧','مطر']:c<=77?['🌨','ثلج']:c<=82?['🌧','زخّات مطر']:c<=86?['🌨','زخّات ثلج']:['⛈','عاصفة رعدية'];
function wanted(){
  const z={cloud:0,rain:0,snow:0,fog:0,slant:.06};
  if(!mode.airOn)return z;
  if(mode.air==='cloud')z.cloud=.9;
  else if(mode.air==='rain')Object.assign(z,{cloud:.95,rain:.75,slant:.14});
  else if(mode.air==='snow')Object.assign(z,{cloud:.95,snow:.8});
  else if(mode.air==='fog')Object.assign(z,{cloud:.7,fog:.85});
  else if(mode.air==='real'&&now){
    const c=now.code;z.cloud=Math.max(0,(now.cloud-12)/88);z.slant=Math.min(.35,now.wind/130);
    if(c>=51&&c<=67||c>=80&&c<=82||c>=95)z.rain=c<=57?.28:Math.min(1,.42+now.mm*.28);
    if(c>=71&&c<=77||c===85||c===86)z.snow=Math.min(1,.45+now.mm*.4);
    if(c===45||c===48)z.fog=Math.max(.45,1-(now.sight??800)/4000);else if(now.sight<9000)z.fog=.32*(1-now.sight/9000);
  }
  return z;
}

// --- every frame ----------------------------------------------------------------------------
let last=performance.now(),warm=3;   // drawn for three clear frames behind the loading cover: the first use froze the picture for a second
function frame(){
  const t=performance.now(),dt=Math.min(.1,(t-last)/1000);last=t;placeSun();
  const g=Number.isFinite(ground)?ground:0;u.agl=Math.max(0,st.h-g);
  // The player's own craft stays readable. Looking down from far behind it, it is much further than 40 m.
  // (Its model always stands within 55 m of the camera, see flyer-motion.js.)
  u.near=Math.max(40,Math.min(95,u.agl*.5));u.high=viewer.camera.positionCartographic?.height??st.h;u.time=(u.time+dt)%3600;
  const z=wanted(),k=1-Math.exp(-dt*.9);for(const n of ['cloud','rain','snow','fog','slant'])u[n]+=(z[n]-u[n])*k;
  u.force=!mode.timeOn||mode.time==='day'?.8:mode.time==='night'?-.5:-9;
  const sun=u.force>-5?u.force:height(st.lon,st.lat),air=u.agl<9000&&u.cloud+u.rain+u.snow+u.fog>.03;
  stage.enabled=air||sun<.30||u.force===-9&&u.high>60000||tiles&&warm>0;
  if(tiles&&warm>0)warm--;
  if(!stage.enabled)return;
  CityLights.update(mode.timeOn&&mode.time!=='day'?u.force>-5?1:u.high>60000?1:darkness():0,u.agl,u.high,dt);
  const view=viewer.camera.viewMatrix,at=viewer.camera.positionWC;
  // Explosions as lamps: a white flash, an orange ball for ten seconds, then the burning district.
  {const list=typeof AttackNuke==='undefined'?[]:AttackNuke.clouds;fires=typeof AttackMode!=='undefined'&&AttackMode.record?.sites.length||list.length?1:0;
    const burning=fires&&typeof AttackWorld!=='undefined'?AttackWorld.burning?.()||[]:[];
    for(let i=0;i<3;i++){const c=list[list.length-1-i],o=booms[i];
      if(!c){const s=burning[i-list.length];if(!s){o.w=0;continue;}M.multiplyByPoint(view,s.center,boomAt);o.x=boomAt.x;o.y=boomAt.y;o.z=boomAt.z;o.w=s.heat*(.20+.03*Math.sin(t*.006+i));continue;}
      const a=c.age;V.fromElements(0,0,Math.min(1400,220+a*90),boomAt);M.multiplyByPoint(c.basis,boomAt,boomAt);M.multiplyByPoint(view,boomAt,boomAt);
      o.x=boomAt.x;o.y=boomAt.y;o.z=boomAt.z;o.w=Math.min(1,a/.08)*(3.4*Math.exp(-a/1.6)+1.15*Math.exp(-a/8)+.22*Math.exp(-a/50));}}
  M.multiplyByPoint(view,V.ZERO,u.center);M.multiplyByPointAsVector(view,sunWC,u.sun);
  Cesium.Transforms.eastNorthUpToFixedFrame(at,undefined,basis);
  for(const [o,i] of [[u.east,0],[u.north,4],[u.up,8]]){axis.x=basis[i];axis.y=basis[i+1];axis.z=basis[i+2];M.multiplyByPointAsVector(view,axis,o);}
  if(Math.abs(anchor.lon-st.lon)>.03||Math.abs(anchor.lat-st.lat)>.03){anchor.lon=st.lon;anchor.lat=st.lat;Cesium.Transforms.eastNorthUpToFixedFrame(V.fromDegrees(st.lon,st.lat,g,undefined,here3),undefined,anchor.m);M.inverseTransformation(anchor.m,anchor.m);
    const b=st.lat*Math.PI/180;home.mx=(st.lon+180)/360;home.my=(1-Math.asinh(Math.tan(b))/Math.PI)/2;home.v.x=home.mx;home.v.y=home.my;home.v.z=1/(2*Math.PI*6378137/Math.sqrt(1-.00669438*Math.sin(b)**2)*Math.cos(b));home.v.w=Math.tan(b);}
  M.multiplyTransformation(anchor.m,viewer.camera.inverseViewMatrix,u.local);
}
scene.preRender.addEventListener(frame);

// --- the little box: hour, sky and temperature ------------------------------------------------
const chip=document.createElement('button');chip.type='button';chip.id='sky-chip';chip.className='box';chip.title='الطقس والوقت بهالمكان — اكبس للتفاصيل';($('tools-rail')||document.body).append(chip);
const panel=document.createElement('section');panel.id='sky-panel';panel.className='box panel';panel.hidden=true;panel.setAttribute('aria-label','الطقس والوقت');
const group=(key,title,list)=>'<label class="sky-switch"><input type="checkbox" data-sky="'+key+'On"> '+title+'</label><div class="view-options" role="group" aria-label="'+title+'" data-key="'+key+'">'+list.map(([v,t])=>'<button type="button" data-value="'+v+'">'+t+'</button>').join('')+'</div>';
panel.innerHTML='<h2>الطقس والوقت</h2><button data-close>سكّر</button><div id="sky-now"></div>'+group('time','ليل ونهار',[['real','🕒 الحقيقي'],['day','☀️ نهار'],['night','🌙 ليل']])+
  group('air','الطقس',[['real','🌍 الحقيقي'],['clear','☀️ صافي'],['cloud','☁️ غيوم'],['rain','🌧 مطر'],['snow','🌨 ثلج'],['fog','🌫 ضباب']])+'<p class="set-note">الطقس من Open-Meteo.com، وبيتجدّد كل ربع ساعة.</p>';
document.body.append(panel);panelIds.push('sky-panel');panel.querySelector('[data-close]').onclick=()=>closePanels();chip.onclick=()=>{togglePanel('sky-panel');draw();};
for(const b of panel.querySelectorAll('[data-value]'))b.onclick=()=>{mode[b.parentElement.dataset.key]=b.dataset.value;keep();draw();};
// The two switches: here and in the settings.
function turn(what,on){mode[what]=!!on;keep();draw();for(const i of document.querySelectorAll('[data-sky="'+what+'"]'))i.checked=mode[what];}
for(const i of panel.querySelectorAll('[data-sky]')){i.checked=mode[i.dataset.sky];i.oninput=()=>turn(i.dataset.sky,i.checked);}
const css=document.createElement('style');
css.textContent='body #sky-chip{position:static;pointer-events:auto;width:fit-content;padding:5px 13px;border-radius:20px;font:500 13px/1.6 var(--ui);color:var(--ink);cursor:pointer;white-space:nowrap}'+
  '#sky-now{font-size:14.5px;line-height:1.9;margin:8px 0}#sky-now b{font-size:26px;margin-inline-end:8px}#sky-panel .sky-switch{display:flex;align-items:center;gap:10px;min-height:44px;margin-top:8px;font-size:15.5px;font-weight:600;cursor:pointer}#sky-panel .sky-switch input{width:20px;height:20px;margin:0}#sky-panel .view-options[hidden]{display:none!important}#sky-panel .view-options{display:flex;flex-wrap:wrap;gap:6px}#sky-panel .view-options button{flex:1 0 28%;min-height:42px}'+
  'body.hide-all #sky-chip,body.photo-mode #sky-chip{display:none}';
document.head.append(css);
function local(){const off=now?now.offset:Math.round(st.lon/15)*3600;return new Date(Date.now()+off*1000);}
const clock=d=>{const h=d.getUTCHours(),m=String(d.getUTCMinutes()).padStart(2,'0');return (h%12||12)+':'+m+(h<12?' ص':' م');};
const hour=t=>{if(!t)return '';const [h,m]=t.split(':').map(Number);return (h%12||12)+':'+String(m).padStart(2,'0')+(h<12?' ص':' م');};
function icon(){const s=now?SAY(now.code)[0]:'🕒';return darkness()>.6&&mode.time!=='day'&&now&&now.code<2?'🌙':s;}
let drawnText='';
function draw(){
  const text=!mode.timeOn&&!mode.airOn?'🌤 الطقس والوقت':(now?icon()+' '+Math.round(now.temp)+'° · ':'🕒 ')+clock(local());
  if(text!==drawnText){drawnText=text;chip.textContent=text;}
  if(panel.hidden)return;
  for(const g of panel.querySelectorAll('[data-key]'))g.hidden=!mode[g.dataset.key+'On'];
  for(const b of panel.querySelectorAll('[data-value]'))b.setAttribute('aria-pressed',String(mode[b.parentElement.dataset.key]===b.dataset.value));
  const box=$('sky-now'),place=$('place')?.textContent&&here?.reg?(here.reg.properties.ar||''):'';box.replaceChildren();
  const line=(t,big)=>{const p=document.createElement('div');if(big){const b=document.createElement('b');b.textContent=big;p.append(b);}p.append(t);box.append(p);};
  if(!mode.timeOn&&!mode.airOn)line('شغّل اللي بدّك ياه، كل واحد لحاله.');
  else if(now){line(SAY(now.code)[1]+(place?' · '+place:''),icon()+' '+Math.round(now.temp)+'°');
    line('بتحسّها '+Math.round(now.feels)+'° · رطوبة '+Math.round(now.wet)+'% · هوا '+Math.round(now.wind)+' كم/س');
    line('الساعة هناك '+clock(local())+(now.rise?' · الشروق '+hour(now.rise)+' · الغروب '+hour(now.set):''));
  }else line('الساعة هناك تقريباً '+clock(local())+'. الطقس مو متوفّر هلأ.');
}
setInterval(()=>{
  if(document.hidden)return;
  if(!mode.timeOn&&!mode.airOn){draw();return;}
  // Ask once the player has settled somewhere, not along a fast crossing.
  const moved=Math.hypot(st.lon-lastAt[0],st.lat-lastAt[1]);lastAt=[st.lon,st.lat];rest=!flight&&moved<.02&&u.agl<60000?rest+1:0;
  if(rest>=2)ask();else if(u.agl>150000&&now){now=null;}
  draw();
},700);
window.Sky={mode,u,stage,darkness,get now(){return now;},set(time,air){if(time)mode.time=time;if(air)mode.air=air;keep();draw();},turn};
})();
