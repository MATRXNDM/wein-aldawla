// All surface geometry lives in local east/north/up metres. Keep the original
// tileset's clipping collection (it can already contain hand-built city masks).
const AttackWorld = (() => {
  const C=Cesium, V=C.Cartesian3, M=C.Matrix4, R=AttackRules, tau=Math.PI*2;
  const world=p=>V.fromDegrees(p.lon,p.lat,p.h);
  const frame=p=>C.Transforms.eastNorthUpToFixedFrame(world(p));
  const at=(basis,x,y,z)=>M.multiplyByPoint(basis,new V(x,y,z),new V());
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
  // One draw command per site, including the uneven bowl, broken masonry and soot.
  function mesh() {
    const xyz=[],rgb=[];
    function tri(a,b,c,color,light=1) {
      xyz.push(...a,...b,...c);
      for(let i=0;i<3;i++)rgb.push(...color.map(n=>Math.min(255,Math.round(n*light))),255);
    }
    function box(x,y,z,w,l,h,angle,color,tilt=0) {
      const cs=Math.cos(angle),sn=Math.sin(angle),p=[];
      for(let i=0;i<8;i++){
        const a=(i&1?w:-w)*.5,b=(i&2?l:-l)*.5;
        p.push([x+cs*a-sn*b,y+sn*a+cs*b,z+(i&4?h:0)+tilt*a]);
      }
      for(const [a,b,c,d,q] of [[4,5,7,6,1.12],[0,2,3,1,.5],[0,1,5,4,.84],[1,3,7,5,.72],[3,2,6,7,.9],[2,0,4,6,.67]]){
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
    return {tri,box,primitive};
  }
  function crater(s,basis,cut) {
    const m=mesh(),r=s.r,n=32;
    let seed=((s.birth|0)^s.index)>>>0;
    const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
    const scale=cut?1:Math.min(1,2/s.depth),base=cut?0:scale*s.depth+.22;
    const rings=[[0,-s.depth,[14,12,14]],[.28,-s.depth*.92,[23,19,19]],[.56,-s.depth*.60,[37,29,26]],
      [.82,-s.depth*.19,[54,42,35]],[.97,.044*r,[75,59,48]],[1.12,.017*r,[40,34,32]],[1.36,0,[31,28,27]]];
    let previous;
    for(const [k,h,color] of rings) {
      const next=[];
      for(let i=0;i<n;i++){
        const angle=i*tau/n, radius=r*k*(1+(rand()-.5)*(k>1?.19:.053));
        next.push([radius*Math.cos(angle),radius*Math.sin(angle),base+scale*h+.09+k*r*.012*rand()]);
      }
      if(previous)for(let i=0;i<n;i++){
        const j=(i+1)%n;
        m.tri(previous[i],next[i],next[j],color,.77+.31*rand());
        if(previous[i][0]||previous[i][1])m.tri(previous[i],next[j],previous[j],color,.7+.45*rand());
      }
      previous=next;
    }
    for(let i=0;i<Math.min(110,14+r);i++){
      const a=tau*rand(),k=.78+rand()*.43,l=Math.min(6,r*(.04+.14*rand()));
      m.box(Math.cos(a)*k*r,Math.sin(a)*k*r,base+(k<.94?-.03:.014)*r,l,l*(.3+rand()),l*(.28+.7*rand()),
        rand()*tau,rand()>.4?[92,78,67]:[54,50,47],rand()-.5);
    }
    return m.primitive(basis);
  }
  function car(basis){
    const m=mesh();
    m.box(0,0,.27,1.82,4.2,.74,0,[52,47,46]);m.box(0,-.14,1,1.55,2.3,.67,0,[32,34,36],.09);
    for(const x of [-.89,.89])for(const y of [-1.37,1.37])m.box(x,y,.04,.25,.63,.61,0,[17,16,15]);
    return m.primitive(basis);
  }
  function placeCars(v,age){
    const u=Math.min(1,Math.max(0,age/1.85)),r=v.site.r;
    v.wrecks.forEach((car,i)=>{
      const a=i*2.4+v.site.index*1.3, k=r*(.35+u*.86);
      const p=at(v.basis,k*Math.cos(a),k*Math.sin(a),.4+4*u*(1-u)*Math.min(45,5+r*.48));
      car.modelMatrix=C.Transforms.headingPitchRollToFixedFrame(p,new C.HeadingPitchRoll(a+u*5,Math.PI*2*u,Math.PI*(i%2?3:2)*u));
      v.carPos[i]=p;
    });
  }
  function mask(host,basis,r,n=20) {
    if(!host||!C.ClippingPolygonCollection?.isSupported(scene))return null;
    const collection=host.clippingPolygons ||= new C.ClippingPolygonCollection();
    const positions=Array.from({length:n},(_,i)=>at(basis,Math.cos(i*tau/n)*r,Math.sin(i*tau/n)*r,0));
    const polygon=collection.add(new C.ClippingPolygon({positions}));
    return {collection,polygon,host};
  }
  const displayed=new Map();
  let current=null, revision=-1, refresh=0, host=null, globe=null, nextFall=Infinity;
  function dispose(v){
    for(const m of v.masks)if(!m.collection.isDestroyed())m.collection.remove(m.polygon);
    if(v.bowl)scene.primitives.remove(v.bowl);
    for(const car of v.wrecks)scene.primitives.remove(car);
  }
  function clear(){
    for(const v of displayed.values())dispose(v);
    displayed.clear();current=null;revision=-1;nextFall=Infinity;
  }
  function update(record,dt,focus,now) {
    if(current!==record || host!==tiles || globe!==scene.globe){
      clear();current=record;host=tiles;globe=scene.globe;
    }
    if(!record)return;
    if((refresh-=dt)>0 && revision===record.revision && now<nextFall)return;
    refresh=.65;revision=record.revision;nextFall=Infinity;
    // Stream permanent cuts and meshes together, including distant crosshair impacts.
    // No archive eviction or fixed history limit, even on a long flight.
    const visible=new Set(record.nearby(st,18000));
    if(focus)for(const s of record.nearby(focus,10000))visible.add(s);
    for(const [s,v] of displayed)if(!visible.has(s)||s.r!==v.r||v.down!==R.collapsed(s,now)){
      dispose(v);displayed.delete(s);
    }
    const changedMasks=new Map();
    for(const s of visible){
      const down=R.collapsed(s,now);
      if(!down)nextFall=Math.min(nextFall,s.fall);
      if(displayed.has(s))continue;
      const basis=frame(s),masks=[],wrecks=[];
      const v={site:s,r:s.r,basis,masks,wrecks,carPos:[],down};
      if(down){
        try{
          for(const target of [host,globe]){
            const item=mask(target,basis,s.r*.94);
            if(item){masks.push(item);changedMasks.set(item.collection,{v,item});}
          }
          v.bowl=crater(s,basis,masks.length>0||(!host&&!globe));
          for(let i=0;i<s.cars;i++)wrecks.push(car(basis));
          placeCars(v,(now-Math.max(s.birth,s.fall))/1000);
        }catch(error){
          // Don't leak partial cuts and primitives on every subsequent refresh.
          dispose(v);throw error;
        }
      }
      displayed.set(s,v);
    }
    // Cesium 1.122 invalidates its distance texture only on a change in vertex
    // count. A replacement with the same number of sides would leave a stale cut.
    for(const [collection,{v,item}] of changedMasks){
      let count=0;
      for(let i=0;i<collection.length;i++)count+=collection.get(i).length;
      if(count!==collection.totalPositions)continue;
      collection.remove(item.polygon);
      v.masks[v.masks.indexOf(item)]=mask(item.host,v.basis,v.r*.94,21);
    }
  }
  // Pooled soft particles run on flight time, since this scene's Julian clock is paused.
  let sprites=null,used=0;
  const pool=[];
  function sprite(p,size,color,opacity=1,aspect=1) {
    if(!valid(p)||!(size>0)||!Number.isFinite(size)||!(opacity>.003))return;
    sprites ||= scene.primitives.add(new C.BillboardCollection({blendOption:C.BlendOption.TRANSLUCENT}));
    const b=pool[used] ||= sprites.add({image:flameImage(),width:8,height:8,sizeInMeters:true});
    b.show=true;b.position=p;b.height=Math.round(8*aspect);b.scale=size/8;
    b.color=C.Color.fromBytes(color[0],color[1],color[2],Math.round(255*Math.min(1,opacity)));
    used++;
  }
  function endFrame(){
    const firstUnused=used;used=0;
    for(let i=firstUnused;i<pool.length&&pool[i].show;i++)pool[i].show=false;
  }
  function burn(now,time,pos){
    for(const v of displayed.values()){
      const s=v.site, age=(now-s.last)/1000, since=(now-Math.max(s.birth,s.fall))/1000;
      if(v.down&&since<2.1)placeCars(v,since);
      if(age>2400)continue;
      const d=V.distance(pos,world(s));
      if(d>7000 && age>18 || d>2300 && age>130)continue;
      const fade=Math.min(1,(2400-age)/600)/(1+age*.003),r=R.radius(s,now);
      const count=d<2500?9:4;
      for(let i=0;i<count;i++){
        const a=tau*i/count+s.index,k=v.down?.97:.65;
        const x=Math.cos(a)*r*k,y=Math.sin(a)*r*k;
        const flicker=.8+.18*Math.sin(9*time+i*2.1),w=r*.53*flicker;
        sprite(at(v.basis,x,y,w*.47),w,[255,80,12],fade,2.6);
        sprite(at(v.basis,x,y,w*.27),w*.59,[255,207,72],fade,1.8);
        const u=(time*.23+i*.618)%1;
        sprite(at(v.basis,x*.68+u*u*r*1.25,y*.7,r*(.65+u*3.3)),r*(1.1+u*1.7),[48,43,44],fade*(1-u)*.78,1.4);
      }
      for(const p of v.carPos)sprite(p,4.3,[255,108,19],fade,2);
    }
  }
  return {aim,world,geo,groundPoint,surface,at,frame,update,burn,clear,sprite,endFrame};
})();
