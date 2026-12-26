// Screen parts and settings layout (owner's requests, 10-11 Dec):
// - the player picks which buttons and boxes stay on screen; phones, tablets and computers each keep their own choice;
// - phones and tablets start with only search, tour by country and the countries box (plus ⚙ to reach this list),
//   laid out along the top so they fit portrait and landscape; the touch controls are never in this list;
// - the settings panel is split into named sections;
// - no page zoom from double taps or pinches on phones and tablets (it got stuck zoomed in on the iPad).
const DEVICE=(()=>{
 if(!matchMedia('(pointer: coarse)').matches)return 'desktop';
 return Math.min(screen.width,screen.height)<600?'phone':'tablet';
})();
document.body.classList.add('dev-'+DEVICE);

// --- «⛶ شاشة كاملة» (owner, 11 Dec: a tap on the map did not take the iPad full screen). A real button press is
// what Safari accepts; where the page cannot go full screen (iPhone, some iPads) it explains the home-screen way.
if(DEVICE!=='desktop'){
 const standalone=matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches||navigator.standalone;
 if(!standalone){
  const fb=document.createElement('button');fb.dataset.part='t-full';fb.title='شاشة كاملة';
  const isFull=()=>!!(document.fullscreenElement||document.webkitFullscreenElement);
  const label=()=>{fb.title=isFull()?'اطلع من الشاشة الكاملة':'شاشة كاملة';fb.textContent=fb.title;};label();
  const hint=()=>{
   const back=document.createElement('div');back.className='ask-back';
   const box=document.createElement('div');box.className='ask-box box';
   const p=document.createElement('p');p.textContent='المتصفح هون ما بيسمح للموقع يفتح شاشة كاملة. الحل: اكبس زر المشاركة ⬆️ بالمتصفح، بعدين «إضافة إلى الشاشة الرئيسية». بتطلع أيقونة «درون»، وافتح اللعبة منها: بتفتح بشاشة كاملة بلا شريط العنوان.';
   const ok=document.createElement('button');ok.textContent='تمام';ok.className='ask-yes';ok.onclick=()=>back.remove();
   const row=document.createElement('div');row.className='ask-row';row.append(ok);box.append(p,row);back.append(box);document.body.append(back);
  };
  fb.onclick=async()=>{
   if(isFull()){try{await (document.exitFullscreen||document.webkitExitFullscreen).call(document);}catch(_){}label();return;}
   const el=document.documentElement,req=el.requestFullscreen||el.webkitRequestFullscreen;
   if(!req){hint();return;}
   // don't wait on the request: some browsers never answer it; look again a moment later instead
   try{const p=req.call(el);p?.catch?.(()=>{});}catch(_){}
   setTimeout(()=>{label();if(!isFull())hint();},800);
  };
  for(const ev of ['fullscreenchange','webkitfullscreenchange'])document.addEventListener(ev,label);
  document.getElementById('tools')?.prepend(fb);
 }
}
// --- tool buttons get a part name (they are made by several files, without ids)
{
 const tag=(part,test)=>{for(const b of document.querySelectorAll('#tools button'))if(test(b))b.dataset.part=part;};
 const t=b=>(b.title||'')+' '+b.textContent;
 tag('t-search',b=>/^🔍|بحث عن دولة/.test(t(b).trim())&&b.style.display!=='none');
 tag('t-tour',b=>/جولة على أشهر/.test(t(b)));
 tag('t-camera',b=>/^المنظور/.test((b.title||'').trim())||b.classList.contains('camera-button'));
 tag('t-pins',b=>/علّم مكانك/.test(t(b)));
 tag('t-measure',b=>/قياس المسافة/.test(t(b)));
 tag('t-3d',b=>/مباني 3D/.test(t(b)));
}
const SCREEN_PARTS=[
 // [key, selector, Arabic label, group]
 ['t-full','#tools [data-part="t-full"]','شاشة كاملة','buttons'],
 ['t-search','#tools [data-part="t-search"]','بحث','buttons'],
 ['t-flyer','#tools [data-part="t-flyer"]','الشخصية','buttons'],
 ['t-tour','#tools [data-part="t-tour"]','جولة بدولة','buttons'],
 ['t-camera','#tools [data-part="t-camera"]','المنظور (الكاميرا)','buttons'],
 ['t-pins','#tools [data-part="t-pins"]','أماكني','buttons'],
 ['t-measure','#tools [data-part="t-measure"]','قياس المسافة','buttons'],
 ['t-street','#tools [data-part="t-street"]','الشارع الحقيقي','buttons'],
 ['t-3d','#tools [data-part="t-3d"]','زر المباني 3D','buttons'],
 ['mapkey','#map-key','الدول الظاهرة ومحافظاتها','boxes'],
 ['place','#place','اسم المكان فوق','boxes'],
 ['compass','#compass','البوصلة','boxes'],
 ['minimap','#minimap','الخريطة الصغيرة','boxes'],
 ['hud','#hud','الارتفاع والسرعة والموقع','boxes'],
 ['sky','#sky-chip','الطقس والوقت','boxes'],
 ['altimeter','#altimeter','شريط الارتفاع','boxes'],
 ['regcard','#reg-card','بطاقة المحافظة','boxes'],
 ['legend','.legend-toggle','شرح الرموز','boxes'],
 ['visits','#visits','زياراتك','boxes'],
 ['credits','#credits','المصادر','boxes'],
];
const touchStart={'t-full':1,'t-search':1,'t-flyer':1,'t-tour':1,'t-pins':1,'t-street':1,mapkey:1,sky:1};
const SCREEN_DEFAULTS={phone:touchStart,tablet:touchStart,desktop:Object.fromEntries(SCREEN_PARTS.map(([k])=>[k,1]))};
const SCREEN_KEY='drone-screen4-'+DEVICE;   // bumped when the starting set changes (4: 11 Dec, with the full-screen button)
const screenParts=(()=>{
 const saved=(()=>{try{return JSON.parse(localStorage.getItem(SCREEN_KEY))||{};}catch(_){return {};}})();
 const out={};for(const [k] of SCREEN_PARTS)out[k]=k in saved?!!saved[k]:!!SCREEN_DEFAULTS[DEVICE][k];return out;
})();
{
 const style=document.createElement('style');
 style.textContent=SCREEN_PARTS.map(([k,sel])=>`body.off-${k} ${sel}{display:none!important}`).join('');
 document.head.append(style);
}
// On phones and tablets the boxes start right under whatever is shown at the top (name, compass), in any orientation.
function placeDock(){
 if(DEVICE==='desktop')return;
 const dock=document.getElementById('hud-dock');if(!dock)return;   // made by polish.js, not in the HTML
 let top=8;
 for(const id of ['place','compass']){const el=$(id);if(!el||getComputedStyle(el).display==='none')continue;const r=el.getBoundingClientRect();if(r.height)top=Math.max(top,r.bottom+8);}
 dock.style.top=Math.round(top)+'px';
}
function applyScreenParts(){
 for(const [k] of SCREEN_PARTS)document.body.classList.toggle('off-'+k,!screenParts[k]);
 placeDock();
}
applyScreenParts();
// iPhone home-screen app: after turning the phone sideways and back, iOS can keep the page shorter than the screen (a black
// strip at the bottom). There the page fills the whole screen, so give it the screen's own height.
if(DEVICE==='phone'&&navigator.standalone){
 const fill=()=>{
  const portrait=matchMedia('(orientation: portrait)').matches,a=screen.width,b=screen.height;
  const full=portrait?Math.max(a,b):Math.min(a,b),short=full-innerHeight;
  const h=short>0&&short<=100&&!document.activeElement?.matches?.('input,textarea')?full+'px':'';
  for(const el of [document.documentElement,document.body,$('c')])if(el&&el.style.height!==h)el.style.height=h;
 };
 for(const ev of ['resize','orientationchange','pageshow'])addEventListener(ev,()=>{setTimeout(fill,80);setTimeout(fill,600);});
 fill();
}
addEventListener('resize',()=>requestAnimationFrame(placeDock));
addEventListener('orientationchange',()=>setTimeout(placeDock,300));
setTimeout(placeDock,1500);

