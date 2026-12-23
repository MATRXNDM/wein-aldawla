// Attack mode is a flight overlay. Navigation, camera ownership and normal input
// remain with flight.js. Only the current pilot's record is mounted in the scene.
const AttackMode=(()=>{
  const C=Cesium,V=C.Cartesian3,R=AttackRules,W=AttackWorld,A=AttackSound;
  const hud=$('attack-hud'),toggle=$('attack-toggle'),fire=$('attack-fire'),status=$('attack-status');
  {const hb=$('home-button');if(hb?.parentElement){hb.parentElement.insertBefore(toggle,hb.nextSibling);toggle.className=hb.className;toggle.title='وضع القتال — F';toggle.innerHTML='⚔️';}}
  const flash=$('attack-tint'),results=$('attack-results'),numbers=new Intl.NumberFormat('ar');
  const shots=[],bursts=[],seekers=[],flares=[],held=new Set();
  const spent=[],retired=[],recycledShots=[],maxBursts=W.touch?3:6;
  const dist=(a,b)=>V.distance(a,b);
  const local=(x,y,z)=>C.Matrix4.multiplyByPoint(drone.modelMatrix,new V(x*drone.scale,y*drone.scale,z*drone.scale),new V());
  const count=n=>numbers.format(Math.round(n));
  let id=null,record=null,run=null,lastRun=null,clock=0,power=0,charge=0,pulse=0,roar=0;
  let glow=0,shake=0,white=0,hurt=0,decoy=0,focus=null,beam=null,warning='',warnTime=0;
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
      if(key===id){clear();record.reset();W.clear();}else archive(key).reset();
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
    help.textContent='وضع القتال F · إطلاق: زر الماوس اليمين'+(mig()?' · قنبلة Q · شعلات B':'');
    toggle.hidden=!record;
  }
  function release(){
    held.clear();fire.classList.remove('held');beam=null;charge=power=0;A.flame(null);
  }
  function clear(){
    release();A.stop();record?.save();run=lastRun=null;focus=null;aimOffset=0;
    shots.length=bursts.length=seekers.length=flares.length=0;
    savedRevision=-1;saveAt=saveBy=0;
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
    if(kind!=='fire'){
      const b=bursts.length>=maxBursts?bursts.shift():spent.pop()||{};
      b.basis=W.frame(site);b.point=point;b.big=kind==='bomb';b.seed=site.index*1.34;b.age=0;
      bursts.push(b);
    }
    if(!run)showTotals();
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
      const shot=recycledShots.pop()||{};
      shot.kind='missile';shot.start=start;shot.end=end;shot.p=p;shot.age=0;
      shot.duration=Math.max(.11,Math.min(5,dist(start,end)/790));
      shots.push(shot);
      A.missile(shot,dronePos(),viewer.camera.rightWC);
    }
  });
  function bomb(){
    const h=W.surface(st,ground),alt=Math.max(1,st.h-h);
    const duration=Math.min(7,Math.sqrt(2*alt/9.81));
    const p=R.offset(st,Math.sin(st.heading)*vel.f*duration,Math.cos(st.heading)*vel.f*duration);
    p.h=W.surface(p,h);
    const shot=recycledShots.pop()||{};
    shot.kind='bomb';shot.age=0;shot.duration=duration;shot.p=p;shot.alt=alt;
    shot.start=V.clone(dronePos());shot.end=W.world(p);shots.push(shot);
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
    aimOffset+=((ok?(run?.39:.22):0)-aimOffset)*(1-Math.exp(-dt*7));
    if(flightRig){flightRig.state.rage=rage;flightRig.state.breathingFire=!!(run&&!mig()&&held.size&&beam);flightRig.state.aimOffset=aimOffset;}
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
  const warm=[255,228,141],whiteHot=[255,248,219],violet=[255,188,255],orange=[255,90,10];
  const dust=[156,132,106],coal=[74,64,57],metal=[62,52,46],trail=[172,166,156];
  const flow=new V(),trailPoint=new V(),blastPoint=new V(),missileHot=[255,77,26];
  function stream(a,b,color,power,air){
    const length=dist(a,b),near=drone.scale*(air?1.05:.49),right=viewer.camera.rightWC,up=viewer.camera.upWC;
    const dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z;
    const angle=-Math.atan2(dx*right.x+dy*right.y+dz*right.z,dx*up.x+dy*up.y+dz*up.z);
    const n=W.touch?19:30,heat=power>.73?violet:warm;
    const projected=Math.hypot(dx*right.x+dy*right.y+dz*right.z,dx*up.x+dy*up.y+dz*up.z);
    const exposure=Math.min(1,.32+2.2*projected/Math.max(1,length));
    for(let i=0;i<n;i++){
      // Accelerating tongues: tightly spaced at the mouth, then breaking
      // into eddies along the projected jet. No Earth-axis offsets.
      const u=(i+clock*1.85*n)%n/n,t=u*u;
      const w=(near+Math.min(48,length*.068)*t)*(1+power*.44);
      const phase=i*2.4+clock*9,jitter=w*(.055+.38*u);
      const x=jitter*Math.sin(phase+u*13),y=jitter*Math.cos(phase*.72+u*8);
      const p=V.lerp(a,b,t,flow);
      p.x+=x*right.x+y*up.x;p.y+=x*right.y+y*up.y;p.z+=x*right.z+y*up.z;
      const size=w*(1.24+.28*Math.sin(i*4+clock*24)),fade=exposure*(.77-.34*u);
      const aspect=Math.max(1.8,Math.min(5,3.7*projected*u/(n*size)));
      W.sprite(p,size*1.64,color,fade,aspect,'flame',angle+.38*Math.sin(phase));
      if(!(i%2))W.sprite(p,size*.95,heat,.95*exposure*(1-t*.6),aspect*1.26,'core',angle);
      if(i%4===0)W.sprite(p,size*2.9,color,.25*exposure,1.3,'glow',angle);
      if(i%3===1&&u>.24){
        p.x+=right.x*x*3+up.x*y*3;p.y+=right.y*x*3+up.y*y*3;p.z+=right.z*x*3+up.z*y*3;
        W.sprite(p,w*.16,heat,.95,3.5,'glow',angle);
        if(i%2)W.sprite(p,w*1.8,coal,.38*u,1.25,'smoke',angle+phase*.04);
      }
    }
  }
  function explosion(b,pos){
    const t=b.age,r=b.big?62:12,d=dist(b.point,pos),near=d<1500,life=b.big?5:2.4;
    if(d>5000&&t>.48)return;
    const at=(x,y,z)=>W.at(b.basis,x,y,z,blastPoint);
    if(t<.24)W.sprite(b.point,r*(2.1+t*9),whiteHot,1-t/.24);
    const u=t/(b.big?1.48:.86),height=r*(.19+1.32*(1-Math.exp(-t*2.9)));
    if(u<1){
      const size=r*(.48+1.6*Math.sqrt(u));
      W.sprite(at(0,0,height*.65),size*2.3,orange,1-u);
      for(let i=0;i<(near?6:2);i++){
        const a=i*2.4,k=.32*size;
        W.sprite(at(k*Math.cos(a),k*Math.sin(a),height*(.53+i*.12)),size,orange,1-u,1.32,'flame',.6*Math.sin(a+t));
        W.sprite(blastPoint,size*.72,warm,(1-u)*(1-u*.6),1.3,'core',.6*Math.sin(a+t));
      }
    }
    const fade=1-t/life;
    for(let i=0;i<(near?6:2);i++){
      const a=2.4*i+b.seed,k=r*(.21+.28*t),size=r*(.73+t*.62);
      W.sprite(at(k*Math.cos(a)+t*t*r*.1,k*Math.sin(a),height*(.65+.12*i)+t*r*.51),size,
        i%2?coal:dust,fade*Math.min(.84,t*2.6),1.2,'smoke',a+t*.32);
    }
    if(!near||t>1.58)return;
    const n=W.touch?6:12;
    for(let i=0;i<n;i++){
      const a=i*2.4+b.seed,k=r*(.4+t*(.96+.4*Math.cos(i))),x=k*Math.cos(a),y=k*Math.sin(a);
      const z=r*t*(1.7+.7*Math.sin(i*13)-1.8*t);
      if(z>0)W.sprite(at(x,y,z),r*(.047+.018*(i%3)),i%3?metal:orange,1,1.63,i%3?'chip':'glow',a+t*8);
      if(!(i%2))W.sprite(at(x*1.42,y*1.42,r*.15),r*(.6+t),dust,.57*(1-t/1.58),.48,'smoke',.09*Math.cos(a));
    }
  }
  function draw(dt,pos){
    if(!record)return;
    const now=Date.now();
    W.update(record,dt,focus,now);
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
      if(b.age>(b.big?5:2.4)){bursts.splice(i,1);spent.push(b);}else explosion(b,pos);
    }
    W.burn(now,clock,pos);
    for(let j=shots.length-1;j>=Math.max(0,shots.length-(W.touch?8:16));j--){
      const s=shots[j],u=s.age/s.duration,p=V.lerp(s.start,s.end,u,flow);
      if(s.kind==='bomb'){
        const normal=V.normalize(s.start,trailPoint);
        V.add(p,V.multiplyByScalar(normal,(u-u*u)*s.alt,normal),p);
        W.sprite(p,4.4,metal,1,2.2,'chip');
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
    try{draw(dt,pos);}finally{W.endFrame();}
  }
  return {advance:guard(advance),draw:guard(drawFrame),get record(){return record;},get current(){return run;}};
})();
