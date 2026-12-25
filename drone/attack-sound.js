// The existing effects fader and compressor also own weapons, warnings and radio.
const AttackSound = (() => {
  let live=null, breath=null, generation=0, radio=null, playing=false, next=[], dragon=false;
  const missiles=new Map(),voices=new Set();
  // Include delayed explosions and fading motors until Web Audio's onended
  // releases them. Leave headroom for an incoming warning and radio.
  const mobile=typeof matchMedia==='function'&&matchMedia('(pointer: coarse)').matches;
  const maxSources=mobile?24:36,maxMotors=mobile?3:5;
  function room(count,priority=false){
    let used=0;
    for(const v of voices){
      if(v.dead&&!v.sources.size)voices.delete(v);
      else used+=v.sources.size;
    }
    return used+count<=maxSources-(priority?0:5);
  }
  function voice(a,to){
    const v=a.voice(to);voices.add(v);return v;
  }
  let mix=null;
  const audio=()=>FlightAudio.effects();
  const lineURL=k=>'audio/radio/'+k+'.mp3';
  function stopRadio(){
    generation++;next=[];playing=false;
    if(radio){const src=radio;radio=null;src.onended=null;src.stop();src.disconnect();}
  }
  async function pump(){
    if(playing||!next.length)return;
    const a=audio();if(!a){next=[];return;}
    playing=true;
    const token=generation, key=next.shift();
    const b=await a.sample(lineURL(key));
    if(token!==generation)return;
    const done=()=>{if(token===generation){radio=null;playing=false;pump();}};
    if(!b||!audio()){done();return;}
    const src=radio=a.ctx.createBufferSource();
    src.buffer=b;src.connect(a.gain(a.fx,.92));src.onended=()=>{src.disconnect();done();};src.start();
  }
  function report(key){
    if(dragon||!audio())return;
    if(key==='open')next=['open1','open2','open3'];
    else if(key==='calm'||key==='hit'){
      stopRadio();
      next=[key+(1+Math.floor(Math.random()*4))];
    }else{
      // Skip stale reports during rapid fire, but let the current speaker finish.
      next=[String(key).padStart(2,'0')];
    }
    pump();
  }
  // True once the sounds are read in, or on their way.
  function prime(){const a=audio();if(!a)return false;load(a);return true;}
  function start(id) {
    stop();dragon=id==='dragon';FlightAudio.combat(true);
    const a=audio();
    if(a){bus(a);if(!dragon)load(a);}
    if(dragon)roar(true);else report('open');
  }
  function stop(){
    stopMissiles();stopRadio();FlightAudio.combat(false);
    if(live)live.endVoice();
    live=null;breath=null;
  }
  function weapons(a){
    if(!mix){
      // Round off coincident launches and blasts before the shared compressor.
      // Keep low signals at unity and leave the player's effects fader in control.
      const soft=a.ctx.createWaveShaper();
      soft.curve=Float32Array.from({length:1025},(_,i)=>1.25*Math.tanh(6*(i/512-1)/1.25));
      soft.connect(a.fx);mix=a.gain(soft,1/6);
    }
    return mix;
  }
  function bus(a){
    if(!live)live=voice(a,dragon?a.fx:weapons(a));
    const v=live;
    if(!v.endVoice)v.endVoice=()=>a.end(v);
    return v;
  }
  // Each motor runs on the projectile's clock. Looping avoids a gap on a long
  // flight, even when rendering is slower than the audio clock.
  function endMissile(m){
    const f=missiles.get(m);
    if(f){missiles.delete(m);f.a.end(f.v);}
  }
  function stopMissiles(){for(const m of missiles.keys())endMissile(m);}
  function motor(m,listener,right){
    let f=missiles.get(m);
    if(m.age>=m.duration||(!f&&m.age>0))return endMissile(m);
    if(f&&m.age<f.next)return;
    const a=audio();if(!a)return endMissile(m);
    if(!f){
      if(missiles.size>=maxMotors||!room(3))return;
      const v=voice(a,weapons(a)),air=a.airBuffer();
      f={a,v};
      missiles.set(m,f);
      f.roar=a.layer(v,air,480);f.rush=a.layer(v,air,2100,'bandpass');
      if(!play(a,bus(a),'launch',.95,0,.93+Math.random()*.16))a.swell(v,air,1.15,5300,1,.008,.22);
    }
    f.next=m.age+.05;
    const u=m.age/m.duration,dx=m.end.x-m.start.x,dy=m.end.y-m.start.y,dz=m.end.z-m.start.z;
    const x=m.start.x+dx*u-listener.x,y=m.start.y+dy*u-listener.y,z=m.start.z+dz*u-listener.z;
    const distance=Math.max(1,Math.hypot(x,y,z)),near=1/Math.sqrt(1+distance/480);
    const radial=(dx*x+dy*y+dz*z)/(distance*m.duration);
    const pitch=1-.22*Math.tanh(radial/650)+.21*Math.exp(-m.age*5);
    const sweep=near*pitch*(1+.065*Math.sin(m.age*19));
    const set=(param,value)=>a.target(param,value,.032);
    set(f.roar.volume,2.45*near);set(f.rush.volume,1.12*near);
    set(f.roar.fl.frequency,160+370*sweep);set(f.rush.fl.frequency,560+1850*sweep);
    set(f.rush.src.playbackRate,pitch);
    if(f.v.pan&&right)set(f.v.pan.pan,.9*(x*right.x+y*right.y+z*right.z)/distance);
  }
  let motorWarning=false;
  function missile(m,listener,right){
    try{motor(m,listener,right);}
    catch(error){
      endMissile(m);
      if(!motorWarning){motorWarning=true;console.warn('Missile audio unavailable',error);}
    }
  }
  // Recordings made for the game (tmp/F28/blasts.cjs), kept outside the small shared cache.
  const takes=new Map(),loading=new Set();
  function load(a){
    for(const name of ['launch','blast1','blast2','nuke']){
      if(takes.has(name)||loading.has(name))continue;
      loading.add(name);
      fetch('flyers/sounds/'+name+'.mp3').then(r=>{if(!r.ok)throw Error('Missing audio');return r.arrayBuffer();})
        .then(b=>a.ctx.decodeAudioData(b)).then(b=>takes.set(name,b)).catch(()=>{}).then(()=>loading.delete(name));
    }
  }
  // Air swallows the crack and leaves the thud: the farther, the duller.
  function play(a,v,name,volume,delay,rate=1,bright=1){
    const b=takes.get(name);if(!b)return false;
    const at=a.ctx.currentTime+delay,src=a.track(v,a.ctx.createBufferSource()),g=a.gain(v.input,volume);
    src.buffer=b;src.playbackRate.value=rate;src.connect(a.filter(g,Math.min(19000,(650+17000*volume*volume)*bright)));src.start(at);
    return true;
  }
  // A heavy body tearing through the air, lower as it drops away.
  function falling(a,v,duration){
    const at=a.ctx.currentTime;
    for(const [from,to,q,level] of [[1250,310,7,2.2],[2600,700,3,.7],[420,150,1.2,1.2]]){
      const src=a.track(v,a.ctx.createBufferSource()),g=a.gain(v.input,0),f=a.filter(g,from,'bandpass',q);
      src.buffer=a.airBuffer();src.loop=true;src.connect(f);
      f.frequency.setValueAtTime(from,at);f.frequency.exponentialRampToValueAtTime(to,at+duration);
      g.gain.setValueAtTime(0,at);g.gain.linearRampToValueAtTime(level,at+.4);g.gain.linearRampToValueAtTime(level*.35,at+duration*.9);g.gain.linearRampToValueAtTime(0,at+duration);
      src.start(at);src.stop(at+duration);
    }
  }
  function noise(kind,volume=1,delay=0,duration=0) {
    const a=audio();if(!a)return;
    const cost={bomb:1,fall:1,boom:1,alarm:5,incoming:2,pant:6,flare:2,whistle:3}[kind];
    if(!cost||volume<.025||!room(cost,kind==='alarm'||kind==='incoming'||kind==='bomb'))return;
    const v=bus(a),hiss=(vol,hz,len,attack=.01,offset=0)=>a.swell(v,a.airBuffer(),vol*volume,hz,1,attack,len,0,delay+offset);
    const note=(from,to,vol,len,off=0)=>a.tone(v,from,to,vol*volume,delay+off,len);
    if(kind==='bomb'&&play(a,v,'nuke',volume*1.5,delay,1,1.6))return;
    if(kind==='fall'&&play(a,v,'blast2',volume*1.1,delay,.58))return;
    if(kind==='boom'&&play(a,v,Math.random()<.5?'blast1':'blast2',volume*1.15,delay,.9+Math.random()*.22))return;
    if(kind==='whistle')return falling(a,v,duration);
    if(kind==='flare'){hiss(.25,4400,.33);hiss(.22,3600,.36,.01,.08);}
    if(kind==='boom'||kind==='bomb'||kind==='fall'){
      // Until the recordings have arrived.
      note(150,33,.6,1.3);hiss(.91,3100,.21);
      hiss(1.7,490,1.62,.049);hiss(.52,710,1,.04,.13);
    }
    if(kind==='alarm'){
      for(let i=0;i<5;i++)note(i%2?680:990,i%2?590:900,.085,.31,i*.24);
    }
    if(kind==='incoming'){note(740,1080,.055,.18);note(740,1080,.055,.18,.22);}
    if(kind==='pant')for(let i=0;i<3;i++){hiss(.29,570,.78,.16,1.06*i);hiss(.17,920,.36,.05,1.06*i+.61);}
  }
  async function roar(entry=false,power=.5) {
    const a=audio();if(!a)return;
    const v=bus(a),b=await a.sample('flyers/sounds/dragon.mp3');
    if(!b||v.dead||v!==live||!room(entry?3:1))return;
    if(entry) {
      a.swell(v,b,.47,3900,1.22,.055,2.45);
      a.swell(v,b,.38,1350,.67,.13,3.7,0,.07);
      a.swell(v,b,.53,2100,.88,.1,3.05,0,2.1);
    } else a.swell(v,b,.21+.4*power,1900+power*1800,.78+power*.28,.08,2.9);
  }
  function flame(power){
    const a=audio();
    if(!a||power===null){
      if(breath){breath.stop();breath=null;}
      return;
    }
    if(!breath){
      if(!room(1))return;
      const v=bus(a),wind=a.layer(v,a.airBuffer(),850);
      const layer=breath={wind,stop(){for(const item of [wind,this.growl])if(item){
        a.target(item.volume,0,.034);item.src.stop(a.ctx.currentTime+.19);
      }}};
      a.sample('flyers/sounds/dragon.mp3').then(b=>{
        if(b&&breath===layer&&!v.dead&&room(1))layer.growl=a.layer(v,b,2300);
      });
    }
    a.target(breath.wind.volume,.13+power*.31);
    a.target(breath.wind.fl.frequency,650+power*1500);
    if(breath.growl)a.target(breath.growl.volume,.125+.36*power);
  }
  return {prime,start,stop,report,noise,roar,flame,stopRadio,missile,stopMissiles};
})();
