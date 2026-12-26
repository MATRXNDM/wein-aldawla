// Where shots land and what burns there. The damage itself is part of the city
// mesh (attack-damage.js); this file aims past what has already fallen, picks the
// sites worth showing, and draws fire, smoke and thrown cars around them.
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
  // The tiles still hold the intact city, so the aim ray and height checks have
  // to know which parts of it are already down.
  let ruins=[],nukes=[],nukeViews=[],pending=[];
  const down=(p,slack=1)=>{
    for(const s of ruins)if(p.h>s.h+7+slack&&R.distance(s,p)<s.r*.84)return s;
    return null;
  };
  // Cesium 1.122 answers a ray with the first tile that has any hit, ordered by
  // bounding sphere, so a coarse tile behind (or far below) can beat the wall in
  // front. Test the tiles' boxes, nearest first, and keep the nearest surface.
  const boxPoint=new V(),boxRay=new V(),hitPoint=new V(),candidates=[];
  function enter(ray,box){
    const o=V.subtract(ray.origin,box.center,boxPoint),d=ray.direction,h=box.halfAxes;
    let near=0,far=Infinity;
    for(let k=0;k<9;k+=3){
      const l=h[k]*h[k]+h[k+1]*h[k+1]+h[k+2]*h[k+2];
      const a=(o.x*h[k]+o.y*h[k+1]+o.z*h[k+2])/l,b=(d.x*h[k]+d.y*h[k+1]+d.z*h[k+2])/l;
      if(Math.abs(b)<1e-12){if(Math.abs(a)>1)return -1;continue;}
      const t=(-1-a)/b,u=(1-a)/b;
      near=Math.max(near,Math.min(t,u));far=Math.min(far,Math.max(t,u));
      if(near>far)return -1;
    }
    return near;
  }
  // Cesium's own ray test turns every corner of every triangle into world space, for every ray:
  // measuring the ground for one bomb (1,024 rays) took seconds of picture time. Keep a tile's
  // triangles once, unpacked, and move the ray to them instead. Null = let Cesium do it.
  const soups=new Map(),soupLimit=(typeof matchMedia==='function'&&matchMedia('(pointer: coarse)').matches?12:48)*1048576;let soupBytes=0;
  const inside={o:new V(),d:new V()};
  function unpack(content){
    const model=content._model,graph=model?._sceneGraph,D=C.ComponentDatatype;
    if(!model?._ready||!graph?._runtimeNodes||!C.ModelUtility?.getAttributeBySemantic)return undefined;
    const parts=[];let bytes=0;
    for(const node of graph._runtimeNodes){
      if(node.node.instances)return null;
      const matrix=M.multiplyTransformation(graph.computedModelMatrix,node.computedTransform,new M()),back=M.inverse(matrix,new M());
      const side=C.Matrix3.determinant(M.getMatrix3(matrix,new C.Matrix3()))<0?-1:1;
      for(const {primitive:g} of node.runtimePrimitives){
        const a=C.ModelUtility.getAttributeBySemantic(g,C.VertexAttributeSemantic.POSITION),q=a?.quantization;
        if(!g.indices||!a||q?.octEncoded||q&&a.normalized||C.AttributeType.getNumberOfComponents(q?q.type:a.type)!==3||g.primitiveType!==undefined&&g.primitiveType!==4)return null;
        let list=g.indices.typedArray;
        if(!list){
          const type=g.indices.indexDatatype,Kind=type===5121?Uint8Array:type===5123?Uint16Array:Uint32Array;if(!g.indices.buffer)return null;
          list=new Kind(g.indices.count);g.indices.buffer.getBufferData(list);
        }
        const type=q?q.componentDatatype:a.componentDatatype,size=D.getSizeInBytes(type),n=a.count;let from=a.typedArray,step=3,start=0;
        if(!from){
          if(!a.buffer)return null;
          const mixed=a.byteStride!==undefined&&a.byteStride!==null&&a.byteStride!==3*size;if(mixed){step=a.byteStride/size;start=a.byteOffset/size;}
          from=D.createTypedArray(type,n*step);a.buffer.getBufferData(from,mixed?0:a.byteOffset,0,n*step);
        }
        const xyz=new Float32Array(n*3),k=q?.quantizedVolumeStepSize,o=q?.quantizedVolumeOffset;
        for(let i=0,j=start,w=0;i<n;i++,j+=step,w+=3){
          if(k){xyz[w]=from[j]*k.x+o.x;xyz[w+1]=from[j+1]*k.y+o.y;xyz[w+2]=from[j+2]*k.z+o.z;}
          else{xyz[w]=from[j];xyz[w+1]=from[j+1];xyz[w+2]=from[j+2];}
        }
        bytes+=xyz.byteLength+list.byteLength;parts.push({back,side,xyz,list});
      }
    }
    return {parts,bytes};
  }
  function strike(content,ray,out){
    let soup=soups.get(content);
    if(soup===undefined){
      try{soup=unpack(content);}catch(_){soup=null;}
      if(soup===undefined)return undefined;
      soups.set(content,soup);soupBytes+=soup?.bytes||0;
      for(const [old,x] of soups){if(soupBytes<=soupLimit&&soups.size<400||old===content)break;soups.delete(old);soupBytes-=x?.bytes||0;}
    }else{soups.delete(content);soups.set(content,soup);}   // newest last
    if(!soup)return content.pick(ray,scene.frameState,out);
    let best=Infinity;
    for(const {back,side,xyz,list} of soup.parts){
      const o=M.multiplyByPoint(back,ray.origin,inside.o),d=M.multiplyByPointAsVector(back,ray.direction,inside.d);
      const ox=o.x,oy=o.y,oz=o.z,dx=d.x*side,dy=d.y*side,dz=d.z*side;
      for(let i=0;i+2<list.length;i+=3){
        const a=list[i]*3,b=list[i+1]*3,c=list[i+2]*3,x=xyz[a],y=xyz[a+1],z=xyz[a+2];
        const ax=xyz[b]-x,ay=xyz[b+1]-y,az=xyz[b+2]-z,bx=xyz[c]-x,by=xyz[c+1]-y,bz=xyz[c+2]-z;
        const px=dy*bz-dz*by,py=dz*bx-dx*bz,pz=dx*by-dy*bx,det=ax*px+ay*py+az*pz;
        if(det<1e-9)continue;
        const tx=ox-x,ty=oy-y,tz=oz-z,u=tx*px+ty*py+tz*pz;if(u<0||u>det)continue;
        const qx=ty*az-tz*ay,qy=tz*ax-tx*az,qz=tx*ay-ty*ax,v=dx*qx+dy*qy+dz*qz;if(v<0||u+v>det)continue;
        const t=(bx*qx+by*qy+bz*qz)/det*side;if(t>=0&&t<best)best=t;
      }
    }
    return best<Infinity?C.Ray.getPoint(ray,best,out):undefined;
  }
  let hitError=0;   // how coarse the tile was that answered, in metres
  function nearest(ray,limit=Infinity){
    const list=tiles?._selectedTiles;
    if(!list)return null;
    candidates.length=0;
    for(const tile of list){
      const box=tile.contentBoundingVolume?.boundingVolume;
      if(!tile.content?.pick)continue;
      const near=box?.halfAxes?enter(ray,box):0;
      if(near>=0)candidates.push({tile,near});
    }
    candidates.sort((a,b)=>a.near-b.near);
    let best=null,range=limit;
    for(const {tile,near} of candidates){
      if(near>range)break;
      const p=strike(tile.content,ray,hitPoint);
      if(!valid(p))continue;
      const d=V.distance(p,ray.origin);
      if(d<range){range=d;hitError=tile.geometricError||0;best=V.clone(p,best||new V());}
    }
    return best;
  }
  const dropRay=new C.Ray();
  function height(p){
    if(!tiles?._selectedTiles)return tiles?.getHeight?.(C.Cartographic.fromDegrees(p.lon,p.lat),scene);
    // Start just above the tallest towers near this place, not in orbit.
    dropRay.origin=V.fromDegrees(p.lon,p.lat,(Number.isFinite(p.h)?p.h:0)+1100,undefined,dropRay.origin);
    V.negate(C.Ellipsoid.WGS84.geodeticSurfaceNormal(dropRay.origin,dropRay.direction),dropRay.direction);
    const hit=nearest(dropRay);
    return hit?C.Cartographic.fromCartesian(hit).height:undefined;
  }
  function surface(p,fallback){
    try{
      let h=height(p)??scene.globe?.getHeight(C.Cartographic.fromDegrees(p.lon,p.lat));
      if(Number.isFinite(h)&&h>=-11000&&h<=10000){
        if(nukes.length)h=AttackNuke.standing(nukes,p,h,Date.now());
        for(let s;(s=down({...p,h},0));)h=s.h+2;
        return h;
      }
    }catch(error){sampleFailed(error);}
    return fallback;
  }
  function pick(ray){
    const hit=(tiles?._selectedTiles?nearest(ray):tiles?.pick?.(ray,scene.frameState,new V()))||scene.globe?.pick(ray,scene);
    return valid(hit)?hit:null;
  }
  // A shot into a flattened district meets the old, invisible buildings first. Walk on
  // along the ray to the wreckage, or out of the far side and look again from there.
  function wreck(hit,p,direction){
    const now=Date.now(),stand=AttackNuke.standing(nukes,p,p.h,now);
    if(p.h-stand<4)return {...p,h:Math.min(p.h,stand)};
    const q=V.clone(hit);
    for(let i=0;i<400;i++){
      const step=9+i*.12;
      q.x+=direction.x*step;q.y+=direction.y*step;q.z+=direction.z*step;
      const g=geo(q),h=AttackNuke.rough(nukes,g,now);
      if(h===null)return {through:q};
      if(g.h<=h)return {...g,h};
    }
    return undefined;
  }
  function aim(){
    const cam=viewer.camera, ray=new C.Ray(cam.positionWC,cam.directionWC);
    // Picking the tiles directly avoids the player model, labels and smoke.
    try{
      let from=ray;
      for(let i=0;i<5;i++){
        const hit=pick(from);
        if(!hit)break;
        const p=geo(hit);
        if(nukes.length){
          const on=wreck(hit,p,from.direction);
          if(on===undefined)break;
          if(on&&on!==p){if(on.through){from=new C.Ray(on.through,ray.direction);continue;}return on;}
        }
        const gone=down(p);
        if(!gone)return p;
        // Follow the shot through the missing storeys to the rubble or out the back.
        const basis=frame(gone),inv=M.inverseTransformation(basis,new M());
        const o=M.multiplyByPoint(inv,hit,new V()),d=M.multiplyByPointAsVector(inv,ray.direction,new V());
        const level=2-o.z,t=d.z<-.02?level/d.z:Infinity;
        const a=d.x*d.x+d.y*d.y,b=o.x*d.x+o.y*d.y,c=o.x*o.x+o.y*o.y-gone.r*gone.r*.72;
        const exit=a>1e-6?(-b+Math.sqrt(Math.max(0,b*b-a*c)))/a:Infinity;
        if(t>0&&t<=exit)return geo(V.add(hit,V.multiplyByScalar(ray.direction,t,new V()),new V()));
        if(!Number.isFinite(exit))break;
        from=new C.Ray(V.add(hit,V.multiplyByScalar(ray.direction,exit+1,new V()),new V()),ray.direction);
      }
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
  // Street level around a hit. A tower block can be 80 m wide, so look past its
  // roof and take the low end of the samples. Each sample is a ray through the
  // city (milliseconds), so take one per frame while the missile is on its way.
  const streets=new Map(),jobs=[],around=[[45,0],[105,1],[45,2.1],[105,3.1],[45,4.2],[105,5.2],[75,.5]];
  function groundPoint(p) {
    const key=Math.round(p.lat*1800)+'/'+Math.round(p.lon*1400);
    let street=streets.get(key);
    if(!street){
      if(streets.size>400)streets.clear();
      streets.set(key,street={p:{...p},samples:[p.h],next:0});
      if(tiles?._selectedTiles)jobs.push(street);else while(survey(street));
    }
    const list=[...street.samples];
    if(street.next<4&&Number.isFinite(ground)&&ground>p.h-900)list.push(ground);
    list.sort((a,b)=>a-b);
    return {...p,base:Math.min(p.h,list[list.length>5?1:0])};
  }
  function survey(street){
    const at=around[street.next++];if(!at)return false;
    const q=R.offset(street.p,Math.cos(at[1])*at[0],Math.sin(at[1])*at[0]),h=surface(q,null);
    if(h!==null&&h>street.p.h-700&&h<street.p.h+300)street.samples.push(h);
    return street.next<around.length;
  }
  const touch=typeof matchMedia==='function'&&matchMedia('(pointer: coarse)').matches;
  const budget=touch?{hot:3,smoke:8,cars:3}:{hot:6,smoke:16,cars:6};
  const scratch=new V();
  function localPoint(basis,x,y,z,out=new V()){
    scratch.x=x;scratch.y=y;scratch.z=z;return M.multiplyByPoint(basis,scratch,out);
  }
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
    // A body of revolution along x. rings: [x, radius, colour of the band that follows].
    function turn(rings,sides=18){
      for(let k=0;k<rings.length-1;k++){
        const [x0,r0,color]=rings[k],[x1,r1]=rings[k+1];
        for(let i=0;i<sides;i++){
          const a=i/sides*tau,b=(i+1)/sides*tau,lit=.74+.42*Math.sin((a+b)/2)+.10*Math.cos((a+b)/2*3)**2+.35*Math.max(0,(r0-r1)/(Math.abs(x1-x0)+.01))*.4;
          const p=(x,r,t)=>[x,r*Math.cos(t),r*Math.sin(t)];
          tri(p(x0,r0,a),p(x1,r1,a),p(x1,r1,b),color,lit);tri(p(x1,r1,b),p(x0,r0,b),p(x0,r0,a),color,lit);
        }
      }
    }
    return {box,tri,turn,primitive};
  }
  // The bomb: a fat steel body with a rounded nose, warning bands, a boxed tail and the
  // radiation sign on both sides. One metre is one metre; the caller scales it.
  const casings=[];let casingsUsed=0;
  function casing(matrix){
    let body=casings[casingsUsed];
    if(!body){
      const m=mesh(),steel=[92,99,82],dark=[58,63,54],gold=[232,186,38],red=[176,38,26],black=[22,22,20];
      m.turn([[1.72,.02,dark],[1.68,.22,dark],[1.55,.42,dark],[1.32,.59,steel],[1.0,.71,steel],[.62,.76,gold],[.50,.76,steel],[-.42,.76,gold],[-.54,.75,steel],[-.85,.68,steel],[-1.2,.50,red],[-1.28,.45,steel],[-1.62,.28,dark],[-1.72,.02,dark]],touch?14:26);
      for(let i=0;i<4;i++){
        const a=i*Math.PI/2+Math.PI/4,c=Math.cos(a),n=Math.sin(a),b=a+Math.PI/2,cb=Math.cos(b),nb=Math.sin(b),R0=.78;
        const p=(x,r)=>[x,c*r,n*r],q=(x,r)=>[x,cb*r,nb*r],lit=.8+.25*n;
        for(const [u,v,w] of [[p(-1.0,.55),p(-1.32,R0),p(-1.98,R0)],[p(-1.0,.55),p(-1.98,R0),p(-1.98,.1)]])m.tri(u,v,w,steel,lit);
        // Box tail joining the fin tips.
        const l2=.78+.34*Math.sin(a+Math.PI/4);
        m.tri(p(-1.42,R0),q(-1.42,R0),q(-1.98,R0),dark,l2*1.25);m.tri(q(-1.98,R0),p(-1.98,R0),p(-1.42,R0),dark,l2*1.25);
      }
      for(const side of [1,-1]){
        const y=side*.785,at=(r,t)=>[.05+r*Math.cos(t),y,r*Math.sin(t)];
        const disc=(r,color,dy,from,to,inner=0)=>{for(let i=0;i<8;i++){const t=from+(to-from)*i/8,u=from+(to-from)*(i+1)/8,P=(k,w)=>{const v=at(k,w);v[1]+=side*dy;return v;};m.tri(P(inner,t),P(r,t),P(r,u),color,1.05);if(inner)m.tri(P(r,u),P(inner,u),P(inner,t),color,1.05);}};
        for(let k=0;k<3;k++)disc(.40,gold,0,k*tau/3,(k+1)*tau/3);
        for(let k=0;k<3;k++)disc(.34,black,.012,k*tau/3+Math.PI/6,k*tau/3+Math.PI/2,.10);
        disc(.065,black,.012,0,Math.PI);disc(.065,black,.012,Math.PI,tau);
      }
      casings.push(body=m.primitive(M.clone(matrix)));
    }
    casingsUsed++;body.show=true;M.clone(matrix,body.modelMatrix);
  }
  // The jet's missile, 4 m long, nose along +x. Pooled like the bomb.
  const rockets=[];let rocketsUsed=0;
  function rocket(matrix){
    let body=rockets[rocketsUsed];
    if(!body){
      const m=mesh(),white=[226,228,224],dark=[66,70,72],red=[196,48,34],grey=[150,154,154];
      m.turn([[2,.01,dark],[1.8,.1,dark],[1.55,.17,white],[.9,.19,red],[.75,.19,white],[-1.5,.19,grey],[-1.9,.17,dark],[-2,.02,dark]],touch?10:16);
      for(let i=0;i<4;i++){
        const a=i*Math.PI/2+Math.PI/4,c=Math.cos(a),n=Math.sin(a),p=(x,r)=>[x,c*r,n*r];
        m.tri(p(-1.2,.18),p(-1.75,.62),p(-2,.62),grey,.9+.2*n);m.tri(p(-1.2,.18),p(-2,.62),p(-2,.17),grey,.9+.2*n);
        m.tri(p(.55,.18),p(.2,.46),p(.05,.18),grey,.9+.2*n);
      }
      rockets.push(body=m.primitive(M.clone(matrix)));
    }
    rocketsUsed++;body.show=true;M.clone(matrix,body.modelMatrix);
  }
  const cars=[],displayed=new Map(),fires=[],shown=[];
  let current=null,refresh=0,revision=-1,basisHere=null,compiled=false;
  function car(basis){
    const m=mesh();
    m.box(0,0,.27,1.82,4.2,.74,0,[52,47,46]);m.box(0,-.14,1,1.55,2.3,.67,0,[32,34,36],.09);
    for(const x of [-.89,.89])for(const y of [-1.37,1.37])m.box(x,y,.04,.25,.63,.61,0,[17,16,15]);
    return m.primitive(basis);
  }
  const carPoint=new V(),hpr=new C.HeadingPitchRoll();
  function animateCars(now){
    let used=0;
    for(const v of shown){
      const s=v.site,u=(now-s.birth)/2100;
      if(!s.cars||u<0||u>=1||v.d>2600)continue;
      for(let i=0;i<s.cars&&used<budget.cars;i++){
        const a=i*2.4+s.index*1.3,k=v.r*(.45+u*.9);
        const p=localPoint(v.basis,k*Math.cos(a),k*Math.sin(a),.4+4*u*(1-u)*Math.min(38,5+v.r*.42),carPoint);
        const body=cars[used++] ||= car(v.basis);
        hpr.heading=a+u*5;hpr.pitch=tau*u;hpr.roll=Math.PI*(i%2?3:2)*u;
        body.show=true;body.modelMatrix=C.Transforms.headingPitchRollToFixedFrame(p,hpr,undefined,undefined,body.modelMatrix);
        sprite(p,4,[255,122,35],.86,1.8,'flame');
      }
    }
    for(;used<cars.length;used++)cars[used].show=false;
  }
  function clear(){
    for(const body of cars)body.show=false;
    displayed.clear();fires.length=shown.length=0;ruins=[];nukes=[];nukeViews=[];pending=[];AttackNuke.clear();AttackGround.clear();current=null;refresh=0;revision=-1;
    streets.clear();jobs.length=0;AttackDamage.upload([]);
    endFrame();
  }
  // From high up the eye reaches further, and what was destroyed must stay destroyed.
  const nukeRange=()=>Math.min(120000,Math.max(16000,(viewer.camera.positionCartographic?.height||0)*4));
  // The surface the player really meets: the crater, not the street that used to be there.
  function solid(p){const h=height(p);return Number.isFinite(h)&&nukes.length?AttackNuke.standing(nukes,p,h,Date.now()):h;}
  function prepare(){AttackDamage.attach(tiles);}
  function update(record,dt,focus,now,seconds=0) {
    if(current!==record){clear();current=record;}
    if(!record)return;
    // Compile while an armed character is arriving, not when the player opens fire.
    if(!compiled&&tiles?._selectedTiles?.length){compiled=true;prepare();}
    if(jobs.length&&!survey(jobs[0]))jobs.shift();
    if((refresh-=dt)<=0||revision!==record.revision){
      refresh=.4;revision=record.revision;
      const pos=viewer.camera.positionWC||world(st),ranked=[];
      ruins=[];
      nukes=record.nearby(st,nukeRange()).filter(s=>s.type===R.NUKE).sort((a,b)=>R.distance(a,st)-R.distance(b,st)).slice(0,AttackNuke.SHOWN).sort((a,b)=>a.index-b.index);
      nukeViews=nukes.map(s=>nukeViews.find(v=>v.site===s)||{site:s,kind:R.NUKE,r:s.r,seed:s.seed,center:world(s),basis:frame(s)});
      if(nukes.length){prepare();AttackGround.attach();}
      AttackGround.set(nukes,nukes.length?record.nearby(st,nukeRange()+2000).filter(s=>s.type===R.PIT||s.type===R.BOWL&&nukes.some(n=>R.distance(n,s)<n.r)):[],now);
      for(const s of record.nearby(st,12000)){
        if(s.type===R.NUKE||s.type===R.PIT)continue;
        if(s.type===R.GONE){displayed.delete(s);continue;}
        if(s.type===R.RUIN)ruins.push(s);
        let v=displayed.get(s);
        if(!v)displayed.set(s,v={site:s,r:now-s.birth<1500?s.r*.35:s.r,seed:(s.index*2.399)%6.28+.4,kind:s.type,h:null});
        if(v.h!==s.h){v.h=s.h;v.center=world(s);v.basis=frame(s);}
        v.d=V.distance(pos,v.center);v.rank=v.d/Math.max(6,s.r);
        ranked.push(v);
      }
      ranked.sort((a,b)=>a.rank-b.rank);
      if(ranked.length&&ranked[0].d<9000)prepare();
      if(ranked.length>AttackDamage.total)ranked.length=AttackDamage.total;
      // A steady order, so the tiles' own lists change only when the damage does.
      shown.length=0;shown.push(...ranked);shown.sort((a,b)=>a.site.index-b.site.index);
      if(displayed.size>1500)displayed.clear();
      fires.length=0;
      // The player's latest hits burn first, then whatever is nearest.
      const fresh=v=>now-v.site.last<90000?0:1;
      for(const v of [...ranked].sort((a,b)=>fresh(a)-fresh(b)||a.d-b.d))
        if(now-v.site.last<1500000&&v.d<4500&&fires.length<budget.smoke)fires.push(v);
      basisHere=frame(st);
    }
    for(const v of shown){
      const s=v.site,age=(now-s.last)*.001;
      v.r+=(s.r-v.r)*(1-Math.exp(-dt*(s.type===R.BURN?1.6:7)));
      v.depth=s.depth;v.from=s.from;v.fall=s.type===R.RUIN?R.fallen(s,now):0;
      v.heat=Math.max(0,1-age/(s.type===R.HOLE?240:900));
    }
    // One survey at a time, the falling bomb first.
    const next=pending.find(p=>AttackNuke.field(p).reach<1e6)||pending[0],wait=next?AttackNuke.field(next):[...nukes].sort((a,b)=>R.distance(a,st)-R.distance(b,st)).map(AttackNuke.field).find(f=>f.reach<1e6)||(nukes.length?AttackNuke.field(nukes[Math.floor(seconds)%nukes.length]):null);
    if(wait)AttackNuke.survey(wait,p=>[height(p),hitError],touch?2:wait.reach<1e6?3:1,now);
    AttackGround.update(now,seconds);
    for(const v of nukeViews){v.front=AttackNuke.reach(v.site,now);v.ground=AttackGround.ready(v.site);v.heat=Math.max(0,1-(now-v.site.last)/900000);}
    if(basisHere)AttackDamage.upload(shown,viewer.camera.viewMatrix,basisHere,seconds,nukeViews,nukes.length&&AttackDamage.ready?AttackNuke.pack(nukes):null);
  }
  // Paint small texture masks once. Noise stays fixed in the texture, so
  // flicker comes from the flow rather than random per-frame pixel changes.
  const textures=new Map();
  function texture(kind){
    if(textures.has(kind))return textures.get(kind);
    const canvas=document.createElement('canvas');
    if(!canvas.getContext)return flameImage();
    const cloudy=kind==='cloud'||kind==='blaze',n=canvas.width=canvas.height=cloudy?176:80,g=canvas.getContext('2d'),img=g.createImageData(n,n);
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
      if(cloudy){
        // Cauliflower: round lobes at three sizes, bright on their crowns, dark in the creases.
        const lobe=(q,o)=>1-Math.abs(noise(x*q+o,y*q+o*1.7)*2-1),a1=lobe(2.6,3),a2=lobe(5.6,11),a3=lobe(12,23),bil=.52*a1+.31*a2+.17*a3;
        a=clamp((.60+bil*.42-r)*(kind==='cloud'?6:4))*clamp((1-r)*7);
        shade=kind==='cloud'?clamp(.40+.72*bil-.20*y*.5-.16*r*r):clamp(.22+1.05*bil*bil-.12*r);
      }else if(kind==='smoke'){
        a=clamp((.64+f*.47-r)*3.4)*clamp((1-r)*5)*(.48+.52*f);
        shade=.54+.46*f-.19*y-.09*x;
      }else if(kind==='fire'){
        // A rolling ball of burning gas: bright folds with dark, cooler creases.
        const fold=Math.abs(noise(x*4+7,y*4+3)-.5)*2,fine=noise(x*11,y*11);
        a=clamp((.60+f*.62-r)*3.6)*clamp((1-r)*6);
        shade=clamp(.34+.95*(1-fold)*(.55+.45*fine)-.25*r*r);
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
          // Colour blends as usual. The alpha left in the picture says how much of a pixel is fire or
          // smoke, so the night filter (sky.js) can tell them from the dark ground behind.
          state ||= C.RenderState.fromCache({depthTest:{enabled:true},depthMask:false,
            blending:{...(layer==='glow'?C.BlendingState.ADDITIVE_BLEND:C.BlendingState.ALPHA_BLEND),functionSourceAlpha:C.BlendFunction?.ZERO,functionDestinationAlpha:C.BlendFunction?.ONE_MINUS_SOURCE_ALPHA}});
          // The OIT pass replaces blending. Submit light with depth testing
          // after opaque scenery, before the translucent smoke pass.
          cmd.renderState=state;cmd.pass=C.Pass.OPAQUE;
        }
      };
    }
    return scene.primitives.add(list);
  }
  const layers={};
  // Draw order is creation order: flame bodies, light on top, then smoke.
  function layerOf(name){
    if(!layers.flame)for(const k of ['flame','glow','cloud','smoke'])layers[k]=collection(k);
    return layers[name];
  }
  const pools={},limits=touch?{flame:50,fire:60,core:36,glow:44,smoke:96,chip:14,cloud:130,blaze:12}:{flame:110,fire:150,core:90,glow:80,smoke:230,chip:40,cloud:470,blaze:40};
  for(const kind of Object.keys(limits))pools[kind]={items:[],used:0,previous:0,tint:new C.Color()};
  function sprite(p,size,color,opacity=1,aspect=1,kind='glow',angle=0) {
    const pool=pools[kind];
    if(pool.used>=limits[kind]||!valid(p)||!(size>0)||!Number.isFinite(size)||!(opacity>.003))return;
    let b=pool.items[pool.used];
    if(!b){
      const layer=kind==='chip'?'smoke':kind==='core'?'glow':kind==='fire'||kind==='blaze'?'flame':kind,list=layerOf(layer);
      b=list.add({image:texture(kind==='core'?'flame':kind),imageId:'attack-'+(kind==='core'?'flame':kind),width:16,height:16,sizeInMeters:true});
      pool.items.push(b);
    }
    b.show=true;b.position=p;b.height=Math.round(16*aspect);b.scale=size/16;b.rotation=angle;
    b.color=C.Color.fromBytes(color[0],color[1],color[2],Math.round(255*Math.min(1,opacity)),pool.tint);
    pool.used++;
  }
  const allPools=Object.values(pools);
  function endFrame(){
    for(let i=casingsUsed;i<casings.length;i++)casings[i].show=false;
    casingsUsed=0;
    for(let i=rocketsUsed;i<rockets.length;i++)rockets[i].show=false;
    rocketsUsed=0;
    for(const pool of allPools){
      for(let i=pool.used;i<pool.previous;i++)pool.items[i].show=false;
      pool.previous=pool.used;pool.used=0;
    }
  }
  const ash=[70,65,62],pale=[132,124,115],hot=[255,104,18],core=[255,214,110],spark=[255,166,48],point=new V();
  // Every fire sits on a real surface: along the wall it is eating, in the mouth
  // of a hole, or between the slabs of a ruin.
  function spots(v,i,out){
    const s=v.site,r=v.r,a=i*2.4+v.seed;
    if(s.type===R.RUIN||s.type===R.BOWL||(s.type===R.BURN&&s.h-s.base<=9)){
      const k=r*(s.type===R.BOWL?.45:.24+.5*((i*.37+v.seed)%1)),x=Math.cos(a)*k,y=Math.sin(a)*k;
      out.x=x;out.y=y;out.z=s.type===R.RUIN?AttackDamage.rubble(x,y,r,s.depth,v.seed):0;out.w=Math.min(8,2.2+r*.10)*(.7+.5*((i*.61+v.seed)%1));
    }else{
      const hole=s.type===R.HOLE,t=((i*.618+v.seed)%1*2-1)*r*(hole?.42:.72),z=((i*.414+v.seed*.7)%1-.42)*r*(hole?.5:1.05);
      out.w=(hole?r*.26:Math.min(6.5,1.8+r*.2))*(.75+.5*((i*.61+v.seed)%1));
      const push=out.w*.42;
      out.x=-s.dx*push-s.dy*t;out.y=-s.dy*push+s.dx*t;out.z=z;
    }
    return out;
  }
  const spot={x:0,y:0,z:0,w:0};
  // The burnt city keeps smoking for a quarter of an hour: scattered dark columns.
  function smoulder(v,now,time){
    const age=AttackNuke.age(v.site,now),old=(now-v.site.last)/1000;
    if(age<9||old>900)return;
    const eye=viewer.camera.positionWC,d=V.distance(eye,v.center);if(d>30000)return;
    const night=window.Sky?.darkness()||0,far=Math.min(2.2,Math.max(1,d/5000));
    const fade=Math.min(1,(age-16)/14)*Math.min(1,(900-old)/300),n=touch?6:13,f=AttackNuke.field(v.site);
    for(let i=0;i<n;i++){
      const a=i*2.4+v.seed,q=v.r*(.22+.95*((i*.618+v.seed)%1)),x=Math.cos(a)*q,y=Math.sin(a)*q;
      if(AttackNuke.reach(v.site,now)<q)continue;
      const z=AttackNuke.level(f,x,y),wide=34+36*((i*.37+v.seed)%1);
      for(let k=0;k<5;k++){
        const u=(time*.021+k/5+i*.13)%1;
        sprite(localPoint(v.basis,x+u*u*260,y+Math.sin(i+u*3)*wide*.4,z+wide*.3+u*430,point),wide*(1+3.6*u)*far,u<.4?ash:pale,fade*Math.min(1,u*8)*(1-u)*.62,1.1,'smoke',i+u);
      }
      // The fire at its foot, and at night the smoke above it catches the light.
      const beat=.8+.2*Math.sin(time*7+i*2);
      if(d<12000)sprite(localPoint(v.basis,x,y,z+wide*.35,point),wide*.95*far,hot,.80*fade*beat,1.25,'blaze',.1*Math.sin(time*3+i));
      sprite(localPoint(v.basis,x,y,z+wide*.3,point),wide*(2.4+2.2*night)*far,hot,(.26+.22*night)*fade*beat);
    }
  }
  function burn(now,time){
    animateCars(now);
    const smoky=nukeViews.length>8?[...nukeViews].sort((a,b)=>R.distance(a.site,st)-R.distance(b.site,st)).slice(0,8):nukeViews;
    for(const v of smoky)smoulder(v,now,time);
    let hotCount=0;
    for(const v of fires){
      const s=v.site,age=Math.max(0,(now-s.last)*.001),r=v.r;
      if(s.type===R.RUIN&&now<s.fall+1200)continue;
      const life=s.type===R.BOWL?70:s.type===R.HOLE?260:900,fade=Math.min(1,(life-age)/(life*.35));
      if(fade<=0)continue;
      const near=v.d<1500&&hotCount<budget.hot;
      const at=(x,y,z)=>localPoint(v.basis,x,y,z,point);
      if(near){
        hotCount++;
        const n=s.type===R.BOWL?2:s.type===R.HOLE?3:touch?4:7;
        for(let i=0;i<n;i++){
          const f=spots(v,i,spot),w=f.w*fade,beat=.86+.2*Math.sin(time*9+i*2.1)+.13*Math.sin(time*17-i*3);
          const lean=.10*Math.sin(i*3+time*4.3),tall=1.75+.35*Math.sin(time*6.1+i*1.7);
          sprite(at(f.x,f.y,f.z+w*tall*.42),w*1.5*beat,hot,.94*fade,tall,'flame',lean);
          sprite(at(f.x,f.y,f.z+w*tall*.30),w*.92*beat,core,.8*fade,tall*.9,'core',-lean*.7);
          if(i<3)sprite(at(f.x,f.y,f.z+w*.5),w*4.2,hot,.26*fade);
          const e=(time*.6+i*.39)%1;
          if(i%2===0)sprite(at(f.x+e*w*.8*Math.sin(i+e*6),f.y+e*w*.7*Math.cos(i*2+e*5),f.z+w*(1+e*4.2)),w*.09,spark,fade*(1-e),1.8);
        }
      }
      // One leaning column per fire: dark and tight at the source, wide and pale above.
      const wide=s.type===R.HOLE?r*.62:s.type===R.BOWL?r*.5:Math.min(26,r*.62),count=near?(touch?5:9):3;
      const lift=wide*(near?9:8);
      for(let i=0;i<count;i++){
        const u=(time*.075+i/count+v.seed*.23)%1;
        const x=lift*.42*u*u+Math.sin(i*2.4+time*.3)*wide*.25*u,y=Math.sin(i*3.1+v.seed+u*3)*wide*.35*u;
        const size=wide*(.8+2.7*u),tone=u<.45?ash:pale;
        sprite(at(-s.dx*wide*.4+x,-s.dy*wide*.4+y,(s.type===R.BURN?r*.25:0)+wide*.7+lift*u),size,tone,
          fade*Math.min(1,u*7)*(1-u)**1.15*(near?.72:.6),1.1,'smoke',i*1.9+u*.7);
      }
    }
  }
  // --- called by attack.js
  function expect(p){pending.push({lon:p.lon,lat:p.lat,h:p.h,r:R.NUKE_RADIUS,seed:0});if(pending.length>8)pending.shift();}
  const sunDirection=new V();
  function detonate(site,p){
    const i=pending.findIndex(q=>q.lon===p.lon&&q.lat===p.lat);
    if(i>=0){const [q]=pending.splice(i,1);if(q.lon===site.lon&&q.lat===site.lat)AttackNuke.adopt(q,site);}
    refresh=0;
    const basis=frame(site),inverse=M.inverseTransformation(basis,new M());
    const sun=M.multiplyByPointAsVector(inverse,scene.light?.direction?V.negate(scene.light.direction,sunDirection):V.normalize(viewer.camera.positionWC,sunDirection),new V());
    // A sun below the horizon still leaves the sky: keep the top the bright side.
    sun.z=Math.max(.45,sun.z);
    AttackNuke.burst(site,basis,V.normalize(sun,sun));
  }
  function cloud(dt){AttackNuke.draw(dt,viewer.camera.positionWC,sprite);}
  // The outline of the building at p above a given height: walk outward from the hit while the map stays high.
  function extent(p,floor){
    const step=11,n=8,dir=p.dir||{x:0,y:1},seen=new Map(),start=performance.now();
    const high=(i,j)=>{const key=i+','+j;if(seen.has(key))return seen.get(key);const q=R.offset(p,i*step,j*step);q.h=8000;const h=height(q),ok=Number.isFinite(h)&&h>floor+7;seen.set(key,ok);return ok;};
    const queue=[],inside=[];
    for(const d of [6,14,24,34]){const i=Math.round(dir.x*d/step),j=Math.round(dir.y*d/step);if(high(i,j)){queue.push([i,j]);break;}}
    const took=new Set(queue.map(String));
    while(queue.length&&performance.now()-start<45){
      const [i,j]=queue.shift();inside.push([i,j]);
      for(const [a,b] of [[i+1,j],[i-1,j],[i,j+1],[i,j-1]]){const k=a+','+b;if(Math.abs(a)>n||Math.abs(b)>n||took.has(k)||!high(a,b))continue;took.add(k);queue.push([a,b]);}
    }
    if(inside.length<3)return null;
    const x=inside.reduce((s,c)=>s+c[0],0)/inside.length*step,y=inside.reduce((s,c)=>s+c[1],0)/inside.length*step;
    const r=Math.max(...inside.map(c=>Math.hypot(c[0]*step-x,c[1]*step-y)))+step*.6;
    return {...R.offset(p,x,y),r};
  }
  return {extent,burning:()=>nukeViews.filter(v=>v.heat>0).sort((a,b)=>b.heat-a.heat),solid,strike,get coarse(){return hitError;},expect,detonate,cloud,casing,rocket,aim,world,geo,groundPoint,surface,height,at,frame,update,burn,clear,prepare,sprite,endFrame,touch};
})();
