// Pure game rules. Times inside a sortie are seconds. Saved fire times use wall-clock ms.
const AttackRules = (() => {
  const armed=id=>id==='dragon'||id==='mig23';
  const quiet=22, levels=34, threshold=500;
  const rad=Math.PI/180;
  function distance(a,b) {
    const dx=((b.lon-a.lon+540)%360-180)*Math.cos((a.lat+b.lat)*rad/2);
    return Math.hypot(dx,b.lat-a.lat)*111320;
  }
  function offset(p,x,y,h=0) {
    return {lon:((p.lon+x/(111320*Math.max(.00001,Math.cos(p.lat*rad)))+540)%360)-180,
      lat:Math.max(-89.99999,Math.min(89.99999,p.lat+y/111320)),h:p.h+h};
  }
  function strength(secs) {return Math.min(1,Math.max(0,secs/3.4));}
  function fireColor(power) {
    const t=Math.min(1,power*2), v=Math.max(0,2*power-1);
    return [255-68*v,132-105*t+15*v,17+15*t+223*v].map(Math.round);
  }
  function feedback(range,kind) {
    const k=kind==='bomb'?26:kind==='fall'?2.7:kind==='fire'?.55:1;
    const volume=Math.min(1,k)/(1+range/(290*k));
    // The bomb is watched from kilometres away: the true delay would be 15 s of silence.
    return {delay:kind==='bomb'?Math.min(4,range/1500):range/343,volume,shake:Math.min(.038,.019*k*volume),vibrate:Math.round(volume*90)};
  }
  // What a site looks like. A hole is open storeys, a bowl is torn ground, a ruin
  // is everything above its level brought down, a burn is a facade on fire, and a nuke
  // is the whole district round one point.
  const HOLE=0,BOWL=1,RUIN=2,GONE=3,BURN=4,NUKE=5,PIT=6;   // PIT: the crater of a bomb; every bomb on the same spot digs it deeper
  // Radius of near-total destruction, about that of the Hiroshima bomb. Damage thins out to 1.6 of it.
  const NUKE_RADIUS=1500;
  // Metres already fallen. Slower than free fall: storeys crush the ones below.
  const fallen=(s,now)=>{const t=Math.max(0,(now-s.fall)/1000);return t>14?1e4:3.9*t*t;};
  const settled=(s,now)=>s.type!==RUIN||now-s.fall>9000;
  // When does this site bring down a building standing at p? Infinity: never.
  const falls=(s,p)=>{
    const d=distance(s,p);
    if(s.type===RUIN)return d<s.r*.9?s.fall+2500:Infinity;
    return s.type===NUKE&&d<s.r*1.2?s.fall+300+d*2.6:Infinity;
  };
  const cadence=heat=>Math.max(2.2,10/(1+Math.max(0,heat-threshold)*.037));
  // Seekers have inertia. A sharp turn or a last-second climb can force a miss.
  function chase(m,target,dt) {
    const d=Math.hypot(target.x-m.x,target.y-m.y,target.z-m.z);
    const step=Math.min(d,m.speed*dt);
    if(d<=m.fuse)return 'hit';
    const turn=1-Math.exp(-dt*3.6);
    for(const k of ['x','y','z'])m.v[k]+=((target[k]-m[k])/d-m.v[k])*turn;
    const len=Math.hypot(m.v.x,m.v.y,m.v.z)||1;
    for(const k of ['x','y','z']){m.v[k]/=len;m[k]+=m.v[k]*step;}
    m.life-=dt;
    const next=Math.hypot(target.x-m.x,target.y-m.y,target.z-m.z);
    if(next<m.fuse)return 'hit';
    if(next<95)m.close=true;
    if(m.life<=0 || (m.close && next>115))return 'miss';
    return 'flying';
  }
  function fresh() {return {hits:0,missile:0,bomb:0,fire:0,wounds:0,cars:0,area:0};}
  // Append-only pages: a new impact never rewrites the entire history. No eviction.
  function archive(id,storage,onError) {
    if(!armed(id)) throw Error('Invalid attack profile');
    const prefix='drone-attack-v1-'+id, sites=[], bins=new Map(), dirty=new Set();
    let stats=fresh(), changed=false, warned=false, revision=0;
    const warn=()=>{if(!warned){warned=true;onError?.();}};
    const bucket=p=>Math.floor(p.lat*10);
    function put(s) {
      s.index=sites.length;
      sites.push(s);
      const key=bucket(s);
      if(!bins.has(key)) bins.set(key,[]);
      bins.get(key).push(s);
    }
    function nearby(p,range) {
      const out=[], delta=Math.ceil(range/11132)+1, mid=bucket(p);
      for(let n=mid-delta;n<=mid+delta;n++) {
        const bin=bins.get(n);
        if(bin)for(const s of bin)if(distance(s,p)<=range+s.r)out.push(s);
      }
      return out;
    }
    const pageSize=64;
    const read=k=>JSON.parse(storage.getItem(k)||'null');
    try {
      const meta=read(prefix);
      if(meta && Number.isSafeInteger(meta.pages) && meta.pages>=0) {
        for(const k of Object.keys(stats))if(Number.isFinite(meta.stats?.[k])) stats[k]=meta.stats[k];
        for(let i=0;i<meta.pages;i++) {
          const data=read(prefix+'.'+i);
          for(const row of data||[]) {
            if(!Array.isArray(row)||(row.length!==10&&row.length!==15)||!row.every(Number.isFinite))continue;
            const [lon,lat,h,r,depth,birth,last,fall,hits,cars,type=r>24?RUIN:BOWL,from=1e4,base=h,dx=0,dy=0]=row;
            if(Math.abs(lon)<=180&&Math.abs(lat)<=90&&r>0&&depth>=0)put({lon,lat,h,r:Math.min(type===NUKE?NUKE_RADIUS:130,r),seed:(sites.length*2.399)%6.28+.4,depth:Math.min(20,row.length===10?r*.12:depth),birth,last,fall,hits,cars,type,from,base,dx,dy});
          }
        }
      }
    } catch(_){warn();}
    function save(){
      if(!changed)return;
      try {
        for(const p of dirty) {
          const rows=sites.slice(p*pageSize,(p+1)*pageSize).map(s=>
            [+s.lon.toFixed(7),+s.lat.toFixed(7),+s.h.toFixed(2),+s.r.toFixed(3),+s.depth.toFixed(3),s.birth,s.last,s.fall,s.hits,s.cars,
             s.type,+s.from.toFixed(1),+s.base.toFixed(1),+s.dx.toFixed(3),+s.dy.toFixed(3)]);
          storage.setItem(prefix+'.'+p,JSON.stringify(rows));
        }
        storage.setItem(prefix,JSON.stringify({pages:Math.ceil(sites.length/pageSize),stats}));
        dirty.clear();changed=false;
      } catch(_){warn();}
    }
    function mark(s) {dirty.add(Math.floor(s.index/pageSize));changed=true;revision++;}
    // p.base is street level under the hit, p.dir the shot's level direction.
    function strike(p,kind,power=0,now=Date.now()) {
      const bomb=kind==='bomb', fire=kind==='fire', base=p.base??p.h, dir=p.dir||{x:0,y:0};
      const high=p.h-base>9;
      const around=nearby(p,160).filter(t=>t.type!==GONE);
      const flat=t=>distance(t,p), gap=t=>Math.hypot(distance(t,p),t.h-p.h);
      const add=(type,at,h,r,depth)=>{
        const t={lon:at.lon,lat:at.lat,h,r,depth,birth:now,last:now,fall:0,hits:0,cars:0,type,from:1e4,base,dx:dir.x,dy:dir.y};
        put(t);area(0,r);return t;
      };
      const area=(before,after)=>{stats.area+=Math.round(Math.PI*(after*after-before*before));};
      const grow=(t,by,most)=>{const r=Math.max(t.r,Math.min(most,Math.hypot(t.r,by)));area(t.r,r);t.r=r;};
      // Bring down everything above h. Marks inside the fallen part go with it.
      function collapse(at,h,r,depth,delay){
        const t=add(RUIN,at,h,r,depth);t.fall=now+delay;
        for(const o of around)if(distance(o,at)<r*.86&&o.h>h-(o.type===RUIN?20:7)){
          if(o.type===RUIN&&o.r>r*.6)t.from=Math.min(t.from,Math.max(1,o.h-h));
          o.type=GONE;mark(o);
        }
        return t;
      }
      const ruin=around.filter(t=>t.type===RUIN&&flat(t)<t.r*.95&&Math.abs(p.h-t.h)<15).sort((a,b)=>flat(a)-flat(b))[0];
      let s;
      if(bomb) {
        const old=nearby(p,NUKE_RADIUS).find(t=>t.type===NUKE&&flat(t)<t.r*.45);
        // Within the blast of an earlier bomb the district is already gone, but the ground is not spared.
        const pit=around.filter(t=>t.type===PIT&&flat(t)<95).sort((a,b)=>flat(a)-flat(b))[0];
        if(pit){pit.hits++;pit.last=now;mark(pit);}
        else{const t=add(PIT,p,base,115,20);t.hits=1;mark(t);}
        for(const o of around)if(o.type!==NUKE&&o.type!==PIT&&flat(o)<130){o.type=GONE;mark(o);}
        if(old)s=old;
        else{
          s=add(NUKE,p,base,NUKE_RADIUS,20);s.fall=now;s.seed=(s.index*2.399)%6.28+.4;
          for(const o of nearby(p,NUKE_RADIUS))if(o.type!==NUKE&&o.type!==PIT&&o.type!==GONE&&flat(o)<NUKE_RADIUS*1.1){o.type=GONE;mark(o);}
        }
      } else if(ruin) {
        s=ruin;
        if(!fire) {
          grow(s,3,s.h>s.base+9?52:110);
          // Keep shooting the broken top and the building comes down in steps.
          if(s.h>s.base+9&&s.hits%4===3&&now-s.fall>1500){
            const h=Math.max(s.base,s.h-17);s.from=s.h-h;s.h=h;s.fall=now;
          }
        } else grow(s,1.2,s.h>s.base+9?48:80);
      } else {
        const type=fire?BURN:high?HOLE:BOWL;
        s=around.filter(t=>t.type===type&&gap(t)<Math.max(fire?10:6,t.r*(fire?.85:.62))).sort((a,b)=>gap(a)-gap(b))[0];
        if(s)grow(s,fire?3.1+2.6*power:high?4.4:p.razed?9:6,fire?(high?30:42):high?16:p.razed?44:21);
        else s=add(type,p,p.h,fire?7+5*power:high?10.5:p.razed?13:9,fire?0:3);
        if(high) {
          // Holes weaken a building; a long burn does too, more slowly.
          let worn=1;
          for(const t of new Set([...around,s]))if((t.type===HOLE||t.type===BURN)&&flat(t)<38&&Math.abs(t.h-p.h)<42)
            worn+=t.hits*(t.type===HOLE?1:.42);
          if(worn>=6) {
            around.push(s);
            const level=Math.max(base,p.h-5),floor=level<base+12?base:level;
            // The whole building above the wound, when the map can tell its outline.
            const body=p.extent?.(floor),at=body||offset(p,dir.x*19,dir.y*19);
            const hits=s.hits;s=collapse(at,floor,body?Math.max(30,Math.min(82,body.r*1.18+4)):36,0,fire?500:260);s.hits=hits;
          }
        }
      }
      s.hits++;s.last=now;
      stats.hits++;stats[kind]++;
      const cars=p.cars??(bomb?2400:high?0:1);
      if(s.cars<cars){stats.cars+=cars-s.cars;s.cars=cars;}
      mark(s);
      return s;
    }
    // The city is whole again, the totals stay.
    function mend(){
      try{for(let i=0;i<Math.ceil(sites.length/pageSize);i++)storage.removeItem(prefix+'.'+i);}catch(_){warn();}
      sites.length=0;bins.clear();dirty.clear();changed=true;revision++;save();
    }
    function reset() {
      try {
        for(let i=0;i<Math.ceil(sites.length/pageSize);i++)storage.removeItem(prefix+'.'+i);
        storage.removeItem(prefix);
      } catch(_){warn();}
      sites.length=0; bins.clear();dirty.clear();Object.assign(stats,fresh());changed=false;revision++;
    }
    return {stats,sites,nearby,strike,save,reset,mend,wound(){stats.wounds++;changed=true;revision++;},
      get revision(){return revision;}};
  }
  function sortie(id,record) {
    let area=null, level=0, heat=0, idle=0, threat=0, time=0;
    const base={...record.stats};
    function hit(point,kind,power,player,now) {
      const s=record.strike(point,kind,power,now);
      if(!area || distance(area.center,point)>1200) {
        area={center:{...point},entry:{...player},distance:distance(point,player)};
        level=0;
      }
      level++;heat+=kind==='bomb'?4.5:1;
      return {site:s,level:Math.min(levels,level)};
    }
    function step(dt,player,held) {
      time+=dt;idle=held?0:idle+dt;
      let left=false,launch=false;
      if(area&&distance(area.entry,player)>1500&&distance(area.center,player)>Math.max(1800,area.distance+800)){
        area=null;level=0;left=true;
      }
      if(heat>=threshold && (threat-=dt)<=0) {launch=true; threat=cadence(heat);}
      return {left,launch,done:idle>=quiet};
    }
    return {hit,step,base,touch(){idle=0;},get seconds(){return time;},get heat(){return heat;},get level(){return level;},id};
  }
  return {archive,sortie,armed,quiet,levels,threshold,strength,fireColor,feedback,distance,offset,fallen,settled,falls,cadence,chase,HOLE,BOWL,RUIN,GONE,BURN,NUKE,PIT,NUKE_RADIUS};
})();
