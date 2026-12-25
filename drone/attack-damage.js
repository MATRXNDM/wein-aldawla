// Damage is painted and carved into the real city mesh by one shader on the map
// tileset. Nothing floats: a hole shows broken floors behind the facade, a crater
// follows the ground, and a collapse lowers the building's own walls to rubble.
// (Clipping polygons cut an endless vertical shaft and left hollow towers.)
const AttackDamage=(()=>{
  const C=Cesium,V=C.Cartesian3,V4=C.Cartesian4,M=C.Matrix4;
  const coarse=typeof matchMedia==='function'&&matchMedia('(pointer: coarse)').matches;
  // How many marks one map tile can carry, how many bombs have a ground map (attack-nuke.js: SHOWN),
  // and how many marks are drawn in all. Each tile gets only its own marks, just before it is drawn.
  const max=coarse?14:36,maxNukes=coarse?5:14,slots=coarse?12:48,total=coarse?150:600;
  const HOLE=0,BOWL=1,RUIN=2,GONE=3,BURN=4,NUKE=5;
  // Broad mounds shared by the shader, the aim ray and the fires on top of them.
  // Distances are metres from the centre of the ruin, relative to its cut level.
  function rubble(x,y,r,depth,seed){
    const a=Math.min(6.5,1.2+r*.075),k=Math.hypot(x,y)/r;
    return a*(.62+.38*Math.sin(x*.19+seed)*Math.sin(y*.23+seed*1.7)+.22*Math.sin(x*.47-y*.31+seed*3))
      -depth*Math.exp(-k*k*7);
  }
  const shared=`
float dmgRubble(vec2 p,float r,float depth,float seed){
  float a=min(6.5,1.2+r*.075),k=length(p)/r;
  return a*(.62+.38*sin(p.x*.19+seed)*sin(p.y*.23+seed*1.7)+.22*sin(p.x*.47-p.y*.31+seed*3.))-depth*exp(-k*k*7.);
}
// Nuclear damage: how high the old mesh still stands above its own street level.
float nkByte(ivec2 c){vec2 v=texelFetch(u_nkField,c,0).rg;return ((v.r*65280.+v.g*255.)/65535.-.5)*1600.;}
float nkLevel(vec2 p,float r,float slot){
  vec2 g=clamp(p/(r*1.7)*31.5+31.5,vec2(0.),vec2(62.999)),i=floor(g),f=g-i;
  ivec2 o=ivec2(int(i.x)+int(slot)*64,int(i.y));
  return mix(mix(nkByte(o),nkByte(o+ivec2(1,0)),f.x),mix(nkByte(o+ivec2(0,1)),nkByte(o+ivec2(1,1)),f.x),f.y);
}
// Plot by plot: most blocks are flat, a few gutted shells stand, and towards the rim
// more and more are only scorched. Whole numbers, so attack-nuke.js gets the same answer.
float nkDie(vec2 i,float s){return mod(i.x*i.x*3.+i.y*i.y*5.+i.x*i.y*7.+i.x*11.+i.y*17.+s*29.,101.)/101.;}
float nkPlot(vec2 i,float k){
  float luck=nkDie(i,1.),rest=nkDie(i.yx,2.);
  if(k<1.)return luck>.955&&k>.3?.35+.35*rest:.015+.10*k*k*(.3+1.4*rest);
  return luck<1.-smoothstep(1.,1.6,k)?.04+.30*rest:1.;
}
float nkStand(vec2 p,float k){
  vec2 g=p/46.,i=floor(g),f=smoothstep(.38,.62,g-i);
  return mix(mix(nkPlot(i,k),nkPlot(i+vec2(1.,0.),k),f.x),mix(nkPlot(i+vec2(0.,1.),k),nkPlot(i+vec2(1.,1.),k),f.x),f.y);
}
float nkSquash(vec2 p,float k,float a,float r,float seed){
  float stand=nkStand(p,k);
  float bump=2.4*(sin(p.x*.23)*sin(p.y*.19+1.)+.6*sin(p.x*.61+p.y*.47))*(1.-min(1.,stand));
  float to=a>3.?3.+(a-3.)*min(1.,stand)+bump*smoothstep(3.,12.,a):a,c=r/115.;
  if(c<1.8)to=min(to,mix(4.,to,smoothstep(1.,1.8,c)))+(c<1.?-26.*(1.-c*c):0.)+7.*exp(-(c-1.)*(c-1.)*9.);
  return to;
}
float dmgEdge(vec2 p,float r,float seed){
  return r*(.88+.07*sin(p.x*.13+seed*2.)*sin(p.y*.11-seed)+.05*sin(p.x*.31-p.y*.37+seed));
}`;
  const vertex=`
void vertexMain(VertexInput vsInput,inout czm_modelVertexOutput vsOutput){
  v_dmgCut=vec2(0);
  if(u_dmgCount+u_nkCount<.5)return;
  vec3 p=(czm_modelView*vec4(vsOutput.positionMC,1.)).xyz;
  float moved=0.;
  for(int i=0;i<${maxNukes};i++){
    if(float(i)>=u_nkCount)break;
    vec4 a=u_nkA[i],b=u_nkB[i];
    vec3 d=p-a.xyz;
    vec2 q=vec2(dot(d,u_dmgEast),dot(d,u_dmgNorth));
    float r=length(q),k=r/a.w,come=smoothstep(0.,520.,b.z-r);
    if(k>1.6||come<=0.)continue;
    float over=dot(d,u_dmgUp)-nkLevel(q,a.w,b.w),dz=(nkSquash(q,k,over,r,b.x)-over)*come;
    p+=u_dmgUp*dz;moved+=abs(dz);
    // Pushed over by the wave before it goes down.
    float push=max(0.,over+dz-3.)*.55*come*(1.-come)*4.*smoothstep(4.,18.,over);
    if(r>1.){vec2 o=q/r*push;p+=u_dmgEast*o.x+u_dmgNorth*o.y;}
  }
  for(int i=0;i<${max};i++){
    if(float(i)>=u_dmgCount)break;
    vec4 b=u_dmgB[i];
    if(b.x<1.5||b.x>2.5)continue;
    vec4 a=u_dmgA[i],c=u_dmgC[i];
    vec3 d=p-a.xyz;
    vec2 q=vec2(dot(d,u_dmgEast),dot(d,u_dmgNorth));
    float r=length(q);
    if(r>a.w)continue;
    float h=dot(d,u_dmgUp);
    float edge=dmgEdge(q,a.w,b.y),w=1.-smoothstep(edge*.86,edge,r);
    float base=dmgRubble(q,a.w,c.x,b.y);
    // A later hit starts from what already stood, never from the intact tower.
    float now=min(h,base+c.y);
    // The hit side gives way first and drags the rest: it sags, leans over the wound and comes down
    // in a rush, every bay a little out of step.
    vec2 dir=vec2(cos(b.w),sin(b.w));float t=sqrt(max(c.z,0.)/3.9),tower=smoothstep(14.,45.,c.y);
    float lag=.55*(.5-.5*dot(dir,-q)/a.w)+.22*fract(sin(dot(floor(q/7.),vec2(12.99,78.23)))*43758.5);
    float tl=max(0.,t-lag),drop=c.z>5000.?c.z:(2.1*tl*tl+1.15*tl*tl*tl)*(.92+.16*sin(floor(max(h-base,0.)/3.4)*2.4));
    float to=h>base?max(base,now-drop):(h>-9.?mix(h,base,min(1.,c.z*.06)*smoothstep(-9.,-2.,h)):h);
    float dz=(to-h)*w;
    p+=u_dmgUp*dz;moved+=abs(dz);
    if(c.z<5000.&&h>base){
      float up=max(0.,to-base),lean=.30*smoothstep(.1,2.6,t)*tower,shake=.22*smoothstep(0.,.25,t)*(1.-smoothstep(.8,1.8,t))*sin(t*46.+h*.3);
      vec2 o=(-dir*up*lean+vec2(shake,-shake)*min(1.,up*.05))*w;p+=u_dmgEast*o.x+u_dmgNorth*o.y;
    }
    // How far this corner is inside the collapse, and whether it was brought down.
    v_dmgCut=max(v_dmgCut,vec2(w,step(2.,h-base)*step(.01,w)));
  }
  if(moved>.01)vsOutput.positionMC=(czm_inverseModelView*vec4(p,1.)).xyz;
}`;
  const fragment=`
float dmgHash(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x*43.7+p.y);}
// Smooth 3D noise in one lookup: green holds the red value one layer up. The same
// noise written out as arithmetic took the graphics driver seconds to compile.
float dmgNoise(vec3 p){
  vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  vec2 rg=textureLod(u_dmgNoise,(i.xy+vec2(37.,17.)*i.z+f.xy+.5)/256.,0.).rg;
  return mix(rg.x,rg.y,f.z);
}
// Broken slabs: every cell is a tilted block with its own tone and a dark gap round it.
vec3 dmgBlocks(vec2 p,float size,vec3 tint){
  vec2 g=p/size,i=floor(g),f=fract(g);
  float d1=9.,d2=9.;vec2 id=i;vec2 off=vec2(0);
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
    vec2 n=vec2(x,y),o=textureLod(u_dmgNoise,(i+n+.5)/256.,0.).rg;
    vec2 r=n+o*.85-f;float d=max(abs(r.x+r.y*.35),abs(r.y-r.x*.35));
    if(d<d1){d2=d1;d1=d;id=i+n;off=r;}else if(d<d2)d2=d;
  }
  float t=dmgHash(id+5.1),lit=.72+.5*dot(off,normalize(vec2(dmgHash(id)-.5,dmgHash(id+3.)-.5)+.01));
  vec3 c=mix(tint,vec3(.47,.44,.40),t*.65)*(.55+.6*t)*lit;
  return c*smoothstep(0.,.13,d2-d1)+vec3(.012);
}
void fragmentMain(FragmentInput fsInput,inout czm_modelMaterial material){
  if(u_dmgCount+u_nkCount<.5)return;
  vec3 p=fsInput.attributes.positionEC,col=material.diffuse,glow=vec3(0);
  float soot=0.;
  // Keep derivatives out of the loop: with one inside, Direct3D unrolls the whole loop
  // and compiling froze the game for 8.6 s when the mode opened.
  vec3 nrm=normalize(cross(dFdx(p),dFdy(p)));
  for(int i=0;i<${maxNukes};i++){
    if(float(i)>=u_nkCount)break;
    vec4 a=u_nkA[i],b=u_nkB[i];vec3 d=p-a.xyz;
    vec3 q=vec3(dot(d,u_dmgEast),dot(d,u_dmgNorth),dot(d,u_dmgUp));
    float r=length(q.xy),k=r/a.w,come=smoothstep(0.,200.,b.z-r);
    if(k>1.9||come<=0.)continue;
    // Here the real ground of attack-ground.js takes over. The edge follows whole plots, not a circle.
    if(fract(b.w)>.1&&r<b.z-500.&&k<.985+.05*sin(q.x*.021+b.x)*sin(q.y*.017-b.x))discard;
    float n=dmgNoise(q*.011+b.x),m=dmgNoise(q*.05),f=dmgNoise(q*.31),ff=dmgNoise(q*1.6);
    float lum=dot(material.diffuse,vec3(.3,.59,.11)),flatness=abs(dot(nrm,u_dmgUp));
    // Streets stay readable under the ash, as in the photographs taken from the air.
    vec3 ash=mix(vec3(.23,.21,.185),vec3(.47,.435,.385),m*.55+f*.45)*(.42+.85*ff)*(.60+.75*lum);
    vec3 burnt=vec3(.075,.064,.056)*(.55+1.1*f);
    float streak=dmgNoise(vec3(normalize(q.xy+.01)*7.,b.x+r*.0016));
    float dead=1.-smoothstep(.84,1.28,k+(n-.5)*.5);
    vec3 c=mix(ash,burnt,smoothstep(.40,.72,streak*.6+n*.5));
    c*=mix(.55,1.,smoothstep(.25,.7,flatness));
    c=mix(c,vec3(.13,.10,.075)*(.5+ff),smoothstep(.17,.05,k+(m-.5)*.05));
    // The crater: fused dark glass inside, pale thrown earth round it.
    float pit=r/115.+(m-.5)*.35;
    c=mix(c,vec3(.46,.41,.34)*(.5+.6*ff),smoothstep(1.75,1.1,pit)*.75);
    c=mix(c,vec3(.055,.05,.042)*(.6+1.3*f),smoothstep(1.06,.9,pit));
    col=mix(col,c,dead*come*.93);
    float scorch=(1.-smoothstep(1.,1.85,k+(n-.5)*.6))*(1.-dead);
    col=mix(col,vec3(.36,.33,.29)*(.6+.6*f),scorch*come*.42);
    soot=max(soot,scorch*come*smoothstep(.42,.78,m*.6+streak*.4)*.72);
    float bed=smoothstep(.56,.80,dmgNoise(q*.021+b.x*3.))*smoothstep(.52,.82,dmgNoise(q*.12+vec3(0.,0.,-u_dmgTime*.05)))*(.06+.94*smoothstep(.50,.92,ff));
    glow+=b.y*come*(1.-smoothstep(.9,1.45,k))*bed*smoothstep(.62,.80,ff)*vec3(.50,.15,.02);
    float fires=smoothstep(.60,.72,dmgNoise(q*.0135+b.x*3.))*smoothstep(.30,.62,f)*(.62+.38*sin(u_dmgTime*2.3+m*40.));
    glow+=b.y*come*(1.-smoothstep(1.05,1.5,k))*fires*vec3(1.05,.40,.07);
    glow+=smoothstep(420.,40.,b.z-r)*come*dead*vec3(.9,.42,.14)*.8;
  }
  for(int i=0;i<${max};i++){
    if(float(i)>=u_dmgCount)break;
    vec4 a=u_dmgA[i];vec3 d=p-a.xyz;
    float kind=u_dmgB[i].x,reach=a.w*(kind>1.5&&kind<2.5?1.75:2.3);
    if(dot(d,d)>reach*reach&&(kind<1.5||kind>2.5))continue;
    float seed=u_dmgB[i].y,heat=u_dmgB[i].z;
    vec3 q=vec3(dot(d,u_dmgEast),dot(d,u_dmgNorth),dot(d,u_dmgUp));
    float rh=length(q.xy);
    if(kind>1.5&&kind<2.5){
      if(rh>reach)continue;
      vec4 c=u_dmgC[i];
      float edge=dmgEdge(q.xy,a.w,seed),base=dmgRubble(q.xy,a.w,c.x,seed);
      float n=dmgNoise(q*.23+seed),fine=dmgNoise(q*1.3);
      float inside=1.-smoothstep(edge*.84,edge*1.03,rh+(n-.5)*a.w*.12);
      // While storeys are still falling only their broken lower end is rubble.
      float settled=smoothstep(base+7.,base+1.5,q.z);
      float low=smoothstep(-8.,-1.,q.z+(n-.5)*8.);
      float flatness=abs(dot(nrm,u_dmgUp));
      vec3 rub=mix(dmgBlocks(q.xy+q.z*.4,3.4,vec3(.30,.27,.24)),dmgBlocks(q.yx*1.02+9.,1.25,vec3(.24,.22,.20)),.42);
      rub*=.62+.65*n;rub=mix(rub,vec3(.15,.12,.095),smoothstep(.25,.0,rh/a.w)*step(5.,c.x)*.8);
      // Torn edge: open storeys rather than a stretched photograph.
      float s=fract(q.z/3.5+.13*n),slab=smoothstep(.13,.08,s)+smoothstep(.93,.97,s);
      vec2 wall=vec2(dot(q.xy,normalize(vec2(-q.y,q.x)+.001)),floor(q.z/3.5));
      float room=dmgHash(vec2(floor(atan(q.y,q.x)*a.w/4.5),wall.y));
      vec3 torn=mix(vec3(.035,.03,.028)+.07*room*fine,vec3(.30,.275,.25)*(.45+.6*fine),clamp(slab,0.,1.)*smoothstep(.45,.6,dmgNoise(q*.7+2.)));
      vec3 ruin=mix(torn,rub,smoothstep(.16,.42,flatness));
      // Between a standing wall and the fallen part the mesh is a slope. Show it as
      // the opened storeys of the building instead of a smeared photograph.
      float opened=smoothstep(.04,.16,v_dmgCut.x+(fine-.5)*.12)*(1.-smoothstep(.93,.995,v_dmgCut.x))*step(.01,v_dmgCut.y)*step(rh,a.w*1.6);
      float depth=.55+.45*dmgNoise(q*.5);
      float patch1=dmgNoise(q*.16+seed*3.),broken=smoothstep(.40,.62,patch1);
      float bay=dmgHash(vec2(floor((q.x*.83+q.y*.56)/4.2),wall.y+7.));
      float plate=clamp(slab,0.,1.)*step(.30,dmgNoise(q*vec3(.5,.5,.9)+4.))*(.35+.65*bay);
      vec3 storeys=mix(vec3(.028,.025,.023)+vec3(.12,.105,.09)*room*depth*step(.35,bay),vec3(.34,.315,.285)*(.45+.65*fine),plate);
      // Whole bays have slid into rubble, and smoke has blackened what is left.
      storeys=mix(storeys,rub*.8,max(broken*.85,smoothstep(.55,.8,flatness)));
      storeys*=mix(.32,1.,smoothstep(.2,.75,dmgNoise(q*.09-seed)))*.95;
      col=mix(col,storeys,opened);
      col=mix(col,ruin,inside*settled*low);
      float ring=(1.-smoothstep(edge*.9,reach,rh+(n-.5)*a.w*.5))*smoothstep(-34.,-1.,q.z)*(1.-smoothstep(8.,30.,q.z-base));
      // Pale dust settles over neighbours first, with streaks of soot in it.
      col=mix(col,vec3(.44,.41,.37)*(.7+.5*fine),ring*.42*(1.-inside));
      soot=max(soot,ring*(.35+.45*n)*(1.-inside*.65));
      float vein=smoothstep(.64,.86,dmgNoise(q*.9+vec3(0,0,-u_dmgTime*.15)))*smoothstep(.45,.75,fine)*inside*settled*low*heat;
      glow+=vein*vec3(.95,.24,.03);
      continue;
    }
    float n=dmgNoise(q*(4.2/a.w)+seed),fine=dmgNoise(q*(13./a.w)+seed*2.);
    float dist=length(q)/a.w+(n-.5)*.42+(fine-.5)*.2;
    if(kind<1.5){
      float flat1=kind>.5?2.3:1.;
      if(dist<.86){
        // Look through the opening: follow the view ray to the floors or the far wall.
        vec3 ray=normalize(p);ray=vec3(dot(ray,u_dmgEast),dot(ray,u_dmgNorth),dot(ray,u_dmgUp));
        vec3 o=q/a.w,v=ray;o.z*=flat1;v.z*=flat1;
        float vv=dot(v,v),ov=dot(o,v),h=ov*ov-vv*(dot(o,o)-1.),t=(-ov+sqrt(max(h,0.)))/vv*a.w;
        vec3 hit=q+ray*t;vec3 c;
        if(kind>.5){
          vec3 nn=normalize(-vec3(hit.xy,hit.z*flat1*flat1)/a.w);
          float e=dmgNoise(hit*1.1),e2=dmgNoise(hit*3.1);
          float lit=max(0.,dot(normalize(nn+.55*(vec3(e,e2,.5)-.5)),vec3(.45,.35,.82)));
          c=mix(vec3(.15,.115,.085),vec3(.36,.30,.235),e)*(.35+.95*lit)*(.72+.5*e2);
          c*=mix(.35,1.,smoothstep(.0,.7,length(hit.xy)/a.w));
        }else{
          float gap=3.4,z=(q.z+seed*3.)/gap,to=(ray.z>0.?ceil(z)-z:floor(z)-z)*gap/(abs(ray.z)<.001?.001:ray.z);
          float reached=t;vec3 stuff=vec3(.21,.19,.17);
          if(to<t){
            vec3 f=q+ray*to;
            // Floors are torn: most of the slab is missing near the middle of the blast.
            if(length(f.xy)/a.w+(dmgNoise(f*.9)-.5)*.7>.38){hit=f;reached=to;stuff=ray.z>0.?vec3(.17,.155,.14):vec3(.36,.33,.29);}
          }
          float e=dmgNoise(hit*1.5),e2=dmgNoise(hit*4.7);
          float bars=smoothstep(.42,.5,abs(fract(dot(hit.xy,vec2(.31,.23)))-.5));
          c=stuff*(.45+.8*e)*(.7+.45*e2)*(1.-.45*bars)*mix(1.,.13,smoothstep(0.,1.5,reached/a.w));
          float lip=abs(fract((q.z+seed*3.)/gap+.5)-.5);
          // The cut ends of the floor plates catch the daylight.
          if(lip<.055+.035*fine)c=mix(c,vec3(.50,.46,.41)*(.55+.65*fine),smoothstep(.2,.7,dist));
          glow+=heat*smoothstep(.56,.85,dmgNoise(hit*.7+vec3(0,0,-u_dmgTime*.9)))*vec3(1.2,.36,.05)*smoothstep(.25,1.1,reached/a.w);
        }
        col=mix(c,col,smoothstep(.80,.86,dist));
        soot*=smoothstep(.80,.86,dist);
      }
      // Pulverised edge, then smoke staining that climbs above the hole.
      float rise=kind>.5?0.:clamp(q.z/a.w,0.,2.)*.38;
      float stain=1.-smoothstep(.84,1.9,dist-rise);
      if(kind>.5){
        float spokes=dmgNoise(vec3(normalize(q.xy+.01)*3.4,seed));
        float ejecta=1.-smoothstep(.85,1.25+1.1*spokes,dist);
        col=mix(col,vec3(.33,.28,.22)*(.55+.8*fine),ejecta*.78*step(.83,dist));
        soot=max(soot,stain*.42*step(.83,dist)*n*1.5);
      }else soot=max(soot,stain*.93*step(.83,dist));
      glow+=heat*vec3(.9,.2,.02)*smoothstep(.05,0.,abs(dist-.88))*smoothstep(.55,.85,fine);
    }else{
      // Burning facade: soot spreads upward, embers creep along the edge.
      float rise=clamp(q.z/a.w,0.,1.6)*.34,k=dist-rise;
      float s=1.-smoothstep(.45,1.35,k);
      soot=max(soot,s*.95);
      // Fire shows through whole windows, room by room, with thin embers between.
      vec2 room=vec2((q.x*.8+q.y*.6)/3.1,(q.z+seed)/3.5),id=floor(room),in1=abs(fract(room)-.5);
      float lit=step(.74,dmgHash(id+seed))*smoothstep(.47,.30,in1.x)*smoothstep(.42,.24,in1.y);
      float flick=.55+.45*dmgNoise(vec3(id*3.1,u_dmgTime*3.4));
      float crawl=dmgNoise(q*2.6+vec3(0,0,-u_dmgTime*.6));
      float area=1.-smoothstep(.25,.95,k);
      glow+=heat*(lit*area*flick*vec3(.98,.30,.04)+smoothstep(.71,.86,crawl)*(1.-smoothstep(.5,1.,k))*vec3(.9,.2,.02));
    }
  }
  float grain=dmgNoise(vec3(gl_FragCoord.xy*.11,1.));
  col*=mix(1.,.10+.05*grain,clamp(soot,0.,1.));
  material.diffuse=col+glow;
}`;
  const a=[],b=[],c=[],na=[],nb=[];
  for(let i=0;i<max;i++){a.push(new V4());b.push(new V4());c.push(new V4());}
  for(let i=0;i<maxNukes;i++){na.push(new V4());nb.push(new V4());}
  const east=new V(1,0,0),north=new V(0,1,0),up=new V(0,0,1),scratch=new V();
  let nukes=0;
  let count=0,time=0,shader=null,host=null,failed=false;
  function noiseTexture(){
    const n=256,red=new Uint8Array(n*n),out=new Uint8Array(n*n*4);
    let seed=90210;
    for(let i=0;i<red.length;i++){seed=Math.imul(seed^seed>>>15,seed|1);seed^=seed+Math.imul(seed^seed>>>7,seed|61);seed=seed+0x6D2B79F5|0;red[i]=(seed^seed>>>14)>>>24;}
    for(let y=0;y<n;y++)for(let x=0;x<n;x++){
      const o=(y*n+x)*4;
      out[o]=red[y*n+x];out[o+1]=red[(y+17&255)*n+(x+37&255)];out[o+3]=255;
    }
    return new C.TextureUniform({typedArray:out,width:n,height:n,repeat:true,
      minificationFilter:C.TextureMinificationFilter.LINEAR,magnificationFilter:C.TextureMagnificationFilter.LINEAR});
  }
  const levels=typedArray=>new C.TextureUniform({typedArray,width:64*slots,height:64,repeat:false,
    minificationFilter:C.TextureMinificationFilter.NEAREST,magnificationFilter:C.TextureMagnificationFilter.NEAREST});
  function create(){
    const T=C.UniformType,arrays={u_dmgA:[a,max],u_dmgB:[b,max],u_dmgC:[c,max],u_nkA:[na,maxNukes],u_nkB:[nb,maxNukes]},uniforms={
      u_nkCount:{type:T.FLOAT,value:0},u_nkField:{type:T.SAMPLER_2D,value:levels(new Uint8Array(64*slots*64*4).fill(128))},
      u_dmgNoise:{type:T.SAMPLER_2D,value:noiseTexture()},
      u_dmgCount:{type:T.FLOAT,value:0},u_dmgTime:{type:T.FLOAT,value:0},
      u_dmgEast:{type:T.VEC3,value:east},u_dmgNorth:{type:T.VEC3,value:north},u_dmgUp:{type:T.VEC3,value:up}};
    for(const [k,[,n]] of Object.entries(arrays))uniforms[k+'['+n+']']={type:T.VEC4,value:new V4()};
    const s=new C.CustomShader({uniforms,varyings:{v_dmgCut:C.VaryingType.VEC2},vertexShaderText:shared+vertex,fragmentShaderText:shared+fragment});
    // CustomShader has no array type. The declaration above is a GLSL array, so
    // answer Cesium's lookup by its base name with every entry at once.
    for(const [k,[list,n]] of Object.entries(arrays)){delete s.uniformMap[k+'['+n+']'];s.uniformMap[k]=()=>list;}
    s.uniformMap.u_nkCount=()=>nukesHere;
    s.uniformMap.u_dmgCount=()=>here;s.uniformMap.u_dmgTime=()=>time;
    s.uniformMap.u_dmgEast=()=>east;s.uniformMap.u_dmgNorth=()=>north;s.uniformMap.u_dmgUp=()=>up;
    return s;
  }
  // Only the map tiles that damage can reach carry the shader. On every tile it
  // made the whole city pay for one hole (a third of the frame at full screen).
  // Cesium copies the tileset's shader into each tile as the tile updates, so
  // hand it over for just that call.
  let sites=[],signature=0,version=0,warm=0,all=[],bigs=[],here=0,nukesHere=0;
  const patched=new WeakSet(),verdicts=new WeakMap(),gap=new V();
  // The marks that reach this tile: indexes into what upload() was given.
  function touches(tile){
    const marks=[],blasts=[];
    const volume=tile.contentBoundingVolume,ball=volume?.boundingSphere,box=volume?.boundingVolume;
    for(const s of ball?sites:[]){
      V.subtract(ball.center,s.center,gap);
      const ruin=s.kind===RUIN||s.kind===NUKE,reach=s.reach+6;
      let d2=V.dot(gap,gap);
      // A collapse moves everything above it, however tall the tower was.
      if(ruin){const h=V.dot(gap,s.up);if(h<-ball.radius-(s.kind===NUKE?900:60))continue;d2-=h*h;}
      if(d2>(ball.radius+reach)**2)continue;
      if(ruin||!box?.distanceSquaredTo||box.distanceSquaredTo(s.center)<=reach*reach)(s.kind===NUKE?blasts:marks).push({i:s.i,w:Math.sqrt(Math.max(0,d2))/s.reach});
    }
    const pick=(list,most)=>(list.length>most?list.sort((p,q)=>p.w-q.w).slice(0,most):list).map(s=>s.i);
    return {marks:pick(marks,max),blasts:pick(blasts,maxNukes)};
  }
  function wants(tile){
    if(failed||!shader||window.ShaderWork?.busy)return false;
    let v=verdicts.get(tile);
    if(!v)verdicts.set(tile,v={version:-1,on:false,warm:false});
    if(v.version!==version){v.version=version;v.near=sites.length?touches(tile):null;v.on=!!v.near&&v.near.marks.length+v.near.blasts.length>0;}
    // Compile while the mode opens, on a few tiles, not at the first explosion.
    if(!v.on&&warm>0&&!v.warm){v.warm=true;warm--;}
    return v.on||v.warm&&!window.ShaderWork?.started;
  }
  function patch(content){
    const proto=content&&Object.getPrototypeOf(content);
    if(!proto||typeof proto.update!=='function'||patched.has(proto))return;
    patched.add(proto);
    const update=proto.update;
    proto.update=function(target,frameState){
      if(target!==host||!wants(this._tile))return update.call(this,target,frameState);
      target.customShader=shader;
      try{return update.call(this,target,frameState);}finally{target.customShader=undefined;}
    };
  }
  function attach(target){
    if(!target||failed||!C.CustomShader)return;
    if(host!==target){
      host=target;shader ||= create();follow();warm=6;
      // A driver that rejects the shader must never cost the player the map.
      const off=scene.renderError.addEventListener((_,error)=>{
        if(!/shader|program/i.test(String(error?.message||error)))return;
        off();count=nukes=0;failed=true;
      });
    }
    for(const tile of target._selectedTiles||[])patch(tile.content);
  }
  // Which tiles are affected changes only when the damage does.
  function place(items){
    let next=items.length+1;
    for(const s of items){const at=s.site||s;for(const n of [s.kind,Math.ceil(at.r),s.center.x,s.center.y,s.center.z])next=Math.imul(next,31)+Math.round(n)|0;}
    if(next===signature)return;
    signature=next;version++;
    const marks=items.length-nukes;
    sites=items.map((s,i)=>({i:i<marks?i:i-marks,center:V.clone(s.center),up:V.normalize(s.center,new V()),kind:s.kind,
      reach:(s.site||s).r*(s.kind===NUKE?1.9:s.kind===RUIN?1.75:2.3)}));
  }
  // Eye-space positions keep centimetre precision anywhere on Earth.
  // big: nuclear sites as {center,r,seed,heat,front}; field: their ground levels, when changed.
  function upload(items,view,basis,seconds,big=[],field=null){
    count=Math.min(total,items.length);nukes=Math.min(slots,big.length);items.length=count;big.length=nukes;time=seconds%1000;place(nukes?items.concat(big):items);
    if(field&&shader)shader.setUniform('u_nkField',levels(field));
    here=nukesHere=0;
    if(!count&&!nukes)return;
    while(all.length<count)all.push([new V4(),new V4(),new V4()]);
    while(bigs.length<nukes)bigs.push([new V4(),new V4()]);
    const axis=(o,k)=>{scratch.x=basis[k];scratch.y=basis[k+1];scratch.z=basis[k+2];M.multiplyByPointAsVector(view,scratch,o);};
    axis(east,0);axis(north,4);axis(up,8);
    for(let i=0;i<nukes;i++){
      const s=big[i];
      M.multiplyByPoint(view,s.center,scratch);
      const [na,nb]=bigs[i];
      na.x=scratch.x;na.y=scratch.y;na.z=scratch.z;na.w=s.r;
      nb.x=s.seed;nb.y=s.heat;nb.z=s.front;nb.w=i+(s.ground?.25:0);
    }
    for(let i=0;i<count;i++){
      const s=items[i];
      M.multiplyByPoint(view,s.center,scratch);
      const [a,b,c]=all[i];
      a.x=scratch.x;a.y=scratch.y;a.z=scratch.z;a.w=s.r;
      b.x=s.kind;b.y=s.seed;b.z=s.heat;b.w=s.kind===RUIN&&s.site?Math.atan2(s.site.dy||0,s.site.dx||1):0;
      c.x=s.depth;c.y=s.from;c.z=s.fall;c.w=0;
    }
  }
  // Called right before a tile is drawn: hand the shader this tile's marks.
  function load(tile){
    const near=verdicts.get(tile)?.near;here=nukesHere=0;
    if(!near)return;
    for(const i of near.marks)if(i<count){const m=all[i];V4.clone(m[0],a[here]);V4.clone(m[1],b[here]);V4.clone(m[2],c[here]);here++;}
    for(const i of near.blasts)if(i<nukes){const m=bigs[i];V4.clone(m[0],na[nukesHere]);V4.clone(m[1],nb[nukesHere]);nukesHere++;}
  }
  function follow(){
    const cx=scene.context;if(!cx?.draw||cx.marks)return;cx.marks=true;
    const draw=cx.draw;
    cx.draw=function(command,...rest){
      const model=command.owner;
      if(shader&&model?._customShader===shader)load(model._content?._tile);
      return draw.call(this,command,...rest);
    };
  }
  return {HOLE,BOWL,RUIN,GONE,BURN,NUKE,max,maxNukes,total,get ready(){return !!shader&&!failed;},rubble,attach,upload,wants,get count(){return count;}};
})();
