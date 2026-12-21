// Attack mode is a flight overlay. Navigation, camera ownership and normal input
// remain with flight.js. Only the current pilot's record is mounted in the scene.
const AttackMode=(()=>{
  const C=Cesium,V=C.Cartesian3,R=AttackRules,W=AttackWorld,A=AttackSound;
  const hud=$('attack-hud'),toggle=$('attack-toggle'),fire=$('attack-fire'),status=$('attack-status');
  {const hb=$('home-button');if(hb?.parentElement){hb.parentElement.insertBefore(toggle,hb.nextSibling);toggle.className=hb.className;toggle.title='وضع القتال — F';toggle.innerHTML='⚔️';}}
  const flash=$('attack-tint'),results=$('attack-results'),numbers=new Intl.NumberFormat('ar');
  const shots=[],bursts=[],seekers=[],flares=[],held=new Set();
  const center=(a,b,t)=>V.lerp(a,b,t,new V());
  const dist=(a,b)=>V.distance(a,b);
  const local=(x,y,z)=>C.Matrix4.multiplyByPoint(drone.modelMatrix,new V(x*drone.scale,y*drone.scale,z*drone.scale),new V());
  const count=n=>numbers.format(Math.round(n));
  let id=null,record=null,run=null,lastRun=null,clock=0,power=0,charge=0,pulse=0,roar=0;
  let glow=0,shake=0,white=0,hurt=0,decoy=0,focus=null,beam=null,warning='',warnTime=0;
  let checkAt=0,saveAt=0,ready=false,aimOffset=0;
  const mig=()=>id==='mig23';
  const active=()=>!!(record&&drone&&!document.hidden&&!photoMode&&!prefs.hideAll&&!flight&&!panelOpen()&&!$('start-cover'));
  // Cesium 1.122 calls preRender outside its renderError handler. An exception
  // escaping either callback disables the viewer's entire animation loop.
  const reported=new Set();
  function guard(fn){
    return (...args)=>{
      try{return fn(...args);}
      catch(error){
        if(!reported.has(fn)){reported.add(fn);console.warn('Attack '+fn.name,error);}
      }
    };
  }
  function notice(text,seconds=3){warning=text;warnTime=clock+seconds;}
  function unavailable(){notice('ما قدرنا نحفظ الضرر. تأكّد إنّ في مساحة بالمتصفّح.',8);}
  function archive(key){
    let store;try{store=localStorage;}catch(_){}
    return R.archive(key,store,unavailable);
  }
  function showTotals(){
    if(!lastRun||!record)return;
    $('attack-heading').textContent='حصيلة الهجوم · '+flyerCur.name;
    const grid=$('attack-totals');grid.replaceChildren();
    function cell(tag,value){
      const el=document.createElement(tag);el.textContent=value;grid.append(el);
    }
    for(const t of ['الضرر','هالمرّة','المجموع'])cell('strong',t);
    const fields={hits:'الضربات',...(mig()?{missile:'الصواريخ',bomb:'القنابل'}:{fire:'ضربات النار'}),
      cars:'السيارات',area:'المساحة (م²)',wounds:'إصاباتك'};
    for(const [key,label] of Object.entries(fields)){
      cell('span',label);cell('b',count(record.stats[key]-lastRun.base[key]));cell('span',count(record.stats[key]));
    }
  }
  panelIds.push('attack-results');
  $('attack-resume').onclick=()=>closePanels();
  const settings=document.createElement('details');
  settings.className='set-group';settings.id='attack-settings';
  settings.innerHTML='<summary>ضرر الهجوم</summary><p class="set-note">كل شخصية إلها حفرها وإصاباتها. التصفير بيمسح آثارها وإحصائياتها من هالجهاز.</p>';
  for(const key of ['dragon','mig23']){
    const btn=document.createElement('button'), label='صفّر ضرر '+flyerById(key).name;
    btn.textContent=label;btn.type='button';settings.append(btn);
    let timer;
    btn.onclick=()=>{
      if(!timer){
        btn.textContent='متأكّد؟ اضغط مرّة تانية للمسح';
        timer=setTimeout(()=>{timer=null;btn.textContent=label;},4000);return;
      }
      clearTimeout(timer);timer=null;
      if(key===id){clear();record.reset();W.clear();}else archive(key).reset();
      btn.textContent='تمّ التصفير';setTimeout(()=>{btn.textContent=label;},1500);
    };
  }
  $('settings-panel').append(settings);
  const help=document.createElement('p');help.id='attack-help';
  $('keys').prepend(help);
  const tips=[...$('keys').querySelectorAll('b')];
  function sync(){
    const key=flyerCur.id;
    if(key===id)return;
    clear();W.clear();id=key;record=R.armed(id)?archive(id):null;
    $('attack-bomb').hidden=$('attack-flare').hidden=!mig();
    fire.querySelector('span').textContent=mig()?'صاروخ':'نار';
    help.hidden=!record;
    help.textContent='وضع القتال F · إطلاق: زر الماوس اليمين'+(mig()?' · قنبلة Q · شعلات B':'');
    for(const el of tips){
    }
    toggle.hidden=!record;
  }
  function release(){
    held.clear();fire.classList.remove('held');beam=null;charge=power=0;A.flame(null);
  }
  function clear(){
    release();A.stop();record?.save();run=lastRun=null;focus=null;aimOffset=0;
    shots.length=bursts.length=seekers.length=flares.length=0;
    shake=glow=hurt=white=decoy=0;warnTime=checkAt=0;ready=false;
    if(drone&&id==='dragon'&&flyerCur.id===id){drone.color=C.Color.WHITE;drone.silhouetteSize=0;}
    hud.hidden=true;hud.classList.remove('live');toggle.setAttribute('aria-pressed','false');
    toggle.textContent='⚔️';flash.style.background='';
  }
  function enter(){
    if(run)return;
    run=R.sortie(id,record);lastRun=null;roar=5.2;power=charge=0;
    hud.classList.add('live');toggle.setAttribute('aria-pressed','true');toggle.textContent='⚔️ وقّف';
    A.start(id);
    if(!mig())shake=.015;
  }
  function finish(){
    if(!run)return;
    lastRun=run;run=null;release();A.stop();record.save();
    seekers.length=0;hud.classList.remove('live');toggle.setAttribute('aria-pressed','false');
    toggle.textContent='⚔️';
    if(!mig())A.noise('pant');
    showTotals();if(active()){togglePanel('attack-results');panelReturnFocus=$('c');}
  }
  function feedback(point,kind){
    const f=R.feedback(dist(point,dronePos()),kind);
    shake=Math.max(shake,f.shake);
    if(!prefs.reduceMotion&&f.vibrate>0)navigator.vibrate?.(f.vibrate);
    if(kind!=='fire')A.noise(kind==='bomb'?'bomb':'boom',f.volume,f.delay);
    if(kind==='bomb')white=Math.max(white,Math.max(.23,f.volume));
  }
  const strike=guard(function strike(p,kind,strength=0){
    const sortie=run||lastRun;if(!sortie)return;
    const {site,level}=sortie.hit(p,kind,strength,st,Date.now());
    focus=site;
    if(mig()&&run)A.report(level);
    const point=W.world(site);
    feedback(point,kind);
    if(kind!=='fire')bursts.push({basis:W.frame(site),point,big:kind==='bomb',age:0});
    if(!run){record.save();showTotals();}
  });
  function target(){
    const p=W.aim();
    if(!p){notice('وجّه الإشارة عالأرض',1.4);return null;}
    return p;
  }
  const shoot=guard(function shoot(){
    run.touch();
    const p=target();
    if(!mig()){
      beam=p?W.world(p):null;
      if(p)strike(W.groundPoint(p,10+10*power),'fire',power);
    }else if(p){
      const start=drone.show?local(1,shots.length%2?3:-3,1):V.clone(dronePos());
      const end=W.world(p);
      const shot={kind:'missile',start,end,p,age:0,duration:Math.max(.11,Math.min(5,dist(start,end)/790))};
      shots.push(shot);
      A.missile(shot,dronePos(),viewer.camera.rightWC);
    }
  });
  function bomb(){
    const h=W.surface(st,ground),alt=Math.max(1,st.h-h);
    const duration=Math.min(7,Math.sqrt(2*alt/9.81));
    const p=R.offset(st,Math.sin(st.heading)*vel.f*duration,Math.cos(st.heading)*vel.f*duration);
    p.h=W.surface(p,h);
    shots.push({kind:'bomb',age:0,duration,p,alt,start:V.clone(dronePos()),end:W.world(p)});
    A.noise('whistle',1,0,duration);
  }
  function flare(){
    const basis=W.frame(st);
    const packet={basis,age:0,heading:st.heading};
    flares.push(packet);decoy=2.9;A.noise('flare');
    for(const m of seekers)if(!m.decoy)m.decoy=packet;
  }
  const press=guard(function press(action,source){
    sync();if(!active())return;
    enableHum();
    if(action==='toggle'){if(run)finish();else enter();return;}
    if(!run)return;
    if(action==='flare'){if(mig()){flare();run.touch();}return;}
    run.touch();
    if(action==='bomb'){if(mig())bomb();return;}
    if(held.size===0){power=charge=0;shoot();pulse=mig()?.32:.47;}
    held.add(source);fire.classList.add('held');
  });
  function lift(source){if(held.delete(source)&&!held.size)release();}
  addEventListener('keydown',e=>{
    if(e.defaultPrevented||e.altKey||e.ctrlKey||e.metaKey||e.target?.isContentEditable||
      /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName)||!R.armed(flyerCur.id))return;
    sync();if(!active())return;
    const action=({KeyF:'toggle',...(mig()?{KeyB:'flare',KeyQ:'bomb'}:{})})[e.code];
    if(!action)return;
    e.preventDefault();
    if(e.repeat)return;
    if(action==='home')shortcuts.KeyR();
    else if(action==='up')pressMovement('KeyE');
    else press(action,'key');
  },true);
  addEventListener('mousedown',e=>{if(e.button!==2||!run)return;e.preventDefault();press('fire','mouse');},true);
  addEventListener('mouseup',e=>{if(e.button===2)lift('mouse');},true);
  addEventListener('contextmenu',e=>{if(run)e.preventDefault();});
  touchResets.push(release);
  addEventListener('blur',release);
  function save(){release();record?.save();}
  addEventListener('pagehide',save);
  document.addEventListener('visibilitychange',()=>{if(document.hidden){save();A.stopMissiles();A.stopRadio();}});
  for(const action of ['toggle','fire','bomb','flare']){
    const b=$('attack-'+action);
    b.addEventListener('pointerdown',e=>{
      if(e.button!==0)return;
      e.preventDefault();try{b.setPointerCapture(e.pointerId);}catch{}press(action,e.pointerId);
    });
    for(const t of ['pointerup','pointercancel','lostpointercapture'])b.addEventListener(t,e=>lift(e.pointerId));
    b.addEventListener('click',e=>{if(e.detail===0){press(action,'access');lift('access');}});
    b.addEventListener('contextmenu',e=>e.preventDefault());
  }
  function pointOfFlare(packet,side=1,index=0){
    const t=packet.age,h=packet.heading,a=(32+9*index)*side*t,b=-52*t;
    return W.at(packet.basis,a*Math.cos(h)+b*Math.sin(h),-a*Math.sin(h)+b*Math.cos(h),-8*t*t+4*t*index);
  }
  function incoming(pos){
    const a=st.heading+(Math.random()-.5)*2.7;
    const h=Math.max(40,Math.min(440,st.h-ground-10)),speed=Math.max(240,Math.min(1800,Math.abs(vel.f)*1.2+170));
    const start=W.at(W.frame(st),Math.sin(a)*speed*3.8,Math.cos(a)*speed*3.8,-h);
    const v=V.normalize(V.subtract(pos,start,new V()),new V());
    seekers.push({x:start.x,y:start.y,z:start.z,v,life:10,speed,fuse:Math.max(12,.035*speed),
       decoy:decoy>0?flares.at(-1):null});
    A.noise('incoming');
  }
  function defend(dt,pos){
    for(let i=seekers.length-1;i>=0;i--){
      const m=seekers[i],target=m.decoy?pointOfFlare(m.decoy):pos;
      let result;
      for(let t=dt;t>0;t-=1/60){
        result=R.chase(m,target,Math.min(t,1/60));
        if(result!=='flying')break;
      }
      if(result==='flying'||!result)continue;
      seekers.splice(i,1);
      if(result==='hit'&&!m.decoy){
        record.wound();hurt=3.1;shake=.033;A.noise('alarm');A.report('hit');
        if(!prefs.reduceMotion)navigator.vibrate?.([90,60,120]);
      }else if(m.decoy)notice('الشعلات ضلّلت الصاروخ');
      else notice('فلتّ من الصاروخ!');
    }
  }
  const impact=guard(function impact(m){
    strike(W.groundPoint(m.p,m.kind==='bomb'?62:12),m.kind);
  });
  function advance(dt,pos){
    sync();if(!record)return;
    clock+=dt;
    const ok=active();hud.hidden=!ok;
    if(!ok&&held.size)release();
    hurt=Math.max(0,hurt-dt);decoy=Math.max(0,decoy-dt);
    if(run){
      if(held.size){
        charge+=dt;power=R.strength(charge);
        if((pulse-=dt)<=0){shoot();pulse+=mig()?.32:.47;}
        if(!mig()){A.flame(power);if(run.seconds>=roar){A.roar(false,power);roar=run.seconds+5+Math.random()*2;}}
      }
      const state=run.step(dt,st,!!held.size);
      if(state.left)A.report('calm');
      if(state.done)finish();
      else if(ok){
        if(state.launch)incoming(pos);
        defend(dt,pos);
      }
    }
    for(let i=shots.length-1;i>=0;i--){
      const m=shots[i];
      m.age+=dt;
      // Retire first. A failed height sample or effect must never replay a hit.
      const landed=m.age>=m.duration;
      if(landed)shots.splice(i,1);
      if(m.kind==='missile')A.missile(m,pos,viewer.camera.rightWC);
      if(landed)impact(m);
    }
    if(clock>=saveAt){record.save();saveAt=clock+.35;}
    const rage=run&&!mig()&&!prefs.reduceMotion?Math.max(0,Math.min(1,run.seconds*5,(2.65-run.seconds)*1.65)):0;
    aimOffset+=((ok?(run?.39:.22):0)-aimOffset)*(1-Math.exp(-dt*7));
    if(flightRig){flightRig.state.rage=rage;flightRig.state.aimOffset=aimOffset;}
    if(!mig()&&drone){
      glow=run?Math.min(1,glow+dt*4):Math.max(0,glow-dt*.38);
      if(glow||ready){
        drone.color=new C.Color(1,1-.8*glow,1-.82*glow,1);
        drone.silhouetteColor=new C.Color(1,.078,.025,.8*glow);drone.silhouetteSize=2.4*glow;
        ready=glow>0;
      }
    }
    if(shake>.00015&&!prefs.reduceMotion){
      viewer.camera.lookRight(shake*Math.sin(clock*107));viewer.camera.lookUp(shake*.78*Math.cos(clock*89));
    }
    shake*=Math.exp(-dt*6.8);
    if(white||hurt||flash.style.background){
      flash.style.background=hurt>0?'radial-gradient(ellipse,transparent 44%,rgba(205,25,10,'+Math.min(.55,hurt*.48)+'))':
        (white>.01&&!prefs.reduceMotion?'rgba(255,250,235,'+Math.min(.87,white)+')':'');
      white=white>.01?white*Math.exp(-dt*6):0;
    }
    if(clock>=checkAt){
      checkAt=clock+.1;
      const enemy=seekers.some(m=>!m.decoy);
      const caption=hurt?'انضربت!':enemy?'صاروخ وراك!':clock<warnTime?warning:'';
      const info=[caption];
      if(run)info.push('ضربات '+count(record.stats.hits-run.base.hits));
      if(record.stats.wounds)info.push('إصاباتك '+count(record.stats.wounds));
      const text=info.filter(Boolean).join('  ·  ');
      status.classList.toggle('danger',!!hurt||enemy);
      status.hidden=!text;if(status.textContent!==text)status.textContent=text;
      hud.style.setProperty('--heat',held.size&&!mig()?'rgb('+R.fireColor(power).join(',')+')':'#ffd8a0');
    }
  }
  function stream(a,b,color,power,air){
    const length=dist(a,b),near=drone.scale*(air?1.15:.52);
    for(let i=0;i<40;i++){
      // Dense near the mouth, with wider spacing down the projected cone.
      const u=((i+clock*19)%40)/40,t=u*u;
      const p=center(a,b,t),w=(near+Math.min(32,length*.025)*t)*(1+power*.73)*(.87+.14*Math.sin(i*4+clock*37));
      p.z+=w*.13*Math.sin(i+clock*26);
      W.sprite(p,w*1.9,color,.88-.26*t,1.2);
      if(i%2===0)W.sprite(p,w*.74,power>.73?[255,193,255]:[255,236,135],.84);
    }
  }
  function explosion(b){
    const t=b.age,large=b.big,r=large?62:12;
    if(t<1.1)W.sprite(b.point,r*(.65+2.9*Math.sqrt(t)),[255,164,58],1-t/1.1,1.55);
    if(!large)return;
    const at=(x,y,z)=>W.at(b.basis,x,y,z),fade=Math.min(1,(8-t)/3);
    if(t<2.15){
      const size=28+150*t;
      for(let i=0;i<72;i++){
        const a=i*Math.PI/36;
        W.sprite(at(Math.cos(a)*size,Math.sin(a)*size,4),size*.145,[255,226,184],.86-t*.4,.49);
      }
    }
    const height=12+144*(1-Math.exp(-t*.8));
    for(let i=0;i<10;i++)W.sprite(at(0,0,i*height*.1),32+Math.sin(i+t)*6+t*3,[79,66,59],fade*.93,1.65);
    for(let i=0;i<23;i++){
      const a=i*2.4+t*.11,k=Math.sqrt(i/23)*(26+8*t);
      W.sprite(at(k*Math.cos(a),k*Math.sin(a),height+24*Math.cos(i*.13)+7*Math.sin(i+t)),
        63+5*t,t<.75?[255,132,43]:i%2?[85,74,68]:[122,107,94],fade);
    }
  }
  function draw(dt,pos){
    if(!record)return;
    W.update(record,dt,focus,Date.now());
    W.burn(Date.now(),clock,pos);
    for(const s of shots){
      const u=s.age/s.duration;
      if(s.kind==='bomb'){
        const p=center(s.start,s.end,u);
        const normal=V.normalize(s.start,new V());
        V.add(p,V.multiplyByScalar(normal,(u-u*u)*s.alt,normal),p);
        W.sprite(p,4.4,[31,28,26],1,2.2);
      }else{
        const p=center(s.start,s.end,u);
        W.sprite(p,5,[255,239,154]);
        for(let i=1;i<23;i++){
          const t=u-i*.017/s.duration;if(t<0)break;
          W.sprite(center(s.start,s.end,t),2+i*.46,[197,195,188],.86-i*.036);
        }
      }
    }
    for(let i=bursts.length-1;i>=0;i--){
      const b=bursts[i];b.age+=dt;
      if(b.age>(b.big?8:1.1))bursts.splice(i,1);else explosion(b);
    }
    for(let i=flares.length-1;i>=0;i--){
      const f=flares[i];f.age+=dt;
      if(f.age>3.8){flares.splice(i,1);continue;}
      for(const side of [-1,1])for(let n=0;n<4;n++){
        const p=pointOfFlare(f,side,n);
        W.sprite(p,14,[255,104,19],1-f.age/4);
        W.sprite(p,6,[255,255,193],1-f.age/4);
      }
    }
    for(const m of seekers){
      W.sprite(m,7,[255,78,30]);
      for(let j=1;j<=11;j++)W.sprite(new V(m.x-m.v.x*j*4,m.y-m.v.y*j*4,m.z-m.v.z*j*4),3+j*.91,[130,122,110],.88-j*.062);
    }
    if(run&&!mig()&&drone){
      const mouth=drone.show?local(3.43,0,3.84):W.at(W.frame(st),0,0,-.85);
      if(run.seconds>.23&&run.seconds<2.25){
        const t=run.seconds,a=st.heading+.24*Math.sin(t*9),size=drone.scale*15;
        stream(mouth,W.at(W.frame(W.geo(mouth)),size*Math.sin(a),size*Math.cos(a),size*(.7+.25*Math.sin(t*5))),[255,87,17],.55,true);
      }
      if(held.size&&beam)stream(mouth,beam,R.fireColor(power),power,false);
    }
  }
  function drawFrame(dt,pos){
    try{draw(dt,pos);}finally{W.endFrame();}
  }
  return {advance:guard(advance),draw:guard(drawFrame),get record(){return record;},get current(){return run;}};
})();
