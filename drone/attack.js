// Attack mode is a flight overlay. Navigation, camera ownership and normal input
// remain with flight.js. Only the current pilot's record is mounted in the scene.
const AttackMode=(()=>{
  const C=Cesium,V=C.Cartesian3,R=AttackRules,W=AttackWorld,A=AttackSound;
  const hud=$('attack-hud'),toggle=$('attack-toggle'),fire=$('attack-fire'),status=$('attack-status');
  {const hb=$('home-button');if(hb?.parentElement){hb.parentElement.insertBefore(toggle,hb.nextSibling);toggle.className=hb.className;toggle.title='وضع القتال — F';toggle.innerHTML='⚔️';}}
  const flash=$('attack-tint'),results=$('attack-results'),numbers=new Intl.NumberFormat('ar');
  const shots=[],bursts=[],falls=[],seekers=[],flares=[],held=new Set();
  const spent=[],retired=[],recycledShots=[],maxBursts=W.touch?3:6;
  const dist=(a,b)=>V.distance(a,b);
  const local=(x,y,z)=>C.Matrix4.multiplyByPoint(drone.modelMatrix,new V(x*drone.scale,y*drone.scale,z*drone.scale),new V());
  const count=n=>numbers.format(Math.round(n));
  let id=null,record=null,run=null,lastRun=null,clock=0,power=0,charge=0,pulse=0,roar=0;
  let glow=0,shake=0,quake=null,flare0=-99,view=null,hurt=0,decoy=0,focus=null,beam=null,warning='',warnTime=0;
  let checkAt=0,saveAt=0,saveBy=0,savedRevision=-1,ready=false,aimOffset=0;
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
      if(key===id){clear();record.reset();W.clear();if(run)Object.assign(run.base,record.stats);}else archive(key).reset();
      btn.textContent='تمّ التصفير';setTimeout(()=>{btn.textContent=label;},1500);
    };
  }
  $('settings-panel').append(settings);
  const help=document.createElement('p');help.id='attack-help';
  $('keys').prepend(help);
  function sync(){
    const key=flyerCur.id;
    if(key===id)return;
    clear();W.clear();id=key;record=R.armed(id)?archive(id):null;
    $('attack-bomb').hidden=$('attack-flare').hidden=!mig();
    fire.querySelector('span').textContent=mig()?'صاروخ':'نار';
    help.hidden=!record;
    help.textContent='وضع القتال F · إطلاق: زر الماوس اليمين'+(mig()?' · قنبلة نووية Q · شعلات B':'');
    toggle.hidden=!record;
  }
  function release(){
    held.clear();fire.classList.remove('held');beam=null;charge=power=0;A.flame(null);
  }
  function clear(){
    release();A.stop();record?.save();run=lastRun=null;focus=null;aimOffset=0;
    shots.length=bursts.length=falls.length=seekers.length=flares.length=0;
    savedRevision=-1;saveAt=saveBy=0;
    shake=glow=hurt=decoy=0;quake=view=null;flare0=-99;warnTime=checkAt=0;ready=false;
    if(drone&&id==='dragon'&&flyerCur.id===id){drone.color=C.Color.WHITE;drone.silhouetteSize=0;}
    hud.hidden=true;hud.classList.remove('live');toggle.setAttribute('aria-pressed','false');
    toggle.textContent='⚔️';flash.style.background='';
  }
  function enter(){
    if(run)return;
    run=R.sortie(id,record);lastRun=null;roar=5.2;power=charge=0;
    hud.classList.add('live');toggle.setAttribute('aria-pressed','true');toggle.textContent='⚔️ وقّف';
    W.prepare();A.start(id);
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
    if(kind==='bomb'){
      quake={at:clock+f.delay,size:f.shake};flare0=clock;
      if(!prefs.reduceMotion)setTimeout(()=>navigator.vibrate?.([400,120,300,120,200]),f.delay*1000);
      A.noise('bomb',Math.max(.45,f.volume),f.delay);return;
    }
    shake=Math.max(shake,f.shake);
    if(!prefs.reduceMotion&&f.vibrate>0)navigator.vibrate?.(f.vibrate);
    if(kind!=='fire')A.noise('boom',f.volume,f.delay);
  }
  const strike=guard(function strike(p,kind,strength=0){
    const sortie=run||lastRun;if(!sortie)return;
    const now=Date.now(),{site,level}=sortie.hit(p,kind,strength,st,now);
    focus=site;
    if(mig()&&run)A.report(level);
    const point=W.world(p);
    if(kind==='bomb'){W.detonate(site);watch(site);}
    feedback(point,kind);
    if(kind==='missile'){
      const b=bursts.length>=maxBursts?bursts.shift():spent.pop()||{};
      b.basis=W.frame(p);b.point=point;b.seed=site.hits*1.34+site.index;b.age=0;
      b.dx=p.dir?.x||0;b.dy=p.dir?.y||0;
      if(p.h-(p.base??p.h)<9)b.dx=b.dy=0;
      bursts.push(b);
    }
    // A building coming down has its own dust, from the falling top and the street.
    if(site.type===R.RUIN&&site.fall>=now){
      if(falls.length>=3)falls.shift();
      const top=Math.max(18,Math.min(190,(p.h-site.h)+site.r*1.5));
      falls.push({site,basis:W.frame(site),drop:Math.max(0,site.h-site.base),top,age:-(site.fall-now)/1000,seed:site.index*1.7});
      const f=R.feedback(dist(W.world(site),dronePos()),'fall');
      A.noise('fall',f.volume*.8,f.delay+.4);shake=Math.max(shake,f.shake*.8);
    }
    if(!run)showTotals();
  });
  // Nobody inside a five-kilometre cloud can see it. Stand well back for a while; the
  // plane flies on meanwhile, and any key hands the view straight back.
  const WATCH=17,eyePoint=new V(),lookPoint=new V(),lookAt=new V(),upward=new V();
  function watch(site){
    const d=R.distance(site,st);
    if(d>7000||st.h-site.h>6000)return;
    const back=d>60?Math.atan2((st.lon-site.lon)*Math.cos(st.lat*Math.PI/180),st.lat-site.lat):st.heading+Math.PI;
    view={site,basis:W.frame(site),back,age:0};
    notice('اضغط أي زر لترجع لطيّارتك',5);
  }
  function unwatch(){if(view)view=null;}
  // Ride down behind the bomb first, so it can be seen at all.
  function ride(s){
    if(!active()||!shots.includes(s)){view=null;return;}
    const p=bombAt(s,eyePoint),b=W.frame(W.geo(p)),u=s.age/s.duration,far=17-3*u,h=s.heading+.55-.35*u;
    V.clone(p,lookPoint);
    W.at(b,-Math.sin(h)*far,-Math.cos(h)*far,5+8*u,eyePoint);
    V.normalize(V.subtract(lookPoint,eyePoint,lookAt),lookAt);V.normalize(eyePoint,upward);
    viewer.camera.setView({destination:eyePoint,orientation:{direction:lookAt,up:upward}});
  }
  function watching(dt){
    if(!view)return;
    run?.touch();
    if(view.shot){ride(view.shot);return;}
    const t=view.age+=dt,e=1-Math.exp(-t/9),far=4300+3300*e,b=view.back+t*.008;
    if(t>WATCH||!active()){
      const site=view.site;view=null;
      // Come back beside the cloud, facing it, not inside its stem.
      if(active()&&R.distance(site,st)<2600){
        const p=R.offset(site,Math.sin(b)*3400,Math.cos(b)*3400);
        st.lon=p.lon;st.lat=p.lat;st.h=Math.max(st.h,site.h+900);
        st.heading=aim.heading=(b+Math.PI)%(Math.PI*2);st.look=aim.look=-.12;
      }
      return;
    }
    W.at(view.basis,Math.sin(b)*far,Math.cos(b)*far,820+240*e,eyePoint);
    W.at(view.basis,0,0,420+AttackNuke.height(t)*.44,lookPoint);
    V.normalize(V.subtract(lookPoint,eyePoint,lookAt),lookAt);V.normalize(eyePoint,upward);
    viewer.camera.setView({destination:eyePoint,orientation:{direction:lookAt,up:upward}});
  }
  addEventListener('keydown',e=>{if(!e.repeat)unwatch();},true);
  addEventListener('pointerdown',e=>{if(e.pointerType!=='mouse')unwatch();},true);
  // Level direction of a shot, so a hole knows which way is out of the wall.
  function heading(from,p){
    const x=(p.lon-from.lon)*Math.cos(p.lat*Math.PI/180),y=p.lat-from.lat,d=Math.hypot(x,y);
    return d>1e-7?{x:x/d,y:y/d}:{x:Math.sin(from.heading),y:Math.cos(from.heading)};
  }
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
      if(p)strike({...W.groundPoint(p),dir:heading(st,p)},'fire',power);
    }else if(p){
      W.groundPoint(p);
      const start=drone.show?local(1,shots.length%2?3:-3,1):V.clone(dronePos());
      const end=W.world(p);
      const shot=recycledShots.pop()||{};
      shot.kind='missile';shot.dir=heading(st,p);shot.start=start;shot.end=end;shot.p=p;shot.age=0;
      shot.duration=Math.max(.11,Math.min(5,dist(start,end)/790));
      shots.push(shot);
      A.missile(shot,dronePos(),viewer.camera.rightWC);
    }
  });
  const rack=[.3,0,-2];   // under the belly, in the model's own metres
  function bomb(){
    if(shots.some(s=>s.kind==='bomb')){notice('القنبلة لسّا نازلة',1.4);return;}
    const h=W.surface(st,ground),alt=Math.max(1,st.h-h);
    const duration=Math.min(7,Math.sqrt(2*alt/9.81));
    const p=R.offset(st,Math.sin(st.heading)*vel.f*duration,Math.cos(st.heading)*vel.f*duration);
    p.h=W.surface(p,h);
    const shot=recycledShots.pop()||{};
    shot.kind='bomb';shot.dir=null;shot.age=0;shot.duration=duration;shot.p=p;shot.alt=alt;
    shot.heading=st.heading;shot.scale=drone.scale;shot.start=drone.show?local(...rack):V.clone(dronePos());shot.end=W.world(p);shots.push(shot);W.groundPoint(p);W.expect(p);
    view={shot};notice('اضغط أي زر لترجع لطيّارتك',3);
    A.noise('whistle',1,0,duration);
  }
  function flare(){
    const basis=W.frame(st);
    const packet={basis,age:0,heading:st.heading};
    if(flares.length>=4)flares.shift();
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
    if(seekers.length>=12)return;
    const a=st.heading+(Math.random()-.5)*2.7;
    const h=Math.max(40,Math.min(440,st.h-ground-10)),speed=Math.max(240,Math.min(1800,Math.abs(vel.f)*1.2+170));
    const start=W.at(W.frame(st),Math.sin(a)*speed*3.8,Math.cos(a)*speed*3.8,-h);
    const v=V.normalize(V.subtract(pos,start,new V()),new V());
    seekers.push(Object.assign(retired.pop()||{},{x:start.x,y:start.y,z:start.z,v,life:10,speed,close:false,fuse:Math.max(12,.035*speed),
       decoy:decoy>0?flares.at(-1):null}));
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
      seekers.splice(i,1);retired.push(m);
      if(result==='hit'&&!m.decoy){
        record.wound();hurt=3.1;shake=.033;A.noise('alarm');A.report('hit');
        if(!prefs.reduceMotion)navigator.vibrate?.([90,60,120]);
      }else if(m.decoy)notice('الشعلات ضلّلت الصاروخ');
      else notice('فلتّ من الصاروخ!');
    }
  }
  const impact=guard(function impact(m){
    strike({...W.groundPoint(m.p),dir:m.dir||undefined},m.kind);
  });
  function advance(dt,pos){
    sync();if(!record)return;
    clock+=dt;
    const ok=active();hud.hidden=!ok||!run&&!hurt;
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
      if(landed){
        impact(m);
        if(recycledShots.length<32)recycledShots.push(m);
      }
    }
    // Trailing debounce, with a hard checkpoint during sustained firing.
    if(savedRevision!==record.revision){
      savedRevision=record.revision;saveAt=clock+2;saveBy ||= clock+5;
    }
    if(saveAt&&clock>=Math.min(saveAt,saveBy)){record.save();saveAt=saveBy=0;}
    const rage=run&&!mig()&&!prefs.reduceMotion?Math.max(0,Math.min(1,run.seconds*5,(2.65-run.seconds)*1.65)):0;
    aimOffset+=((ok&&run?.39:0)-aimOffset)*(1-Math.exp(-dt*7));
    if(flightRig){flightRig.state.rage=rage;flightRig.state.breathingFire=!!(run&&!mig()&&held.size&&beam);flightRig.state.aimOffset=aimOffset;}
    if(!mig()&&drone){
      glow=run?Math.min(1,glow+dt*4):Math.max(0,glow-dt*.38);
      if(glow||ready){
        // Warm the scales from inside. A solid red coat with an outline hid the model.
        drone.color=new C.Color(1,1-.40*glow,1-.48*glow,1);
        ready=glow>0;
      }
    }
    if(quake&&clock>=quake.at){
      const t=clock-quake.at;
      if(t>9)quake=null;else shake=Math.max(shake,quake.size*.55*Math.exp(-t*.42)*(.6+.4*Math.sin(t*5)));
    }
    watching(dt);
    if(shake>.00015&&!prefs.reduceMotion){
      viewer.camera.lookRight(shake*Math.sin(clock*107));viewer.camera.lookUp(shake*.78*Math.cos(clock*89));
    }
    shake*=Math.exp(-dt*6.8);
    // The flash fills the sky at once, holds, and fades. Calmer when motion is reduced.
    const lit=clock-flare0,white=lit>7?0:(prefs.reduceMotion?.8:.97)*(lit<.25?1:Math.exp(-(lit-.25)*1.15));
    if(white||hurt||flash.style.background){
      flash.style.background=hurt>0?'radial-gradient(ellipse,transparent 44%,rgba(205,25,10,'+Math.min(.55,hurt*.48)+'))':
        (white>.01?'rgba(255,'+Math.round(222+30*white)+','+Math.round(170+72*white)+','+white.toFixed(3)+')':'');
    }
    if(clock>=checkAt){
      checkAt=clock+.1;
      const enemy=seekers.some(m=>!m.decoy);
      const caption=hurt?'انضربت!':enemy?'صاروخ وراك!':clock<warnTime?warning:'';
      const info=[caption];
      if(run)info.push('ضربات '+count(record.stats.hits-run.base.hits));
      if(run&&record.stats.wounds>run.base.wounds)info.push('إصاباتك '+count(record.stats.wounds-run.base.wounds));
      const text=info.filter(Boolean).join('  ·  ');
      status.classList.toggle('danger',!!hurt||enemy);
      status.hidden=!text;if(status.textContent!==text)status.textContent=text;
      hud.style.setProperty('--heat',held.size&&!mig()?'rgb('+R.fireColor(power).join(',')+')':'#ffd8a0');
    }
  }
  const warm=[255,228,141],whiteHot=[255,248,219],violet=[255,188,255],orange=[255,104,16],ember=[232,58,10],spark=[255,176,72],pale=[176,163,146];
  const dust=[139,124,107],coal=[58,52,48],metal=[62,52,46],trail=[172,166,156];
  const flow=new V(),trailPoint=new V(),blastPoint=new V(),missileHot=[255,77,26];
  // Burning breath: gas leaves the mouth fast and thin, slows, rolls into billows
  // and cools from yellow through orange and red to soot. At full power the hot
  // half turns violet. Each puff keeps its own path from the mouth to the wall.
  const mixTint=(a,b,t,o)=>{for(let k=0;k<3;k++)o[k]=a[k]+(b[k]-a[k])*t;return o;};
  const tint=[0,0,0],hotTint=[0,0,0],yellow=[255,206,92],amber=[255,128,24],scarlet=[206,44,10],
    lilac=[214,150,255],purple=[150,48,255],wine=[104,16,120],soot=[44,38,36];
  function stream(a,b,color,power,air){
    const length=dist(a,b),right=viewer.camera.rightWC,up=viewer.camera.upWC;
    const dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z;
    const px=dx*right.x+dy*right.y+dz*right.z,py=dx*up.x+dy*up.y+dz*up.z;
    const angle=-Math.atan2(px,py),violet=Math.max(0,Math.min(1,(power-.62)*3.4));
    const near=drone.scale*(air?.9:.42),wide=Math.min(15,2.5+length*.055)*(1+power*.35);
    const n=W.touch?26:62,projected=Math.hypot(px,py),speed=1.15;
    for(let i=0;i<n;i++){
      const u=((i+.5)/n+clock*speed)%1,id=(i*.618)%1,t=u**1.35;
      const w=near+(wide-near)*t,phase=i*2.4+clock*(2+id*2);
      const swirl=w*(.10+.55*t),x=Math.cos(phase)*swirl*(.3+id),y=Math.sin(phase*.9+i)*swirl*(.3+id)+t*t*wide*.28;
      const p=V.lerp(a,b,t,flow);
      p.x+=x*right.x+y*up.x;p.y+=x*right.y+y*up.y;p.z+=x*right.z+y*up.z;
      mixTint(yellow,lilac,violet,hotTint);
      if(u<.35)mixTint(hotTint,mixTint(amber,purple,violet,[0,0,0]),u/.35,tint);
      else mixTint(mixTint(amber,purple,violet,[0,0,0]),mixTint(scarlet,wine,violet,[0,0,0]),(u-.35)/.65,tint);
      const size=w*(1.15+.55*id),stretch=Math.max(1,Math.min(16,1+projected/n/size*2.4*(1-.55*u))); // no gaps on a long shot
      W.sprite(p,size,tint,Math.min(1,.55+u*2)*(1-t*t*.45),stretch,'fire',u<.4?angle:angle+phase*.3);
      if(i%3===0&&u<.72)W.sprite(p,size*.62,violet>.5?lilac:yellow,.62*(1-u),stretch*1.25,'core',angle+.2*Math.sin(phase));
      if(i%7===0&&u>.45){
        p.x+=up.x*w*.7;p.y+=up.y*w*.7;p.z+=up.z*w*.7;
        W.sprite(p,w*1.5,soot,.34*(u-.45)*1.8,1.1,'smoke',phase*.2);
      }
      if(i%6===1){
        p.x+=right.x*x*1.6;p.y+=right.y*x*1.6;p.z+=right.z*x*1.6;
        W.sprite(p,Math.max(.12,w*.06),violet>.5?lilac:spark,1-u,2.4,'glow',angle);
      }
    }
    W.sprite(a,near*3.2,violet>.5?purple:amber,.38);
    if(air)return;
    // Where it meets the wall the fire spreads out along it and curls upward.
    const splash=W.touch?8:20;
    for(let k=0;k<splash;k++){
      const at=clock*1.25+k*.618,c=at%1,g=k*2.4+Math.floor(at)*1.7,q=wide*(.2+(.55+.6*((k*.414)%1))*Math.sqrt(c));
      const p=V.clone(b,flow),x=Math.cos(g)*q,y=Math.sin(g)*q*.7+c*wide*.7;
      const back=Math.min(6,wide*.4)/length;
      p.x+=x*right.x+y*up.x-dx*back;p.y+=x*right.y+y*up.y-dy*back;p.z+=x*right.z+y*up.z-dz*back;
      mixTint(mixTint(amber,purple,violet,[0,0,0]),mixTint(scarlet,wine,violet,[0,0,0]),c,tint);
      W.sprite(p,wide*(.42+.5*c)*(.7+.6*((k*.733)%1)),tint,(1-c)*.92,1.15,'fire',g+c);
    }
  }
  // Flash, a fireball that leaves the wall the way the shot came in, then dark
  // smoke that slows down and drifts. Glass and concrete arc away and fall.
  function explosion(b,pos){
    const t=b.age,r=13,d=dist(b.point,pos),near=d<1700,life=3.4;
    if(d>6000&&t>.48)return;
    const ox=-b.dx,oy=-b.dy,slow=1-Math.exp(-t*3.2);
    const at=(x,y,z)=>W.at(b.basis,x+ox*r*(.25+slow*.75),y+oy*r*(.25+slow*.75),z,blastPoint);
    if(t<.16)W.sprite(at(0,0,0),r*(3+t*16),whiteHot,1-t/.16);
    const u=t/.95;
    if(u<1){
      const cool=Math.max(0,1-u*1.15),n=near?7:3;
      for(let k=0;k<n;k++){
        const a=k*2.4+b.seed,e=.35+.65*((k*.618+b.seed)%1),q=r*e*slow;
        const p=at(Math.cos(a)*q,Math.sin(a)*q,r*.1+q*.75*Math.sin(k*1.9+b.seed)+r*slow*.28);
        const size=r*(.62+.85*slow)*(.7+.45*e);
        W.sprite(p,size*1.3,k%3===0?amber:k%3===1?orange:ember,Math.min(1,cool*1.9),1.05,'fire',a+t);
        W.sprite(p,size*.75,warm,cool*cool,1.05,'core',a+1.3);
      }
      W.sprite(at(0,0,r*.3),r*3.6,orange,.34*(1-u)**2);
    }
    const fade=Math.max(0,1-t/life),m=near?7:3;
    for(let k=0;k<m;k++){
      const a=2.4*k+b.seed*1.3,e=.3+.7*((k*.618+b.seed*.7)%1),q=r*e*(.35+1.15*slow);
      const size=r*(.7+1.1*slow+.16*t)*(.75+.5*e);
      W.sprite(at(Math.cos(a)*q+t*t*r*.05,Math.sin(a)*q,r*(.1+.55*e)*slow+r*t*.3),size,
        k%3===2?dust:coal,fade*Math.min(.86,Math.max(0,t-.1)*2.7),1.08,'smoke',a+t*.22);
    }
    if(!near)return;
    const n=W.touch?6:12;
    for(let k=0;k<n;k++){
      const a=k*2.4+b.seed,e=.45+.55*Math.abs(Math.sin(k*7.1+b.seed)),q=r*e*t*1.5;
      const z=r*t*(.8+1.1*Math.abs(Math.cos(k*3.3)))-4.9*t*t;
      if(t<2.4)W.sprite(at(Math.cos(a)*q,Math.sin(a)*q,z),r*(.05+.028*(k%3)),k%3?metal:spark,Math.min(1,(2.4-t)*2),1.35,k%3?'chip':'glow',a+t*(5+k%4));
    }
  }
  // The dust front of a collapse: storeys push it out of the walls as they pass,
  // then it rolls along the street and hangs there.
  function falling(f,pos){
    const t=f.age,r=f.site.r,life=13;if(t<0)return;
    const far=dist(W.world(f.site),pos)>4200,n=far?5:W.touch?9:17,sunk=Math.min(f.top,3.9*t*t);
    const active=Math.max(0,1-Math.max(0,sunk/f.top-.85)*6);
    const at=(x,y,z)=>W.at(f.basis,x,y,z,blastPoint);
    for(let k=0;k<n;k++){
      const a=k*2.4+f.seed,e=(k*.618+f.seed)%1;
      if(active>0&&k<n*.6)W.sprite(at(Math.cos(a)*r*(.5+.45*e),Math.sin(a)*r*(.5+.45*e),(f.top-sunk)*(1-.55*e)),r*(.55+.4*e)*(1+.12*t),k%3?dust:pale,
        active*.82*Math.min(1,t*2.5),1.15,'smoke',a+t*.35);
      const roll=1-Math.exp(-t*.55),q=r*(.45+(1.35+.75*e)*roll),z=-f.drop*Math.min(1,t*.35)+r*(.12+.42*e*roll)+t*1.6*e;
      W.sprite(at(Math.cos(a+1)*q,Math.sin(a+1)*q,z),r*(.55+.95*roll)*(.75+.5*e),k%4?pale:dust,
        Math.min(.88,t*.9)*Math.max(0,1-t/life)**1.2,.92,'smoke',a+t*.12*(k%2?1:-1));
    }
  }
  function bombAt(s,out){
    const u=Math.min(1,s.age/s.duration),p=V.lerp(s.start,s.end,u,out),normal=V.normalize(s.start,trailPoint);
    return V.add(p,V.multiplyByScalar(normal,(u-u*u)*s.alt,normal),p);
  }
  const pose=new C.HeadingPitchRoll(),poseMatrix=new C.Matrix4(),HUNG=1.1;let bombSize=1;
  function posed(p,heading,pitch,turn){
    pose.heading=heading-Math.PI/2;pose.pitch=pitch;pose.roll=turn;
    const m=C.Transforms.headingPitchRollToFixedFrame(p,pose,undefined,undefined,poseMatrix);
    return C.Matrix4.multiplyByUniformScale(m,bombSize,m);
  }
  function draw(dt,pos){
    if(!record)return;
    const now=Date.now();
    W.update(record,dt,focus,now,clock);
    W.cloud(dt);
    if(run&&mig()&&!view&&drone?.show&&!shots.some(s=>s.kind==='bomb')){
      // The next one hangs under the plane, turning with it.
      const m=C.Matrix4.clone(drone.modelMatrix,poseMatrix);bombSize=drone.scale*HUNG;
      C.Matrix4.multiplyByTranslation(m,new V(rack[0]*drone.scale,rack[1]*drone.scale,rack[2]*drone.scale),m);
      W.casing(C.Matrix4.multiplyByUniformScale(m,bombSize,m));
    }
    // Prioritise threats and the player's flame before filling the smoke pool.
    for(const m of seekers){
      W.sprite(m,10,missileHot);W.sprite(m,5,whiteHot);
      const n=dist(m,pos)>1300?3:W.touch?5:9;
      for(let j=1;j<=n;j++){
        const k=j*47/n;
        trailPoint.x=m.x-m.v.x*k;trailPoint.y=m.y-m.v.y*k;trailPoint.z=m.z-m.v.z*k;
        W.sprite(trailPoint,3+j*8/n,coal,.77-.65*j/n,1,'smoke');
      }
    }
    if(run&&!mig()&&drone){
      const mouth=drone.show?(flightRig?.mouth?.()||local(3.43,0,3.84)):W.at(W.frame(st),0,0,-.85);
      if(held.size&&beam)stream(mouth,beam,R.fireColor(power),power,false);
      else if(run.seconds>.23&&run.seconds<2.25){
        const t=run.seconds,a=st.heading+.24*Math.sin(t*9),size=drone.scale*15;
        stream(mouth,W.at(W.frame(W.geo(mouth)),size*Math.sin(a),size*Math.cos(a),size*(.7+.25*Math.sin(t*5))),orange,.55,true);
      }
    }
    for(let i=bursts.length-1;i>=0;i--){
      const b=bursts[i];b.age+=dt;
      if(b.age>3.4){bursts.splice(i,1);spent.push(b);}else explosion(b,pos);
    }
    for(let i=falls.length-1;i>=0;i--){
      const f=falls[i];f.age+=dt;
      if(f.age>13)falls.splice(i,1);else falling(f,pos);
    }
    W.burn(now,clock,pos);
    for(let j=shots.length-1;j>=Math.max(0,shots.length-(W.touch?8:16));j--){
      const s=shots[j],u=s.age/s.duration,p=V.lerp(s.start,s.end,u,flow);
      if(s.kind==='bomb'){
        bombAt(s,p);
        // Nose drops as it gathers speed.
        // The model's size follows the camera, so start at that size and end near the real one.
        bombSize=Math.max(1.5,Math.min(3,(s.scale||1)*HUNG));
        W.casing(posed(p,s.heading,-Math.min(1.35,.1+u*1.7),clock*.6));
      }else{
        W.sprite(p,7,warm);
        const n=dist(p,pos)>1300?3:W.touch?5:9;
        for(let i=1;i<=n;i++){
          const t=u-i*.32/(s.duration*n);if(t<0)break;
          W.sprite(V.lerp(s.start,s.end,t,trailPoint),2+10*i/n,trail,.67*(1-i/(n+1)),1,'smoke');
        }
      }
    }
    for(let i=flares.length-1;i>=0;i--){
      const f=flares[i];f.age+=dt;
      if(f.age>3.8){flares.splice(i,1);continue;}
      for(const side of [-1,1])for(let n=0;n<4;n++){
        const p=pointOfFlare(f,side,n);
        W.sprite(p,14,orange,1-f.age/4);W.sprite(p,6,whiteHot,1-f.age/4);
      }
    }
  }
  function drawFrame(dt,pos){
    // The next updateCamera shows the plane again.
    if(view&&drone)drone.show=false;
    try{draw(dt,pos);}finally{W.endFrame();}
  }
  return {advance:guard(advance),draw:guard(drawFrame),get record(){return record;},get current(){return run;}};
})();
