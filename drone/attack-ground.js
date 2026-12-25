// The ground a nuclear bomb leaves behind. Google's city is a thin photographed skin: pulling
// it down into a crater tears it open and space shows through. So inside the blast that skin
// is taken away and this terrain stands in its place: real craters that deepen with every
// bomb and missile, a mound of rubble where each mapped building stood, broken walls round it.
// Beyond the blast the same terrain lies just under the city and closes every crack.
//  - A quadtree of small grids (web-mercator tiles, z12 to z18), finest near the camera.
//  - Streets, buildings and water: OpenFreeMap tiles through roads.js (no key).
const AttackGround=(()=>{
  const C=Cesium,V=C.Cartesian3,M=C.Matrix4,W=40075016.686,RAD=Math.PI/180;
  const touch=typeof matchMedia==='function'&&matchMedia('(pointer: coarse)').matches;
  const N=touch?32:48,LOW=12,HIGH=touch?17:18,NEAR=touch?1.7:2.3,EDGE=1.24,BUDGET=touch?2:3.5,KEEP=touch?90:260;
  const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x)),smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a));return t*t*(3-2*t);},mix=(a,b,t)=>a+(b-a)*t;
  const mx=lon=>(lon+180)/360,my=lat=>(1-Math.asinh(Math.tan(lat*RAD))/Math.PI)/2;
  const lonOf=x=>x*360-180,latOf=y=>Math.atan(Math.sinh(Math.PI*(1-2*y)))/RAD;
  const hash=(a,b)=>{let h=Math.imul(a|0,374761393)+Math.imul(b|0,668265263)|0;h=Math.imul(h^h>>>13,1274126177);return ((h^h>>>16)>>>0)/4294967296;};
  function noise(x,y){const i=Math.floor(x),j=Math.floor(y);let u=x-i,v=y-j;u=u*u*(3-2*u);v=v*v*(3-2*v);
    return mix(mix(hash(i,j),hash(i+1,j),u),mix(hash(i,j+1),hash(i+1,j+1),u),v);}

  // --- what happened here --------------------------------------------------------------------
  // A bomb digs 34 m; more on the same spot go deeper and wider, each a little less.
  const dug=n=>({r:115*Math.min(2.4,1+.24*(Math.max(1,n)-1)**.72),d:Math.min(170,34*Math.max(1,n)**.62)});
  let blasts=[],pits=[],version=0,signature='',origin=null;
  const EPOCH=Date.now();
  function set(nukes,marks,now){
    let sig=nukes.length+'|';
    for(const s of nukes)sig+=s.index+','+AttackNuke.field(s).version+';';
    for(const s of marks)sig+=s.index+','+s.type+','+s.hits+','+s.r.toFixed(1)+';';
    if(sig===signature)return;
    signature=sig;version++;
    origin||=nukes[0]&&{x:mx(nukes[0].lon),y:my(nukes[0].lat),k:W*Math.cos(nukes[0].lat*RAD)};
    if(!nukes.length)origin=null;
    const at=s=>({s,seed:s.seed??(s.index*2.399)%6.28+.4,x:mx(s.lon),y:my(s.lat),k:W*Math.cos(s.lat*RAD)});
    blasts=nukes.map(s=>({...at(s),r:s.r,f:AttackNuke.field(s),due:(s.fall-EPOCH)/1000}));
    pits=[];
    for(const s of marks){
      if(s.type===AttackRules.PIT)pits.push({...at(s),...dug(s.hits),big:true});
      else if(s.type===AttackRules.BOWL)pits.push({...at(s),r:s.r*1.12,d:Math.min(20,s.r*.44),big:false});
    }
    // Bombs from before craters were recorded one by one.
    for(const b of blasts)if(!pits.some(p=>p.big&&Math.hypot(p.x-b.x,p.y-b.y)*b.k<90))pits.push({s:b.s,x:b.x,y:b.y,k:b.k,...dug(b.s.hits),big:true,seed:b.seed});
  }
  const reaching=(list,x,y,half,span)=>list.filter(b=>Math.abs(b.x-x)*b.k<half*b.k+b.r*span&&Math.abs(b.y-y)*b.k<half*b.k+b.r*span);

  // Height and nature of the ground at a map point. out: h, k (0 centre … 1 edge of the blast),
  // seen (when the first blast arrives here, in seconds of EPOCH), big, small (nearness to a crater).
  const out={h:0,k:9,seen:1e6,fresh:0,big:9,small:9,base:0};
  function ground(x,y,B,P,map){
    let sum=0,all=0;out.k=out.big=out.small=9;out.seen=1e6;
    for(const b of B){
      const dx=(x-b.x)*b.k,dy=(b.y-y)*b.k,k=Math.hypot(dx,dy)/b.r;
      if(k<out.k)out.k=k;const due=b.due+(k*b.r/390)**(1/.95);if(due<out.seen)out.seen=due;   // the inverse of AttackNuke's front()
      if(k<1.7){const w=(1-k/1.72)**2+1e-5;sum+=w;all+=w*(b.s.h+AttackNuke.level(b.f,dx,dy));}
    }
    if(!sum){out.h=NaN;return out;}
    const base=out.base=all/sum,px=(x-origin.x)*origin.k,py=(origin.y-y)*origin.k;
    const inner=1-smooth(.93,1.07,out.k);
    let lift=0,house=0;
    if(map){house=map.at(x,y,1);const water=map.at(x,y,2);
      lift=house*(1+3.6*noise(px*.11,py*.11)+1.3*noise(px*.42,py*.42))*mix(.45,1,smooth(.05,.4,out.k));lift*=1-water;}
    else lift=1.6*noise(px*.05,py*.05);
    lift+=.9*noise(px*.071+9,py*.071)+.35*noise(px*.31,py*.31);
    let dig=0,rim=0;
    for(const p of P){
      const dx=(x-p.x)*p.k,dy=(p.y-y)*p.k,r0=Math.hypot(dx,dy);if(r0>p.r*2.3)continue;
      // An uneven lip, so no two craters are the same circle.
      const a=Math.atan2(dy,dx),q=r0/(p.r*(1+.07*Math.sin(a*3+p.seed)+.05*Math.sin(a*7-p.seed*2)+.03*Math.sin(a*13+p.seed*5)));
      if(p.big){if(q<out.big)out.big=q;}else if(q<out.small)out.small=q;
      if(q<1){
        // Steep slumped walls, a flatter floor, and slides on the way down.
        const u=1-q*q,step=p.big?.06*Math.sin(q*19+3*noise(a*2+9,p.seed)):0;dig=Math.max(dig,p.d*(u*(1.22-.22*u)+step*u*(1-u)*2));
      }
      rim=Math.max(rim,p.d*.17*(q<1?smooth(.72,1,q):Math.exp(-(q-1)*(q-1)*9))*(.75+.5*noise(a*4+p.seed,2)));
    }
    const near=smooth(0,3,dig);
    out.h=base+(lift*(1-near*.75)+rim*(dig>0?Math.max(0,1-dig/8):1)-dig)*inner-(1-inner)*(5+70*smooth(1.03,1.22,out.k));   // outside it only closes the seam, then dives under the hills
    return out;
  }
  // For shots and the height reading: the new surface at p, or null where the city still stands.
  function height(p,now=Date.now()){
    if(!blasts.length||!origin)return null;
    const x=mx(p.lon),y=my(p.lat),B=blasts.filter(b=>Math.hypot(b.x-x,b.y-y)*b.k<b.r*1.7);
    if(!B.some(b=>{const d=Math.hypot(b.x-x,b.y-y)*b.k;return d<b.r*.97&&ready(b.s)&&AttackNuke.reach(b.s,now)>d;}))return null;
    const g=ground(x,y,B,pits.filter(q=>Math.hypot(q.x-x,q.y-y)*q.k<q.r*2.3),plans.get(Math.floor(x*16384)+'/'+Math.floor(y*16384))?.done);
    return Number.isFinite(g.h)?g.h:null;
  }

  // --- the street plan: one picture per z14 map tile ---------------------------------------------
  const plans=new Map(),SIZE=touch?512:1024,READ=512;let planning=false;
  const slice=async()=>{await new Promise(r=>setTimeout(r,0));return performance.now()+3;};
  async function drawPlan(tx,ty){
    const layers=await Roads.raw(tx,ty);
    const canvas=document.createElement('canvas');canvas.width=canvas.height=SIZE;
    const g=canvas.getContext('2d'),cells=new Map(),metres=W*Math.cos(latOf((ty+.5)/16384)*RAD)/16384;
    g.fillStyle='#000';g.fillRect(0,0,SIZE,SIZE);g.globalCompositeOperation='lighter';
    let end=performance.now()+3;
    const path=(rings,s)=>{g.beginPath();for(const ring of rings){ring.forEach((q,i)=>i?g.lineTo(q.x*s,q.y*s):g.moveTo(q.x*s,q.y*s));}};
    const water=layers.water;
    if(water)for(let i=0;i<water.length;i++){const f=water.feature(i);if(f.type!==3)continue;path(f.loadGeometry(),SIZE/water.extent);g.fillStyle='#00f';g.fill('evenodd');if(performance.now()>end)end=await slice();}
    const roads=layers.transportation,wide={motorway:22,trunk:18,primary:15,secondary:12,tertiary:10,minor:7,service:4.5};
    if(roads){g.lineCap=g.lineJoin='round';for(let i=0;i<roads.length;i++){const f=roads.feature(i),w=wide[f.properties.class];if(f.type!==2||!w||f.properties.brunnel==='tunnel')continue;
      path(f.loadGeometry(),SIZE/roads.extent);g.strokeStyle='#f00';g.lineWidth=Math.max(1.6,w/metres*SIZE);g.stroke();if(performance.now()>end)end=await slice();}}
    const houses=layers.building;let count=0;
    if(houses)for(let i=0;i<houses.length;i++){
      const f=houses.feature(i);if(f.type!==3)continue;const rings=f.loadGeometry(),e=houses.extent;
      path(rings,SIZE/e);g.fillStyle='#0f0';g.fill('evenodd');
      const ring=rings[0];if(ring.length>3){
        let x=0,y=0;for(const q of ring){x+=q.x;y+=q.y;}x/=ring.length;y/=ring.length;
        if(x>=0&&y>=0&&x<e&&y<e){const key=(tx*4+(x/e*4|0))+'/'+(ty*4+(y/e*4|0));if(!cells.has(key))cells.set(key,[]);
          cells.get(key).push({x:(tx+x/e)/16384,y:(ty+y/e)/16384,tall:+f.properties.render_height||9,id:count++,p:ring.map(q=>[(tx+q.x/e)/16384,(ty+q.y/e)/16384])});}
      }
      if(performance.now()>end)end=await slice();
    }
    const small=document.createElement('canvas');small.width=small.height=READ;const sg=small.getContext('2d',{willReadFrequently:true});sg.drawImage(canvas,0,0,READ,READ);
    const px=sg.getImageData(0,0,READ,READ).data;
    const at=(x,y,c)=>{const u=clamp((x*16384-tx)*READ-.5,0,READ-1.001),v=clamp((y*16384-ty)*READ-.5,0,READ-1.001),i=u|0,j=v|0,s=u-i,t=v-j,o=(j*READ+i)*4+c;
      return mix(mix(px[o],px[o+4],s),mix(px[o+READ*4],px[o+READ*4+4],s),t)/255;};
    return {canvas,cells,at,x:tx,y:ty};
  }
  function plan(tx,ty){
    const key=tx+'/'+ty;let p=plans.get(key);
    if(p){p.used=tick;return p;}
    if(planning||!window.Roads?.raw)return null;
    planning=true;p={used:tick,done:null,texture:null,key};plans.set(key,p);
    drawPlan(tx,ty).then(d=>{p.done=d;version++;}).catch(()=>{p.failed=performance.now();}).finally(()=>{planning=false;});
    if(plans.size>(touch?6:16)){let old=null;for(const q of plans.values())if(q!==p&&q.used<tick-300&&(!old||q.used<old.used))old=q;if(old){old.texture?.destroy();plans.delete(old.key);}}
    return p;
  }

  // --- one grid -------------------------------------------------------------------------------------
  const nodes=new Map();let tick=0,building=null,program=null,state=null,noiseMap=null,blank=null,broken=false;
  const STRIDE=14;
  function* build(node){
    const {z,x,y}=node,size=1/2**z,x0=x*size,y0=y*size,cx=x0+size/2,cy=y0+size/2;
    const B=reaching(blasts,cx,cy,size/2,1.7),P=reaching(pits,cx,cy,size/2,2.4);
    const scale=2**(14-z),px=Math.floor(cx*16384),py=Math.floor(cy*16384),entry=z>=14?plan(px,py):null,map=entry?.done||null;
    const middle=ground(cx,cy,B,P,map),lat=latOf(cy),mid=Number.isFinite(middle.base)?middle.base:B[0]?.s.h||0;
    const frame=C.Transforms.eastNorthUpToFixedFrame(V.fromDegrees(lonOf(cx),lat,mid)),back=M.inverseTransformation(frame,new M());
    const metres=W*Math.cos(lat*RAD)*size,step=metres/N,side=N+3,data=[],index=[],heights=new Float32Array(side*side),point=new V();
    let end=performance.now()+BUDGET,any=false,lowest=1e9,top=-1e9;
    const push=(lon,la,h,n,info,p,uv,extra)=>{
      const q=M.multiplyByPoint(back,V.fromDegrees(lon,la,h,undefined,point),point);
      data.push(q.x,q.y,q.z,n[0],n[1],n[2],info[0],info[1],info[2],info[3],p[0],p[1],uv,extra);
    };
    const rows=[];
    for(let j=0;j<side;j++){
      for(let i=0;i<side;i++){
        const X=x0+(i-1)/N*size,Y=y0+(j-1)/N*size,g=ground(X,Y,B,P,map),ok=Number.isFinite(g.h);
        heights[j*side+i]=ok?g.h:NaN;rows.push([g.k,g.big,g.small,g.seen,g.fresh,g.base]);
        if(ok&&g.k<EDGE)any=true;
      }
      if(performance.now()>end){yield;end=performance.now()+BUDGET;}
    }
    if(!any)return {empty:true};
    const H=(i,j)=>{const h=heights[j*side+i];return Number.isFinite(h)?h:mid;};
    for(let j=0;j<=N;j++)for(let i=0;i<=N;i++){
      const a=i+1,b=j+1,o=rows[b*side+a],h=H(a,b),X=x0+i/N*size,Y=y0+j/N*size;
      const nx=(H(a-1,b)-H(a+1,b))/(2*step),ny=(H(a,b+1)-H(a,b-1))/(2*step),l=Math.hypot(nx,ny,1);
      if(h<lowest)lowest=h;if(h>top)top=h;
      push(lonOf(X),latOf(Y),h,[nx/l,ny/l,1/l],[o[0],o[1],o[2],0],[(X-origin.x)*origin.k,(origin.y-Y)*origin.k],o[3],o[4]);
    }
    for(let j=0;j<N;j++)for(let i=0;i<N;i++){const a=j*(N+1)+i,b=a+1,c=a+N+1,d=c+1;if((i+j)&1)index.push(a,c,b,b,c,d);else index.push(a,c,d,a,d,b);}
    // Skirts hide the hairline between a fine grid and a coarse neighbour.
    const drop=3+step*.5,edge=[];
    for(let i=0;i<=N;i++)edge.push(i);for(let j=1;j<=N;j++)edge.push(j*(N+1)+N);for(let i=N-1;i>=0;i--)edge.push(N*(N+1)+i);for(let j=N-1;j>=0;j--)edge.push(j*(N+1));
    let first=data.length/STRIDE;
    for(const e of edge){const o=e*STRIDE;for(let k=0;k<STRIDE;k++)data.push(data[o+k]-(k===2?drop:0));}
    for(let k=0;k+1<edge.length;k++)index.push(edge[k],edge[k+1],first+k,edge[k+1],first+k+1,first+k);
    if(performance.now()>end){yield;end=performance.now()+BUDGET;}
    // What still stands of each building: jagged pieces of its own outline, and fallen slabs.
    if(z>=16&&map){
      const s2=2**(z-16),list=map.cells.get(Math.floor(x/s2)+'/'+Math.floor(y/s2))||[];let spent=0;
      for(const h of list){
        if(h.x<x0||h.x>=x0+size||h.y<y0||h.y>=y0+size||spent>(touch?1500:7000))continue;
        const g=ground(h.x,h.y,B,P,null),k=g.k,luck=hash(h.id,71);
        if(!(k<.98)||g.big<1.12||g.small<1)continue;
        const stand=mix(.10,.62,smooth(.12,.85,k)),most=Math.min(h.tall*.8,2+13*smooth(.1,.9,k)*luck+2.5*luck);
        const wall=(p,q,t0,t1,h0,h1,id)=>{
          const len=Math.hypot(q[0]-p[0],q[1]-p[1])*origin.k,ex=(q[0]-p[0])*origin.k/len,ey=(p[1]-q[1])*origin.k/len,half=.22/origin.k;
          const A=[mix(p[0],q[0],t0),mix(p[1],q[1],t0)],D=[mix(p[0],q[0],t1),mix(p[1],q[1],t1)],u0=t0*len+id*37,u1=t1*len+id*37;
          const g0=ground(A[0],A[1],B,P,map).h-1.2,g1=ground(D[0],D[1],B,P,map).h-1.2;if(!(g0>-1e4&&g1>-1e4))return;
          const at=data.length/STRIDE;
          for(const s of [1,-1])for(const [c,gz,hh,u] of [[A,g0,h0,u0],[D,g1,h1,u1]])for(const upw of [0,1])
            push(lonOf(c[0]+ey*half*s),latOf(c[1]+ex*half*s),gz+upw*(hh+1.2),[ey*s,-ex*s,.12],[k,luck,9,1],[u,upw*(hh+1.2)],g.seen,g.fresh);
          index.push(at,at+2,at+1,at+1,at+2,at+3, at+4,at+5,at+6,at+5,at+7,at+6, at+1,at+3,at+5,at+3,at+7,at+5);spent+=8;
        };
        for(let e=0;e+1<h.p.length;e++){
          const p=h.p[e],q=h.p[e+1],len=Math.hypot(q[0]-p[0],q[1]-p[1])*origin.k;if(len<1.5||len>140)continue;
          const n=Math.min(14,Math.max(1,Math.round(len/3.4)));let last=hash(h.id*31+e,5)<stand?most*(.3+.7*hash(h.id+e,9)):0;
          for(let i=0;i<n;i++){
            const id=h.id*131+e*17+i,on=hash(id,3)<stand,next=on?most*(.18+.82*hash(id,4)**1.4):0;
            if(on&&(last>.5||next>.5))wall(p,q,i/n,(i+1)/n,Math.max(.4,last),Math.max(.3,next),h.id%997);last=next;
          }
        }
        if(z>=17){const n=2+(luck*4|0);for(let i=0;i<n;i++){
          // Slabs of floor leaning on the heap.
          const id=h.id*17+i,p=h.p[(hash(id,1)*(h.p.length-1))|0],t=.25+.6*hash(id,2),sx=mix(p[0],h.x,t),sy=mix(p[1],h.y,t),gz=ground(sx,sy,B,P,map).h;if(!(gz>-1e4))continue;
          const a=hash(id,6)*6.28,w=(1.4+2.6*hash(id,7))/origin.k,d=(1+1.8*hash(id,8))/origin.k,tilt=(hash(id,9)-.5)*2.6,cs=Math.cos(a),sn=Math.sin(a),at=data.length/STRIDE,L=w*origin.k*2;
          for(const lay of [0,1])for(const [u,v] of [[-1,-1],[1,-1],[1,1],[-1,1]]){const ax=u*w*cs-v*d*sn,ay=u*w*sn+v*d*cs;
            push(lonOf(sx+ax),latOf(sy-ay),gz+.5+tilt*u-lay*.35,[-tilt/L*2*cs,-tilt/L*2*sn,lay?-.4:1],[k,luck,9,2],[u*w*origin.k+id%500,v*d*origin.k],g.seen,g.fresh);}
          index.push(at,at+1,at+2,at,at+2,at+3,at+4,at+6,at+5,at+4,at+7,at+6);
          for(let e=0;e<4;e++){const f=(e+1)%4;index.push(at+e,at+4+e,at+f,at+f,at+4+e,at+4+f);}spent+=8;
        }}
        if(performance.now()>end){yield;end=performance.now()+BUDGET;}
      }
    }
    return {data:new Float32Array(data),index:data.length/STRIDE>65535?new Uint32Array(index):new Uint16Array(index),frame,radius:metres*.72+Math.max(60,top-lowest),
      entry:entry?.done?entry:null,uv:[scale===undefined?1:16384*origin.k,px,py]};
  }

  const vertexShader=`
in vec3 position;in vec3 normal;in vec4 info;in vec2 metres;in vec2 seen;
out vec3 v_eye;out vec3 v_normal;out vec4 v_info;out vec2 v_metres;out vec2 v_seen;out vec2 v_plan;
uniform vec4 u_plan;
void main(){vec4 e=czm_modelView*vec4(position,1.);v_eye=e.xyz;v_normal=czm_normal*normal;v_info=info;v_metres=metres;v_seen=seen;v_plan=metres*u_plan.xy+u_plan.zw;gl_Position=czm_projection*e;}`;
  const fragmentShader=`
in vec3 v_eye;in vec3 v_normal;in vec4 v_info;in vec2 v_metres;in vec2 v_seen;in vec2 v_plan;
uniform sampler2D u_noise;uniform sampler2D u_map;uniform float u_mapped;uniform float u_now;uniform float u_heat;uniform float u_time;uniform vec3 u_up;uniform vec3 u_east;uniform vec3 u_north;
float n1(vec2 p){return texture(u_noise,p/256.).r;}
float n2(vec2 p){return texture(u_noise,p/256.).g;}
float layers(vec2 p){return .5*n1(p)+.3*n2(p*2.13+7.)+.2*n1(p*4.7+3.);}
// Broken concrete: tilted pieces, each with its own tone, dark gaps between them. xyz: tone, gap, tilt
vec3 pieces(vec2 p){
  vec2 i=floor(p),f=fract(p);float a=9.,b=9.;vec2 id=i,at=vec2(0.);
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 n=vec2(x,y),o=textureLod(u_noise,(i+n+.5)/256.,0.).ba,r=n+.1+o*.8-f;
    float t=o.x*3.1,c=cos(t),s=sin(t);r=vec2(r.x*c-r.y*s,(r.x*s+r.y*c)*1.35);float d=max(abs(r.x),abs(r.y));if(d<a){b=a;a=d;id=i+n;at=r;}else if(d<b)b=d;}
  vec4 k=textureLod(u_noise,(id+31.5)/256.,0.);return vec3(k.b,smoothstep(.0,.16,b-a),dot(at,k.ba-.5));
}
void main(){
  float k=v_info.x,kind=v_info.w,far=length(v_eye);
  if(k>${EDGE.toFixed(2)}||u_now<v_seen.x-.2)discard;
  vec2 p=v_metres;vec3 n=normalize(v_normal),view=normalize(-v_eye);if(dot(n,view)<0.&&kind>.5)n=-n;
  vec3 light=normalize(u_east*.46+u_north*.30+u_up*.84);
  vec3 c;float ember=0.,shade=1.;
  if(kind>.5){
    // Walls and slabs: scorched plaster, bare blocks, dark window holes, floor lines.
    float t=v_info.y,g=layers(p*1.3+t*90.),big=layers(p*.21+t*50.);
    vec3 paint=mix(vec3(.50,.46,.40),t>.62?vec3(.42,.27,.20):vec3(.40,.39,.37),step(.35,t));
    c=mix(paint,vec3(.27,.25,.23),smoothstep(.45,.62,big))*(.62+.7*g);
    if(kind<1.5){
      float sy=fract(p.y/3.1),sx=fract(p.x/3.3);
      float hole=smoothstep(.22,.26,sx)*smoothstep(.70,.66,sx)*smoothstep(.30,.34,sy)*smoothstep(.80,.76,sy)*step(2.2,p.y)*(1.-smoothstep(150.,600.,far));
      c=mix(c,vec3(.035,.032,.03),hole);c*=mix(.55,1.,smoothstep(.0,.05,abs(sy-.03)));
      c*=mix(.30,1.,smoothstep(.30,.68,layers(vec2(p.x*.33,p.y*.12)+t*70.)));
    }else c*=.75+.35*n1(p*3.);
    shade=.42+.72*max(dot(n,light),0.);
  }else{
    vec3 m=u_mapped>.5&&min(v_plan.x,v_plan.y)>0.&&max(v_plan.x,v_plan.y)<1.?texture(u_map,vec2(v_plan.x,1.-v_plan.y)).rgb:vec3(0.);
    float wob=n1(p*.33)-.5,road=smoothstep(.30,.62,m.r+wob*.35),house=smoothstep(.25,.7,m.g+wob*.5)*(1.-road),water=smoothstep(.45,.6,m.b);
    if(u_mapped<.5)house=smoothstep(.48,.58,n1(p*.045));
    float wide=layers(p*.011),mid=layers(p*.055+20.),fine=layers(p*.42),grit=layers(p*2.6),near1=1.-smoothstep(120.,520.,far),near2=1.-smoothstep(40.,190.,far);
    // Bumps small enough to catch the light, from the slope of the noise itself.
    vec2 e=vec2(.35,0.);float h0=layers(p*.42),hx=layers((p+e.xy)*.42)-h0,hy=layers((p+e.yx)*.42)-h0;
    vec2 e2=vec2(.09,0.);float g0=n1(p*2.6),gx=n1((p+e2.xy)*2.6)-g0,gy=n1((p+e2.yx)*2.6)-g0;
    float rough=mix(.55,1.6,house)*mix(1.,.45,road);
    n=normalize(n-(u_east*(hx*5.+gx*1.6*near2)+u_north*(hy*5.+gy*1.6*near2))*rough);
    // Dust and ash over everything, earth showing through, burnt patches where it was open.
    vec3 ash=mix(vec3(.36,.335,.30),vec3(.53,.50,.45),fine),earth=mix(vec3(.25,.20,.15),vec3(.40,.33,.25),mid);
    c=mix(ash,earth,smoothstep(.44,.60,wide*.5+mid*.5));
    c=mix(c,vec3(.115,.10,.088)*(.7+.8*fine),smoothstep(.50,.63,wide*.55+mid*.45)*.72*(1.-road));
    c*=.72+.56*grit;
    c=mix(c,mix(vec3(.31,.30,.29),vec3(.43,.41,.38),fine)*(.86+.28*grit),road*.80);
    // Heaps where buildings stood: big pieces, small pieces, then grey dust as it recedes.
    if(house>.01||road<.99){
      float amount=max(house,smoothstep(.53,.66,mid)*.40*(1.-road));
      vec3 dust=mix(vec3(.38,.355,.325),vec3(.57,.54,.49),mid)*(.70+.55*fine);
      vec3 heap=dust;
      if(near1>0.){vec3 a=pieces(p*.36+wob*.6),b=pieces(p*1.15+3.);
        vec3 ta=mix(vec3(.30,.28,.255),vec3(.66,.63,.58),a.x);ta=mix(ta,vec3(.47,.29,.21),step(.86,a.x));
        vec3 tb=mix(vec3(.26,.24,.22),vec3(.58,.55,.50),b.x);
        vec3 near=mix(tb*(.30+.70*b.y),ta*(.25+.75*a.y),step(.46,a.x*.6+fine*.5))*(1.+a.z*.9)*(.80+.4*grit);heap=mix(dust,near,near1);}
      c=mix(c,heap,amount);
    }
    c=mix(c,vec3(.10,.115,.11)*(.8+.5*mid),water*.85);
    // Closer to the centre everything is burnt darker.
    c*=mix(.58,1.,smoothstep(.05,.55,k+(wide-.5)*.5));
    // Craters: dark thrown earth in rays outside, layered walls, a wet black floor.
    float q=min(v_info.y,9.),s=min(v_info.z,9.);
    if(q<2.2){
      float ray=layers(vec2(k*3.,q*2.)+p*.02);
      c=mix(c,mix(vec3(.30,.24,.175),vec3(.47,.40,.31),fine)*(.62+.7*grit),smoothstep(1.95,1.08,q+(ray-.5)*1.1)*.88);
      float bed=.5+.5*sin((1.-q*q)*26.+5.*mid);
      vec3 wall=mix(mix(vec3(.24,.18,.125),vec3(.42,.335,.24),bed),vec3(.33,.31,.28),smoothstep(.55,.7,fine))*(.65+.7*grit);
      c=mix(c,wall,smoothstep(1.04,.93,q));
      c=mix(c,vec3(.105,.095,.082)*(.6+.9*fine),smoothstep(.52,.20,q+(mid-.5)*.4));
    }
    if(s<2.1){
      c=mix(c,vec3(.17,.14,.11)*(.6+1.*fine),smoothstep(1.9,1.0,s+(mid-.5)*1.3)*.78);
      c=mix(c,mix(vec3(.21,.165,.12),vec3(.36,.29,.215),fine)*(.62+.7*grit),smoothstep(1.03,.9,s));
      c=mix(c,vec3(.07,.062,.055)*(.7+.7*fine),smoothstep(.62,.25,s));
    }
    shade=.34+.86*max(dot(n,light),0.);
    // Pits hold their own shadow.
    shade*=mix(1.,.62,smoothstep(.9,.25,q))*mix(1.,.62,smoothstep(.95,.3,s));
    // Embers live in the cracks of the heaps, a hand wide. From afar only a dull warmth is left.
    float crack=smoothstep(.60,.70,n2(p*3.1+vec2(0.,u_time*.02)))*smoothstep(.55,.66,layers(p*.09+40.));
    float beat=.65+.35*sin(u_time*1.7+n1(p*.7)*30.);
    ember=u_heat*house*crack*beat*mix(.10,1.,near2)*(.35+.65*smoothstep(.0,.35,k));
    // Whole blocks still on fire: a few dozen of them, seen from many kilometres away.
    float block=smoothstep(.565,.66,layers(p*.0105+61.)*.6+n1(p*.031+7.)*.4)*(1.-smoothstep(.95,1.15,k))*smoothstep(1.3,1.7,q);
    float lick=.55+.45*n2(p*.10+vec2(u_time*.9,u_time*-.6))+.18*sin(u_time*5.+n1(p*.05)*30.);
    float shell=u_mapped>.5?mix(.10,1.,smoothstep(.15,.75,house)):.35+.65*smoothstep(.45,.6,fine);   // houses burn, streets between them do not
    float blaze=pow(u_heat,.7)*block*lick*shell*(.45+.55*smoothstep(.30,.68,fine))*(1.-water);
    c=mix(c,vec3(.05,.042,.038)*(.6+fine),block*.6);
    c+=vec3(.50,.20,.06)*u_heat*smoothstep(.50,.62,layers(p*.0105+61.)*.6+n1(p*.031+7.)*.4)*.22*(1.-block)*(1.-water*.7);   // the ground round them takes their light
    ember=max(ember,blaze*.95);
  }
  c*=shade;
  c+=ember*mix(vec3(1.05,.30,.05),vec3(1.25,.72,.26),ember*ember);
  // Newly uncovered ground glows for a moment behind the front.
  c+=vec3(.9,.42,.14)*smoothstep(1.3,.1,u_now-v_seen.x)*.7;
  // Alpha is a note for the night filter: ruins have no lit windows, and embers shine by themselves.
  out_FragColor=vec4(pow(clamp(c,0.,1.),vec3(.92)),.98-.9*clamp(ember*1.4,0.,1.));
}`;
  function resources(cx){
    if(program||broken)return;
    const seedy=new Uint8Array(256*256*4);let seed=71993;for(let i=0;i<seedy.length;i++)seedy[i]=(seed=Math.imul(seed,1664525)+1013904223>>>0)>>>24;
    const wrap=C.TextureWrap.REPEAT;
    noiseMap=new C.Texture({context:cx,width:256,height:256,pixelFormat:C.PixelFormat.RGBA,source:{width:256,height:256,arrayBufferView:seedy},
      sampler:new C.Sampler({wrapS:wrap,wrapT:wrap,minificationFilter:C.TextureMinificationFilter.LINEAR_MIPMAP_LINEAR,magnificationFilter:C.TextureMagnificationFilter.LINEAR})});
    noiseMap.generateMipmap();
    blank=new C.Texture({context:cx,width:1,height:1,source:{width:1,height:1,arrayBufferView:new Uint8Array(4)}});
    program=C.ShaderProgram.fromCache({context:cx,vertexShaderSource:new C.ShaderSource({sources:[vertexShader]}),fragmentShaderSource:new C.ShaderSource({sources:[fragmentShader]}),
      attributeLocations:{position:0,normal:1,info:2,metres:3,seen:4}});
    state=C.RenderState.fromCache({depthTest:{enabled:true},cull:{enabled:false}});
  }
  const live={now:0,heat:0,time:0,up:new V(0,0,1),east:new V(1,0,0),north:new V(0,1,0)};
  function upload(node,mesh,cx){
    release(node);
    node.empty=!!mesh.empty;node.ready=true;if(mesh.empty)return;
    const buffer=C.Buffer.createVertexBuffer({context:cx,typedArray:mesh.data,usage:C.BufferUsage.STATIC_DRAW});
    const wide=mesh.index instanceof Uint32Array,indexBuffer=C.Buffer.createIndexBuffer({context:cx,typedArray:mesh.index,usage:C.BufferUsage.STATIC_DRAW,indexDatatype:wide?C.IndexDatatype.UNSIGNED_INT:C.IndexDatatype.UNSIGNED_SHORT});
    const F=C.ComponentDatatype.FLOAT;let offset=0;
    const attributes=[3,3,4,2,2].map((n,index)=>{const a={index,vertexBuffer:buffer,componentsPerAttribute:n,componentDatatype:F,offsetInBytes:offset,strideInBytes:STRIDE*4};offset+=n*4;return a;});
    node.array=new C.VertexArray({context:cx,attributes,indexBuffer});
    const e=mesh.entry,plan4=new C.Cartesian4(0,0,-9,-9);
    // Metres from the origin to 0…1 across the z14 tile.
    if(e){const s=16384/origin.k;plan4.x=s;plan4.y=-s;plan4.z=origin.x*16384-e.done.x;plan4.w=origin.y*16384-e.done.y;
      e.texture||=(()=>{const t=new C.Texture({context:cx,source:e.done.canvas,sampler:new C.Sampler({minificationFilter:C.TextureMinificationFilter.LINEAR_MIPMAP_LINEAR,magnificationFilter:C.TextureMagnificationFilter.LINEAR})});t.generateMipmap();return t;})();}
    const pick=()=>e?.texture&&!e.texture.isDestroyed()?e.texture:blank;
    node.command=new C.DrawCommand({owner:api,primitiveType:C.PrimitiveType.TRIANGLES,vertexArray:node.array,shaderProgram:program,renderState:state,modelMatrix:mesh.frame,pass:C.Pass.CESIUM_3D_TILE,cull:true,
      boundingVolume:new C.BoundingSphere(M.getTranslation(mesh.frame,new V()),mesh.radius),
      uniformMap:{u_noise:()=>noiseMap,u_map:pick,u_mapped:()=>e?1:0,u_plan:()=>plan4,u_now:()=>live.now,u_heat:()=>live.heat,u_time:()=>live.time,u_up:()=>live.up,u_east:()=>live.east,u_north:()=>live.north}});
  }
  function release(node){node.array?.destroy();node.array=node.command=null;}
  function get(z,x,y){const key=z+'/'+x+'/'+y;let n=nodes.get(key);if(!n)nodes.set(key,n={z,x,y,key,ready:false,empty:false,version:-1,stamp:'',used:0,array:null,command:null});return n;}
  // A node is rebuilt only when something inside its own square changed.
  function stampOf(n){
    const s=1/2**n.z,x=(n.x+.5)*s,y=(n.y+.5)*s;let t='';
    n.fits=true;
    // The measured streets under this very square, to two metres. A new survey elsewhere changes nothing here.
    for(const b of reaching(blasts,x,y,s/2,1.7)){
      t+=b.s.index+'.';let sum=0;
      for(let j=0;j<4;j++)for(let i=0;i<4;i++)sum=Math.imul(sum,31)+Math.round(AttackNuke.level(b.f,(n.x*s+(i+.5)/4*s-b.x)*b.k,(b.y-n.y*s-(j+.5)/4*s)*b.k)/2)|0;
      t+=sum+',';
      // Built before this bomb fell: it must not stand in for ground it knows nothing about.
      if(n.cover&&!n.cover.has(b.s))n.fits=false;
    }
    for(const p of reaching(pits,x,y,s/2,2.4))t+=p.s.index+':'+p.r.toFixed(1)+',';
    if(n.z>=14)t+=plans.get(Math.floor(x*16384)+'/'+Math.floor(y*16384))?.done?'m':'';
    return t;
  }
  const stale=n=>{if(n.version!==version){n.version=version;const s=stampOf(n);n.dirty=n.dirty||s!==n.stamp;}return n.dirty;};
  const wanted=[],drawn=[];
  function visit(n,eye){
    n.used=tick;const s=1/2**n.z,cy=(n.y+.5)*s,k=eye.k,size=s*k;
    if(!n.ready||stale(n))wanted.push(n);
    if(!n.ready)return;
    if(n.empty)return;
    const dx=Math.max(0,Math.abs((n.x+.5)*s-eye.x)*k-size/2),dy=Math.max(0,Math.abs(cy-eye.y)*k-size/2),d=Math.hypot(dx,dy,eye.up);n.d=d;
    if(n.z<HIGH&&d<size*NEAR){
      const kids=[0,1,2,3].map(i=>get(n.z+1,n.x*2+(i&1),n.y*2+(i>>1)));let ok=true;
      for(const c of kids){c.used=tick;c.d=d;const old=c.ready&&stale(c);if(!c.ready||!c.fits){ok=false;wanted.push(c);}else if(old&&!ok)wanted.push(c);}
      if(ok){for(const c of kids)visit(c,eye);return;}
    }
    drawn.push(n);
  }
  let roots=[],rootVersion=-1;
  function update(now,seconds){
    tick++;drawn.length=wanted.length=0;
    if(!blasts.length||broken||!origin)return;
    if(rootVersion!==version){rootVersion=version;const keys=new Set();const S=2**LOW;
      for(const b of blasts){const e=b.r*1.68/b.k;for(let x=Math.floor((b.x-e)*S);x<=Math.floor((b.x+e)*S);x++)for(let y=Math.floor((b.y-e)*S);y<=Math.floor((b.y+e)*S);y++)keys.add(x+'/'+y);}
      roots=[...keys].map(k=>get(LOW,...k.split('/').map(Number)));}
    const at=viewer.camera.positionCartographic;if(!at)return;
    const eye={x:mx(at.longitude/RAD),y:my(at.latitude/RAD),k:W*Math.cos(at.latitude),up:Math.max(0,at.height-(blasts[0].s.h||0))};
    for(const n of roots)visit(n,eye);
    live.now=(now-EPOCH)/1000;live.time=seconds%1000;
    live.heat=Math.max(0,1-(now-Math.max(...blasts.map(b=>b.s.last)))/900000);
    // Coarse first, then what is nearest.
    const start=performance.now();
    const begin=()=>{if(!wanted.length)return false;const rank=n=>n.ready&&n.fits?20:n.z;wanted.sort((a,b)=>rank(a)-rank(b)||(a.d||0)-(b.d||0));let n=null;while(wanted.length&&!n){const q=wanted.shift();if(!q.ready||q.dirty||!q.fits)n=q;}if(!n)return false;building={n,run:build(n),stamp:stampOf(n),cover:new Set(reaching(blasts,(n.x+.5)/2**n.z,(n.y+.5)/2**n.z,.5/2**n.z,1.7).map(b=>b.s))};return true;};
    const most=wanted.length>12&&!touch?BUDGET*1.8:BUDGET;   // hurry while a lot is missing
    while(performance.now()-start<most&&(building||begin())){
      let r;try{r=building.run.next();}catch(error){console.warn('Attack ground',error);broken=true;building=null;return;}
      if(r.done){const {n,stamp,cover}=building;building=null;
        try{resources(scene.context);upload(n,r.value,scene.context);}catch(error){console.warn('Attack ground',error);broken=true;return;}
        n.stamp=stamp;n.cover=cover;n.dirty=false;n.fits=true;n.version=-1;}
    }
    if(nodes.size>KEEP&&tick%60===0)for(const [key,n] of nodes)if(n.used<tick-240&&nodes.size>KEEP*.8){release(n);nodes.delete(key);}
  }
  // The old city may go once this ground covers the whole blast.
  function ready(site){
    const b=blasts.find(q=>q.s===site);if(!b||broken||!program)return false;
    if(b.covered===true)return true;
    const e=b.r*1.05/b.k,S=2**LOW;
    for(let x=Math.floor((b.x-e)*S);x<=Math.floor((b.x+e)*S);x++)for(let y=Math.floor((b.y-e)*S);y<=Math.floor((b.y+e)*S);y++){const n=nodes.get(LOW+'/'+x+'/'+y);if(!n?.ready||!n.cover?.has(b.s))return false;}
    return b.covered=true;
  }
  const api={update(frameState){
      if(!drawn.length||!frameState.passes.render)return;
      const view=viewer.camera.viewMatrix,b=blasts[0];if(!b)return;
      b.axes||=C.Transforms.eastNorthUpToFixedFrame(V.fromDegrees(b.s.lon,b.s.lat));
      for(const [o,i] of [[live.east,0],[live.north,4],[live.up,8]])M.multiplyByPointAsVector(view,new V(b.axes[i],b.axes[i+1],b.axes[i+2]),o);
      for(const n of drawn)if(n.command)frameState.commandList.push(n.command);
    },isDestroyed:()=>false,destroy(){}};
  let added=false;
  function attach(){if(!added&&typeof scene!=='undefined'&&scene.context&&C.DrawCommand){added=true;scene.primitives.add(api);}}
  function clear(){for(const n of nodes.values())release(n);nodes.clear();blasts=[];pits=[];roots=[];signature='';version++;origin=null;building=null;drawn.length=0;}
  return {set,update,height,ready,attach,clear,dug,plans,get stats(){return {drawn:drawn.length,nodes:nodes.size,wanted:wanted.length,broken,z:drawn.map(n=>n.z).sort().join('')};}};
})();
