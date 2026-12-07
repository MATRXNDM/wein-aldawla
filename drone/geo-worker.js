// Full geometry JSON parsing and spatial indexing never run on the UI thread.
// The same handler runs in Node worker_threads for check-hang.cjs.
let geo,borders,send,listen,read;
if(typeof importScripts==='function'){
 importScripts('geo-data.js','border-geometry.js');geo=DroneGeo;borders=DroneBorders;send=v=>postMessage(v);listen=f=>self.onmessage=e=>f(e.data);
 read=async(url,signal)=>{const r=await fetch(url,{signal});if(!r.ok)throw Error('Geometry '+r.status);return r.json();};
}else{
 const {parentPort}=require('node:worker_threads'),fs=require('node:fs/promises'),path=require('node:path');
 geo=require('./geo-data.js');borders=require('./border-geometry.js');send=v=>parentPort.postMessage(v);listen=f=>parentPort.on('message',f);
 read=async url=>JSON.parse(await fs.readFile(path.join(__dirname,url),'utf8'));
}
const cache=new Map(),pending=new Map();
listen(async m=>{
 if(m.type==='drop'){cache.get(m.iso)?.controller?.abort();cache.delete(m.iso);pending.get(m.iso)?.abort();return;}
 try{
  if(m.type==='load'){
   const controller=new AbortController();pending.set(m.iso,controller);
   const full=await read(m.file||(m.iso==='base'?'regions-all.json':'regions/'+m.iso+'.json'),controller.signal);
   if(controller.signal.aborted)throw Error('Cancelled');
   const idx=geo.index(full.features);idx.controller=controller;idx.features=full.features;cache.set(m.iso,idx);pending.delete(m.iso);
   // Full geometry stays here; a tiny acknowledgement crosses the thread boundary.
   send({id:m.id,result:true});
  }else if(m.type==='locate'){
   let key=null;for(const iso of m.countries){const idx=cache.get(iso);if(!idx)continue;const f=geo.locate(idx,m.point);if(f){key=f.properties.key;break;}}
   send({id:m.id,result:{key,point:m.point,ready:m.countries.every(iso=>cache.has(iso))}});
  }else if(m.type==='cities'){
   const idx=cache.get(m.iso);
   if(idx){const lines=[];for(const f of m.features)for(const poly of geo.polys(f.geometry))for(const coords of poly)lines.push({key:f.properties.key||f.properties.region+'~'+f.properties.en,region:f.properties.region,kind:'city',coords});idx.cityLines=lines;idx.cityBorders={};}
   send({id:m.id,result:!!idx});
  }else if(m.type==='borders'){
   const result=[];
   for(const iso of m.countries){
    const idx=cache.get(iso);if(!idx)continue;
    // One index per level of detail (segment length), built on first use and kept.
    const level=m.level||0,step=m.step||1500;
    if(m.layers.gov&&!idx.govLines){
     const lines=[];
     for(const f of idx.features)for(const poly of geo.polys(f.geometry))for(const coords of poly)lines.push({key:f.properties.key,kind:'gov',coords});
     idx.govLines=lines;idx.borders={};
    }
    if(m.layers.gov&&!idx.borders[level])idx.borders[level]=borders.index(idx.govLines,step);
    if(m.layers.country&&!idx.countryLines){
     const lines=[];
     const outline=await read('selection-data/outlines/'+iso+'.json',idx.controller.signal);
     for(const file of outline.files){const part=await read(file,idx.controller.signal);if(idx.controller.signal.aborted)throw Error('Cancelled');for(const coords of part.lines)lines.push({key:iso,kind:'country',coords});}
     idx.countryLines=lines;idx.countryBorders={};
    }
    if(m.layers.country&&!idx.countryBorders[level])idx.countryBorders[level]=borders.index(idx.countryLines,step);
    for(const [kind,index] of [['gov',idx.borders?.[level]],['country',idx.countryBorders?.[level]]])if(m.layers[kind]&&index)result.push(...borders.query(index,m.point,m.radius,()=>true).map(s=>({...s,iso,level,id:iso+':'+s.kind+':'+level+':'+s.id})));
    // City borders only at the two closest levels, and only for the governorate under the drone.
    if(m.layers.city&&idx.cityLines&&level<=1){
     if(!idx.cityBorders[level])idx.cityBorders[level]=borders.index(idx.cityLines,step);
     result.push(...borders.query(idx.cityBorders[level],m.point,m.radius,s=>s.region===m.region).map(s=>({...s,iso,level,id:iso+':city:'+level+':'+s.id})));
    }
   }
   // Global caps apply across countries, rather than multiplying by selected count.
   result.sort((a,b)=>a.d-b.d);
   const seen=new Set(),counts={country:0,gov:0,city:0},caps={country:32,gov:96,city:64},unique=[];
   for(const s of result){const a=s.coords[0].map(n=>n.toFixed(6)).join(','),b=s.coords.at(-1).map(n=>n.toFixed(6)).join(','),key=s.kind+':'+(a<b?a+'|'+b:b+'|'+a);if(seen.has(key)||counts[s.kind]>=caps[s.kind])continue;seen.add(key);counts[s.kind]++;unique.push(s);}
   send({id:m.id,result:unique});
  }else if(m.type==='overview'){
   // Whole-country simplified outlines for the view from high up: a few long lines instead of many short walls.
   const idx=cache.get(m.iso);if(!idx){send({id:m.id,result:null});return;}
   if(!idx.govLines){const lines=[];for(const f of idx.features)for(const poly of geo.polys(f.geometry))for(const coords of poly)lines.push({key:f.properties.key,kind:'gov',coords});idx.govLines=lines;idx.borders={};}
   if(!idx.countryLines){
    const lines=[],outline=await read('selection-data/outlines/'+m.iso+'.json',idx.controller.signal);
    for(const file of outline.files){const part=await read(file,idx.controller.signal);if(idx.controller.signal.aborted)throw Error('Cancelled');for(const coords of part.lines)lines.push({key:m.iso,kind:'country',coords});}
    idx.countryLines=lines;idx.countryBorders={};
   }
   const simplify=(coords,step,out)=>{
    let a=null,cur=null;
    for(let i=0;i<coords.length;i++){
     const b=coords[i];if(!geo.valid(b)){a=null;cur=null;continue;}
     if(a&&Math.abs(b[0]-a[0])>180){a=null;cur=null;}   // dateline seam: start a new line
     if(!a){a=b;cur=[b[0],b[1]];out.push(cur);continue;}
     const d=Math.hypot((b[0]-a[0])*111320*Math.cos((a[1]+b[1])*Math.PI/360),(b[1]-a[1])*111320);
     if(d<step&&i<coords.length-1)continue;
     cur.push(b[0],b[1]);a=b;
    }
   };
   const rows=[];
   for(const [kind,lines,base] of [['country',idx.countryLines,4000],['gov',idx.govLines,4000],['city',idx.cityLines||[],1500]]){
    // Double the step until the kind fits a fixed point budget, so huge countries stay cheap.
    let step=base,out;
    // Each line keeps its governorate key (a city keeps its governorate's), so the page can colour by governorate.
    for(;;){out=[];for(const l of lines){const part=[];simplify(l.coords,step,part);for(const line of part)if(line.length>=4)out.push({kind,line,key:kind==='city'?l.region:l.key});}if(out.reduce((n,r)=>n+r.line.length/2,0)<=20000)break;step*=2;}
    for(const row of out)rows.push(row);
   }
   send({id:m.id,result:rows});
  }else if(m.type==='stats')send({id:m.id,result:{countries:cache.size,codes:[...cache.keys()]}});
 }catch(e){pending.delete(m.iso);send({id:m.id,error:String(e.message||e)});}
});
