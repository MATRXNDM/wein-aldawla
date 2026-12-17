// Far-view lines only. Full polygons, hit testing and close-up borders stay in
// the worker. Use the same routine in the offline builder and as a fallback.
(function(root){
  const geo=typeof module!=='undefined'?require('./geo-data.js'):root.DroneGeo;
  function regionLines(features){
    const out=[];
    for(const f of features)for(const poly of geo.polys(f.geometry))for(const coords of poly)
      out.push({kind:'gov',key:f.properties.key,coords});
    return out;
  }
  // Keep the dominant part of every administrative unit. Small islands may be
  // left out at this zoom only. Never connect separate rings or cross a seam.
  function parts(lines,limit){
    const all=[],main=new Map();
    function add(l,a,b){
      if(b-a<2)return;
      const coords=l.coords.slice(a,b);
      const [x,y,u,v]=geo.bounds(coords);
      const size=Math.hypot((u-x)*Math.cos((y+v)*Math.PI/360),v-y);
      if(!(size>0))return;
      const p={l,coords,size};
      all.push(p);
      if(!main.has(l.key)||main.get(l.key).size<size)main.set(l.key,p);
    }
    for(const l of lines){
      let a=0;
      for(let i=0;i<l.coords.length;i++){
        if(!geo.valid(l.coords[i])){add(l,a,i);a=i+1;}
        else if(i>a&&Math.abs(l.coords[i][0]-l.coords[i-1][0])>180){add(l,a,i);a=i;}
      }
      add(l,a,l.coords.length);
    }
    const primary=new Set(main.values());
    all.sort((a,b)=>Number(primary.has(b))-Number(primary.has(a))||b.size-a.size);
    return all.slice(0,Math.max(limit,main.size));
  }
  // Iterative Douglas-Peucker; retaining the furthest vertex also works for
  // closed rings, whose first and last coordinates are identical.
  function simplify(p,epsilon){
    const a=p.coords,keep=new Uint8Array(a.length),stack=[0,a.length-1];
    keep[0]=keep[a.length-1]=1;
    while(stack.length){
      const j=stack.pop(),i=stack.pop(),x=a[i][0],y=a[i][1],dx=a[j][0]-x,dy=a[j][1]-y,dd=dx*dx+dy*dy;
      let max=epsilon*epsilon,k=-1;
      for(let n=i+1;n<j;n++){
        const u=a[n][0]-x,v=a[n][1]-y,t=dd?Math.min(1,Math.max(0,(u*dx+v*dy)/dd)):0;
        const d=(u-t*dx)**2+(v-t*dy)**2;
        if(d>max){max=d;k=n;}
      }
      if(k>=0){keep[k]=1;stack.push(i,k,k,j);}
    }
    const out=[];
    for(let i=0;i<a.length;i++)if(keep[i])out.push(a[i][0],a[i][1]);
    return out;
  }
  // Keep only edges reaching the vicinity of a framed city. Reset the
  // current run after a gap so it never draws a new line across the map.
  function inView(lines,point,radius){
    if(!lines?.length)return [];
    const [x,y]=point,dy=radius/110000;
    const dx=Math.min(180,dy/Math.max(.01,Math.cos((Math.abs(y)+dy)*Math.PI/180)));
    const south=y-dy,north=y+dy,out=[];
    const wrap=v=>v-x>180?v-x-360:v-x< -180?v-x+360:v-x;
    for(const l of lines){
      let run=null;
      for(let i=1;i<l.coords.length;i++){
        const a=l.coords[i-1],b=l.coords[i];
        if(a[1]<south&&b[1]<south||a[1]>north&&b[1]>north||Math.abs(a[0]-b[0])>180){run=null;continue;}
        const p=wrap(a[0]),q=wrap(b[0]);
        if(p< -dx&&q< -dx||p>dx&&q>dx||Math.abs(p-q)>180){run=null;continue;}
        if(!run){run=[a];out.push({kind:l.kind,key:l.key,region:l.region,coords:run});}
        run.push(b);
      }
    }
    return out;
  }
  function overview(lines,local=false){
    if(!lines?.length)return [];
    const kind=lines[0].kind;
    const chosen=parts(lines,kind==='city'?480:kind==='gov'?240:192);
    // A fixed attempt count is essential: 36k Canadian rings alone would
    // require 72k endpoints, regardless of how far apart samples were taken.
    const budget=18000;
    let epsilon=local?.0001:kind==='city'?.0004:.001,rows=[];
    for(let pass=0;pass<16;pass++,epsilon*=2){
      rows=[];let count=0;
      for(const p of chosen){
        const line=simplify(p,Math.min(epsilon,p.size/6));
        if(line.length<4||(line.length===4&&line[0]===line[2]&&line[1]===line[3]))continue;
        const l=p.l;
        rows.push({kind,key:l.key,region:l.region,line});
        count+=line.length/2;
      }
      if(count<=budget)break;
    }
    return rows;
  }
  const api={regionLines,inView,overview};
  if(typeof module!=='undefined')module.exports=api;else root.DroneOverview=api;
})(globalThis);
