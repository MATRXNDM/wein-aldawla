// The lit streets of the night, from the pavement up to space.
//  - Streets: OpenFreeMap vector tiles (no key), painted by background workers.
//  - Six pictures lie on the map round the player, each four times as wide as the one inside it. All that
//    can matter at a height are kept ready together, coarse ones first, so going up or down never waits.
//  - A picture is a ring buffer: moving on replaces only the squares that fell off the edge.
//  - NASA Black Marble (no key) tells how strongly a place is lit, and gives far towns a faint glow.
// sky.js lays them over the darkened ground.
const CityLights=(()=>{
  const C=Cesium,small=matchMedia('(pointer: coarse)').matches||lowMemory,RAD=Math.PI/180;
  const mx=lon=>(lon+180)/360,my=lat=>(1-Math.asinh(Math.tan(lat*RAD))/Math.PI)/2;
  // zoom, pixels of a tile, tiles across, and the height above which it is of no use.
  const LEVELS=[[14,1024,3,7000],[12,1024,3,45000],[10,1024,3,260000],[8,1024,3,1500000],[6,512,4,1e9],[4,512,4,1e9]].map(([z,size,count,top],index)=>({
    z,count,top,index,size:small?size/2:size,texture:null,on:0,x0:null,y0:null,slots:[],box:new C.Cartesian4(0,0,1,1),shift:new C.Cartesian3(0,0,0),pending:new Set()}));

  // --- painting one tile. Runs in a worker; the same text runs here if workers are not to be had. ----------
  function painter(){
    const lib=Promise.all([import('https://cdn.jsdelivr.net/npm/@mapbox/vector-tile@2.0.3/+esm'),import('https://cdn.jsdelivr.net/npm/pbf@4.0.1/+esm'),
      fetch('https://tiles.openfreemap.org/planet').then(r=>r.json())]);
    const luck=n=>{let h=Math.imul(n|0,668265263)^374761393;h=Math.imul(h^h>>>13,1274126177);return ((h^h>>>16)>>>0)/4294967296;};
    // Older districts are amber, newer ones pale; a district keeps its colour.
    const AMBER=['255,186,112','255,194,126','255,180,102'],PALE=['250,226,190','238,232,218'];
    const kind={motorway:[26,.62],trunk:[24,.58],primary:[20,.52],secondary:[17,.42],tertiary:[14,.34],minor:[10,.23],service:[6,.09]};
    return async function(z,x,y,size){
      const [vt,pbf,about]=await lib,url=about.tiles[0].replace('{z}',z).replace('{x}',x).replace('{y}',y);
      const reply=await fetch(url,{signal:AbortSignal.timeout?.(20000)});
      if(!reply.ok&&reply.status!==404&&reply.status!==204)throw Error('streets '+reply.status);
      const bytes=reply.ok?await reply.arrayBuffer():new ArrayBuffer(0);
      const canvas=typeof OffscreenCanvas==='function'?new OffscreenCanvas(size,size):Object.assign(document.createElement('canvas'),{width:size,height:size});
      const g=canvas.getContext('2d');g.fillStyle='#000';g.fillRect(0,0,size,size);
      const roads=bytes.byteLength?new vt.VectorTile(new (pbf.default||pbf.Pbf)(new Uint8Array(bytes))).layers.transportation:null;
      g.globalCompositeOperation='lighter';g.lineCap=g.lineJoin='round';
      const n=2**z,metre=size*n/(40075016*Math.cos(Math.atan(Math.sinh(Math.PI*(1-2*(y+.5)/n)))));
      if(roads)for(let i=0;i<roads.length;i++){
        const f=roads.feature(i),k=kind[f.properties.class];if(f.type!==2||!k||f.properties.brunnel==='tunnel')continue;
        const lines=f.loadGeometry(),s=size/roads.extent,q=lines[0]?.[0];if(!q)continue;
        const wx=(x+q.x/roads.extent)*2**(13-z),wy=(y+q.y/roads.extent)*2**(13-z),part=luck(Math.floor(wx*2.5)*7919+Math.floor(wy*2.5)*131);
        const colour=part>.55?PALE[luck(i)*2|0]:AMBER[luck(i+x)*3|0],level=k[1]*(.65+.7*luck(i*3+y)),least=z>=12?1.1:k[1]>.5?1.15:.8,wide=Math.max(least,k[0]*metre);
        g.beginPath();for(const line of lines)line.forEach((q,m)=>m?g.lineTo(q.x*s,q.y*s):g.moveTo(q.x*s,q.y*s));
        g.setLineDash([]);
        g.lineWidth=wide*2.6;g.strokeStyle='rgba('+colour+','+(level*.15).toFixed(3)+')';g.stroke();
        g.lineWidth=wide;g.strokeStyle='rgba('+colour+','+(level*.62).toFixed(3)+')';g.stroke();
        if(z>=12&&k[1]>.1){
          // The lamps themselves: faint, and at uneven distances.
          const u=m=>(16+44*luck(i*17+m))*Math.max(metre,.11);
          g.setLineDash([.01,u(1),.01,u(2),.01,u(3),.01,u(4),.01,u(5)]);g.lineDashOffset=luck(i)*30;
          g.lineWidth=Math.max(.75,3.2*metre);g.strokeStyle='rgba('+colour+','+(level*.75).toFixed(3)+')';g.stroke();
        }
      }
      return createImageBitmap(canvas);
    };
  }
  const crew=[],jobs=new Map();let here=null,serial=0;
  function hire(){
    if(crew.length||here)return;
    try{
      const text='const paint=('+painter+')();onmessage=async e=>{const {id,z,x,y,size}=e.data;try{const b=await paint(z,x,y,size);postMessage({id,b},[b]);}catch(error){postMessage({id,error:String(error)});}};';
      const url=URL.createObjectURL(new Blob([text],{type:'text/javascript'}));
      for(let i=0;i<(small?1:2);i++){
        const w=new Worker(url);w.onmessage=e=>{const j=jobs.get(e.data.id);jobs.delete(e.data.id);if(j)e.data.b?j.ok(e.data.b):j.no(Error(e.data.error));};
        w.onerror=()=>{for(const x of crew)x.terminate();crew.length=0;here||=painter();for(const j of jobs.values())j.no(Error('worker'));jobs.clear();};
        crew.push(w);
      }
    }catch(_){crew.length=0;here=painter();}
  }
  const paint=(z,x,y,size)=>here?here(z,x,y,size):new Promise((ok,no)=>{const id=++serial;jobs.set(id,{ok,no});crew[id%crew.length].postMessage({id,z,x,y,size});});

  // --- the ring buffers ---------------------------------------------------------------------------------------
  const arrived=[],failed=new Map(),empty={};let busy=0,blank=null;
  const sampler=()=>new C.Sampler({wrapS:C.TextureWrap.REPEAT,wrapT:C.TextureWrap.REPEAT,minificationFilter:C.TextureMinificationFilter.LINEAR_MIPMAP_LINEAR,magnificationFilter:C.TextureMagnificationFilter.LINEAR,maximumAnisotropy:Math.min(8,C.ContextLimits.maximumTextureFilterAnisotropy||1)});
  const wrap=(a,n)=>(a%n+n)%n;
  function put(L,col,row,source){L.texture.copyFrom({source,xOffset:col*L.size,yOffset:row*L.size});L.dirty=true;}
  function centre(L,px){
    const n=2**L.z,c=L.count,wx=px[0]*n-c/2,wy=Math.max(0,Math.min(n-c,px[1]*n-c/2));
    // Move the window only when the player is well past the middle, or it would swing back and forth.
    if(L.x0===null||Math.abs(wx-L.x0)>.72)L.x0=Math.round(wx);
    if(L.y0===null||Math.abs(wy-L.y0)>.72)L.y0=Math.max(0,Math.min(n-c,Math.round(wy)));
    if(!L.texture){L.texture=new C.Texture({context:scene.context,width:c*L.size,height:c*L.size,flipY:false,sampler:sampler()});L.slots=Array(c*c).fill('');}
    L.box.x=L.x0/n;L.box.y=L.y0/n;L.box.z=c/n;L.box.w=c*L.size;L.shift.x=wrap(L.x0,c)/c;L.shift.y=wrap(L.y0,c)/c;
    const want=[];
    for(let j=0;j<c;j++)for(let i=0;i<c;i++){
      const x=L.x0+i,y=L.y0+j,col=wrap(x,c),row=wrap(y,c),key=x+'/'+y,s=row*c+col,have=L.slots[s];
      if(have===key)continue;
      // The square that used to live in this slot is out of the window: it must not shine in the wrong place.
      if(have){empty[L.size]||=Object.assign(document.createElement('canvas'),{width:L.size,height:L.size});put(L,col,row,empty[L.size]);L.slots[s]='';}
      want.push({L,x,y,col,row,key,d:Math.hypot(x+.5-px[0]*n,y+.5-px[1]*n)});
    }
    return want.sort((a,b)=>a.d-b.d);
  }
  function ask(t,most){
    const L=t.L,id=L.z+'/'+t.key;if(L.pending.has(t.key)||busy>=most||performance.now()<(failed.get(id)||0))return;
    busy++;L.pending.add(t.key);
    // It stays pending until it lies in the picture, or it would be asked for again on the way.
    paint(L.z,wrap(t.x,2**L.z),t.y,L.size).then(b=>arrived.push({...t,b})).catch(()=>{failed.set(id,performance.now()+6000);L.pending.delete(t.key);}).finally(()=>{busy--;});
  }

  // --- how bright a place is -------------------------------------------------------------------------------------
  const base={texture:null,box:new C.Cartesian3(0,0,1),on:0,key:'',busy:false};
  async function survey(z,px){
    const n=2**z,c=4,x0=Math.round(px[0]*n-c/2),y0=Math.max(0,Math.min(n-c,Math.round(px[1]*n-c/2))),key=z+'/'+x0+'/'+y0;
    if(key===base.key||base.busy)return;base.busy=true;
    try{
      const canvas=document.createElement('canvas');canvas.width=canvas.height=c*256;const g=canvas.getContext('2d');g.fillRect(0,0,c*256,c*256);let got=0;
      await Promise.all(Array.from({length:c*c},async(_,k)=>{const i=k%c,j=k/c|0;try{
        const r=await fetch('https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/'+z+'/'+(y0+j)+'/'+wrap(x0+i,n)+'.png',{signal:AbortSignal.timeout?.(15000)});
        if(!r.ok)return;const b=await createImageBitmap(await r.blob());g.drawImage(b,i*256,j*256);b.close?.();got++;}catch(_){}}));
      if(got<c*c*.6)throw Error('dark');
      const fresh=new C.Texture({context:scene.context,source:canvas,sampler:new C.Sampler({minificationFilter:C.TextureMinificationFilter.LINEAR,magnificationFilter:C.TextureMagnificationFilter.LINEAR})});
      base.texture?.destroy();base.texture=fresh;base.box.x=x0/n;base.box.y=y0/n;base.box.z=c/n;base.key=key;
    }catch(_){await new Promise(r=>setTimeout(r,8000));}
    finally{base.busy=false;}
  }

  // The buildings come first: while the map still has a lot to fetch, the lamps ask for a little less.
  const loading=()=>{const s=tiles?._statistics;return !!s&&s.numberOfPendingRequests+s.numberOfTilesProcessing>12;};
  let next=0,broken=false;
  function update(dark,agl,high,dt){
    if(broken)return;
    blank||=new C.Texture({context:scene.context,width:1,height:1,source:{width:1,height:1,arrayBufferView:new Uint8Array(4)}});
    const night=dark>.02,k=1-Math.exp(-dt*3);
    for(const L of LEVELS){L.on+=((night&&L.texture?1:0)-L.on)*k;L.shift.z=L.on;}
    base.on+=((night&&base.texture?1:0)-base.on)*k;
    if(!night)return;
    try{
      hire();
      // One finished square a frame is enough, and never a hitch.
      const t=arrived.shift();
      if(t){const L=t.L,s=t.row*L.count+t.col;L.pending.delete(t.key);if(L.x0<=t.x&&t.x<L.x0+L.count&&L.y0<=t.y&&t.y<L.y0+L.count&&L.slots[s]!==t.key){put(L,t.col,t.row,t.b);L.slots[s]=t.key;}t.b.close?.();}
      if(performance.now()>=next){
        next=performance.now()+150;
        const at=[mx(st.lon),my(st.lat)],speed=Math.hypot(vel.f,vel.s),scale=40075016*Math.cos(st.lat*RAD);
        survey(Math.max(2,Math.min(8,Math.floor(8.4-Math.log2(Math.max(1,high/110000))))),at);
        // The picture that fits this height, then the one round it, then the one a descent will need.
        const ideal=agl<2600?0:agl<11000?1:agl<48000?2:agl<200000?3:agl<900000?4:5,most=loading()?(small?3:6):(small?4:10);
        const order=[ideal,ideal+1,ideal-1,ideal+2,ideal+3,ideal-2].map(i=>LEVELS[i]).filter(L=>L&&agl<L.top&&speed*5<scale/2**L.z);
        const reach=Math.min(agl,14000)*.7/scale;
        for(const L of order){
          const ahead=L.index<=ideal?1:.5,px=[at[0]+Math.sin(st.heading)*reach*ahead,at[1]-Math.cos(st.heading)*reach*ahead];
          for(const w of centre(L,px))ask(w,most);
        }
      }
      for(const L of LEVELS)if(L.dirty){L.dirty=false;L.texture.generateMipmap();}
    }catch(error){broken=true;for(const L of LEVELS)L.on=L.shift.z=0;console.warn('City lights',error);}
  }
  return {update,LEVELS,base,picture:i=>LEVELS[i].texture||blank,get far(){return base.texture||blank;},
    get ready(){return LEVELS.map(L=>L.z+':'+L.slots.filter(Boolean).length+'/'+L.count**2).join(' ');}};
})();
