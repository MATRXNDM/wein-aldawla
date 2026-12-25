// The nuclear bomb: what it leaves of the city, its cloud, and the camera that shows it.
// Drawing the damage is attack-damage.js; saving it is attack-state.js.
const AttackNuke=(()=>{
  const C=Cesium,V=C.Cartesian3,M=C.Matrix4;
  const touch=typeof matchMedia==='function'&&matchMedia('(pointer: coarse)').matches;
  const N=64,SPAN=1.7,RANGE=1600,SHOWN=touch?12:48,CRATER=115;
  const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x)),smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a));return t*t*(3-2*t);},mix=(a,b,t)=>a+(b-a)*t;
  // Metres the blast has reached. The far edge of the damage takes about seven seconds.
  const front=age=>age<=0?0:age>60?1e6:390*age**.95;

  // Ground level under the city. The map is one mesh with no separate ground, so sample
  // it on a grid, then keep only what is lower than its surroundings (a morphological
  // opening): streets and hillsides survive, towers do not.
  const fields=new Map();
  function field(site){
    let f=fields.get(site);
    if(f)return f;
    // Room for every bomb on show. With less, they pushed each other out on every frame, no ground
    // was ever measured to the end, and from the eighth bomb on all the damage vanished (25 Dec).
    if(fields.size>SHOWN+24)fields.delete(fields.keys().next().value);
    const order=Array.from({length:N*N},(_,i)=>i).sort((a,b)=>ring(a)-ring(b));
    f={site,raw:new Float32Array(N*N).fill(NaN),level:new Float32Array(N*N),coarse:new Float32Array(N*N).fill(1e9),order,next:0,version:0,shaped:0,reach:0,again:0};
    fields.set(site,f);
    return f;
  }
  const ring=i=>Math.hypot(i%N-(N-1)/2,(i/N|0)-(N-1)/2);
  // Outward from the centre, a few rays a frame. The damage never runs ahead of it.
  function survey(f,height,budget,now){
    const s=f.site,start=performance.now(),step=2*SPAN*s.r/(N-1);
    if(f.next>=f.order.length){
      if(now<f.again)return;
      f.again=now+1500;
      // The map answers only where it is on screen: ask again for what was missing.
      f.order=Array.from({length:N*N},(_,i)=>i).filter(i=>f.coarse[i]>45).sort((a,b)=>ring(a)-ring(b));f.next=0;f.shaped=0;f.full=true;
      if(!f.order.length){f.again=Infinity;return;}
    }
    let found=false;
    while(f.next<f.order.length&&performance.now()-start<budget){
      const i=f.order[f.next++],x=(i%N-(N-1)/2)*step,y=((i/N|0)-(N-1)/2)*step;
      const p=AttackRules.offset(s,x,y);p.h=s.h;
      // Far away the map is a rough block hundreds of metres off: believe it only near the
      // height of the hit, and measure again once a finer piece has loaded.
      const [h,error]=height(p);
      if(Number.isFinite(h)&&error<f.coarse[i]&&(error<=45||Math.abs(h-s.h)<140)){f.raw[i]=h-s.h;f.coarse[i]=error;found=true;}
    }
    const over=f.next>=f.order.length;
    if(found)f.fresh=true;
    if(f.fresh&&(over||f.next-f.shaped>=(f.shaped<200?100:700))){f.shaped=f.next;f.fresh=false;shape(f);}
    if(f.full||over)f.reach=1e6;
    else if(f.shaped>=100)f.reach=Math.max(f.reach,(ring(f.order[f.shaped-1])-2)*step);
  }
  // Survey while the bomb is still falling, then hand the result to the saved site.
  function adopt(from,site){
    const f=fields.get(from);if(!f)return;
    fields.delete(from);if(fields.has(site))return;
    const dz=from.h-site.h;
    for(let i=0;i<f.raw.length;i++)f.raw[i]+=dz;
    f.site=site;fields.set(site,f);shape(f);
  }
  const reach=(site,now)=>Math.min(front(age(site,now)),field(site).reach);
  function shape(f){
    const a=Float32Array.from(f.raw,h=>Number.isFinite(h)?clamp(h,-RANGE*.49,RANGE*.49):NaN);
    const pass=(from,pick)=>{
      const out=new Float32Array(N*N);
      for(let y=0;y<N;y++)for(let x=0;x<N;x++){
        let best=NaN;
        for(let j=Math.max(0,y-2);j<=Math.min(N-1,y+2);j++)for(let i=Math.max(0,x-2);i<=Math.min(N-1,x+2);i++){
          const v=from[j*N+i];if(!Number.isNaN(v)&&!(best<=v&&pick<0)&&!(best>=v&&pick>0))best=v;
        }
        out[y*N+x]=best;
      }
      return out;
    };
    // A lone pit is a bad sample, not a valley.
    const lows=[...a].filter(h=>!Number.isNaN(h)).sort((p,q)=>p-q),floor=(lows[lows.length*.12|0]??0)-170;
    for(let i=0;i<a.length;i++)if(a[i]<floor)a[i]=NaN;
    const open=pass(pass(a,-1),1);
    let moved=f.version?0:9;
    for(let i=0;i<open.length;i++){const v=Number.isNaN(open[i])?0:Number.isNaN(a[i])?open[i]:Math.min(open[i],a[i]);moved=Math.max(moved,Math.abs(v-f.level[i]));f.level[i]=v;}
    if(moved>.5)f.version++;   // the late, repeated questions rarely change anything
  }
  function level(f,x,y){
    const k=(N-1)/2/(SPAN*f.site.r),g=(N-1)/2;
    const u=clamp(x*k+g,0,N-1.001),v=clamp(y*k+g,0,N-1.001),i=u|0,j=v|0,s=u-i,t=v-j,L=f.level;
    return mix(mix(L[j*N+i],L[j*N+i+1],s),mix(L[(j+1)*N+i],L[(j+1)*N+i+1],s),t);
  }
  // The same squeeze the vertex shader applies, for the ground check, shots and walking.
  function settle(f,x,y,h,reach){
    const s=f.site,r=Math.hypot(x,y),k=r/s.r,arrive=smooth(0,520,reach-r);
    if(k>1.6||!arrive)return h;
    const g=level(f,x,y),a=h-g;
    return h+(squash(x,y,k,a,r,s.seed)-a)*arrive;
  }
  const mod=(a,b)=>a-b*Math.floor(a/b),die=(x,y,s)=>mod(x*x*3+y*y*5+x*y*7+x*11+y*17+s*29,101)/101;
  function plot(x,y,k){
    const luck=die(x,y,1),rest=die(y,x,2);
    if(k<1)return luck>.955&&k>.3?.35+.35*rest:.015+.10*k*k*(.3+1.4*rest);
    return luck<1-smooth(1,1.6,k)?.04+.30*rest:1;
  }
  function stands(x,y,k){
    const i=Math.floor(x/46),j=Math.floor(y/46),u=smooth(.38,.62,x/46-i),v=smooth(.38,.62,y/46-j);
    return mix(mix(plot(i,j,k),plot(i+1,j,k),u),mix(plot(i,j+1,k),plot(i+1,j+1,k),u),v);
  }
  function squash(x,y,k,a,r,seed){
    const stand=stands(x,y,k);
    const bump=2.4*(Math.sin(x*.23)*Math.sin(y*.19+1)+.6*Math.sin(x*.61+y*.47))*(1-Math.min(1,stand));
    let to=a>3?3+(a-3)*Math.min(1,stand)+bump*smooth(3,12,a):a;
    const c=r/CRATER;
    if(c<1.8)to=Math.min(to,mix(4,to,smooth(1,1.8,c)))+(c<1?-26*(1-c*c):0)+7*Math.exp(-(c-1)*(c-1)*9);
    return to;
  }
  function local(site,p){
    const k=Math.PI/180,x=((p.lon-site.lon+540)%360-180)*111320*Math.cos((p.lat+site.lat)*k/2),y=(p.lat-site.lat)*111320;
    return {x,y};
  }
  const age=(site,now)=>(now-site.fall)/1000;
  // Height of what is left at p, given the height of the untouched map there.
  function standing(sites,p,h,now){
    const dug=typeof AttackGround==='undefined'?null:AttackGround.height(p,now);if(dug!==null)return dug;
    for(const s of sites){
      const q=local(s,p);if(Math.hypot(q.x,q.y)>s.r*1.6||!s.r)continue;
      h=s.h+settle(field(s),q.x,q.y,h-s.h,reach(s,now));
    }
    return h;
  }
  // Height of the wreckage at p, for a shot through a city that is no longer there.
  function rough(sites,p,now){
    const dug=typeof AttackGround==='undefined'?null:AttackGround.height(p,now);if(dug!==null)return dug;
    for(const s of sites){
      const q=local(s,p),r=Math.hypot(q.x,q.y);
      if(r>s.r*1.45||reach(s,now)<r+80)continue;
      const f=field(s);
      return s.h+settle(f,q.x,q.y,level(f,q.x,q.y)+6,1e6);
    }
    return null;
  }

  // What the shader needs. Heights are packed in two bytes; the third is spare.
  const pixels=new Uint8Array(N*SHOWN*N*4);
  let packed='';
  function pack(list){
    const key=list.map(s=>s.index+':'+field(s).version).join();
    if(key===packed)return null;
    packed=key;
    list.forEach((s,slot)=>{
      const L=field(s).level;
      for(let y=0;y<N;y++)for(let x=0;x<N;x++){
        const v=Math.round(clamp(L[y*N+x]/RANGE+.5)*65535),o=(y*N*SHOWN+slot*N+x)*4;
        pixels[o]=v>>8;pixels[o+1]=v&255;pixels[o+3]=255;
      }
    });
    return pixels.slice();
  }

  // --- the cloud. Puffs are lit from the sun side, glow from inside while the fireball
  // lives, and are drawn far to near, so the head reads as one solid rolling mass.
  const puffs=[],pool=[];
  let used=0;
  const point=new V();
  function puff(b,x,y,z,size,r,g,bl,a,kind,angle,aspect){
    if(!(a>.01))return;
    const q=pool[used]||=({p:new V(),c:[0,0,0]});used++;
    M.multiplyByPoint(b,V.fromElements(x,y,z,point),q.p);
    q.size=size;q.c[0]=r;q.c[1]=g;q.c[2]=bl;q.a=a;q.kind=kind;q.angle=angle;q.aspect=aspect||1;puffs.push(q);
  }
  const LIFE=150;
  const height=t=>5400*(1-Math.exp(-t/17))+Math.min(500,t*4);
  const headSize=t=>330+1420*(1-Math.exp(-t/21))+t*2.2;
  function shape3d(c,sun){
    const t=c.age,b=c.basis,fade=smooth(LIFE,LIFE-55,t);
    const H=height(t),R=headSize(t),seed=c.seed,drift=t*t*.045;
    const heat=Math.exp(-t/7),glow=Math.exp(-t/17);
    // Light by direction from the middle of the head: sun side pale, underside dark, core glowing.
    const shade=(nx,ny,nz,hot,dusty)=>{
      const d=clamp(.5+.5*(nx*sun.x+ny*sun.y+nz*sun.z)),v=.36+.64*d;
      const k=clamp(hot);
      return [mix(mix(232,176,dusty)*v,255,k),mix(mix(220,150,dusty)*v,mix(120,214,heat),k),mix(mix(204,122,dusty)*v,mix(34,120,heat),k)];
    };
    if(t<11){
      // Fireball: white, then yellow, then a red shell breaking into the head.
      const f=t<.5?R*.55*Math.sqrt(t/.5):R*(.55+.16*smooth(.5,4,t)),z=t<1.2?f*.55:H*.93,n=touch?10:22,a=smooth(11,5,t);
      for(let i=0;i<n;i++){
        const u=i*2.39996+seed,w=1-2*(i+.5)/n,q=Math.sqrt(1-w*w)*f*.62;
        const cool=clamp(t/7+.18*Math.sin(i*2.1));
        puff(b,Math.cos(u)*q,Math.sin(u)*q,Math.max(f*.2,z+w*f*.5),f*1.05,255,mix(244,86,cool),mix(208,22,cool),a*.95,'fire',u+t*.4);
      }
      puff(b,0,0,Math.max(f*.4,z),f*2.6,255,mix(240,120,clamp(t/5)),mix(205,40,clamp(t/5)),a*.75,'glow',0);
    }
    if(t>.8){
      // Head: a ring that rolls outward over the top and back in underneath, with a dome over it.
      const show=smooth(.8,3.4,t)*fade,n=touch?34:84,roll=t<60?t*.42*Math.exp(-t/70):10;
      for(let i=0;i<n;i++){
        const u=i*2.39996+seed,phi=i*1.7+roll*(1+.2*Math.sin(i)),lump=.82+.36*((i*.618+seed)%1);
        const q=R*(.60+.40*Math.cos(phi))*(.92+.16*Math.sin(u*3+seed)),z=H+R*.40*Math.sin(phi);
        const nx=Math.cos(u)*Math.cos(phi),ny=Math.sin(u)*Math.cos(phi),nz=Math.sin(phi);
        const inside=clamp(-Math.cos(phi)*.7-nz*.45),hot=glow*(.25+.95*inside)*(.7+.5*Math.sin(i*3.3))+1.5*Math.exp(-t/1.9);
        const c3=shade(nx,ny,nz,hot,.18+.5*clamp(-nz));
        puff(b,Math.cos(u)*q+drift,Math.sin(u)*q,z,R*.62*lump,c3[0],c3[1],c3[2],show*.94,'cloud',u+roll*.22);
      }
      for(let i=0;i<(touch?9:26);i++){
        const w=.18+.82*(i+.5)/(touch?9:26),u=i*2.39996+seed*2,q=Math.sqrt(1-w*w)*R*.80;
        const c3=shade(Math.cos(u)*.7,Math.sin(u)*.7,w,glow*.35*(1-w)+1.3*Math.exp(-t/1.7),.08);
        puff(b,Math.cos(u)*q+drift,Math.sin(u)*q,H+R*(.10+.50*w),R*.60,c3[0],c3[1],c3[2],show*.95,'cloud',u-roll*.1);
      }
      // Stem: earth drawn up, narrow in the middle, turning as it climbs.
      const m=touch?16:44,lean=drift*.8;
      for(let i=0;i<m;i++){
        const v=((i+.5)/m+t*.012)%1,z=v*(H-R*.18),u=i*2.39996+t*.13,j=(i*.618+seed)%1,wide=mix(150,300,smooth(0,40,t))*(1+1.5*(1-v)**5+.75*v**6)*(.78+.5*j);
        const c3=shade(Math.cos(u)*.9,Math.sin(u)*.9,.1,glow*.75*v*v,.62);
        puff(b,Math.cos(u)*wide*(.35+.35*j)+lean*v*v,Math.sin(u)*wide*(.35+.35*j),z+40+(j-.5)*150,wide*1.35,c3[0],c3[1],c3[2],show*.95,'cloud',u+t*.1);
      }
    }
    // The dust wall: with the blast at first, then slowing, thickening and settling.
    const reach=Math.min(front(t),1500+520*(1-Math.exp(-Math.max(0,t-4)/14))),k=touch?20:52,thick=smooth(.15,1.4,t)*smooth(95,35,t);
    for(let i=0;i<k;i++){
      const u=i*2.39996+seed,e=(i*.618+seed)%1,q=reach*(i%3?.80+.22*e:.25+.5*e),lift=smooth(0,16,t);
      const size=mix(120,420,lift)*(.75+.5*e),c3=shade(Math.cos(u),Math.sin(u),.25,Math.exp(-t/2.2)*.5,.75);
      puff(b,Math.cos(u)*q,Math.sin(u)*q,(c.ground?.(Math.cos(u)*q,Math.sin(u)*q)||0)+size*.24+lift*70*e,size,c3[0],c3[1],c3[2],thick*(i%3?.80:.62),'cloud',u+t*.05,.72);
    }
    // Vapour rings the pressure drop leaves in damp air.
    for(let j=0;j<2;j++){
      const s=t-1.4-j*1.5;if(s<0||s>5.5)continue;
      const q=420+330*s,z=H*(.55+.28*j)+140,o=smooth(0,.6,s)*smooth(5.5,2,s)*.30,n=touch?14:30;
      for(let i=0;i<n;i++){const u=i/n*Math.PI*2+j;puff(b,Math.cos(u)*q,Math.sin(u)*q,z,q*.36,244,242,240,o,'cloud',0,.24);}
    }
  }
  const clouds=[];
  function burst(site,basis,sun){
    if(clouds.length>=(touch?2:5))clouds.shift();
    const f=field(site);
    clouds.push({site,basis,age:0,seed:site.seed,sun,ground:(x,y)=>level(f,x,y)});
  }
  function draw(dt,eye,sprite){
    if(!clouds.length)return;
    puffs.length=used=0;
    for(let i=clouds.length-1;i>=0;i--){const c=clouds[i];c.age+=dt;if(c.age>LIFE)clouds.splice(i,1);else{
      const from=puffs.length;shape3d(c,c.sun);
      // Several clouds share one budget: the older ones are drawn with fewer, larger puffs.
      const rank=clouds.length-1-i;if(rank){const step=Math.min(4,rank+1);let to=from;for(let k=from;k<puffs.length;k++)if((k-from)%step===0){const q=puffs[k];q.size*=1+.22*(step-1);puffs[to++]=q;}puffs.length=to;}
    }}
    for(const q of puffs)q.d=V.distance(q.p,eye);
    puffs.sort((a,b)=>b.d-a.d);
    for(const q of puffs){
      // A puff the camera is inside would only paint the whole screen.
      // Hovering right over the blast must not end in a blank screen: what is close thins out.
      const near=smooth(.35,1.1,q.d/q.size)*(q.kind==='cloud'||q.kind==='fire'?.10+.90*smooth(700,2100,q.d):1);
      sprite(q.p,q.size,q.c,q.a*near,q.aspect,q.kind==='glow'?'glow':q.kind==='fire'?'blaze':'cloud',q.angle);
    }
  }
  function clear(){clouds.length=0;fields.clear();packed='';}
  return {N,SHOWN,front,field,survey,adopt,level,settle,standing,rough,pack,age,reach,local,burst,draw,clear,clouds,height};
})();
