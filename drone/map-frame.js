// Fit a geographic feature in a north-up camera. Work in Earth-centred
// coordinates so islands on opposite sides of 180° stay next to each other.
(function(root){
 const radius=6371000,rad=Math.PI/180;
 function frame(features){
  const xyz=[];let x0=1,x1=-1,y0=1,y1=-1,z0=1,z1=-1;
  for(const f of features){
   const g=f.geometry;
   for(const poly of g.type==='Polygon'?[g.coordinates]:g.coordinates){
    for(const p of poly[0]||[]){
     const lon=p[0]*rad,lat=p[1]*rad;
     if(!Number.isFinite(lon+lat))continue;
     const c=Math.cos(lat),x=c*Math.cos(lon),y=c*Math.sin(lon),z=Math.sin(lat);
     x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
     z0=Math.min(z0,z);z1=Math.max(z1,z);xyz.push(x,y,z);
    }
   }
  }
  if(!xyz.length)return null;
  let cx=x0+x1,cy=y0+y1,cz=z0+z1;
  for(let pass=0;pass<6;pass++){
   const lon=Math.atan2(cy,cx),lat=Math.atan2(cz,Math.hypot(cx,cy));
   const a=Math.cos(lon),b=Math.sin(lon),c=Math.cos(lat),d=Math.sin(lat);
   let left=1,right=-1,top=-1,bottom=1,front=1;
   for(let i=0;i<xyz.length;i+=3){
    const x=xyz[i],y=xyz[i+1],z=xyz[i+2],v=x*a+y*b,east=y*a-x*b,north=z*c-v*d;
    left=Math.min(left,east);right=Math.max(right,east);
    bottom=Math.min(bottom,north);top=Math.max(top,north);front=Math.min(front,z*d+v*c);
   }
   const east=(left+right)/2,north=(bottom+top)/2;
   if(pass===5||Math.abs(east)+Math.abs(north)<.000001){
    return [+(lon/rad).toFixed(6),+(lat/rad).toFixed(6),
     Math.ceil(radius*Math.max(-left,right)),Math.ceil(radius*Math.max(-bottom,top)),
     Math.ceil(radius*(1/Math.max(.26,front)-1))];
   }
   cx=(c-north*d)*a-east*b;cy=(c-north*d)*b+east*a;cz=d+north*c;
  }
 }
 function height(frame,aspect,fov){
  const half=Math.tan(fov/2),x=half*Math.min(1,aspect),y=half*Math.min(1,1/aspect);
  const h=Math.max(4000,frame[4]*1.03,frame[2]/(x*.84),frame[3]/(y*.78));
  return h+(h>200000?12800:800);
 }
 const api={frame,height};
 if(typeof module!=='undefined')module.exports=api;else root.DroneFrame=api;
})(globalThis);
