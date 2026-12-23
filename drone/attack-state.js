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
    const k=kind==='bomb'?2.7:kind==='fire'?.55:1;
    const volume=Math.min(1,k)/(1+range/(290*k));
    return {delay:range/343,volume,shake:Math.min(.038,.019*k*volume),vibrate:Math.round(volume*90)};
  }
  // A fire front grows before the foundation gives way. Its deadline survives a reload.
  const collapsed=(s,now)=>!s.fall || now>=s.fall;
  const radius=(s,now)=>s.fall ? s.r*(.28+.72*Math.min(1,Math.max(0,(now-s.birth)/(s.fall-s.birth)))) : s.r;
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
            if(!Array.isArray(row)||row.length!==10||!row.every(Number.isFinite))continue;
            const [lon,lat,h,r,depth,birth,last,fall,hits,cars]=row;
            if(Math.abs(lon)<=180&&Math.abs(lat)<=90&&r>0&&depth>0)put({lon,lat,h,r,depth,birth,last,fall,hits,cars});
          }
        }
      }
    } catch(_){warn();}
    function save(){
      if(!changed)return;
      try {
        for(const p of dirty) {
          const rows=sites.slice(p*pageSize,(p+1)*pageSize).map(s=>
            [+s.lon.toFixed(7),+s.lat.toFixed(7),+s.h.toFixed(2),+s.r.toFixed(3),+s.depth.toFixed(3),s.birth,s.last,s.fall,s.hits,s.cars]);
          storage.setItem(prefix+'.'+p,JSON.stringify(rows));
        }
        storage.setItem(prefix,JSON.stringify({pages:Math.ceil(sites.length/pageSize),stats}));
        dirty.clear();changed=false;
      } catch(_){warn();}
    }
    function mark(s) {dirty.add(Math.floor(s.index/pageSize));changed=true;revision++;}
    function strike(p,kind,power=0,now=Date.now()) {
      const bomb=kind==='bomb', fire=kind==='fire';
      const size=bomb?62:fire?9+11*power:12;
      let s=null, best=Infinity;
      for(const t of nearby(p,size)) {
        const d=distance(t,p);
        if(d<Math.max(6,t.r*.72,size*.42)&&d<best){s=t;best=d;}
      }
      const before=s?s.r:0;
      if(!s) {
        s={lon:p.lon,lat:p.lat,h:p.h,r:size,depth:size*(bomb?.21:.28),birth:now,last:now,
          fall:fire?now+Math.round(7600-2800*power):0,hits:0,cars:0};
        put(s);
      } else {
        s.r=Math.hypot(s.r,size*(fire?.51:.78));
        if(bomb)s.r=Math.max(s.r,size);
        s.depth=Math.hypot(s.depth,size*(bomb?.21:fire?.11:.22));
        if(!fire)s.fall=0;
        else if(s.fall>now)s.fall=Math.max(now+50,s.fall-Math.round(300+700*power));
      }
      s.hits++;s.last=now;
      stats.area+=Math.round(Math.PI*(s.r*s.r-before*before));
      stats.hits++;stats[kind]++;
      const cars=p.cars??(bomb?4:1);
      if(s.cars<cars){stats.cars+=cars-s.cars;s.cars=cars;}
      mark(s);
      return s;
    }
    function reset() {
      try {
        for(let i=0;i<Math.ceil(sites.length/pageSize);i++)storage.removeItem(prefix+'.'+i);
        storage.removeItem(prefix);
      } catch(_){warn();}
      sites.length=0; bins.clear();dirty.clear();Object.assign(stats,fresh());changed=false;revision++;
    }
    return {stats,sites,nearby,strike,save,reset,wound(){stats.wounds++;changed=true;revision++;},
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
  return {archive,sortie,armed,quiet,levels,threshold,strength,fireColor,feedback,distance,offset,collapsed,radius,cadence,chase};
})();