// --- settings panel in named sections
{
 const panel=$('settings-panel'),devName={phone:'الجوال',tablet:'الآيباد / التابلت',desktop:'الكمبيوتر'}[DEVICE];
 const rowOf=id=>$(id)?.closest('label');
 const section=(title,note)=>{
  const d=document.createElement('details');d.className='set-group';
  const s=document.createElement('summary');s.textContent=title;d.append(s);
  if(note){const p=document.createElement('p');p.className='set-note';p.textContent=note;d.append(p);}
  return d;
 };
 const checkbox=(k,label)=>{
  const row=document.createElement('label'),input=document.createElement('input');
  input.type='checkbox';input.checked=screenParts[k];
  // Hiding the 3D-buildings button used to leave the buildings themselves standing.
  input.oninput=()=>{if(k==='t-3d'&&!input.checked&&prefs.osmBuildings)window.osmBuildings?.set(false);screenParts[k]=input.checked;applyScreenParts();try{localStorage.setItem(SCREEN_KEY,JSON.stringify(screenParts));}catch(_){}};
  row.append(input,' '+label);return row;
 };
 const sub=text=>{const h=document.createElement('h4');h.textContent=text;return h;};
 const viewBox=section('الجودة والألوان');
 viewBox.id='view-quality';
 const viewKey='drone-view-'+DEVICE;
 const savedView=(()=>{try{return JSON.parse(localStorage.getItem(viewKey))||{};}catch(_){return {};}})();
 const profiles={light:'أخفّ',auto:'تلقائية',detail:'تفاصيل أعلى'},tones={natural:'طبيعية',clear:'أوضح',warm:'دافئة'};
 const note=document.createElement('p');note.className='set-note';note.setAttribute('role','status');
 const groupsOfChoices=[];
 function choices(key,title,values){
  const row=document.createElement('div');row.className='view-options';
  row.setAttribute('role','group');row.setAttribute('aria-label',title);
  for(const [value,text] of Object.entries(values)){
   const b=document.createElement('button');b.type='button';b.dataset.value=value;b.textContent=text;
   b.onclick=()=>setView(key==='profile'?value:quality.profile,key==='tone'?value:quality.tone,true);
   row.append(b);groupsOfChoices.push({b,value,key});
  }
  viewBox.append(sub(title),row);
 }
 function setView(profile,tone,save){
  applyViewPreferences(profile,tone,save&&quality.profile!==profile);
  for(const {b,value,key} of groupsOfChoices)b.setAttribute('aria-pressed',String(quality[key]===value));
  const info=quality.profile==='light'?'دقّة أخفّ لتخفيف الضغط على الجهاز.':
   quality.profile==='detail'?'تفاصيل أكتر لما تقرّب وتبطّئ. هالخيار ممكن يستهلك إنترنت أكتر.':
   'الدقّة بتتغيّر تلقائياً حسب سلاسة الطيران.';
  note.textContent=lowMemory&&quality.profile==='detail'?'توفير الذاكرة شغّال بعد آخر توقّف. رح تضلّ الدقّة محدودة على هالجهاز.':
    info+' '+(quality.profile==='auto'?'':'إذا خفّت السرعة، اللعبة بتخفّف التفاصيل لحالها.');
  if(save)try{localStorage.setItem(viewKey,JSON.stringify({profile:quality.profile,tone:quality.tone}));}catch(_){}
 }
 choices('profile','جودة المنظر',profiles);viewBox.append(note);
 choices('tone','ألوان الخريطة',tones);
 setView(savedView.profile,savedView.tone,false);
 // 1. screen
 const screenBox=section('شو يبيّن عالشاشة','لهالجهاز لحاله ('+devName+'). العصا والأسهم بيضلّوا ظاهرين دايماً، حتى مع «إخفاء كل شي».');
 screenBox.append(sub('الأزرار'));
 for(const [k,,label,g] of SCREEN_PARTS)if(g==='buttons')screenBox.append(checkbox(k,label));
 screenBox.append(sub('الصناديق'));
 for(const [k,,label,g] of SCREEN_PARTS)if(g==='boxes')screenBox.append(checkbox(k,label));
 if(rowOf('hideAll'))screenBox.append(sub('كلّو مرة وحدة'),rowOf('hideAll'));
 // 2. map
 const mapBox=section('شو يبيّن عالخريطة');
 {
  const row=document.createElement('label'),input=document.createElement('input');
  input.type='checkbox';input.id='flat-buildings';input.checked=!!prefs.osmBuildings;input.oninput=()=>window.osmBuildings?.set(input.checked);
  row.append(input,' مباني 3D بالأماكن المسطّحة');mapBox.append(row);
  for(const [k,text] of [['timeOn',' ليل ونهار حسب وقت المكان'],['airOn',' الطقس الحالي (غيوم ومطر وثلج)']])if(window.Sky){
   const l=document.createElement('label'),i=document.createElement('input');i.type='checkbox';i.dataset.sky=k;i.checked=Sky.mode[k];i.oninput=()=>Sky.turn(k,i.checked);l.append(i,text);mapBox.append(l);
  }
 }
 for(const id of ['countryLayer','governorateLayer','citiesLayer','tint','cityNames','officialNames','officialGlow','transportNames','streetNames','labelSize'])if(rowOf(id))mapBox.append(rowOf(id));
 if(rowOf('nightMode'))rowOf('nightMode').hidden=true;   // sky.js has day, night and the real hour
 const loadNote=[...panel.children].find(el=>el.tagName==='P'&&/بس الدول اللي عليها صح/.test(el.textContent));if(loadNote)mapBox.append(loadNote);
 // 3. small map
 const miniBox=section('الخريطة الصغيرة','بلا دولة مختارة بتفرجيك العالم حواليك ووين إنت.');
 for(const id of ['mapScale','mapRotate'])if(rowOf(id))miniBox.append(rowOf(id));
 // 4. controls
 const ctlBox=section('التحكم والحساسية');
 const sens=rowOf('sensitivity');
 if(sens&&DEVICE!=='desktop'){const t=[...sens.childNodes].find(n=>n.nodeType===3&&/حساسية/.test(n.textContent));if(t)t.textContent='حساسية اللمس (اللفّ بالإصبع) ';}
 for(const id of ['sensitivity','speed','invertMouseY'])if(rowOf(id))ctlBox.append(rowOf(id));
 // 5. camera and motion
 const camBox=section('الكاميرا والحركة');
 for(const id of ['reduceMotion','cameraBank'])if(rowOf(id))camBox.append(rowOf(id));
 // 6. sound
 const soundBox=section('الصوت');
 const soundRow=[...panel.querySelectorAll(':scope > label')].find(l=>/صوت/.test(l.textContent));
 if(soundRow){const next=soundRow.nextElementSibling;soundBox.append(soundRow);if(next&&next.tagName==='SMALL')soundBox.append(next);}
 // 7. countries list (kept for whoever still shows it) and anything left over
 const otherBox=section('غير هيك');
 const head=panel.querySelector('[data-close]');
 const groups=[viewBox,screenBox,mapBox,miniBox,ctlBox,camBox,soundBox];
 for(const el of [...panel.children])if(el!==head&&el.tagName!=='H2'&&!groups.includes(el)&&getComputedStyle(el).display!=='none'&&el.textContent.trim())otherBox.append(el);
 if(otherBox.children.length>1)groups.push(otherBox);
 // 8. map check (owner, 11 Dec: parts of the map did not load on the iPad): what this device reports, to send as a photo
 const diagBox=section('فحص الخريطة','العدّاد بفرجيك معدّل الإطارات ووقت الإطار بآخر ثانيتين، وذاكرة الخريطة المستعملة من المخصّصة إلها.');
 const meterRow=document.createElement('label'),meterToggle=document.createElement('input');
 const meterKey='drone-meter-'+DEVICE;
 meterToggle.type='checkbox';meterToggle.setAttribute('aria-controls',perfMeter.id);
 try{meterToggle.checked=localStorage.getItem(meterKey)==='1';}catch(_){}
 const syncMeter=()=>{
  perfMeter.hidden=!meterToggle.checked;
  if(!perfMeter.hidden)paintMeter(performanceSnapshot());
 };
 syncMeter();
 meterToggle.oninput=()=>{
  syncMeter();
  try{localStorage.setItem(meterKey,meterToggle.checked?'1':'0');}catch(_){}
 };
 meterRow.append(meterToggle,' فرجيني عدّاد الأداء وأنا طاير');
 const pre=document.createElement('pre');pre.className='diag';
 const copy=document.createElement('button');copy.textContent='انسخ التقرير';
 const report=()=>{
  const gl=scene?.context?._gl,dbg=gl?.getExtension('WEBGL_debug_renderer_info');
  const m=performanceSnapshot(),s=tiles?.statistics||{},fails=window.mapFailures||[];
  return ['الجهاز: '+devName+' · شاشة '+screen.width+'×'+screen.height+' · كثافة '+devicePixelRatio,
   'كرت الشاشة: '+(dbg?gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL):gl?gl.getParameter(gl.RENDERER):'؟'),
   'دقة الرسم: '+(viewer.resolutionScale*(viewer.useBrowserRecommendedResolution?1:devicePixelRatio)).toFixed(2)+' بكسل لكل نقطة · مستوى الجودة '+quality.level+' · توفير الذاكرة '+(lowMemory?'شغّال':'مطفّى'),
   'جودة المنظر '+profiles[quality.profile]+' · الألوان '+tones[quality.tone]+' · خطأ العرض '+(Number.isFinite(tiles?.maximumScreenSpaceError)?tiles.maximumScreenSpaceError.toFixed(1):'…'),
   'آخر ثانيتين: '+m.fps+' إطار بالثانية · وقت الإطار '+m.ms+' ملّي ثانية · أبطأ إطار '+m.worst+' ملّي ثانية',
   tiles?'الخريطة: ظاهر '+(s.selected??'؟')+' · عم يتحمّل '+(s.numberOfPendingRequests??'؟')+' · عم يتجهّز '+(s.numberOfTilesProcessing??'؟')+' · ذاكرة '+m.used+' من '+m.budget+' ميغا · كلّو تحمّل: '+(tiles.tilesLoaded?'إيه':'لأ'):'الخريطة: لسا ما بلّشت',
   'منظر ليلي: '+(prefs.nightMode?'إيه':'لأ')+' · تلوين المحافظات: '+(prefs.tint?'إيه':'لأ'),
   'أجزاء ما تحمّلت: '+fails.length,...fails.slice(-5).map(f=>'  '+f.time+' — '+(f.msg||'بلا سبب')+(f.url?' ('+f.url+')':''))].join('\n');
 };
 diagBox.addEventListener('toggle',()=>{if(diagBox.open)pre.textContent=report();});
 copy.onclick=()=>{pre.textContent=report();navigator.clipboard?.writeText(pre.textContent).then(()=>{copy.textContent='انسخ ✓';setTimeout(()=>copy.textContent='انسخ التقرير',1500);}).catch(()=>{});};
 // The map credits are not tappable on touch screens, so their source list opens from here.
 const sources=document.createElement('button');sources.textContent='مصادر الخريطة';
 sources.onclick=()=>{closePanels();document.querySelector('.cesium-credit-expand-link')?.click();};
 diagBox.append(meterRow,pre,copy,sources);groups.push(diagBox);
 head.after(...groups);
 // Show the section names together so the device report stays reachable.
}

