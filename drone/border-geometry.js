// Worker-side spatial border index. Retains source segments, including holes.
(function(root){
 const geo=typeof module!=='undefined'?require('./geo-data.js'):root.DroneGeo;
 // `step` (metres) is the level of detail: vertices closer than it are merged into one chord,
 // longer runs are cut into pieces of about that length.
 function wrap(x){return x>180?x-360:x< -180?x+360:x;}
 function extent(point,radius){
  const dy=radius/111320,dx=Math.min(180,dy/Math.max(.05,Math.cos(point[1]*Math.PI/180)));
  return {x:point[0],y:point[1],dx,dy};
 }
 function covers(area,point,radius){
  if(!area)return true;
  const q=extent(point,radius);
  return Math.abs(q.y-area.y)+q.dy<=area.dy&&(area.dx===180||Math.abs(wrap(q.x-area.x))+q.dx<=area.dx);
 }
 function intersects(area,b){
  if(b[1]>area.y+area.dy||b[3]<area.y-area.dy)return false;
  return Math.abs(wrap((b[0]+b[2])/2-area.x))<=(b[2]-b[0])/2+area.dx;
 }
 function index(lines,step=1500,area){
  const cells=new Map(),segments=[];
  for(let n=0;n<lines.length;n++){
   const line=lines[n];
   if(area&&!intersects(area,line.bb||(line.bb=geo.bounds(line.coords))))continue;
   let a=null;for(let i=0;i<line.coords.length;i++){
   const b=line.coords[i];if(!geo.valid(b)){a=null;continue;}
   if(!a){a=b;continue;}
   // A dateline seam is not a line across the planet.
   let dx=b[0]-a[0];if(dx>180)dx-=360;if(dx< -180)dx+=360;
   const distance=Math.hypot(dx*111320*Math.cos((a[1]+b[1])*Math.PI/360),(b[1]-a[1])*111320);
   if(distance<step&&i<line.coords.length-1)continue;
   if(distance<1){a=b;continue;}
   // Skip distant edges before allocating subdivisions. Preserve the original
   // vertex indices so moving the window cannot change the live Cesium ids.
   if(area&&(Math.abs(wrap(a[0]+dx/2-area.x))>area.dx+Math.abs(dx)/2||
     Math.abs((a[1]+b[1])/2-area.y)>area.dy+Math.abs(b[1]-a[1])/2)){a=b;continue;}
   const steps=Math.max(1,Math.round(distance/step));
   for(let k=0;k<steps;k++){
    const point=t=>[((a[0]+dx*t+180)%360+360)%360-180,a[1]+(b[1]-a[1])*t];
    const p=point(k/steps),q=point((k+1)/steps),id=(line.sourceId??n)+'-'+i+'-'+k;
    const segment={id,key:line.key,region:line.region,kind:line.kind,a:p,b:q};segments.push(segment);
    const key=Math.floor(p[0]*2)+','+Math.floor(p[1]*2);
    if(!cells.has(key))cells.set(key,[]);cells.get(key).push(segment);
   }
   a=b;
  }}
  return {cells,segments,area};
 }
 // Only keep segments for this flight area. Reuse them while moving within
 // the margin. A new area can replace an old one without retaining both.
 function nearby(levels,level,lines,step,point,radius){
  const entry=levels[level];
  if(entry&&entry.step===step&&covers(entry.area,point,radius+step))return entry;
  const area=extent(point,Math.max(24000,radius*1.8)+2*step);
  const out=index(lines,step,area);out.step=step;
  return levels[level]=out;
 }
 function query(idx,point,radius,allowed,limit=192){
  const lat=point[1],cos=Math.max(.05,Math.cos(lat*Math.PI/180)),dy=radius/111320,dx=dy/cos,found=[];
  for(let x=Math.floor((point[0]-dx)*2)-1;x<=Math.floor((point[0]+dx)*2)+1;x++)for(let y=Math.floor((lat-dy)*2)-1;y<=Math.floor((lat+dy)*2)+1;y++){
   const cellX=((x+360)%720+720)%720-360;
   for(const s of idx.cells.get(cellX+','+y)||[]){
    if(!allowed(s))continue;
    const sx=wrap(s.a[0]+wrap(s.b[0]-s.a[0])/2-point[0]);
    const d=Math.hypot(sx*111320*cos,((s.a[1]+s.b[1])/2-lat)*111320);
    if(d<=radius)found.push({...s,d});
   }
  }
  found.sort((a,b)=>a.d-b.d);
  const counts={gov:0,country:0,city:0},caps={gov:96,country:32,city:64},out=[];
  for(const s of found){if(counts[s.kind]>=caps[s.kind])continue;counts[s.kind]++;
   const coords=[];let dx=s.b[0]-s.a[0];if(dx>180)dx-=360;if(dx< -180)dx+=360;
   for(let i=0;i<=6;i++)coords.push([((s.a[0]+dx*i/6+180)%360+360)%360-180,s.a[1]+(s.b[1]-s.a[1])*i/6]);
   out.push({id:s.id,key:s.key,region:s.region,kind:s.kind,coords,d:s.d});if(out.length>=limit)break;
  }return out;
 }
 const api={index,query,nearby};if(typeof module!=='undefined')module.exports=api;else root.DroneBorders=api;
})(globalThis);
