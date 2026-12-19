// Physical inputs are ratios of the current speed limits, never metres per second.
// This keeps the pilot responsive at rooftop height and on long high-altitude flights.
const FlyerMotion = (() => {
  const rad = Math.PI / 180, tau = Math.PI * 2;
  // Anchors are in Cesium's model space (forward, left, up), measured from these GLBs.
  // span is the length / wingspan / height in file units, frame is the desired fraction of the short edge.
  const profiles = {
    dragon: {span:9.7, frame:.268, limit:.80, x:0, z:3.22, bank:33, climb:23, yaw:12, response:10, tilt:4},
    mig23:  {span:16.7, frame:.425, limit:.84, x:-.55, z:1.92, bank:52, climb:29, yaw:8, response:14, tilt:-1.8},
    soldier:{span:1.83, frame:.15, limit:.67, x:-.045, z:.975, bank:19, climb:14, yaw:14, response:12, tilt:36}
  };
  const clamp = (v,lo=-1,hi=1) => Math.max(lo, Math.min(hi,v));
  const fade = (a,b,k,dt) => a+(b-a)*(-Math.expm1(-k*dt));
  // Closed-form critically damped response. No step when the input changes sign or is released.
  function follow(axis,target,rate,dt) {
    const diff=axis.x-target, j=axis.v+rate*diff, decay=Math.exp(-rate*dt);
    axis.x=target+(diff+dt*j)*decay;
    axis.v=(axis.v-rate*dt*j)*decay;
  }
  function start(id,heading,size) {
    const p=profiles[id];
    return p ? {id,p,heading,size,time:0,turn:0,forward:0,side:0,lift:0,power:0,air:0,load:0,fast:0,brake:0,accel:0,turnLag:0,tail:0,glide:0,sweep:0,
      phase:.06,stroke:false,returning:false,rate:1,roll:{x:0,v:0},pitch:{x:0,v:0},yaw:{x:0,v:0}} : null;
  }
  function advance(s,dt,heading,vel,speed,climb,size,reduced,travel) {
    const p=s.p;
    dt=clamp(dt,0,.1);
    let dh=heading-s.heading;
    s.heading=heading;
    dh=Math.atan2(Math.sin(dh),Math.cos(dh));
    // Integrate pointer deltas across frames. Ignore jumps when the map changes location.
    const turn=!travel && Math.abs(dh)<.55 && dt>0 ? clamp(dh/dt/1.45,-1.6,1.6) : 0;
    s.turn=fade(s.turn,turn,10,dt);
    const f=vel.f/Math.max(1,speed), side=vel.s/Math.max(1,speed*.8), lift=vel.u/Math.max(1,climb);
    const strength=reduced ? .23 : 1;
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
    const steer=clamp(.72*s.side+.88*s.turn);
    const forward=Math.max(0,s.forward), backwards=Math.min(0,s.forward);
    s.turnLag=fade(s.turnLag,steer,5,dt);
    s.tail=fade(s.tail,s.turnLag,3.4,dt);
    const roll=p.bank*steer*(1+.11*s.fast*(1-Math.abs(steer)))*strength;
    s.detail=reduced ? .24 : 1;
    let pitch=p.climb*s.lift - p.tilt*forward - backwards*(s.id==='soldier'?14:3);
    let yaw=p.yaw*clamp(s.side-.32*s.turn);
    s.time+=dt;
    s.stroke=s.returning=false;
    if (s.id==='dragon') {
      // The animated wrist reaches the top at 0.36 s, passes level at 0.70 s
      // and reaches the bottom at 0.95 s of the 1.20 s Fly clip. Glide with wings spread.
      const sail=clamp(-s.lift*.93+.24*forward+.26*s.fast-.22*Math.abs(steer),0,.97);
      s.glide=fade(s.glide,sail,4,dt);
      const open=Math.pow(Math.max(0,Math.cos(tau*(s.phase-.59))),4);
      const beat=(.92+.17*s.power+.34*Math.max(0,s.lift)+.25*s.fast-.22*sail)*(1-.96*sail*open);
      s.rate=fade(s.rate,beat,12,dt);
      const prev=s.phase, next=prev+dt*s.rate/1.2;
      s.phase=next%1;
      s.stroke=prev<.445 && next>=.445;
      s.returning=prev<.91 && next>=.91;
      pitch+=s.brake*4.4-3.7*s.fast+1.6*Math.sin(tau*(s.phase-.34)) + 2.8*Math.abs(steer);
      yaw+=1.1*Math.sin(tau*(s.phase-.09))*forward;
    } else if (s.id==='mig23') {
      const sweep=clamp(.33*Math.min(1,pace)+.67*s.fast-.14*s.lift-.14*Math.abs(steer)-.16*s.brake,0);
      s.sweep=fade(s.sweep,sweep,2.6,dt);
      pitch+=3.6*steer*steer + 1.9*s.accel - 1.65*s.fast + 2.2*s.brake;
    } else {
      pitch-=4*Math.max(0,-s.lift)+23*s.fast*forward-7*s.brake;
    }
    follow(s.roll,roll*rad,p.response,dt);
    follow(s.pitch,pitch*rad*strength,p.response*.87,dt);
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
    // Remove the baked-in vertical root motion from the dragon's spine but keep the wing motion.
    return s.p.z+(s.id==='dragon' ? .199*Math.cos(tau*(s.phase-5/12)) : 0);
  }
  return {start,advance,scale,anchorHeight};
})();