// --- no page zoom on touch screens (double tap / pinch got the iPad stuck zoomed in)
if(DEVICE!=='desktop'){
 const vp=document.querySelector('meta[name="viewport"]');
 if(vp)vp.content='width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover';
 for(const ev of ['gesturestart','gesturechange','gestureend'])document.addEventListener(ev,e=>e.preventDefault(),{passive:false});
 document.addEventListener('dblclick',e=>e.preventDefault(),{passive:false});
 let lastTouch=0;
 // double taps on buttons and the countries box still count (they use clicks); only the bare view is guarded
 document.addEventListener('touchend',e=>{const now=Date.now();if(now-lastTouch<350&&!e.target.closest('button,input,textarea,select,a,label,summary,#map-key,.panel,.plabel'))e.preventDefault();lastTouch=now;},{passive:false});
 document.addEventListener('touchmove',e=>{if(e.touches.length>1)e.preventDefault();},{passive:false});
}

// --- full screen like a game (owner, 11 Dec): on phones and tablets the first touch on the view or the controls
// asks the browser for full screen (Android, iPad). Opened from the home-screen icon (manifest.webmanifest) it is
// already full screen; iPhone Safari only allows that home-screen way.
if(DEVICE!=='desktop'){
 const standalone=matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches||navigator.standalone;
 const goFull=()=>{
  if(standalone||document.fullscreenElement||document.webkitFullscreenElement)return;
  const el=document.documentElement,req=el.requestFullscreen||el.webkitRequestFullscreen;
  if(!req)return;
  try{const p=req.call(el,{navigationUI:'hide'});p?.catch?.(()=>{});}catch(_){}
 };
 for(const id of ['c','touch'])document.getElementById(id)?.addEventListener('pointerup',goFull);
}

