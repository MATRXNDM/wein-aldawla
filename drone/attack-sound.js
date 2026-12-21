// The existing effects fader and compressor also own weapons, warnings and radio.
const AttackSound = (() => {
  let live=null, breath=null, generation=0, radio=null, playing=false, next=[], dragon=false;
  const audio=()=>FlightAudio.effects();
  const lineURL=k=>'audio/radio/'+k+'.mp3';
  function stopRadio(){
    generation++;next=[];playing=false;
    if(radio){radio.onended=null;radio.stop();radio=null;}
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
    src.buffer=b;src.connect(a.gain(a.fx,.92));src.onended=done;src.start();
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
  function start(id) {
    stop();dragon=id==='dragon';FlightAudio.combat(true);
    const a=audio();
    if(a)bus(a);
    if(dragon)roar(true);else report('open');
  }
  function stop(){
    stopRadio();FlightAudio.combat(false);
    if(live)live.endVoice();
    live=null;breath=null;
  }
  function bus(a){
    if(!live)live=a.voice(a.fx);
    const v=live;
    if(!v.endVoice)v.endVoice=()=>a.end(v);
    return v;
  }
  function noise(kind,volume=1,delay=0,duration=0) {
    const a=audio();if(!a)return;
    const v=bus(a),hiss=(vol,hz,len,attack=.01,offset=0)=>a.swell(v,a.airBuffer(),vol*volume,hz,1,attack,len,0,delay+offset);
    const note=(from,to,vol,len,off=0)=>a.tone(v,from,to,vol*volume,delay+off,len);
    if(kind==='missile'){hiss(.47,2400,.55);note(360,60,.105,.33);}
    if(kind==='flare'){hiss(.25,4400,.33);hiss(.22,3600,.36,.01,.08);}
    if(kind==='whistle'){note(1450,230,.077,duration);note(1080,340,.035,duration*.98);}
    if(kind==='boom'||kind==='bomb'){
      const big=kind==='bomb';
      note(big?100:150,33,.6,big?2.4:1.3);hiss(.91,3100,.21);
      hiss(1.7,big?290:490,big?2.75:1.62,.049);hiss(.52,710,1,.04,.13);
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
    if(!b||v.dead||v!==live)return;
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
      const v=bus(a),wind=a.layer(v,a.airBuffer(),850);
      const layer=breath={wind,stop(){for(const item of [wind,this.growl])if(item){
        a.target(item.volume,0,.034);item.src.stop(a.ctx.currentTime+.19);
      }}};
      a.sample('flyers/sounds/dragon.mp3').then(b=>{
        if(b&&breath===layer&&!v.dead)layer.growl=a.layer(v,b,2300);
      });
    }
    a.target(breath.wind.volume,.13+power*.31);
    a.target(breath.wind.fl.frequency,650+power*1500);
    if(breath.growl)a.target(breath.growl.volume,.125+.36*power);
  }
  return {start,stop,report,noise,roar,flame,stopRadio};
})();