// One private rig per selected model. Joints rotate relative to the authored rest pose.
// glTF has +Y up, +Z forward and +X on the pilot's left.
const rigNames={
  dragon:['Wing_Arm_L','Wing_Arm_R','Wing_Fore_L','Wing_Fore_R','Wing_Hand_L','Wing_Hand_R','Neck1','Head',
          'Tail1','Tail3','Tail5','Fore_Thigh_L','Fore_Thigh_R','Hind_Thigh_L','Hind_Thigh_R'],
  mig23:['Wing_L','Wing_R','Stabilizer_L','Stabilizer_R'],
  soldier:[]
};
function createFlightRig(model, f, size) {
  const state=FlyerMotion.start(f.id,st.heading,size);
  if (!state) return null;
  const C3=Cesium.Cartesian3, M4=Cesium.Matrix4, M3=Cesium.Matrix3;
  const origin=new C3(), offset=new C3(), frame=new M4(), attitude=new Cesium.HeadingPitchRoll();
  const tips=[], spin=new M3(), rotX=new M3(), rotY=new M3(), rotZ=new M3(), local=new M4();
  const joints=new Map();
  // Bind the controllers once. They sit above the animated joints, so the authored
  // shoulder, wrist and membrane animation continues underneath the steering response.
  for (const nodeName of rigNames[f.id]) {
    const node=model.getNode('Pilot_'+nodeName);
    if(node) joints.set(nodeName,{node,base:M4.clone(node.originalMatrix),pose:new M4()});
  }
  const soldier=f.id==='soldier';
  if (soldier) {
    for (const name of ['Head','Neck','Spine','Chest','Hand_L','Hand_R','UpperArm_L','LowerArm_L','UpperArm_R','LowerArm_R',
      'UpperLeg_L','LowerLeg_L','UpperLeg_R','LowerLeg_R','Foot_L','Foot_R']) {
      const node=model.getNode(name);
      if(node) joints.set(name,{node,base:M4.clone(node.originalMatrix),pose:new M4()});
    }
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
    M3.fromRotationX(pitch,rotX); M3.fromRotationZ(roll,rotZ);
    M3.multiply(rotZ,rotX,spin);
    if(yaw) M3.multiply(M3.fromRotationY(yaw,rotY),spin,spin);
    M4.fromRotation(spin,local);
    j.node.matrix=M4.multiply(j.base,local,j.pose);
  }
  const packSpace=new M4(), packPoint=new C3(), packBase=soldier&&model.getNode('Pilot_Pack')?.originalMatrix;
  const pelvis=soldier&&model.getNode('Hips')?.originalMatrix;
  function pilot(s) {
    const drive=Math.max(0,s.forward)*s.detail, load=s.turnLag*s.detail, lift=s.lift*s.detail;
    const fast=s.fast*drive, brake=s.brake*s.detail;
    const flex=.215+.19*drive+.24*brake+.12*Math.max(0,-lift)-.21*fast;
    const reach=.29+.39*drive+.19*fast+.15*s.accel*s.detail;
    bend('Spine',.06*drive-.07*brake,.07*load,-.065*load);
    bend('Chest',.075*drive-.08*lift,-.08*load,-.13*load);
    bend('Neck',.34*s.pitch.x,-.25*s.roll.x,-.17*load);
    bend('Head',.40*s.pitch.x-.035-.10*lift,-.30*s.roll.x,-.19*load);
    for (const sign of [-1,1]) {
      const suffix=sign===1?'_L':'_R', inside=Math.max(0,-sign*load);
      const spread=.48-.22*drive-.32*inside-.20*brake-.14*lift+.18*fast;
      bend('UpperArm'+suffix,reach-.31*inside-.26*brake,-sign*spread,sign*(.15*drive-.18*inside));
      bend('LowerArm'+suffix,-.49+.18*drive+.17*fast-.22*brake-.17*inside,sign*(.08+.15*inside));
      bend('Hand'+suffix,-.09-.11*brake+.19*lift,sign*(.15*inside-.1*fast),sign*(.16-.28*drive));
      bend('UpperLeg'+suffix,-.10+.20*drive-.19*brake,sign*(.055-.03*fast)+.055*load);
      bend('LowerLeg'+suffix,flex+.08*inside);
      bend('Foot'+suffix,.14+.24*drive+.16*fast-.1*brake);
    }
    if(packBase && pelvis) {
      M4.multiply(pelvis,joints.get('Spine').pose,packSpace);
      M4.multiply(packSpace,joints.get('Chest').pose,packSpace);
      M4.multiply(packSpace,packBase,packSpace);
    }
  }
  function dragon(s) {
    const turn=s.turnLag*s.detail, dive=Math.max(0,-s.lift), up=Math.max(0,s.lift);
    const wave=Math.cos((s.phase-.30)*Math.PI*2);
    const fast=s.fast, glide=s.glide;
    for (const sign of [-1,1]) {
      const suffix=sign===1?'_L':'_R';
      const inside=Math.max(0,-turn*sign), outside=Math.max(0,turn*sign);
      // Open the outer wing into a bank. On a dive the elbows sweep back and the
      // wrists ease into a narrower arc. Never replace the original skin animation.
      const sweep=s.detail*(.26*fast+.21*dive-.09*up-.12*s.brake)+.25*inside-.09*outside;
      const trim=s.detail*(-wave*(.16*fast+.21*glide)+.055*up)+.075*outside-.105*inside;
      bend('Wing_Arm'+suffix,.045*turn,sign*trim,sign*sweep);
      bend('Wing_Fore'+suffix,-.055*up*s.detail,sign*(.48*trim+.035*turn),sign*(.36*sweep-.09*outside));
      bend('Wing_Hand'+suffix,.05*turn,sign*(.085*outside-.08*inside),sign*(.13*inside+.12*fast*s.detail));
      bend('Fore_Thigh'+suffix,s.detail*(.21*fast-.12*s.brake),0);
      bend('Hind_Thigh'+suffix,s.detail*(.19*fast-.10*s.brake),0);
    }
    bend('Neck1',-.10*s.lift*s.detail,.085*turn,-.22*turn);
    bend('Head',-.07*s.lift*s.detail,.12*turn,-.12*turn);
    const drag=(s.turnLag-s.tail)*s.detail;
    bend('Tail1',-.10*s.lift*s.detail,0,-.11*turn-.28*drag);
    bend('Tail3',-.065*s.lift*s.detail,0,-.16*s.tail*s.detail-.20*drag);
    bend('Tail5',.035*s.lift*s.detail,0,-.13*s.tail*s.detail);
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
  function exhaust(s) {
    const power=s.power, jet=!soldier;
    const active=model.show && (soldier || power>.035);
    const fade=jet ? Math.min(1,Math.max(0,(power-.035)*4)) : 1;
    const heat=Math.max(0,(power-.45)/.55);
    const base=jet ? 1.23 : .122;
    const length=jet ? .35+power*3.5 : .14+.18*power+.075*Math.max(0,s.lift);
    for(let j=0;j<flyerJets.length;j++) {
      const {offset:socket,puffs}=flyerJets[j];
      const flicker=1+s.detail*(.045*Math.sin(37*s.time+j*2)+.027*Math.sin(s.time*23));
      for(let i=0;i<puffs.length;i++) {
        const b=puffs[i], u=i/(puffs.length-1);
        b.show=active;
        if (!active) continue;
        const d=length*flicker*u;
        offset.x=(socket[1]-d*(jet?1:.40))*model.scale;
        offset.y=-socket[0]*model.scale;
        offset.z=(socket[2]-d*(jet ? .04 : 1))*model.scale;
        if (packBase && pelvis) {
          packPoint.x=-socket[0]; packPoint.y=socket[2]-d; packPoint.z=socket[1]-.4*d;
          M4.multiplyByPoint(packSpace,packPoint,packPoint);
          offset.x=packPoint.z*model.scale;offset.y=packPoint.x*model.scale;offset.z=packPoint.y*model.scale;
        }
        b.position=M4.multiplyByPoint(model.modelMatrix,offset,flyerJetWorld);
        const radius=base*model.scale*(1-.63*u)*flicker;
        // Billboard dimensions are integer-packed by Cesium. Keep the fractional metre radius in scale.
        b.scale=radius;
        const color=tips[j*puffs.length+i] ||= new Cesium.Color();
        color.red=jet?1-.40*heat*u:.86-.64*u;
        color.green=jet ? .88-.52*u+.31*heat*u:.97-.18*u;
        color.blue=jet ? Math.min(1,.54-.44*u+.61*heat) : 1;
        color.alpha=(1-.93*u)*fade*(jet ? .88 : .84);
        b.color=color;
      }
    }
  }
  function place(pos,dt,speed,climb,size) {
    const s=FlyerMotion.advance(state,dt,st.heading,vel,speed,climb,size,prefs.reduceMotion,!!flight);
    const cam=viewer.camera, canvas=scene.canvas;
    const range=C3.distance(cam.positionWC,pos);
    // Place the visual model on the same sight line as the physical player. Cap its distance
    // so a continental view doesn't turn a 16 m airplane into a terrain-sized object.
    // Keep the nearest part of the model in front of the near clip plane, even
    // when returning from first person, diving under boost or using maximum size.
    const distance=Math.max(4,3*(cam.frustum.near||1),Math.min(55,range));
    C3.multiplyByScalar(cam.directionWC,distance,offset);
    C3.add(cam.positionWC,offset,origin);
    const scale=FlyerMotion.scale(s,distance,cam.frustum.fovy||1,canvas.clientWidth||1,canvas.clientHeight||1);
    model.scale=scale;
    attitude.heading=st.heading+f.yaw+s.yaw.x;
    attitude.pitch=s.pitch.x; attitude.roll=s.roll.x;
    Cesium.Transforms.headingPitchRollToFixedFrame(origin,attitude,undefined,undefined,frame);
    offset.x=-s.p.x*scale; offset.y=0; offset.z=-FlyerMotion.anchorHeight(s)*scale;
    M4.multiplyByTranslation(frame,offset,model.modelMatrix);
    if (soldier) pilot(s);
    else if(f.id==='dragon') dragon(s);
    else airplane(s);
    if (flyerJets.length) exhaust(s);
    return s;
  }
  return {state,place};
}