// --- Safari pushes the page up when the keyboard opens (search) and leaves it there, hiding the top buttons
// (owner's iPad, 11 Dec). Keep the page pinned: back to the top whenever nothing is being typed.
if(DEVICE!=='desktop'){
 const typing=()=>/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName||'');
 const pin=()=>{if(!typing()&&(scrollX||scrollY||document.documentElement.scrollTop||document.body.scrollTop)){scrollTo(0,0);document.documentElement.scrollTop=document.body.scrollTop=0;}};
 for(const ev of ['focusout','orientationchange','resize','scroll'])addEventListener(ev,()=>setTimeout(pin,60),{passive:true});
 window.visualViewport?.addEventListener('resize',()=>setTimeout(pin,60));
 window.visualViewport?.addEventListener('scroll',()=>setTimeout(pin,60));
 // full screen: Safari only honours it from a tap (touchend / click), not from pointerup
 const goFull2=()=>{
  if(matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches||navigator.standalone)return;
  if(document.fullscreenElement||document.webkitFullscreenElement)return;
  const el=document.documentElement,req=el.requestFullscreen||el.webkitRequestFullscreen;
  if(req)try{const p=req.call(el);p?.catch?.(()=>{});}catch(_){}
 };
 for(const id of ['c','touch'])for(const ev of ['touchend','click'])document.getElementById(id)?.addEventListener(ev,goFull2,{passive:true});
}

