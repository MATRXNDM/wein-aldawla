// Google's city comes in thousands of small files, and every new one stopped the picture for
// a moment (24 Dec: "بتعلق كتير"). Three savings, all before Cesium builds its first tile:
//  1. Each file lists hundreds of tiles; Cesium builds an object for all of them at once
//     (188,000 after a minute over New York, about 300 in sight). Build children on first look.
//  2. Every tile parses its own web address several times. They all have one shape: cut it.
//  3. Arrived files are opened one after another between frames, not all in one frame.
(()=>{
const T=Cesium.Cesium3DTile,S=Cesium.Cesium3DTileset?.prototype,R=Cesium.Resource?.prototype,Q=Cesium.RequestScheduler;
const HOST='https://tile.googleapis.com/',KEY='tile.googleapis.com:443';
const stats=window.TileWork={built:0,listed:0,waiting:0,longest:0};

// --- 1. tiles on demand ------------------------------------------------------------------
if(T?.prototype.updateVisibility&&S?.loadTileset){
  const whole=S.loadTileset,plan=new WeakMap();
  const make=(set,from,header,parent)=>{const t=new T(set,from,header,parent);stats.built++;++set._statistics.numberOfTilesTotal;
    set._allTilesAdditive=set._allTilesAdditive&&t.refine===Cesium.Cesium3DTileRefine.ADD;
    if(header.children?.length)plan.set(t,from);return t;};
  Object.defineProperty(T.prototype,'children',{configurable:true,
    get(){
      const list=this._kids;
      if(list.length||!this._header.children?.length)return list;
      const from=plan.get(this);if(!from)return list;
      plan.delete(this);const set=this._tileset;
      for(const h of this._header.children){const k=make(set,from,h,this);k._depth=this._depth+1;list.push(k);}
      return list;
    },
    set(v){this._kids=v;}});
  const special=h=>!!(h.implicitTiling||h.extensions?.['3DTILES_implicit_tiling']);
  S.loadTileset=function(from,json,parent){
    // Only Google's plain kind of list; anything else is built the usual way.
    if(!from?._url?.startsWith(HOST)||!/^1\.[01]$/.test(json.asset?.version)||json.asset.tilesetVersion||json.extensionsRequired?.some(x=>x!=='3DTILES_content_gltf')||special(json.root))return whole.call(this,from,json,parent);
    stats.listed++;
    const root=make(this,from,json.root,parent);
    if(parent){parent._kids.push(root);root._depth=parent._depth+1;}
    return root;
  };
  // Not marked for Cesium's "is any child in sight?" shortcut: asking every child of every tile
  // cost nearly half the frame and saved only a few tiles at the edge of the screen.
  // The city never moves: once a tile knows its place it does not need to work it out again.
  const place=T.prototype.updateTransform;
  T.prototype.updateTransform=function(parent,frame){
    if(this._placed&&!this._tileset._modelMatrixChanged&&this._verticalExaggeration===frame?.verticalExaggeration)return;
    place.call(this,parent,frame);
    this._placed=!!frame&&this._serverKey===KEY&&this._verticalExaggeration===frame.verticalExaggeration;
  };
}

// --- 2. addresses ----------------------------------------------------------------------------
if(R?.parseUrl&&Cesium.queryToObject&&Q?.getServerKey){
  const parse=R.parseUrl,key=Q.getServerKey,queries=new Map(),whole=new Map();
  R.parseUrl=function(url,merge,preserve,base){
    if(merge&&!preserve&&base&&base.startsWith(HOST)&&/^\/[^\/#%{}]+(?:\/[^\/#%{}]+)*$/.test(url)&&!url.includes('/.')){
      const i=url.indexOf('?'),q=i<0?'':url.slice(i+1);let own=queries.get(q);
      if(!own){if(queries.size>50)queries.clear();queries.set(q,own=q?Cesium.queryToObject(q):{});}
      const all={...own},old=this._queryParameters;for(const k in old)if(all[k]===undefined)all[k]=old[k];
      this._queryParameters=all;this._url=HOST+(i<0?url:url.slice(0,i)).slice(1);return;
    }
    // Every copy of a tile's request read the city's first address again, thousands of times a second.
    if(merge&&preserve&&!base&&typeof url==='string'&&url.startsWith(HOST)&&!Object.keys(this._queryParameters||{}).length){
      let done=whole.get(url);
      if(!done){parse.call(this,url,merge,preserve,base);done={url:this._url,all:{...this._queryParameters}};if(whole.size>50)whole.clear();whole.set(url,done);}
      this._url=done.url;this._queryParameters={...done.all};return;
    }
    return parse.call(this,url,merge,preserve,base);
  };
  let known=false;
  Q.getServerKey=function(url){if(known&&url.startsWith(HOST))return KEY;const k=key.call(this,url);if(k===KEY)known=true;return k;};
}

// --- 3. one at a time -----------------------------------------------------------------------------
if(R?.fetchArrayBuffer&&typeof MessageChannel==='function'){
  const get=R.fetchArrayBuffer,line=[],door=new MessageChannel(),SHARE=8;   // ms of each frame
  let spent=0,opened=0,running=false;
  const start=()=>{spent=0;opened=0;door.port2.postMessage(0);};
  door.port1.onmessage=()=>{
    const now=performance.now();
    if(opened){const took=now-opened;spent+=took;if(took>stats.longest)stats.longest=took;}
    stats.waiting=line.length;
    if(!line.length){running=false;opened=0;return;}
    if(spent>=SHARE){requestAnimationFrame(start);return;}
    opened=performance.now();line.shift()();stats.waiting=line.length;door.port2.postMessage(0);
  };
  const turn=()=>new Promise(go=>{stats.waiting=line.push(go);if(!running){running=true;requestAnimationFrame(start);}});
  R.fetchArrayBuffer=function(){
    const p=get.call(this);
    return p&&this._url?.startsWith(HOST)?p.then(data=>turn().then(()=>data)):p;
  };
}

// --- 4. drawing programs built in the background ---------------------------------------------------
// The first use of a program stops the page until the graphics card has built it: three seconds for
// the damage on the city, as long again for a new character (first visit, and after every update).
// Build the same program beside the game first; Cesium's own copy then comes ready from the browser.
// Until then the damage waits on the untouched city, and a character's part appears when it is ready.
const cx=typeof scene==='undefined'?null:scene.context,gl=cx?._gl,side=gl?.getExtension?.('KHR_parallel_shader_compile');
if(side&&typeof cx.draw==='function'){
  const jobs=new Map(),draw=cx.draw,work=window.ShaderWork={started:0,busy:false};
  function built(s,city){
    const key=s._vertexShaderText+s._fragmentShaderText;let j=jobs.get(key);
    if(!j){
      const p=gl.createProgram(),names=s._attributeLocations||{};
      for(const [type,text] of [[gl.VERTEX_SHADER,s._vertexShaderText],[gl.FRAGMENT_SHADER,s._fragmentShaderText]]){const h=gl.createShader(type);gl.shaderSource(h,text);gl.compileShader(h);gl.attachShader(p,h);gl.deleteShader(h);}
      for(const n in names)gl.bindAttribLocation(p,names[n],n);
      gl.linkProgram(p);jobs.set(key,j={p,city,at:performance.now(),done:false});
      if(city){work.started++;work.busy=true;}
    }
    return j.done;
  }
  scene.preUpdate.addEventListener(()=>{
    let wait=false;
    for(const j of jobs.values()){
      if(!j.done)j.done=gl.isContextLost()||gl.getProgramParameter(j.p,side.COMPLETION_STATUS_KHR)||performance.now()-j.at>9000;
      if(!j.done&&j.city)wait=true;
    }
    work.busy=wait;
  });
  cx.draw=function(command,pass,program,uniforms){
    const s=program||command._shaderProgram;
    if(s&&!s._program&&s._fragmentShaderText){
      const city=s._fragmentShaderText.includes('u_dmgCount');
      if((city||command.owner?.type==='GLTF')&&!built(s,city))return;
    }
    return draw.call(this,command,pass,program,uniforms);
  };
}
})();
