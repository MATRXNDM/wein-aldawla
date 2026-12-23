// All surface geometry lives in local east/north/up metres. Keep the original
// tileset's clipping collection (it can already contain hand-built city masks).
const AttackWorld = (() => {
  const C=Cesium, V=C.Cartesian3, M=C.Matrix4, R=AttackRules, tau=Math.PI*2;
  const world=p=>V.fromDegrees(p.lon,p.lat,p.h);
  const frame=p=>C.Transforms.eastNorthUpToFixedFrame(world(p));
  const at=(basis,x,y,z,out)=>localPoint(basis,x,y,z,out);
  const valid=v=>v&&Number.isFinite(v.x)&&Number.isFinite(v.y)&&Number.isFinite(v.z);
  let sampleWarning=false;
  function sampleFailed(error){
    if(!sampleWarning){sampleWarning=true;console.warn('Attack surface unavailable, using fallback',error);}
  }
  function geo(v){
    const c=C.Cartographic.fromCartesian(v);
    return {lon:C.Math.toDegrees(c.longitude),lat:C.Math.toDegrees(c.latitude),h:c.height};
  }
  function surface(p,fallback){
    const c=C.Cartographic.fromDegrees(p.lon,p.lat);
    try{
      const h=tiles?.getHeight?.(c,scene)??scene.globe?.getHeight(c);
      if(Number.isFinite(h)&&h>=-11000&&h<=10000)return h;
    }catch(error){sampleFailed(error);}
    return fallback;
  }
  function aim(){
    const cam=viewer.camera, ray=new C.Ray(cam.positionWC,cam.directionWC);
    // Picking the tiles directly avoids the player model, labels and smoke.
    try{
      const picked=tiles?.pick?.(ray,scene.frameState,new V())||scene.globe?.pick(ray,scene);
      if(valid(picked))return geo(picked);
    }catch(error){sampleFailed(error);}
    const near=Number.isFinite(ground)?ground:0, e=C.Ellipsoid.WGS84.radii;
    let p,h=near;
    for(let i=0;i<3;i++) {
      const hit=C.IntersectionTests.rayEllipsoid(ray,new C.Ellipsoid(e.x+h,e.y+h,e.z+h));
      if(!hit)return null;
      p=geo(C.Ray.getPoint(ray,hit.start));p.h=h;
      const next=surface(p,h);
      if(Math.abs(h-next)<.5)break;
      h=next;
    }
    return p;
  }
  function groundPoint(p,r) {
    // Roof hits need a foundation height. Sample outside the footprint, before clipping.
    const samples=[p.h];
    if(tiles||scene.globe)for(let j=0;j<6;j++){
      const q=R.offset(p,Math.cos(j*tau/6)*r,Math.sin(j*tau/6)*r);
      const h=surface(q,null);if(h!==null&&Math.abs(h-p.h)<450)samples.push(h);
    }
    samples.sort((a,b)=>a-b);
    return {...p,h:samples[Math.floor((samples.length-1)*.25)]};
  }
  const touch=typeof matchMedia==='function'&&matchMedia('(pointer: coarse)').matches;
  const budget=touch?{sites:72,cuts:5,hot:2,smoke:9,cars:3}:{sites:144,cuts:10,hot:3,smoke:18,cars:6};
  const scratch=new V();
  function localPoint(basis,x,y,z,out=new V()){
    scratch.x=x;scratch.y=y;scratch.z=z;return M.multiplyByPoint(basis,scratch,out);
  }
  // A page of craters shares one local frame, vertex buffer and draw command.
  // Cache unchanged pages. Only freshly displaced cars have a moving primitive.
  function mesh() {
    const xyz=[],rgb=[];
    function vertex(p,color,light){
      xyz.push(p[0],p[1],p[2]);
      const c=p[3]||color,k=light*(p[4]??1);
      rgb.push(Math.min(255,c[0]*k),Math.min(255,c[1]*k),Math.min(255,c[2]*k),255);
    }
    function tri(a,b,c,color,light=1) {
      vertex(a,color,light);vertex(b,color,light);vertex(c,color,light);
    }
    // Reproject cached local vertices only on a page change. The cost of
    // changing a single crater no longer includes tessellating all its neighbours.
    function append(other,matrix){
      const p=other.xyz;
      for(let i=0;i<p.length;i+=3){
        const x=p[i],y=p[i+1],z=p[i+2];
        xyz.push(matrix[0]*x+matrix[4]*y+matrix[8]*z+matrix[12],
          matrix[1]*x+matrix[5]*y+matrix[9]*z+matrix[13],
          matrix[2]*x+matrix[6]*y+matrix[10]*z+matrix[14]);
      }
      rgb.push(...other.rgb);
    }
    function box(x,y,z,w,l,h,angle,color,tilt=0) {
      const cs=Math.cos(angle),sn=Math.sin(angle),p=[];
      for(let i=0;i<8;i++){
        const a=(i&1?w:-w)*.5,b=(i&2?l:-l)*.5;
        p.push([x+cs*a-sn*b,y+sn*a+cs*b,z+(i&4?h:0)+tilt*a]);
      }
      for(const [a,b,c,d,q] of [[4,5,7,6,1.12],[0,1,5,4,.84],[1,3,7,5,.72],[3,2,6,7,.9],[2,0,4,6,.67]]){
        tri(p[a],p[b],p[c],color,q);tri(p[c],p[d],p[a],color,q);
      }
    }
    function primitive(matrix) {
      const values=new Float64Array(xyz);
      const geometry=new C.Geometry({attributes:{
        position:new C.GeometryAttribute({componentDatatype:C.ComponentDatatype.DOUBLE,componentsPerAttribute:3,values}),
        color:new C.GeometryAttribute({componentDatatype:C.ComponentDatatype.UNSIGNED_BYTE,componentsPerAttribute:4,normalize:true,values:new Uint8Array(rgb)})},
        primitiveType:C.PrimitiveType.TRIANGLES,boundingSphere:C.BoundingSphere.fromVertices(values)});
      return scene.primitives.add(new C.Primitive({geometryInstances:new C.GeometryInstance({geometry}),
        modelMatrix:matrix,appearance:new C.PerInstanceColorAppearance({flat:true,translucent:false,closed:false}),
        asynchronous:false,allowPicking:false,compressVertices:false,shadows:C.ShadowMode.DISABLED}));
    }
    return {tri,box,primitive,append,xyz,rgb};
  }
  function crater(m,v) {
    const s=v.site,r=v.r,cut=v.masks.length>0,detail=v.detail,n=detail?26:18;
    let seed=((s.birth|0)^Math.imul(s.index+1,2654435761))>>>0;
    const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
    // A flat, raised scorch decal on intact terrain. Only excavate where
    // the corresponding tile actually has a cut, to avoid floating rims.
    const rings=detail?[[0,cut?-v.depth:0,[15,13,14]],[.37,cut?-v.depth*.82:.01,[33,28,27]],
      [.66,cut?-v.depth*.24:.02,[61,48,43]],[.78,.012*r,[91,74,60]],
      [.94,.062*r,[112,94,75]],[1.08,.022*r,[50,44,40]],[1.3,0,[39,36,34]]]:
      [[0,0,[17,15,15]],[.42,.006*r,[31,27,26]],[.7,.012*r,[62,51,45]],[.92,.045*r,[104,87,70]],[1.06,.018*r,[52,46,42]],[1.27,0,[43,39,36]]];
    let previous;
    for(const [k,h,color] of rings){
      const next=[];
      for(let i=0;i<n;i++){
        const angle=i*tau/n,radius=r*k*(1+(rand()-.5)*(k>1.2?.21:.094));
        next.push([radius*Math.cos(angle),radius*Math.sin(angle),h+.09+k*r*(k===.94?.042:.009)*rand(),color,.73+.54*rand()]);
      }
      if(previous)for(let i=0;i<n;i++){
        const j=(i+1)%n;
        m.tri(previous[i],next[i],next[j],color,.87+.22*rand());
        if(previous[i][0]||previous[i][1])m.tri(previous[i],next[j],previous[j],color,.85+.25*rand());
      }
      previous=next;
    }
    if(!detail)return;
    // Broken slabs and ash streaks, baked into the rim rather than separate models.
    for(let i=0;i<28;i++){
      const a=tau*rand(),k=.9+rand()*.58,l=Math.min(5,r*(.038+.15*rand()));
      const x=Math.cos(a)*k*r,y=Math.sin(a)*k*r;
      if(i<9)m.box(x,y,k<1.02?.048*r:.011*r,l,l*(.27+.6*rand()),l*(.25+.55*rand()),
        rand()*tau,rand()>.4?[132,117,97]:[74,67,61],(rand()-.5)*.92);
      else{
        const top=[x+l*.1,y-l*.17,.04+l*.65],a=[x-l*.55,y,.06],b=[x+l*.47,y+l*.42,.06],c=[x+l*.23,y-l*.58,.06];
        m.tri(a,top,b,[94,81,69]);m.tri(b,top,c,[62,54,48]);m.tri(c,top,a,[123,106,87]);
      }
    }
    if(v.settled)for(let i=0;i<Math.min(4,s.cars);i++){
      const a=i*2.4+s.index*1.3,k=r*1.21,x=k*Math.cos(a),y=k*Math.sin(a);
      m.box(x,y,.18,1.82,4.2,.74,a+5,[48,43,43],.1);m.box(x,y,.88,1.55,2.3,.62,a+5,[30,32,33],.1);
    }
  }
  const cars=[],pages=new Map(),displayed=new Map(),fires=[],airborne=[],slots=[];
  let current=null,refresh=0,host=null,globe=null;
  function car(basis){
    const m=mesh();
    m.box(0,0,.27,1.82,4.2,.74,0,[52,47,46]);m.box(0,-.14,1,1.55,2.3,.67,0,[32,34,36],.09);
    for(const x of [-.89,.89])for(const y of [-1.37,1.37])m.box(x,y,.04,.25,.63,.61,0,[17,16,15]);
    return m.primitive(basis);
  }
  const carPoint=new V(),hpr=new C.HeadingPitchRoll();
  function animateCars(now){
    let used=0;
    for(const v of airborne){
      const s=v.site,u=Math.max(0,(now-Math.max(s.birth,s.fall))/1850);
      if(u>=1)continue;
      for(let i=0;i<s.cars&&used<budget.cars;i++){
        const a=i*2.4+s.index*1.3,k=v.r*(.35+u*.86);
        const p=localPoint(v.basis,k*Math.cos(a),k*Math.sin(a),.4+4*u*(1-u)*Math.min(45,5+v.r*.48),carPoint);
        const body=cars[used++] ||= car(v.basis);
        hpr.heading=a+u*5;hpr.pitch=tau*u;hpr.roll=Math.PI*(i%2?3:2)*u;
        body.show=true;body.modelMatrix=C.Transforms.headingPitchRollToFixedFrame(p,hpr,undefined,undefined,body.modelMatrix);
        sprite(p,4,[255,122,35],.86,1.8,'flame');
      }
    }
    for(;used<cars.length;used++)cars[used].show=false;
  }
  // Cesium 1.122 normally allocates a 4096² distance field even for tiny
  // local masks. Limit the first allocation of attack-owned collections only.
  function newCuts(){
    const K=C.ClippingPolygonCollection,collection=new K();
    if(C.VERSION==='1.122'&&typeof K.getClippingDistanceTextureResolution==='function'){
      const update=collection.update;
      collection.update=function(state){
        const get=K.getClippingDistanceTextureResolution;
        K.getClippingDistanceTextureResolution=(c,out)=>{
          const r=get(c,out);
          if(c===this)r.x=r.y=Math.min(r.x,r.y,touch?512:1024);
          return r;
        };
        try{return update.call(this,state);}
        finally{K.getClippingDistanceTextureResolution=get;if(this.signedDistanceTexture)delete this.update;}
      };
    }
    return collection;
  }
  // Cesium 1.122 rebuilds the rectangle of every polygon AND every tile, for
  // each visible tile, on each frame (60 ms with ten craters in a real city).
  // Both are constant, so remember them. Same answers, no repeated geometry.
  const quick=new WeakSet(),polygonRects=new WeakMap(),tileRects=new WeakMap(),overlap=new C.Rectangle();
  function tileRect(volume,ellipsoid){
    const sphere=volume.boundingSphere,c=sphere?.center;
    let e=tileRects.get(volume);
    // A moved tileset updates its volumes in place.
    if(e&&c&&V.equals(e.center,c)&&e.radius===sphere.radius)return e.rect;
    let rect=volume.rectangle&&C.Rectangle.clone(volume.rectangle);
    const corners=!rect&&volume.boundingVolume?.computeCorners?.();
    if(corners)rect=C.Rectangle.fromCartesianArray(corners,ellipsoid);
    rect ||= C.Rectangle.fromBoundingSphere(sphere,ellipsoid);
    if(c)tileRects.set(volume,{rect,center:V.clone(c),radius:sphere.radius});
    return rect;
  }
  function quicken(collection){
    if(quick.has(collection))return;
    quick.add(collection);
    const original=collection.computeIntersectionWithBoundingVolume;
    if(C.VERSION!=='1.122'||typeof original!=='function')return;
    collection.computeIntersectionWithBoundingVolume=function(volume,ellipsoid){
      if(this.inverse)return original.call(this,volume,ellipsoid);
      const rect=tileRect(volume,ellipsoid);
      for(let i=0;i<this.length;i++){
        const polygon=this.get(i);
        let area=polygonRects.get(polygon);
        if(!area)polygonRects.set(polygon,area=polygon.computeRectangle());
        if(C.Rectangle.simpleIntersection(rect,area,overlap))return C.Intersect.INTERSECTING;
      }
      return C.Intersect.OUTSIDE;
    };
  }
  function mask(target,v,n=12) {
    const collection=target.clippingPolygons ||= newCuts(),r=v.r*1.02;
    quicken(collection);
    const positions=Array.from({length:n},(_,i)=>at(v.basis,Math.cos(i*tau/n)*r,Math.sin(i*tau/n)*r,0));
    return {collection,polygon:collection.add(new C.ClippingPolygon({positions})),target};
  }
  function unmask(v){
    for(const m of v.masks)if(!m.collection.isDestroyed())m.collection.remove(m.polygon);
    v.masks.length=0;
  }
  function clear(){
    for(const v of displayed.values())unmask(v);
    for(const page of pages.values())scene.primitives.remove(page.body);
    for(const body of cars)body.show=false;
    pages.clear();displayed.clear();fires.length=airborne.length=slots.length=0;current=null;refresh=0;
    endFrame();
  }
  function bake(groups){
    for(const [id,page] of pages)if(!groups.has(id)){scene.primitives.remove(page.body);pages.delete(id);}
    for(const [id,items] of groups){
      const prev=pages.get(id);
      const key=items.map(v=>v.key).join(',');
      if(prev?.key===key)continue;
      const basis=items[0].basis,inv=M.inverseTransformation(basis,new M()),m=mesh();
      for(const v of items){
        if(v.cachedKey!==v.key){
          v.mesh=mesh();crater(v.mesh,v);v.cachedKey=v.key;
        }
        m.append(v.mesh,M.multiply(inv,v.basis,new M()));
      }
      const body=m.primitive(basis);
      if(prev)scene.primitives.remove(prev.body);
      pages.set(id,{body,key});
    }
  }
  function update(record,dt,focus,now) {
    if(current!==record || host!==tiles || globe!==scene.globe){
      clear();current=record;host=tiles;globe=scene.globe;
    }
    if(!record||(refresh-=dt)>0)return;
    refresh=touch?.5:.42;
    const visible=new Set(record.nearby(st,18000));
    if(focus)for(const s of record.nearby(focus,10000))visible.add(s);
    const pos=viewer.camera.positionWC||world(st),ranked=[];
    for(const s of visible){
      const v=displayed.get(s)||{site:s,center:world(s),masks:[],r:s.r,depth:s.depth};
      v.d=V.distance(pos,v.center);
      // Hysteresis prevents cuts swapping on every small camera movement.
      // Wide craters fill more of the view, so they earn detail from further off.
      v.rank=v.d*(v.masks.length?.83:1)/Math.max(1,s.r/30);
      // A distant crosshair hit remains visible without evicting nearby cuts.
      if(s===focus&&now-s.last<2500)v.rank=Math.min(v.rank,2600);
      ranked.push(v);
    }
    ranked.sort((a,b)=>a.rank-b.rank||a.site.index-b.site.index);
    if(ranked.length>budget.sites)ranked.length=budget.sites;
    const keep=new Set(ranked);
    for(const [s,v] of displayed)if(!keep.has(v)){unmask(v);slots[v.slot]=null;displayed.delete(s);}
    const groups=new Map(),changed=new Map();
    fires.length=airborne.length=0;
    let cuts=0;
    const clipping=(host||globe)&&C.ClippingPolygonCollection?.isSupported(scene);
    for(const v of ranked){
      const s=v.site,age=(now-s.last)*.001;
      if(!v.basis){
        v.basis=frame(s);
        const free=slots.indexOf(null);
        v.slot=free<0?slots.length:free;slots[v.slot]=v;
        displayed.set(s,v);
      }
      v.down=R.collapsed(s,now);
      if(age<2400&&v.d<2600&&fires.length<budget.smoke)fires.push(v);
      if(!v.down)continue;
      const detail=v.d<2600&&cuts<budget.cuts;
      if(detail)cuts++;
      v.detail=detail;
      v.settled=now-Math.max(s.birth,s.fall)>=1850;
      if(detail&&!v.settled)airborne.push(v);
      // Coalesce tiny repeat hits until the shooter moves on.
      const resize=v.r!==s.r&&(s.r>v.r*1.14||age>2&&(s===focus||now-(focus?.last||0)>2000||age>15));
      if(resize||!detail)unmask(v);
      if(resize){v.r=s.r;v.depth=s.depth;}
      if(detail&&clipping&&!v.masks.length){
        try{
          for(const target of [host,globe])if(target){
            const item=mask(target,v);v.masks.push(item);changed.set(item.collection,{v,item});
          }
        }catch(error){unmask(v);throw error;}
      }
      // Use dense, stable slots even if saved sites are thousands of indices apart.
      v.key=[s.index,v.r,+detail,v.masks.length,detail&&v.settled?s.cars:0].join('/');
      const id=v.slot>>3;
      if(!groups.has(id))groups.set(id,[]);
      groups.get(id).push(v);
    }
    // Equal vertex counts do not invalidate Cesium 1.122's distance texture.
    for(const [collection,{v,item}] of changed){
      let count=0;for(let i=0;i<collection.length;i++)count+=collection.get(i).length;
      if(count!==collection.totalPositions)continue;
      const next=mask(item.target,v,item.polygon.length===12?13:12);
      collection.remove(item.polygon);v.masks[v.masks.indexOf(item)]=next;
    }
    for(const items of groups.values())items.sort((a,b)=>a.slot-b.slot);
    try{bake(groups);}catch(error){clear();throw error;}
  }
  // Paint small texture masks once. Noise stays fixed in the texture, so
  // flicker comes from the flow rather than random per-frame pixel changes.
  const textures=new Map();
  function texture(kind){
    if(textures.has(kind))return textures.get(kind);
    const canvas=document.createElement('canvas');
    if(!canvas.getContext)return flameImage();
    const n=canvas.width=canvas.height=80,g=canvas.getContext('2d'),img=g.createImageData(n,n);
    let seed=1235;
    const grid=Float32Array.from({length:1024},()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296));
    const pick=(x,y)=>grid[(x&31)+((y&31)<<5)],mix=(a,b,t)=>a+(b-a)*t;
    function noise(x,y){
      const i=Math.floor(x),j=Math.floor(y),u=x-i,v=y-j;
      return mix(mix(pick(i,j),pick(i+1,j),u),mix(pick(i,j+1),pick(i+1,j+1),u),v);
    }
    const clamp=x=>Math.max(0,Math.min(1,x));
    for(let j=0;j<n;j++)for(let i=0;i<n;i++){
      const x=(i+.5)*2/n-1,y=(j+.5)*2/n-1,h=(1-y)*.5,r=Math.hypot(x,y);
      const f=.55*noise(x*3,y*3)+.3*noise(x*8,y*8)+.15*noise(x*17,y*17);
      let a,shade=1;
      if(kind==='smoke'){
        a=clamp((.64+f*.47-r)*3.4)*clamp((1-r)*5)*(.48+.52*f);
        shade=.54+.46*f-.19*y-.09*x;
      }else if(kind==='flame'){
        const wave=x+.38*h*Math.sin(9*h)+.55*h*(f-.5),width=.09+.7*(1-h)**.78;
        a=clamp(1-Math.abs(wave)/width+.82*(f-.5))*clamp((1-h)*4)*clamp(h*7)*clamp((1-Math.abs(x))*5);
        shade=.86+.14*f;
      }else if(kind==='chip'){
        a=clamp((.6+.55*f-Math.abs(x+.36*y)-.43*Math.abs(y))*8)*clamp((1-r)*6);
        shade=y<-.15?.98:.58;
      }else a=clamp(1-r)**2;
      const o=(j*n+i)*4;
      img.data[o]=img.data[o+1]=img.data[o+2]=255*shade;img.data[o+3]=255*a;
    }
    g.putImageData(img,0,0);textures.set(kind,canvas);return canvas;
  }
  function collection(layer){
    const list=new C.BillboardCollection({blendOption:C.BlendOption.TRANSLUCENT});
    // Cesium's translucent billboards write depth, so overlapping puffs punch
    // hard-edged holes in each other. Change only these draw commands after
    // Cesium builds them. Never mutate the shared render-state cache.
    // Pure additive flames wash out to pale pink over daylight ground: the
    // flame body covers what is behind it, and only the glow adds light.
    if(C.RenderState?.fromCache){
      const update=list.update;
      let state;
      list.update=function(frameState){
        const start=frameState.commandList.length;
        update.call(this,frameState);
        if(!frameState.passes.render||frameState.passes.pick)return;
        for(let i=start;i<frameState.commandList.length;i++){
          const cmd=frameState.commandList[i];if(cmd.owner!==this)continue;
          state ||= C.RenderState.fromCache({depthTest:{enabled:true},depthMask:false,
            blending:layer==='glow'?C.BlendingState.ADDITIVE_BLEND:C.BlendingState.ALPHA_BLEND});
          // The OIT pass replaces blending. Submit light with depth testing
          // after opaque scenery, before the translucent smoke pass.
          cmd.renderState=state;if(layer!=='smoke')cmd.pass=C.Pass.OPAQUE;
        }
      };
    }
    return scene.primitives.add(list);
  }
  const layers={};
  // Draw order is creation order: flame bodies, light on top, then smoke.
  function layerOf(name){
    if(!layers.flame)for(const k of ['flame','glow','smoke'])layers[k]=collection(k);
    return layers[name];
  }
  const pools={},limits=touch?{flame:48,core:34,glow:44,smoke:72,chip:12}:{flame:86,core:60,glow:80,smoke:144,chip:28};
  for(const kind of Object.keys(limits))pools[kind]={items:[],used:0,previous:0,tint:new C.Color()};
  function sprite(p,size,color,opacity=1,aspect=1,kind='glow',angle=0) {
    const pool=pools[kind];
    if(pool.used>=limits[kind]||!valid(p)||!(size>0)||!Number.isFinite(size)||!(opacity>.003))return;
    let b=pool.items[pool.used];
    if(!b){
      const layer=kind==='chip'?'smoke':kind==='core'?'glow':kind,list=layerOf(layer);
      b=list.add({image:texture(kind==='core'?'flame':kind),imageId:'attack-'+(kind==='core'?'flame':kind),width:16,height:16,sizeInMeters:true});
      pool.items.push(b);
    }
    b.show=true;b.position=p;b.height=Math.round(16*aspect);b.scale=size/16;b.rotation=angle;
    b.color=C.Color.fromBytes(color[0],color[1],color[2],Math.round(255*Math.min(1,opacity)),pool.tint);
    pool.used++;
  }
  const allPools=Object.values(pools);
  function endFrame(){
    for(const pool of allPools){
      for(let i=pool.used;i<pool.previous;i++)pool.items[i].show=false;
      pool.previous=pool.used;pool.used=0;
    }
  }
  const ash=[93,87,83],hot=[255,112,21],core=[255,218,106],spark=[255,166,48],point=new V();
  function burn(now,time){
    animateCars(now);
    let hotCount=0;
    for(const v of fires){
      const s=v.site,age=Math.max(0,(now-s.last)*.001),r=R.radius(s,now);
      const fade=Math.min(1,(2400-age)/600)/(1+age*.006),near=v.d<900&&hotCount<budget.hot;
      if(!near&&age>340)continue;
      const at=(x,y,z)=>localPoint(v.basis,x,y,z,point);
      if(near){
        hotCount++;
        for(let i=0;i<(touch?3:5);i++){
          const a=i*2.4+s.index,k=v.down?.89:.58,x=Math.cos(a)*r*k,y=Math.sin(a)*r*k;
          const flicker=.91+.17*Math.sin(time*9+i*2)+.12*Math.sin(time*17-i*3),w=r*(.42+.14*Math.cos(i*7))*flicker;
          sprite(at(x,y,w*1.22),w*1.55,hot,fade*.98,1.95,'flame',-.14+.17*Math.sin(i+time*5));
          sprite(at(x,y,w*1.02),w*1.05,core,fade*.72,1.9,'core',-.1+.17*Math.sin(i+time*5));
          sprite(at(x,y,w*.55),w*.94,core,fade*.9,1.1,'core',.13*Math.sin(i+time*8));
          sprite(at(x,y,.3*w),w*2.6,hot,.49*fade);
          const e=(time*.76+i*.39)%1;
          sprite(at(x+e*r*.38,y+r*.13*Math.sin(5*e+i),w+e*r),.065*r,spark,fade*(1-e),2.2);
        }
      }
      const count=near?(touch?4:7):1;
      for(let i=0;i<count;i++){
        const u=near?(time*.17+i/count+s.index*.23)%1:.42+.085*Math.sin(time*.65+s.index);
        const scale=near?1.08+1.35*u:1.85;
        const opacity=near?Math.min(1,6*u)*(1-u)*.91:.44;
        sprite(at((1.55*u*u+.14*Math.sin(i+time*.83))*r,r*.19*Math.sin(i*3+s.index+u*4),r*(.55+3.4*u)),
          r*scale,ash,fade*opacity,near?1.18:1.95,'smoke',-.3+.21*Math.sin(u*4+s.index+i));
      }
    }
  }
  return {aim,world,geo,groundPoint,surface,at,frame,update,burn,clear,sprite,endFrame,touch};
})();
