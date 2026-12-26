// Flight audio shares the game's single AudioContext. No fetch or synthesis until a player gesture.
const FlightAudio = (() => {
  const box=soundInput.closest('details'), key='drone-flight-audio-v1';
  let saved={};
  try { saved=JSON.parse(localStorage.getItem(key))||{}; } catch (_) {}
  const level=(v,d)=>Number.isFinite(v)?Math.max(0,Math.min(100,v)):d;
  let fxLevel=level(saved.fxLevel,55), musicLevel=level(saved.musicLevel,18);
  soundInput.id='flight-effects'; soundInput.checked=soundOn=saved.effects!==false;
  const music=document.createElement('input'), musicLabel=document.createElement('label');
  music.id='flight-music'; music.type='checkbox'; music.checked=musicOn=saved.music===true;
  musicLabel.append(music,' موسيقى الرحلة (هادية للاستكشاف)');
  box.id='flight-audio';
  const note=document.createElement('p');
  note.className='set-note';
  note.textContent='الصوت بيبلّش مع أول حركة أو اختيار شخصية. كل مستوى بينحفظ على جهازك.';
  soundStatus.setAttribute('role','status');
  function persist() {
    try { localStorage.setItem(key,JSON.stringify({effects:soundOn,music:musicOn,fxLevel,musicLevel})); } catch (_) {}
  }
  function slider(name,value,change) {
    const row=document.createElement('label'), input=document.createElement('input'), out=document.createElement('output');
    row.className='mix-level';
    input.type='range'; input.min='0'; input.max='100'; input.step='1'; input.value=String(value);
    input.setAttribute('aria-label',name); out.setAttribute('aria-hidden','true');
    const read=()=>{out.textContent=input.value+'%';input.setAttribute('aria-valuetext',input.value+' بالمية');};
    read(); input.oninput=()=>{read(); change(+input.value); apply();};
    row.append(input,out);
    return row;
  }
  const fxSlider=slider('مستوى المؤثرات',fxLevel,v=>{fxLevel=v;if(v) soundOn=soundInput.checked=true;});
  const musicSlider=slider('مستوى الموسيقى',musicLevel,v=>{musicLevel=v;if(v) musicOn=music.checked=true;});
  box.append(soundLabel,fxSlider,musicLabel,musicSlider,note,soundStatus);
  music.addEventListener('change',()=>{musicOn=music.checked;apply();});
  const enabled=()=>!!((soundOn&&fxLevel)||(musicOn&&musicLevel));
  function apply() {
    soundStatus.textContent=''; persist();
    if(!soundOn || !fxLevel) stop();
    if(!musicOn || !musicLevel) stopMusic();
    if(ctx) levels();
    if (enabled()) enableHum();
    else if(hum){hum.gain.gain.value=0; hum.ctx.suspend().catch(()=>{});}
  }
  function unlock(e) {
    if(document.hidden || (hum?.ctx.state==='running') || !enabled()) return;
    if(e.type==='keydown') {
      if(e.repeat || e.altKey || e.ctrlKey || e.metaKey || e.target?.isContentEditable ||
        !/^(Key[WASDV]|Arrow(?:Right|Left|Up|Down)|Space|ShiftLeft|ShiftRight)$/.test(e.code) ||
        /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName)) return;
    } else if (!e.target.closest?.('#c,#start-cover,#joystick,#lift,.flyer-options')) return;
    enableHum();
  }
  for (const type of ['click','pointerdown','keydown','touchend']) addEventListener(type,unlock,{capture:true,passive:true});

  let inCombat=false;
  let ctx=null, fx, score, noise=null, live=null, currentCue=null, cueId=0, lastDuck=0;
  const samples=new Map();
  const jetURL='flyers/sounds/turbine.mp3', wingURL='flyers/sounds/wingbeats.mp3';
  const gain=(n,value)=>{const g=ctx.createGain();g.gain.value=value;g.connect(n);return g;};
  const target=(param,v,k=.09)=>param.setTargetAtTime(v,ctx.currentTime,k);
  function levels() {
    target(fx.gain,soundOn?fxLevel/100:0,.035);
    const playing=!inCombat && musicOn && musicLevel>0;
    target(score.gain,playing ? musicLevel/100*(1-lastDuck) : 0,playing ? .22 : .022);
  }
  function attach(h) {
    if(!ctx) {
      ctx=h.ctx;
      const master=ctx.createDynamicsCompressor();
      master.threshold.value=-16; master.knee.value=8; master.ratio.value=4;
      master.attack.value=.008; master.release.value=.22;
      master.connect(ctx.destination); fx=gain(master,0); score=gain(master,0);
      h.gain.disconnect(); h.gain.connect(fx);
    }
    levels();
  }
  function sample(url) {
    if(!samples.has(url)) {
      // Keep a small decoded cache, including pending requests (never all GLBs' audio).
      if(samples.size>=4) samples.delete(samples.keys().next().value);
      samples.set(url,fetch(url).then(r=>{if(!r.ok)throw Error('Missing audio');return r.arrayBuffer();})
        .then(b=>ctx.decodeAudioData(b)).catch(()=>null));
    }
    return samples.get(url);
  }
  function airBuffer() {
    if(noise) return noise;
    noise=ctx.createBuffer(1,Math.floor(ctx.sampleRate*2.9),ctx.sampleRate);
    const d=noise.getChannelData(0);
    for(let i=0;i<d.length;i++) d[i]=Math.random()*2-1;
    return noise;
  }
  function voice(destination,vol=1) {
    const out=gain(destination,vol);
    const pan=ctx.createStereoPanner?.();
    if(pan) pan.connect(out);
    return {out,input:pan||out,pan,sources:new Set(),dead:false};
  }
  function track(v,n) {
    v.sources.add(n);
    n.onended=()=>{v.sources.delete(n); n.disconnect(); if(v.dead&&!v.sources.size)v.out.disconnect();};
    return n;
  }
  function end(v) {
    if(!v || v.dead) return;
    v.dead=true;
    v.out.gain.cancelScheduledValues(ctx.currentTime);
    target(v.out.gain,0,.022);
    for(const n of v.sources) { try {n.stop(ctx.currentTime+.125);} catch (_) {} }
    if(!v.sources.size)v.out.disconnect();
  }
  function stop() {
    cueId++; end(live); end(currentCue); live=currentCue=null;
  }
  function filter(to,hz,type='lowpass',q=.65) {
    const f=ctx.createBiquadFilter(); f.type=type; f.Q.value=q; f.frequency.value=hz; f.connect(to); return f;
  }
  function layer(v,buffer,hz,kind='lowpass') {
    const volume=gain(v.input,0), fl=filter(volume,hz,kind);
    const src=track(v,ctx.createBufferSource()); src.loop=true; src.buffer=buffer;
    src.connect(fl); src.start(0,Math.random()*buffer.duration);
    return {src,fl,volume:volume.gain};
  }
  function swell(v,buffer,volume,hz,rate,attack,duration,offset=0,delay=0) {
    const at=ctx.currentTime+delay, g=gain(v.input,0);
    g.gain.setValueAtTime(0,at);
    g.gain.linearRampToValueAtTime(volume,at+attack);
    g.gain.setTargetAtTime(0,at+duration*.48,duration*.092);
    const n=track(v,ctx.createBufferSource()); n.buffer=buffer; n.playbackRate.value=rate;
    n.connect(filter(g,hz)); n.start(at,offset); n.stop(at+duration);
  }
  function tone(v,hz,to,vol,delay,len) {
    const at=ctx.currentTime+delay, g=gain(v.input,0), osc=track(v,ctx.createOscillator());
    osc.frequency.setValueAtTime(hz,at); osc.frequency.exponentialRampToValueAtTime(to,at+len);
    g.gain.setValueAtTime(0,at); g.gain.linearRampToValueAtTime(vol,at+.025);
    g.gain.exponentialRampToValueAtTime(.0001,at+len);
    osc.connect(g);osc.start(at);osc.stop(at+len+.01);
  }
  // The craft sits under the music as a soft hush (owner, 26 Dec: every motor was tiring). Weapons keep their own level.
  const HUSH={rotor:.8,jet:.4,thrust:.45,flap:.62};
  function build(f) {
    const v=voice(fx,0);v.id=f.id;v.last=-1;v.hit=0;
    v.wind=layer(v,airBuffer(),680,'bandpass');
    v.low=layer(v,airBuffer(),155);
    target(v.out.gain,HUSH[f.move]||.5,.5);
    if(f.move==='flap') sample(wingURL).then(b=>{if(!v.dead)v.wings=b;});
    if(f.id==='mig23') sample(jetURL).then(b=>{
      if(!v.dead&&b)v.engine=layer(v,b,630);
    });
    if(f.move==='thrust'||f.move==='rotor') {
      const pulse=track(v,ctx.createOscillator()), depth=gain(v.low.volume,0);
      pulse.frequency.value=12; pulse.connect(depth); pulse.start();
      v.pulse=pulse; v.depth=depth.gain;
    }
    return v;
  }
  // Time to the strongest 10 ms of each recorded take, measured after mixing.
  // Keep the transient on the fastest part of the visible stroke even at 24 Hz.
  const peaks=[.181,.222,.151];
  function wingSound(v,m,up,load) {
    const main=m.stroke, dragon=m.id==='dragon', eagle=m.id==='eagle';
    const phase=main ? m.p.down : m.p.recovery;
    const eta=Math.max(0,(phase-m.phase)*m.p.duration/Math.max(.35,m.rate));
    const latency=Math.min(.09,(ctx.baseLatency||0)+(ctx.outputLatency||0));
    const hit=Math.max(.012,eta-latency);
    const rate=(dragon ? .91:eagle?1.58:1.17)*(main?1:1.22)*(.979+Math.random()*.042)*Math.min(1.20,.82+.20*m.rate);
    const strength=(dragon ? .17:eagle ? .082:.116)*(1+.30*up+.16*load+.12*m.power)*(main?1:.18);
    if(v.wings) {
      const index=v.hit++%3;
      const trim=Math.max(0,peaks[index]-hit*rate);
      const wait=Math.max(0,hit-peaks[index]/rate);
      const duration=(.69-trim)/rate;
      const cutoff=main ? (dragon?2350:eagle?5400:3250) : 3200;
      swell(v,v.wings,strength,cutoff,rate,Math.min(.04,hit*.64),duration,index*.8+trim,wait);
    }
    // A softer recovery stroke and low air pressure beneath the membrane.
    // A silent coast creates no events. The light wind bed continues independently.
    const attack=Math.min(hit,main ? .125:.084);
    swell(v,airBuffer(),strength*(main?1.15:.74),main?(dragon?290:620):730,1,
      attack,attack+(main ? .34:.18),Math.random()*1.7,hit-attack);
  }
  function move(f,power,m) {
    if(!ctx || !soundOn || !fxLevel || document.hidden || ctx.state!=='running') return;
    if(live && live.id!==f.id)stop();
    const v=live ||= build(f);
    const lift=m?.lift||0, up=Math.max(0,lift), down=Math.max(0,-lift), load=m?.load||0;
    if(m && f.move==='flap' && (m.stroke||m.returning)) wingSound(v,m,up,load);
    if(ctx.currentTime-v.last<.038) return;
    v.last=ctx.currentTime;
    // Keep the steady air bed below the wing and turbine recordings. A bank
    // makes a brief swell as we roll in, then settles at the new angle.
    const onset=Math.min(1,Math.abs(m?.roll?.v||0)*.33+(m?.accel||0)*.45+(m?.brake||0)*.28);
    const gust=(.003+.016*power+.008*load+.017*down+.012*onset)*(f.id==='mig23' ? .7 : 1);
    if(v.pan)target(v.pan.pan,Math.max(-.31,Math.min(.31,(m?.side||0)*.18+(m?.turn||0)*.11)),.14);
    target(v.wind.volume,gust*(m?.coast?1.08:1),.15);
    target(v.wind.fl.frequency,380+590*power+280*down+140*load,.19);
    if(f.id==='mig23') {
      // A field recording supplies the turbine harmonics. No sustained high-pitched oscillator.
      const thrust=.12+.88*power;
      if(v.engine) {
        target(v.engine.volume,.039+.155*thrust+.023*up,.24);
        target(v.engine.src.playbackRate,.72+.2*thrust+.03*up-.03*down,.5);
        target(v.engine.fl.frequency,480+720*thrust+150*load,.3);
      }
      target(v.low.volume,v.engine ? .055+.08*thrust : .15+.15*thrust,.3);
      target(v.low.fl.frequency,140+176*thrust,.18);
    } else if (f.move==='thrust') {
      const drive=.067+.155*power+.06*up;
      target(v.low.volume,drive);
      target(v.low.fl.frequency,205+power*370+90*up-95*down);
      target(v.pulse.frequency,(12+power*9+up*3-down*6)*(f.tone||1));
      target(v.depth,drive*.33);
    } else if (f.move==='rotor') {
      // Moving air instead of a buzz: a darker hush with a slow, shallow flutter.
      target(v.low.volume,.075+.07*power,.3); target(v.low.fl.frequency,260+power*330,.3);
      target(v.pulse.frequency,9+power*7,.3);target(v.depth,.008);
    } else {
      target(v.low.volume,.023+.045*power+.04*down+.016*onset);
    }
  }
  async function cue(f) {
    if(!ctx || !soundOn || !fxLevel || document.hidden || ctx.state!=='running')return;
    const id=++cueId; end(currentCue);
    const v=currentCue=voice(fx);
    if(f.id==='soldier') {
      swell(v,airBuffer(),.092,660,1,.06,.38);
      tone(v,350,280,.016,.02,.17);tone(v,495,440,.012,.145,.13);
      return;
    }
    const url=f.id==='mig23'?jetURL:f.voiceUrl;
    const b=url&&await sample(url);
    if(id!==cueId || v.dead || !soundOn || document.hidden || ctx.state!=='running')return;
    if(b) {
      if(f.id==='mig23') swell(v,b,.14,1450,.91,.28,1.5,2.1);
      else if(f.id==='dragon') swell(v,b,.112,1550,.84,.17,2.45,.13);
      else swell(v,b,.155,3800,1,.025,Math.min(2.5,b.duration));
    } else {
      swell(v,airBuffer(),.19,f.move==='thrust'?930:425,1,.04,.46);
      if(f.move==='rotor')tone(v,670,895,.04,.035,.19);
    }
  }

  // An original piece for the game (make-music.cjs): slow pads and a few felt-piano notes, no drums. The file carries half a second of its own wrap at each end, so
  // the loop points never touch the silence an MP3 encoder adds.
  const musicURL='flyers/sounds/horizon.mp3', LOOP=64, PAD=.5;
  let song=null, tune=null, pending=false, retry=0, place=0;
  function stopMusic() {
    if(!ctx || !tune)return;
    const t=tune;tune=null;
    place=(place+ctx.currentTime-t.at)%LOOP;
    t.volume.gain.cancelScheduledValues(ctx.currentTime);
    target(t.volume.gain,0,.05);
    try {t.src.stop(ctx.currentTime+.3);} catch (_) {}
  }
  function tick(speed) {
    if(inCombat||!ctx || ctx.state!=='running'||!musicOn||!musicLevel||document.hidden)return;
    const duck=Math.min(.22,speed*.2);
    if(Math.abs(duck-lastDuck)>.025) {
      lastDuck=duck;target(score.gain,musicLevel/100*(1-duck),.46);
    }
    if(tune || pending)return;
    if(!song) {
      if(ctx.currentTime<retry)return;
      pending=true;retry=ctx.currentTime+20;
      fetch(musicURL).then(r=>{if(!r.ok)throw Error('Missing music');return r.arrayBuffer();})
        .then(b=>ctx.decodeAudioData(b)).then(b=>{song=b;}).catch(()=>{}).then(()=>{pending=false;});
      return;
    }
    // Carry on from where it paused, so a fight does not restart the piece.
    const volume=gain(score,0), src=ctx.createBufferSource();
    src.buffer=song;src.loop=true;src.loopStart=PAD;src.loopEnd=PAD+LOOP;
    src.connect(volume);src.onended=()=>{src.disconnect();volume.disconnect();};
    src.start(ctx.currentTime,PAD+place);target(volume.gain,.7,1.2);
    tune={src,volume,at:ctx.currentTime};
  }
  function combat(active) {
    inCombat=active;
    if(active)stopMusic();
    if(ctx)levels();
  }
  function effects() {
    if(!ctx || !soundOn || !fxLevel || document.hidden)return null;
    return {ctx,fx,level:fxLevel/100,gain,target,sample,airBuffer,filter,voice,end,track,swell,tone,layer};
  }
  return {enabled,apply,attach,stop,move,cue,tick,combat,effects};
})();