// --- start screen (owner, 11 Dec: "open straight into full screen like other game sites"). Browsers allow full
// screen only from a tap, so phones and tablets open on a «اكبس لتبدأ» cover; that first tap asks for full screen
// and starts the game. Opened from the home-screen icon (already full screen) there is no cover.
if(DEVICE!=='desktop'&&!(matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches||navigator.standalone)){
 const cover=document.createElement('button');cover.id='start-cover';cover.type='button';
 const big=document.createElement('b');big.textContent='درون فوق الدول';
 const small=document.createElement('span');small.textContent='اكبس بأي مكان لتبدأ';
 cover.append(big,small);document.body.append(cover);
 cover.addEventListener('click',()=>{
  const el=document.documentElement,req=el.requestFullscreen||el.webkitRequestFullscreen;
  if(req)try{const p=req.call(el,{navigationUI:'hide'});p?.catch?.(()=>{});}catch(_){}
  cover.remove();
 },{once:true});
}

// --- after a sudden close (core.js recoveredFromCrash): back to where the drone was, and say why
{
 const POS_KEY='drone-last-pos';
 setInterval(()=>{if(document.hidden||typeof st!=='object')return;try{sessionStorage.setItem(POS_KEY,JSON.stringify({lon:st.lon,lat:st.lat,h:st.h,heading:st.heading,look:st.look}));}catch(_){}},2000);
 if(typeof recoveredFromCrash!=='undefined'&&recoveredFromCrash){
  const cover=document.getElementById('start-cover');
  if(cover){const s=cover.querySelector('span');if(s)s.textContent='المتصفح سكّر اللعبة لأن الذاكرة امتلت؛ خفّفناها. اكبس لتكمّل من مكانك';}
  let pos=null;try{pos=JSON.parse(sessionStorage.getItem(POS_KEY)||'null');}catch(_){}
  if(pos&&Number.isFinite(pos.lon)&&Number.isFinite(pos.lat)&&Number.isFinite(pos.h)){
   const back=()=>{if(typeof flyTo==='function')flyTo({lon:pos.lon,lat:pos.lat,h:Math.max(300,pos.h),heading:pos.heading,look:pos.look});};
   const wait=setInterval(()=>{if(typeof tiles!=='undefined'&&tiles){clearInterval(wait);setTimeout(back,800);}},500);
  }
 }
}
