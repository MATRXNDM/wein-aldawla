// Derive a separate Mulberry32 stream from each joint name. Loading a new
// control or sampling a clip again must never retime another joint.
function motionRandom(seed,name) {
  let x=seed;
  for(let i=0;i<name.length;i++) x=Math.imul(x^name.charCodeAt(i),16777619);
  return () => {
    x=(x+0x6D2B79F5)|0;
    let t=Math.imul(x^(x>>>15),x|1);
    t^=t+Math.imul(t^(t>>>7),t|61);
    return ((t^(t>>>14))>>>0)/4294967296;
  };
}
// Two slow, differently timed waves give smooth bounded drift at 0.12–0.30 Hz.
// Sampling by flight time also lets a child read an earlier point on a stroke.
function jointDrift(random) {
  const tau=2*Math.PI, a=tau*random(), b=tau*random();
  const slow=tau*(.12+.09*random()), fast=tau*(.21+.09*random());
  return t=>.6*Math.sin(slow*t+a)+.4*Math.sin(fast*t+b);
}

// Physical inputs are ratios of the current speed limits, never metres per second.
// This keeps the pilot responsive at rooftop height and on long high-altitude flights.
const FlyerMotion = (() => {
  const rad = Math.PI / 180, tau = Math.PI * 2;
  // Anchors are in Cesium's model space (forward, left, up), measured from these GLBs.
  // span is the length / wingspan / height in file units, frame is the desired fraction of the short edge.
  const profiles = {
    dragon: {span:9.7, frame:.268, limit:.80, x:0, z:3.22, bank:45, climb:23, yaw:24, response:11.7, tilt:4,
      duration:1.2, down:.57, recovery:1, open:.63, beat:.87, group:2, rest:1.35},
    eagle:{span:2.1,frame:.22,limit:.79,x:.05,z:.564,bank:50,climb:24,yaw:26,response:15,tilt:3,
      duration:1.05,down:.31,recovery:.81,open:.345,beat:1.19,group:2,rest:2.5},
    mig23:  {span:16.7, frame:.425, limit:.84, x:-.55, z:1.92, bank:60, climb:29, yaw:15, response:14, tilt:-1.8},
    soldier:{span:1.83, frame:.15, limit:.67, x:-.045, z:.975, bank:30, climb:14, yaw:22, response:12, tilt:70}
  };
  const clamp = (v,lo=-1,hi=1) => Math.max(lo, Math.min(hi,v));
  const fade = (a,b,k,dt) => a+(b-a)*(-Math.expm1(-k*dt));
  // Closed-form critically damped response. No step when the input changes sign or is released.
  function follow(axis,target,rate,dt) {
    const diff=axis.x-target, j=axis.v+rate*diff, decay=Math.exp(-rate*dt);
    axis.x=target+(diff+dt*j)*decay;
    axis.v=(axis.v-rate*dt*j)*decay;
  }
  // Truncated exponential waiting times, in seconds. Each kind has its own
  // deadline but the head can only perform one gesture at a time.
  const wait=(random,min,max)=>min-(max-min)*Math.log1p(-random()*(1-Math.exp(-1.5)))/1.5;
  function makeGaze(id,seed) {
    const eagle=id==='eagle', human=id==='soldier', random=motionRandom(seed,'Head.events');
    const events=[];
    function schedule(kind,min,max) {
      events.push({kind,min,max,at:wait(random,min,max)});
    }
    if(eagle) schedule('dip',4,9);
    else if(human) schedule('twitch',2.5,7);
    else schedule('twitch',4,10);
    if(!human) schedule('shake',8,20);
    schedule('tilt',6,15);
    schedule('glance',3,9);
    return {next:.45,yaw:0,pitch:0,toYaw:0,toPitch:0,lastPitch:0,neckYaw:0,neckPitch:0,
      look:motionRandom(seed,'Head.look'),drift:human && jointDrift(motionRandom(seed,'Head.roll')),
      bank:0,gain:eagle ? 1 : human ? .7 : .9,lag:eagle ? .09 : human ? .12 : .18,
      random,events,ready:0,gesture:-1,twist:0,nod:0,tilt:0};
  }
  function start(id,heading,size,seed) {
    const p=profiles[id];
    const animated=p && (p.duration || id==='soldier');
    if(animated && seed===undefined) seed=Math.floor(Math.random()*4294967296);
    return p ? {id,p,heading,size,seed,time:0,turn:0,forward:0,side:0,lift:0,power:0,air:0,load:0,fast:0,brake:0,accel:0,turnLag:0,tail:0,glide:0,sweep:0,prone:0,
      gaze:animated ? makeGaze(id,seed) : null,
      lead:0,back:0,control:0,detail:1,coast:0,coastAge:0,entryRate:0,beats:0,phase:.06,stroke:false,returning:false,rate:1,roll:{x:0,v:0},pitch:{x:0,v:0},yaw:{x:0,v:0}} : null;
  }
  // Pick a point to watch, then hold it. Only flight time advances this clock,
  // even if Cesium samples the same clip more than once in a frame.
  function lookAround(s,dt,steer,previousRoll) {
    const g=s.gaze, eagle=s.id==='eagle', human=s.id==='soldier', random=g.look;
    // Integrate the bank over the frame. This response is applied outside
    // the neck's own easing, so its lag doesn't include a second filter.
    g.bank=fade(g.bank,-.5*(previousRoll+s.roll.x)*g.gain*s.detail,1/g.lag,dt);
    if(s.time>=g.next) {
      const center=g.toYaw!==0 && random()<.28;
      // Looking straight ahead shouldn't reset which side to check next.
      const side=g.lastSide ? -g.lastSide : (random()<.5 ? -1 : 1);
      if(!center) g.lastSide=side;
      g.toYaw=center ? 0 : side*(human ? 10+10*random() : eagle ? 19+13*random() : 16+10*random())*rad;
      // Vary elevation independently, but avoid long runs of staring down or up.
      const up=g.toPitch*g.lastPitch>0 ? g.toPitch>0 : random()<.44;
      g.lastPitch=g.toPitch;
      g.toPitch=(up ? -1 : 1)*(human ? 2+random()*4 : 4+random()*(up ? 5 : 8))*rad;
      g.next+=(eagle ? 1.65 : 2.15)+random()*1.65;
    }
    // Steering takes priority. The neck catches up after the eyes have turned.
    const free=s.detail*(1-.25*Math.abs(s.forward)-.1*s.fast)*clamp(1-2*Math.abs(steer),0);
    const rate=human ? 4.2 : eagle ? 9.5 : 7;
    g.yaw=fade(g.yaw,g.toYaw*free,rate,dt);
    g.pitch=fade(g.pitch,g.toPitch*free,rate,dt);
    g.neckYaw=fade(g.neckYaw,g.yaw,human ? 3 : 4.5,dt);
    g.neckPitch=fade(g.neckPitch,g.pitch,human ? 3 : 4.5,dt);
    if(dt>0) headEvents(s,dt);
  }
  function beginGesture(s,due) {
    const g=s.gaze, random=g.random;
    // Schedule from the exact deadline, not the first frame after it.
    g.begin=Math.max(g.ready,due.at);
    due.at=g.begin+wait(random,due.min,due.max);
    g.kind=due.kind;
    const sign=random()<.5 ? -1 : 1;
    // The three motion families are impulses, oscillations and holds.
    g.gesture=g.kind==='shake' ? 1 : g.kind==='tilt' ? 2 : 0;
    if(g.kind==='shake') {
      g.duration=(random()<.5 ? 2 : 3)/4.5;
      g.amount=sign*(.10+.08*random());
    } else if(g.kind==='tilt') {
      g.duration=.2+.6+.9*random()+.3;
      g.amount=sign*(.08+.06*random());
    } else if(g.kind==='glance') {
      g.duration=.3;
      g.amount=sign*(.12+.08*random());
    } else if(g.kind==='dip') {
      g.duration=.06;
      g.amount=.04;
    } else {
      g.duration=.04+.03*random();
      g.axis=['twist','nod','tilt'][Math.floor(3*random())];
      g.amount=sign*(s.id==='dragon' ? .07+.05*random() : .05+.04*random());
    }
    g.ready=g.begin+g.duration+.4;
  }
  const ease=t=>.5-.5*Math.cos(Math.PI*Math.min(1,t));
  // Integral of sin²(pi*t) over a unit pulse. Average short impulses over
  // each frame so even a 40 ms twitch survives a missed frame at 24 fps.
  const pulseArea=t=>.5*(t-Math.sin(tau*t)/tau);
  function headEvents(s,dt) {
    const g=s.gaze;
    if(s.time>=g.ready) {
      let due=g.events[0];
      for(const event of g.events) if(event.at<due.at) due=event;
      if(s.time>=due.at) beginGesture(s,due);
    }
    g.twist=g.nod=g.tilt=0;
    if(g.gesture<0) return;
    const t=s.time-g.begin, left=g.duration-t;
    if(left<=-dt) return;
    const steering=Math.max(Math.abs(s.turnLag),Math.abs(s.lead));
    const amount=g.amount*s.detail*clamp(1-1.8*steering,0);
    if(g.kind==='dip' || g.kind==='twitch') {
      const a=Math.max(0,(t-dt)/g.duration), b=Math.min(1,t/g.duration);
      g[g.kind==='dip' ? 'nod' : g.axis]=amount*(pulseArea(b)-pulseArea(a))*g.duration/dt;
    } else if(left>0) {
      // Raised cosines arrive and leave with zero velocity, even on the hold.
      if(g.kind==='tilt') g.tilt=amount*ease(Math.min(t/.2,left/.3));
      else if(g.kind==='glance') g.twist=amount*ease(Math.min(t/.08,left/.22));
      else g.twist=amount*Math.sin(Math.PI*t/g.duration)**2*Math.sin(tau*4.5*t);
    }
  }
  function carry(s,previous) {
    // A pending character load can finish just after the player resumes flying.
    // Preserve the current bank. Wing timing and articulation belong to the new model.
    if(!previous) return;
    for(const key of ['control','turn','forward','side','lift','fast','air','load','turnLag','tail','lead','power','accel','brake'])
      s[key]=previous[key];
    for(const key of ['roll','yaw']) Object.assign(s[key],previous[key]);
    if(s.gaze) s.gaze.bank=-s.roll.x*s.gaze.gain*previous.detail;
  }
  // Phase zero is the first sample of the original clip. Measured wrist speed peaks
  // vary between models. Hold only at full span, then resume the very same cycle.
  function wings(s,dt,steer) {
    const p=s.p, diving=s.lift<-.36, level=s.forward>.52 && s.lift<.18;
    const calm=(diving || level) && Math.abs(steer)<.53 && s.brake<.35 && s.accel<.52;
    s.glide=fade(s.glide,calm ? (diving?1:.55) : 0,4,dt);
    s.stroke=s.returning=false;
    s.coast=Math.max(0,s.coast-dt);
    if(!calm) s.coast=0;
    if(s.coast>0) {
      // Ease through the end of the stroke. A tiny flex in the airstream keeps
      // the membrane responsive without a fresh downstroke or another sound.
      const t=s.coastAge+=dt;
      s.phase=p.open+s.detail*(s.entryRate*t*Math.exp(-22*t)+.0038*Math.sin(t*4.4));
      s.rate=0;
      return;
    }
    const speed=p.beat+.14*s.power+.38*Math.max(0,s.lift)+.18*s.fast+.12*Math.abs(steer)-.12*s.glide+.34*s.back;
    s.rate=fade(s.rate,speed,11,dt);
    const prev=s.phase;
    const step=dt*s.rate/p.duration;
    const next=prev+step;
    // Use phase intervals so missing an exact frame never skips or doubles a beat.
    const passed=t=>prev<t ? t<=next : t+1<=next;
    s.stroke=passed(p.down-.16);
    s.returning=passed(p.recovery-.115);
    if(s.stroke) s.beats++;
    const canSoar=diving || s.beats>=p.group;
    if(calm && canSoar && passed(p.open)) {
      s.phase=p.open; s.coastAge=0; s.entryRate=Math.min(1.52,s.rate/p.duration);
      s.coast=diving ? 3.2 : p.rest+.32*s.fast;
      s.beats=0;
    } else {
      s.phase=next%1;
      if(!calm && !diving) s.beats=0;
    }
  }
  function advance(s,dt,heading,vel,speed,climb,size,reduced,travel,command) {
    const p=s.p;
    dt=clamp(dt,0,.1);
    let dh=heading-s.heading;
    s.heading=heading;
    dh=Math.atan2(Math.sin(dh),Math.cos(dh));
    // Integrate pointer deltas across frames. Ignore jumps when the map changes location.
    const turn=!travel && Math.abs(dh)<.55 && dt>0 ? clamp(dh/dt/1.45,-1.6,1.6) : 0;
    s.turn=fade(s.turn,turn,13,dt);
    const f=vel.f/Math.max(1,speed), side=vel.s/Math.max(1,speed*.8), lift=vel.u/Math.max(1,climb);
    // Limbs, wings and pitch are the character's own pose, not camera motion. Windows
    // with animation effects off used to cut all of them to a quarter here.
    const strength=1;
    const air=Math.hypot(f,side*.85,lift*.8);
    // The first gear reaches full directional input. Higher gears still have their own pose.
    // Separate the initial impulse, sustained boost and braking so arms never snap on key-up.
    const pace=clamp(Math.max(Math.abs(f),Math.abs(side),Math.abs(lift)),0,6);
    const boost=Math.max(0,Math.log2(Math.max(1,pace))/Math.log2(6));
    s.fast=fade(s.fast,boost,3.65,dt);
    const impulse=clamp((pace-s.air)/(.52+.15*s.air));
    s.brake=fade(s.brake,Math.max(0,-impulse),6,dt);
    s.accel=fade(s.accel,Math.max(0,impulse),7,dt);
    s.air=fade(s.air,pace,3.2,dt);
    s.forward=fade(s.forward,clamp(f),9,dt);
    s.side=fade(s.side,clamp(side),9,dt);
    s.lift=fade(s.lift,clamp(lift),10,dt);
    s.power=fade(s.power,clamp(.56*Math.min(1,air)+.12*Math.max(0,air-1)+.16*clamp(lift,0)+.07*Math.abs(s.turn),0),s.id==='mig23'?3.1:5.4,dt);
    // A/D sets the lean intent immediately. The sideways speed follows, so rapid key reversals
    // bank through level instead of waiting for the previous velocity to decay to zero.
    const intent=travel ? 0 : clamp(command ?? side);
    s.control=fade(s.control,intent,17,dt);
    const steer=clamp(.57*s.control+.27*s.side+.84*s.turn);
    s.lead=fade(s.lead,clamp(.81*intent+.72*s.turn),14,dt);
    const forward=Math.max(0,s.forward);
    // Flying backwards is its own pose: rear up, cup the wings, swing the legs
    // under the chest and keep the eyes ahead.
    s.back=clamp(-s.forward,0);
    s.turnLag=fade(s.turnLag,steer,s.id==='dragon'?6.3:8.2,dt);
    s.tail=fade(s.tail,s.turnLag,3.4,dt);
    // The body bank is the character's own pose, not camera motion: keep it full under reduced motion.
    const roll=p.bank*steer*(1+.11*s.fast*(1-Math.abs(steer)));
    s.detail=1;
    let pitch=p.climb*s.lift - p.tilt*forward + (s.id==='mig23' ? 13 : 27)*s.back*strength;
    let yaw=p.yaw*clamp(.52*s.control+.44*s.side+.29*s.turn);
    s.time+=dt;
    s.stroke=s.returning=false;
    if (p.duration) {
      wings(s,dt,steer);
      const wave=tau*(s.phase-p.down+.22);
      pitch+=s.brake*4.4-3.7*s.fast+1.45*Math.sin(wave)+2.8*Math.abs(steer);
      yaw+=.78*Math.sin(wave+1.55)*forward;
    } else if (s.id==='mig23') {
      const sweep=clamp(.33*Math.min(1,pace)+.67*s.fast-.14*s.lift-.14*Math.abs(steer)-.16*s.brake,0);
      s.sweep=fade(s.sweep,sweep,2.6,dt);
      pitch+=3.6*steer*steer + 1.9*s.accel - 1.65*s.fast + 2.2*s.brake;
    } else {
      // Stay upright at walking speed. Full forward flight is a pose like
      // banking, so reduced motion only damps the extra climb and brake response.
      const t=clamp((forward-.12)/.88,0);
      s.prone=t*t*(3-2*t)*(1-.18*s.brake);
      pitch=(p.climb*s.lift+25*s.back-4*Math.max(0,-s.lift)+7*s.brake)*strength
        -(p.tilt+15*s.fast)*s.prone;
      pitch=Math.max(-87,pitch);
    }
    const previousRoll=s.roll.x;
    follow(s.roll,roll*rad,p.response,dt);
    if(s.gaze) lookAround(s,dt,steer,previousRoll);
    follow(s.pitch,pitch*rad*(s.id==='soldier'?1:strength),p.response*.87,dt);
    follow(s.yaw,yaw*rad*strength,p.response*.81,dt);
    s.load=clamp(Math.abs(s.roll.x)/(p.bank*rad)+Math.abs(s.roll.v)*.13,0);
    s.size=fade(s.size,size,reduced?40:16,dt);
    return s;
  }
  function scale(s,distance,fovy,width,height) {
    // A smooth upper bound keeps a full wingspan in the frame at the largest setting.
    // Use CSS pixels consistently, independently of device density and map resolution.
    const req=s.size*s.p.frame;
    const span=req/Math.pow(1+Math.pow(req/s.p.limit,4),.25);
    const projected=2*Math.tan(fovy*.5)*span*Math.min(width,height)/Math.max(1,height);
    // No point on the rig extends more than 0.77 of its nominal span from its root.
    return distance*Math.min(.82,projected)/s.p.span;
  }
  function anchorHeight(s) {
    // Cancel only the authored root displacement. Wing tips, tails and shoulders remain free.
    if(s.id==='eagle') return s.p.z+.028*Math.cos(tau*(s.phase-.414));
    return s.p.z+(s.id==='dragon' ? .199*Math.cos(tau*(s.phase-5/12)) : 0);
  }
  return {start,advance,scale,anchorHeight,carry};
})();

