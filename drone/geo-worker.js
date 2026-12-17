// Full geometry JSON parsing and spatial indexing never run on the UI thread.
// The same handler runs in Node worker_threads for check-hang.cjs.
let geo,borders,overviewModel,send,listen,read;
if(typeof importScripts==='function'){
 importScripts('geo-data.js','border-geometry.js','overview-geometry.js');
 geo=DroneGeo;borders=DroneBorders;overviewModel=DroneOverview;send=v=>postMessage(v);listen=f=>self.onmessage=e=>f(e.data);
 read=async(url,signal)=>{const r=await fetch(url,{signal});if(!r.ok)throw Error('Geometry '+r.status);return r.json();};
}else{
 const {parentPort}=require('node:worker_threads'),fs=require('node:fs/promises'),path=require('node:path');
 geo=require('./geo-data.js');borders=require('./border-geometry.js');overviewModel=require('./overview-geometry.js');send=v=>parentPort.postMessage(v);listen=f=>parentPort.on('message',f);
 read=async url=>JSON.parse(await fs.readFile(path.join(__dirname,url),'utf8'));
}
// Overview files are optional. On older installations use the full source
// chunks with the same bounded simplification, never a guessed hull.
async function viewData(idx){
 if(!idx.viewFile)return null;
 if(!idx.view)idx.view=read(idx.viewFile,idx.controller.signal).catch(()=>null);
 return idx.view;
}
function within(bb,point,radius){
 const lat=point[1],d=radius/111320;
 if(lat<bb[1]-d||lat>bb[3]+d)return false;
 const lon=d/Math.max(.05,Math.cos(lat*Math.PI/180));
 return [point[0],point[0]-360,point[0]+360].some(x=>x>=bb[0]-lon&&x<=bb[2]+lon);
}
async function outlineLines(idx,iso,point,radius){
 const signal=idx.controller.signal,view=await viewData(idx);
 const parts=view?.parts||(idx.parts??=(await read('selection-data/outlines/'+iso+'.json',signal)).files.map(file=>({file})));
 const keep=parts.filter(p=>!point||!p.bb||within(p.bb,point,radius));
 const key=keep.map(p=>p.file).join(',');
 if(idx.outline?.key===key)return idx.outline;
 const lines=[],chunksByFile=new Map();
 // Stable ids let adjacent queries keep a shared segment if the set of
 // nearby files changes. Keep only this window's full line data.
 for(let i=0;i<keep.length;i+=4){
  const files=keep.slice(i,i+4);
  const chunks=await Promise.all(files.map(p=>idx.outline?.chunksByFile.get(p.file)||read(p.file,signal)));
  if(signal.aborted)throw Error('Cancelled');
  chunks.forEach((part,j)=>{
   chunksByFile.set(files[j].file,part);
   part.lines.forEach((coords,k)=>lines.push({key:iso,kind:'country',coords,sourceId:files[j].file+':'+k}));
  });
 }
 return idx.outline={key,lines,levels:{},chunksByFile};
}
function governorates(idx){
 if(!idx.govLines)idx.govLines=overviewModel.regionLines(idx.features);
 return idx.govLines;
}
const cache=new Map(),pending=new Map();
listen(async m=>{
 if(m.type==='drop'){cache.get(m.iso)?.controller?.abort();cache.delete(m.iso);pending.get(m.iso)?.abort();return;}
 try{
  if(m.type==='load'){
   const controller=new AbortController();pending.set(m.iso,controller);
   let full,lite=false;
   try{full=await read(m.file||(m.iso==='base'?'regions-all.json':'regions/'+m.iso+'.json'),controller.signal);}
   catch(err){
    if(controller.signal.aborted||!m.liteFile)throw err;
    full=await read(m.liteFile,controller.signal);lite=true;
   }
   if(controller.signal.aborted)throw Error('Cancelled');
   const idx=geo.index(full.features);idx.controller=controller;idx.features=full.features;
   idx.viewFile=m.overviewFile;idx.bb=m.bb;idx.borders={};cache.set(m.iso,idx);pending.delete(m.iso);
   // Full geometry stays here; a tiny acknowledgement crosses the thread boundary.
   send({id:m.id,result:lite?'lite':true});
  }else if(m.type==='locate'){
   let key=null;for(const iso of m.countries){const idx=cache.get(iso);if(!idx)continue;const f=geo.locate(idx,m.point);if(f){key=f.properties.key;break;}}
   send({id:m.id,result:{key,point:m.point,ready:m.countries.every(iso=>cache.has(iso))}});
  }else if(m.type==='cities'){
   const idx=cache.get(m.iso);
   if(idx){const lines=[];for(const f of m.features)for(const poly of geo.polys(f.geometry))for(const coords of poly)lines.push({key:f.properties.key||f.properties.region+'~'+f.properties.en,region:f.properties.region,kind:'city',coords});idx.cityLines=lines;idx.cityBorders={};}
   send({id:m.id,result:!!idx});
  }else if(m.type==='borders'){
   const result=[],hidden=new Set(m.hidden||[]);
   for(const iso of m.countries){
    const idx=cache.get(iso);if(!idx)continue;
    // A selected country may be thousands of kilometres from the drone.
    const level=m.level||0,step=m.step||1500;
    if(idx.bb&&!within(idx.bb,m.point,m.radius+2*step))continue;
    const enabled=m.enabled?.[iso]||m.layers;
    const local=(levels,lines,stride=step)=>borders.nearby(levels,level,lines,stride,m.point,m.radius);
    const gov=m.layers.gov&&enabled.gov?local(idx.borders,governorates(idx)):null;
    let country;
    if(m.layers.country&&enabled.country!==false){
     const outline=await outlineLines(idx,iso,m.point,m.radius+2*step);
     country=local(outline.levels,outline.lines);
    }
    for(const index of [gov,country])if(index)result.push(...borders.query(index,m.point,m.radius,s=>!hidden.has(s.key)).map(s=>({...s,iso,level,id:iso+':'+s.kind+':'+level+':'+s.id})));
    // Level 2 includes the default arrival altitude of many cities.
    if(m.layers.city&&enabled.city&&idx.cityLines&&level<=2&&m.region?.startsWith(iso+':')&&!hidden.has(m.region)){
     const city=local(idx.cityBorders,idx.cityLines,Math.min(2200,step));
     result.push(...borders.query(city,m.point,m.radius,s=>s.region===m.region&&!hidden.has(s.key)).map(s=>({...s,iso,level,id:iso+':city:'+level+':'+s.id})));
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
   if(m.point&&m.radius>0){
    const local=lines=>overviewModel.overview(overviewModel.inView(lines,m.point,m.radius),true);
    let outline;
    try{outline=await outlineLines(idx,m.iso,m.point,m.radius);}catch(err){if(idx.controller.signal.aborted)throw err;}
    const rows=[...local(outline?.lines),...local(governorates(idx)),...local(idx.cityLines)];
    send({id:m.id,result:rows});return;
   }
   const view=await viewData(idx);
   if(!idx.baseView){
    if(view)idx.baseView=view.rows;
    else{
     const outline=await outlineLines(idx,m.iso);
     idx.baseView=[...overviewModel.overview(outline.lines),...overviewModel.overview(governorates(idx))];
    }
   }
   const rows=idx.baseView.concat(overviewModel.overview(idx.cityLines));
   send({id:m.id,result:rows});
  }else if(m.type==='stats')send({id:m.id,result:{countries:cache.size,codes:[...cache.keys()]}});
 }catch(e){pending.delete(m.iso);send({id:m.id,error:String(e.message||e)});}
});
