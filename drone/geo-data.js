// Shared offline builder / worker geometry. Full source geometry is never modified.
(function(root){
 const polys=g=>g.type==='Polygon'?[g.coordinates]:g.coordinates;
 const valid=p=>Array.isArray(p)&&p.length>=2&&Number.isFinite(p[0])&&Number.isFinite(p[1])&&Math.abs(p[0])<=180&&Math.abs(p[1])<=90;
 const equal=(a,b)=>a[0]===b[0]&&a[1]===b[1];
 function area(r){let a=0;const [x,y]=r[0];for(let i=1;i<r.length;i++)a+=(r[i-1][0]-x)*(r[i][1]-y)-(r[i][0]-x)*(r[i-1][1]-y);return Math.abs(a)/2;}
 function clean(r){const out=[];for(const p of r)if(valid(p)&&(!out.length||!equal(p,out.at(-1))))out.push(p.slice(0,2));if(out.length&&!equal(out[0],out.at(-1)))out.push(out[0]);return out.length>=4&&area(out)>1e-14?out:null;}
 function bounds(r){const b=[180,90,-180,-90];for(const [x,y] of r){b[0]=Math.min(b[0],x);b[1]=Math.min(b[1],y);b[2]=Math.max(b[2],x);b[3]=Math.max(b[3],y);}return b;}
 const containsBox=(b,p)=>p[0]>=b[0]&&p[0]<=b[2]&&p[1]>=b[1]&&p[1]<=b[3];
 function inside(p,r){let yes=false;for(let i=0,j=r.length-1;i<r.length;j=i++){const a=r[i],b=r[j];if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])yes=!yes;}return yes;}
 const holdsPoly=(p,poly)=>inside(p,poly[0])&&!poly.slice(1).some(r=>inside(p,r));
 function landing(poly){
  const b=bounds(poly[0]);
  // A midpoint between two vertex heights cannot pass through a vertex.
  const ys=[...new Set(poly[0].map(p=>p[1]))].sort((a,b)=>a-b);
  const middle=[(b[0]+b[2])/2,(b[1]+b[3])/2];if(holdsPoly(middle,poly))return middle;
  for(let i=1;i<ys.length;i++){
   const y=(ys[i-1]+ys[i])/2,xs=[];
   for(const r of poly)for(let j=1;j<r.length;j++){const a=r[j-1],b=r[j];if((a[1]>y)!==(b[1]>y))xs.push(a[0]+(y-a[1])*(b[0]-a[0])/(b[1]-a[1]));}
   xs.sort((a,b)=>a-b);for(let j=0;j+1<xs.length;j+=2){const p=[(xs[j]+xs[j+1])/2,y];if(holdsPoly(p,poly))return p;}
  }throw Error('No interior point');
 }
 function simplify(r,epsilon){
  const keep=new Set([0,r.length-1]),todo=[[0,r.length-1]];
  while(todo.length){const [a,b]=todo.pop(),[x,y]=r[a],dx=r[b][0]-x,dy=r[b][1]-y;let far=epsilon*epsilon,k=-1;
   for(let i=a+1;i<b;i++){const t=dx||dy?Math.max(0,Math.min(1,((r[i][0]-x)*dx+(r[i][1]-y)*dy)/(dx*dx+dy*dy))):0,d=(r[i][0]-x-t*dx)**2+(r[i][1]-y-t*dy)**2;if(d>far){far=d;k=i;}}
   if(k>=0){keep.add(k);todo.push([a,k],[k,b]);}
  }return clean([...keep].sort((a,b)=>a-b).map(i=>r[i]));
 }
 function lightFeature(f,pointLimit=128){
  const all=polys(f.geometry).map(p=>p.map(clean)).filter(p=>p[0]).map(p=>p.filter(Boolean));
  if(!all.length){
   // Preserve an already-degenerate source region's identity; never invent its outline.
   const points=polys(f.geometry).flatMap(p=>p[0]).filter(valid),bb=bounds(points);
   if(!points.length)throw Error('No coordinates '+f.properties.key);
   return {type:'Feature',properties:{...f.properties},bb,center:points[0],geometry:{type:'MultiPolygon',coordinates:[]},invalidOutline:true};
  }
  all.sort((a,b)=>area(b[0])-area(a[0]));
  const bb=[180,90,-180,-90];for(const p of all){const b=bounds(p[0]);bb[0]=Math.min(bb[0],b[0]);bb[1]=Math.min(bb[1],b[1]);bb[2]=Math.max(bb[2],b[2]);bb[3]=Math.max(bb[3],b[3]);}
  const center=landing(all[0]);
  // Only the overview drops tiny islands. Authoritative lookups use the full source in the worker.
  const selected=all.filter((p,i)=>i===0||area(p[0])>=Math.max(.00005,area(all[0][0])*.001)).slice(0,4);
  const coordinates=selected.map(p=>p.slice(0,5).map(r=>{
   let eps=.001,s=r;while(s.length>pointLimit&&eps<180){s=simplify(r,eps)||s;eps*=1.6;}
   return s.length<=pointLimit?s:null;
  })).filter(p=>p[0]).map(p=>p.filter(Boolean));
  if(!coordinates.length)throw Error('Overview collapsed '+f.properties.key);
  return {type:'Feature',properties:{...f.properties},bb,center,geometry:{type:'MultiPolygon',coordinates}};
 }
 function lightCountry(data){
  const limit=Math.max(16,Math.min(128,Math.floor(6000/data.features.length)));
  return {...data,features:data.features.map(f=>lightFeature(f,limit)),overview:true};
 }
 // Polygon bounds and a 2-degree grid exclude islands before point-in-polygon.
 function index(features){
  const grid=new Map();
  for(const f of features)for(const poly of polys(f.geometry)){
   const bb=bounds(poly[0]),entry={f,poly,bb};
   for(let x=Math.floor(bb[0]/2);x<=Math.floor(bb[2]/2);x++)for(let y=Math.floor(bb[1]/2);y<=Math.floor(bb[3]/2);y++){
    const key=x+','+y;if(!grid.has(key))grid.set(key,[]);grid.get(key).push(entry);
   }
  }return {grid,last:null};
 }
 function locate(idx,p){
  if(!valid(p))return null;
  const test=e=>containsBox(e.bb,p)&&holdsPoly(p,e.poly);
  if(idx.last&&test(idx.last))return idx.last.f;
  const found=(idx.grid.get(Math.floor(p[0]/2)+','+Math.floor(p[1]/2))||[]).find(test);
  idx.last=found||null;return found?.f||null;
 }
 const api={polys,valid,clean,area,bounds,inside,landing,lightFeature,lightCountry,index,locate};
 if(typeof module!=='undefined')module.exports=api;else root.DroneGeo=api;
})(globalThis);