// One private rig per selected model. Joints rotate relative to the authored rest pose.
// glTF has +Y up, +Z forward and +X on the pilot's left.
const rigNames={
  dragon:['Wing_Arm_L','Wing_Arm_R','Wing_Fore_L','Wing_Fore_R','Wing_Hand_L','Wing_Hand_R','Neck1','Head',
          'Tail1','Tail3','Tail5','Fore_Thigh_L','Fore_Thigh_R','Hind_Thigh_L','Hind_Thigh_R',
          'Fore_Shin_L','Fore_Shin_R','Fore_Foot_L','Fore_Foot_R','Hind_Shin_L','Hind_Shin_R','Hind_Foot_L','Hind_Foot_R',
          'Fore_Ankle_L','Fore_Ankle_R','Hind_Ankle_L','Hind_Ankle_R'],
  mig23:['Wing_L','Wing_R','Stabilizer_L','Stabilizer_R'],
  eagle:['Wing_Arm_L','Wing_Fore_L','Wing_Hand_L','Wing_Arm_R','Wing_Fore_R','Wing_Hand_R','Tail','Head','Neck1',
         'Thigh_L','Thigh_R','Shin_L','Shin_R','Tarsus_L','Tarsus_R','Toes_L','Toes_R'],
  soldier:['Hips','Head','Neck','Spine','Chest','Hand_L','Hand_R','UpperArm_L','LowerArm_L','UpperArm_R','LowerArm_R',
           'UpperLeg_L','LowerLeg_L','UpperLeg_R','LowerLeg_R','Foot_L','Foot_R']
};
// These joints have no Pilot_ pivot. Their entire Fly channel is a constant
// X rotation. Cesium skips a user-animated channel, so retain that rotation
// on the real joint and add the procedural angle to it (checked against GLB).
const flyAnkles={Hind_Ankle:38,Fore_Ankle:30,Tarsus:12.07784645};
function createFlightRig(model, f, size, seed) {
  const state=FlyerMotion.start(f.id,st.heading,size,seed);
  if (!state) return null;
  const C3=Cesium.Cartesian3, M4=Cesium.Matrix4, M3=Cesium.Matrix3;
  const origin=new C3(), offset=new C3(), frame=new M4(), attitude=new Cesium.HeadingPitchRoll();
  const tips=[], spin=new M3(), rotX=new M3(), rotY=new M3(), rotZ=new M3(), local=new M4();
  const joints=new Map(), soldier=f.id==='soldier', eagle=f.id==='eagle';
  // The soldier has unanimated joints. On the other rigs, Pilot_ parents
  // let the authored shoulder, wrist and membrane clips play underneath.
  for (const nodeName of rigNames[f.id]) {
    const ankle=flyAnkles[nodeName.slice(0,-2)];
    const node=model.getNode(soldier || ankle ? nodeName : 'Pilot_'+nodeName);
    if(node) joints.set(nodeName,{node,base:M4.clone(node.originalMatrix),pose:new M4(),rest:(ankle||0)*Math.PI/180});
  }
  if (f.id==='mig23') {
    // Hide the deployed wheels, braces and gear doors of this static parked-aircraft mesh in flight.
    const gear=[13,14,15,18,19,29,30,66,67,68,69,70,71,72,73,74,75,76,77,78,79,80,81,82,83,84,85,86,87,88,89,90,
      137,204,205,206,207,208,209,210,220,221,222];
    for(let n=39;n<=64;n++) gear.push(n);
    for (const part of gear) {
      const node=model.getNode('Mig_23_Mld_Part'+part);
      if(node) node.show=false;
    }
  }
  function bend(name, pitch, roll=0, yaw=0) {
    const j=joints.get(name);
    if(!j) return;
    // The eagle's 60 ms dip already has eased edges. Filtering it a second
    // time with the long steering response would lose almost all of it.
    if(eagle && name==='Head') pitch+=state.gaze.nod;
    M3.fromRotationX(pitch+j.rest,rotX); M3.fromRotationZ(roll,rotZ);
    // The soldier's arms start 40 degrees out from the body. Bring them
    // alongside the torso before swinging them forward past the shoulders.
    if(soldier && name.startsWith('UpperArm')) M3.multiply(rotX,rotZ,spin);
    else M3.multiply(rotZ,rotX,spin);
    if(yaw) M3.multiply(M3.fromRotationY(yaw,rotY),spin,spin);
    if(name==='Neck1' || name==='Neck') {
      // Counter-bank around the flight direction, BEFORE the neck turns.
      // Undo the parent pitch to get that axis in joint space. Fly holds
      // the dragon's chest at 8 degrees and the eagle's at 40 +/- 1.5.
      const parent=soldier ? -state.pitch.x : (eagle ? 40 : 8)*Math.PI/180;
      M3.multiply(M3.fromRotationX(parent,rotX),spin,spin);
      M3.multiply(M3.fromRotationZ(state.gaze.bank,rotZ),spin,spin);
      M3.multiply(M3.fromRotationX(-parent,rotX),spin,spin);
    }
    M4.fromRotation(spin,local);
    j.node.matrix=M4.multiply(j.base,local,j.pose);
  }
  // Use flight time so a second clip sample in the same frame cannot advance the pose twice.
  const limit=(x,min,max)=>Math.max(min,Math.min(max,x));
  function flex(name,pitch,roll=0,yaw=0,lag=.12) {
    const j=joints.get(name);
    if(!j) return;
    const dt=j.time===undefined ? Infinity : state.time-j.time;
    const k=-Math.expm1(-dt/lag);
    j.time=state.time;
    j.pitch=(j.pitch||0)*(1-k)+pitch*k;
    j.roll=(j.roll||0)*(1-k)+roll*k;
    // A steering reversal can coincide with a quick glance. Bound the
    // combined turn rate in radians per second, independent of frame rate.
    const step=name==='Head' ? dt*(2.4-Math.min(1,6*Math.abs(state.lead))) : Infinity;
    const from=j.yaw||0;
    j.yaw=from+limit((yaw-from)*k,-step,step);
    bend(name,j.pitch,j.roll,j.yaw);
  }
  // Forward saturates in first gear. Start lowering the legs as soon as boost
  // decelerates, even while forward is still 1. flex smooths each joint.
  const legTuck=s=>Math.max(0,s.forward)*(1-.8*s.brake);
  const hover=s=>s.detail*limit(1-1.5*s.air,0,1)*(1-.8*s.load);
  // Each limb has a common stroke, sampled progressively later down the
  // chain. Every joint also curls on its own, even at constant airspeed.
  const clocks=[];
  function limb(names,suffix,rate,phase,lags) {
    const random=motionRandom(state.seed,names[0]+suffix+'.stroke');
    const timing=jointDrift(random), excursion=jointDrift(random);
    // A few percent of tempo difference lets left and right drift in and out of step.
    rate*=.92+.16*random();
    const l={delay:.019*Math.cos(phase+.68),joints:[]};
    for(let i=0;i<names.length;i++) {
      const drift=jointDrift(motionRandom(state.seed,names[i]+suffix));
      l.joints.push({key:['upper','lower','end','tip'][i],lag:lags[i],drift});
    }
    l.phase=t=>phase+rate*t+.65*timing(t);
    // One leg can rest while another paddles.
    l.gain=t=>1+(soldier ? .2 : .42)*excursion(t);
    clocks.push(l);
    return l;
  }
  // Every limb also picks its own posture from time to time and holds it: one leg
  // stretches out while the other folds or drops. Partners never choose the same
  // one, and each has its own clock, so no two limbs read as a single piece.
  // Degrees: upper, lower, end, sideways. Seen from behind, the sideways part and
  // the difference in length matter more than any swing towards the camera.
  const postures={
    dragon:[[0,0,0,0],[23,17,12,5],[-20,-30,16,-2],[2,5,-6,17],[-30,24,-14,8],[12,-20,20,11]],
    eagle:[[0,0,0,0],[24,14,10,4],[-16,-26,14,-1],[3,4,-8,15],[-27,20,-12,7],[10,-18,16,10]],
    soldier:[[0,0,0,0],[4,46,14,4],[-15,24,-8,2],[9,-2,18,9],[-4,28,20,7]]
  }[f.id];
  const actors=[];
  function posture(name,partner) {
    const a={random:motionRandom(state.seed,name+'.posture'),at:.2,pick:0,partner,to:[0,0,0,0],now:[0,0,0,0]};
    if(partner)partner.partner=a;
    a.at+=a.random()*1.3;a.pace=2.6+1.7*a.random();actors.push(a);return a;
  }
  function act(s,dt) {
    for(const a of actors) {
      if(s.time>=a.at) {
        let pick;do pick=Math.floor(a.random()*postures.length);
        while(pick===a.pick||(a.partner&&pick===a.partner.pick));
        a.pick=pick;
        const size=.8+.35*a.random();
        a.to=postures[pick].map(v=>v*size*Math.PI/180);
        a.at=s.time+1.1+2.3*a.random();
      }
      // In a tuck there is less room, but the legs still do not match.
      const room=s.detail*(1-.28*Math.max(0,s.forward))*(1-.25*Math.min(1,s.load));
      for(let k=0;k<4;k++)a.now[k]+=(a.to[k]*room-a.now[k])*-Math.expm1(-a.pace*(1-.13*k)*dt);
    }
  }
  const still={now:[0,0,0,0]},pose={};
  if(postures) {
    const human=f.id==='soldier',hip=human?'UpperLeg':eagle?'Thigh':'Hind_Thigh';
    pose.leg_L=posture(hip+'_L');pose.leg_R=posture(hip+'_R',pose.leg_L);
    if(f.id==='dragon'){pose.arm_L=posture('Fore_Thigh_L',pose.leg_R);pose.arm_R=posture('Fore_Thigh_R',pose.arm_L);}
  }
  const held=(kind,suffix)=>(pose[kind+suffix]||still).now;
  const pair=(names,rate,phase,lags)=>({
    _L:limb(names,'_L',rate,phase,lags),_R:limb(names,'_R',rate,phase+Math.PI,lags)
  });
  // Offsets are radians, cumulative delays are seconds. Opposite arm and
  // leg travel together on the soldier. Both animal rigs have an extra hock.
  const stride=.35*2*Math.PI;
  const legs=soldier ? pair(['UpperLeg','LowerLeg','Foot'],stride,Math.PI,[0,.10,.16])
    : eagle ? pair(['Thigh','Shin','Tarsus','Toes'],2.47,0,[0,.09,.16,.23])
    : f.id==='dragon' && pair(['Hind_Thigh','Hind_Shin','Hind_Ankle','Hind_Foot'],1.84,0,[0,.13,.22,.31]);
  const arms=soldier ? pair(['UpperArm','LowerArm','Hand'],stride,0,[0,.11,.18])
    : f.id==='dragon' && pair(['Fore_Thigh','Fore_Shin','Fore_Ankle','Fore_Foot'],1.84,Math.PI/2,[0,.13,.22,.31]);
  const wings=state.p.duration && pair(['Wing_Arm','Wing_Fore','Wing_Hand'],eagle ? 2.94 : 2.52,1.73,[0,.19,.35]);
  function driftLimbs(s) {
    // Ease out of the authored pose when a new model appears.
    const weight=s.detail*(.5-.5*Math.cos(Math.PI*Math.min(1,s.time/.5)));
    for(const l of clocks) {
      for(const j of l.joints) {
        const t=s.time-j.lag;
        l[j.key]=weight*(l.gain(t)*Math.sin(l.phase(t))+.2*j.drift(s.time));
      }
      l.out=weight*l.gain(s.time)*Math.sin(l.phase(s.time)+.93);
    }
  }
  driftLimbs(state);
  function articulate(limb,joint,name,pitch,roll=0,yaw=0) {
    flex(name,pitch,roll,yaw,.105+.03*joint+limb.delay);
  }
  // Signed local X offsets in degrees, added to the GLB pose (positive swings aft).
  const legAngle=(tuck,hover,flight)=>(hover+(flight-hover)*tuck)*Math.PI/180;
  const packSpace=new M4(), packPoint=new C3(), packBase=soldier&&model.getNode('Pilot_Pack')?.originalMatrix;
  const pelvis=soldier && joints.get('Hips')?.pose;
  function pilot(s) {
    const load=s.turnLag*s.detail, lift=s.lift*s.detail, brake=s.brake*s.detail;
    const tuck=legTuck(s), reach=s.prone, g=s.gaze, back=s.back*s.detail;
    // Each arm reaches ahead or rests along the body on its own clock.
    const flying=reach*s.detail*(1-Math.min(1,Math.abs(s.lead)*1.2));
    const armRest=sign=>.5+.5*Math.max(-1,Math.min(1,2.6*Math.sin((sign>0 ? .62 : .43)*s.time+(state.seed%628)/100+(sign>0 ? 0 : 2.4))));
    const breathing=s.detail*Math.sin(.25*2*Math.PI*s.time), breath=.014*breathing;
    // Keep the tucked boots trailing just below the pack. Counter the hip
    // rotation at the waist so the shoulders still follow the full dive.
    const hip=.19*Math.min(0,s.pitch.x)*Math.max(0,s.forward);
    bend('Hips',hip);
    bend('Spine',breath-hip-.045*brake,.07*load,-.065*load);
    bend('Chest',-breath*.6-.05*lift,-.08*load,-.13*load);
    const bob=.02*breathing;
    flex('Neck',.32*s.pitch.x+.32*g.neckPitch+.42*bob,0,
      .32*g.neckYaw-.048*load,.16);
    flex('Head',.45*s.pitch.x+.024*(1-reach)-.065*lift+.68*g.pitch+bob+g.nod,
      .02*s.detail*g.drift(s.time)-.12*g.yaw+g.tilt,.68*g.yaw-.12*s.lead*s.detail+g.twist,.095);
    for (const sign of [-1,1]) {
      const suffix=sign===1?'_L':'_R', inside=Math.max(0,-sign*load);
      const arm=arms[suffix], leg=legs[suffix];
      const spread=.49+.17*reach-.13*inside-.08*brake+.042*arm.out-.34*back;
      const rest=flying*armRest(sign),[a,b,c,d]=held('leg',suffix);
      articulate(arm,0,'UpperArm'+suffix,.10-(2.75+.23*s.fast)*reach+(.19-.10*reach)*arm.upper+.11*inside+2.72*rest-.35*back,
        -sign*(spread+.10*rest),sign*(.06-.12*inside));
      articulate(arm,1,'LowerArm'+suffix,-.52+.34*reach-.16*inside-.12*rest-.4*back-(.17-.06*reach)*arm.lower,sign*.04);
      articulate(arm,2,'Hand'+suffix,-.10+.14*reach+(.15-.03*reach)*arm.end,sign*.05*inside,sign*(.16-.26*reach)+.05*arm.out);
      articulate(leg,0,'UpperLeg'+suffix,legAngle(tuck,-8,25-9*s.fast)+(.18-.075*tuck)*leg.upper+a*.7-.42*back*(sign>0?1:.6),
        sign*(.055-.03*reach*s.fast+d*.6)+.08*load+.031*leg.out);
      articulate(leg,1,'LowerLeg'+suffix,legAngle(tuck,17,3)+.08*inside-(.17-.05*tuck)*leg.lower+Math.max(0,b)+back*(sign>0?.35:.75));
      articulate(leg,2,'Foot'+suffix,legAngle(tuck,5,26)+(.16-.03*tuck)*leg.end+c,0,.045*leg.out);
    }
    if(packBase && pelvis) {
      M4.multiply(pelvis,joints.get('Spine').pose,packSpace);
      M4.multiply(packSpace,joints.get('Chest').pose,packSpace);
      M4.multiply(packSpace,packBase,packSpace);
    }
  }
  function scan(s,neckPitch,neckYaw,headPitch,headYaw) {
    const g=s.gaze;
    // Fly pitches the parents of Neck1 and Head by about 40/13 degrees
    // on the eagle and 8/56 on the dragon. Resolve a level turn into
    // local Y and Z so a sideways glance doesn't tip the head onto its ear.
    // The neck weaves on its own slow clock, apart from where the eyes look.
    const weave=(eagle ? .03 : .085)*s.detail*(1-.7*Math.min(1,Math.abs(s.lead)));
    neckPitch+=weave*.7*Math.sin(1.37*s.time+1);
    const neck=.32*g.neckYaw+neckYaw+weave*Math.sin(.93*s.time), head=(eagle ? 1.12 : .9)*g.yaw+g.twist+headYaw;
    const sin=eagle ? .231 : .829, cos=eagle ? .973 : .559;
    flex('Neck1',neckPitch+.32*g.neckPitch,-neck*(eagle ? .643 : .139),neck*(eagle ? .766 : .990));
    // Keep a flick towards an already-held side inside the head's turn
    // envelope. The neck still supplies the rest of the sideways look.
    const yaw=limit(head*cos+g.tilt*sin,eagle?-.56:-.46,eagle?.56:.46);
    flex('Head',headPitch+.68*g.pitch+(eagle ? 0 : g.nod),-head*sin+g.tilt*cos,yaw,.12+.04*Math.abs(s.lead));
  }
  function dragon(s) {
    const rage=s.rage||0, shake=s.time;
    const turn=s.turnLag*s.detail, dive=Math.max(0,-s.lift), up=Math.max(0,s.lift);
    const wave=Math.cos((s.phase-.30)*Math.PI*2);
    const fast=s.fast, glide=s.glide;
    const tuck=legTuck(s);
    const breath=.026*hover(s)*Math.sin(2.05*s.time), back=s.back*s.detail;
    for (const sign of [-1,1]) {
      const suffix=sign===1?'_L':'_R';
      const inside=Math.max(0,-turn*sign), outside=Math.max(0,turn*sign);
      // Open the outer wing into a bank. On a dive the elbows sweep back and the
      // wrists ease into a narrower arc. Never replace the original skin animation.
      const sweep=s.detail*(.26*fast+.21*dive-.09*up-.12*s.brake-.30*back)+.25*inside-.09*outside;
      const trim=breath+s.detail*((s.coast>0 ? .026*Math.sin(2.1*s.time):0)-wave*(.16*fast+.21*glide)+.055*up)+.075*outside-.105*inside;
      const wing=wings[suffix], hind=legs[suffix], fore=arms[suffix];
      const [a,b,c,d]=held('leg',suffix),[e,g,h,k]=held('arm',suffix);
      bend('Wing_Arm'+suffix,.045*turn+.023*wing.upper,sign*trim,sign*sweep);
      bend('Wing_Fore'+suffix,-.055*up*s.detail+.033*wing.lower,sign*(.48*trim+.035*turn),sign*(.36*sweep-.09*outside));
      bend('Wing_Hand'+suffix,.05*turn+.048*wing.end,sign*(.085*outside-.08*inside),sign*(.13*inside+.12*fast*s.detail));
      // Fly already sweeps the hind leg aft. Unwind it at hover, then sweep
      // the thigh through 60 degrees and keep the hock below the tail.
      // Braking opens the tuck before speed falls. Keep the smaller in-flight
      // sway until the airspeed actually drops, especially on short knee arcs.
      const swing=2.15*(1-.36*Math.max(s.forward,glide));
      const kick=sign===1?12.3:9.1, claw=sign===1?8.6:13.2;
      articulate(hind,0,'Hind_Thigh'+suffix,legAngle(tuck,-44,16)+.128*swing*hind.upper+a-.5*back+rage*.49*Math.sin(kick*shake+sign),sign*d+sign*.10*turn+.045*hind.out);
      // The knee's entire tuck is only six degrees. Leave room for it
      // to extend visibly even when the swing opposes braking.
      articulate(hind,1,'Hind_Shin'+suffix,legAngle(tuck,-24,-18)-(.125-.02*Math.max(0,s.forward))*swing*hind.lower+b+.32*back-rage*.28*Math.sin(kick*(shake-.085)+sign));
      articulate(hind,2,'Hind_Ankle'+suffix,.107*swing*hind.end+c);
      articulate(hind,3,'Hind_Foot'+suffix,legAngle(tuck,-39,32)+.099*swing*hind.tip);
      // The front elbows bend the other way. Fold the shins back against
      // the upper legs and curl the claws under the chest.
      articulate(fore,0,'Fore_Thigh'+suffix,legAngle(tuck,-42,-8)+.115*swing*fore.upper+e*.8-.3*back+rage*.44*Math.cos(claw*shake),sign*k*.8+sign*.12*turn+.042*fore.out,sign*.08*turn);
      articulate(fore,1,'Fore_Shin'+suffix,legAngle(tuck,53,-24)-.122*swing*fore.lower+g*.8-rage*.33*Math.cos(claw*(shake-.077)));
      articulate(fore,2,'Fore_Ankle'+suffix,.098*swing*fore.end+h*.8);
      articulate(fore,3,'Fore_Foot'+suffix,legAngle(tuck,-47,80)+.118*swing*fore.tip);
    }
    scan(s,-.10*s.lift*s.detail-rage*.42+.30*back,-.10*s.lead*s.detail+rage*.32*Math.sin(10*shake),
      -.07*s.lift*s.detail+.16*back-rage*(.35+.19*Math.cos(14*shake)),-.075*s.lead*s.detail+rage*.42*Math.sin(10*shake-.6));
    const tail=s.tail*s.detail;
    const sway=s.detail*(1-.3*tuck)*(1-.92*Math.min(1,s.load)), t=1.67*s.time, h=1.13*s.time+.6;
    flex('Tail1',-.10*s.lift*s.detail+.20*back+.05*sway*Math.sin(h),0,-.075*turn+.085*sway*Math.sin(t));
    flex('Tail3',-.065*s.lift*s.detail+.24*back+.075*sway*Math.sin(h-1.1),0,-.04*(turn+tail)+.13*sway*Math.sin(t-1));
    flex('Tail5',.035*s.lift*s.detail+.26*back+.10*sway*Math.sin(h-2.2),0,-.065*tail+.18*sway*Math.sin(t-2));
  }
  function bird(s) {
    const turn=s.turnLag*s.detail;
    const back=s.back*s.detail,span=s.fast*.14+.055*Math.max(0,-s.lift)-.075*s.brake-.26*back;
    const float=(s.coast>0 ? .024*s.detail : .032*hover(s))*Math.sin(2.2*s.time);
    const tuck=legTuck(s);
    for(const sign of [-1,1]) {
      const suffix=sign===1?'_L':'_R';
      const inside=Math.max(0,-turn*sign), outside=Math.max(0,turn*sign);
      const fold=span*s.detail+.205*inside-.09*outside;
      const trim=(.10*outside-.085*inside+float);
      const [a,b,c,d]=held('leg',suffix),wing=wings[suffix], leg=legs[suffix], swing=1.9*(1-.36*Math.max(s.forward,s.glide));
      bend('Wing_Arm'+suffix,.021*wing.upper,sign*trim,sign*fold);
      bend('Wing_Fore'+suffix,.032*wing.lower,sign*(.035*outside-.05*inside),sign*fold*.53);
      bend('Wing_Hand'+suffix,.018*turn+.045*wing.end,sign*trim*.42,sign*(fold*.32-.045*s.lift));
      // Fly pitches the hips 40 degrees and the thigh another 99. Even
      // at speed a negative correction keeps the talons below the feathers.
      articulate(leg,0,'Thigh'+suffix,legAngle(tuck,-80,-15)+.092*swing*leg.upper+a-.34*back,sign*d+sign*.10*turn+.04*leg.out);
      articulate(leg,1,'Shin'+suffix,legAngle(tuck,-12,-1)-.102*swing*leg.lower+b+.2*back);
      articulate(leg,2,'Tarsus'+suffix,.105*swing*leg.end+c);
      articulate(leg,3,'Toes'+suffix,legAngle(tuck,7,65)+.115*swing*leg.tip,0,sign*.06*turn);
    }
    scan(s,-.11*s.lift*s.detail+.22*back,-.12*s.lead*s.detail,
      .22*s.pitch.x+.55*back-.055*s.detail*Math.sin(2*Math.PI*(s.phase-s.p.down+.22)-.5),-.08*s.lead*s.detail);
    const calm=(1-.35*tuck)*(1-.92*Math.min(1,s.load)), sway=.15*calm*Math.sin(2.33*s.time);
    flex('Tail',(.18*s.brake+.42*s.back-.12*s.lift+.075*calm*Math.sin(1.61*s.time+.8))*s.detail,-.14*turn+.07*calm*s.detail*Math.sin(1.27*s.time),(sway-.16*s.tail)*s.detail);
  }
  function airplane(s) {
    // Both wings rotate about their matching hinge pins. Roll is controlled by
    // banking the whole airframe and differential movement of the tailplanes.
    const spread=(1-s.sweep)*.64;
    const elevator=.16*s.lift+.047*s.brake, differential=.11*s.turnLag+.052*s.roll.v;
    bend('Wing_L',0,0,-spread);
    bend('Wing_R',0,0,spread);
    bend('Stabilizer_L',(elevator-differential)*s.detail);
    bend('Stabilizer_R',(elevator+differential)*s.detail);
  }
  // The flame is a real cone of burning gas (flyers.js) fixed to the nozzle and
  // pointing where the nozzle points. Sprites facing the camera used to cover the
  // tail and the pilot's back, which looked like a hole through the model.
  const nozzle=new C3(), tip=new C3();
  function exhaust(s) {
    const power=s.power, jet=!soldier, push=Math.max(power,.5*s.accel);
    const length=jet ? .5+7.4*power*power+2.2*power : .34+.95*push+.25*Math.max(0,s.lift);
    const radius=jet ? .50 : .068, on=model.show && (soldier || power>.05);
    for(let j=0;j<flyerJets.length;j++) {
      const {offset:socket,plume,glow}=flyerJets[j];
      plume.show=glow.show=on;
      if(!on)continue;
      const place=(d,out)=>{
        if(packBase && pelvis) {
          packPoint.x=-socket[0]; packPoint.y=socket[2]-d; packPoint.z=socket[1]-.33*d;
          M4.multiplyByPoint(packSpace,packPoint,packPoint);
          offset.x=packPoint.z*model.scale;offset.y=packPoint.x*model.scale;offset.z=packPoint.y*model.scale;
        } else {
          offset.x=(socket[1]-d)*model.scale;offset.y=-socket[0]*model.scale;offset.z=(socket[2]-.03*d)*model.scale;
        }
        return M4.multiplyByPoint(model.modelMatrix,offset,out);
      };
      place(0,nozzle);place(length*(1+.05*s.detail*Math.sin(s.time*31+j*2)),tip);
      setPlume(plume,nozzle,tip,radius*model.scale,s.time,jet ? power : .45+.5*push,viewer.camera.positionWC);
      glow.position=nozzle;glow.scale=radius*model.scale*(jet ? 1.5+1.3*power : 1.7+push);
      const c=tips[j] ||= new Cesium.Color();
      c.red=1;c.green=.55+.2*power;c.blue=.2+.35*power;c.alpha=jet ? .25+.5*power : .5;
      glow.color=c;
    }
  }
  // In Cesium 1.122, writing node.matrix before Model.update skips the whole
  // animation collection for that frame. Apply the parent controls when Cesium
  // samples the clip, before it evaluates the original child channels.
  function clipPhase() {
    if (state.id==='dragon') dragon(state);
    else bird(state);
    return state.phase;
  }
  function place(pos,dt,speed,climb,size,command) {
    const s=FlyerMotion.advance(state,dt,st.heading,vel,speed,climb,size,prefs.reduceMotion,!!flight,command);
    driftLimbs(s);
    if(postures)act(s,Math.min(.1,Math.max(0,dt)));
    const cam=viewer.camera, canvas=scene.canvas;
    const range=C3.distance(cam.positionWC,pos);
    // Place the visual model on the same sight line as the physical player. Cap its distance
    // so a continental view doesn't turn a 16 m airplane into a terrain-sized object.
    // Keep the nearest part of the model in front of the near clip plane, even
    // when returning from first person, diving under boost or using maximum size.
    const distance=Math.max(4,3*(cam.frustum.near||1),Math.min(55,range));
    C3.multiplyByScalar(cam.directionWC,distance,offset);
    C3.add(cam.positionWC,offset,origin);
    if(s.aimOffset) {
      C3.multiplyByScalar(cam.upWC,-s.aimOffset*distance*Math.tan(cam.frustum.fovy*.5),offset);
      C3.add(origin,offset,origin);
    }
    // Full size up to 100 km, then a little smaller with every doubling of height: from space the player looks at the
    // land, not at the back of the craft (owner, 25 Dec).
    const height=st.h-(typeof ground==="number"&&Number.isFinite(ground)?ground:0),shrink=Math.max(.55,1-.15*Math.log2(Math.max(1,height/100000)));
    const scale=FlyerMotion.scale(s,distance,cam.frustum.fovy||1,canvas.clientWidth||1,canvas.clientHeight||1)*shrink;
    model.scale=scale;
    attitude.heading=st.heading+f.yaw+s.yaw.x;
    attitude.pitch=soldier ? 0 : s.pitch.x; attitude.roll=s.roll.x;
    if(s.rage){attitude.roll+=s.rage*.19*Math.sin(s.time*16);attitude.pitch+=s.rage*(.16+.08*Math.cos(s.time*12));}
    Cesium.Transforms.headingPitchRollToFixedFrame(origin,attitude,undefined,undefined,frame);
    // Bank around the flight direction even when the soldier lies flat.
    // Cesium's default Euler order would twist him around his downward-facing nose.
    if(soldier) M4.multiplyByMatrix3(frame,M3.fromRotationY(-s.pitch.x,rotY),frame);
    offset.x=-s.p.x*scale; offset.y=0; offset.z=-FlyerMotion.anchorHeight(s)*scale;
    M4.multiplyByTranslation(frame,offset,model.modelMatrix);
    if (soldier) pilot(s);
    else if(!s.p.duration) airplane(s);
    if (flyerJets.length) exhaust(s);
    return s;
  }
  return {state,place,clipPhase:state.p.duration ? clipPhase : null};
}
