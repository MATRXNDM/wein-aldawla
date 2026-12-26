// Give the existing controls a consistent shape without changing their
// shortcuts, saved visibility or handlers. Dynamic controls keep their state.
(function(){
 const parts={
  't-search':['بحث','M19 19l-4.5-4.5 M16 10.5a5.5 5.5 0 1 1-11 0 5.5 5.5 0 1 1 11 0'],
  't-flyer':['الشخصية','M12 7a2.5 2.5 0 1 1 0-5 2.5 2.5 0 1 1 0 5ZM3 10l9 2 9-2M12 12v4l-3 6m3-6 3 6'],
  't-full':['شاشة كاملة','M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5'],
  't-pins':['أماكني','M5 10a7 7 0 1 1 14 0q0 4-7 11Q5 14 5 10 M14.5 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0'],
  't-camera':['المنظور','M3 8h4l2-3h6l2 3h4v11H3Z M15 13a3 3 0 1 1-6 0 3 3 0 1 1 6 0'],
  't-tour':['جولة','M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3Zm6-3v15m6-12v15'],
  't-3d':['مباني','M3 20h18M5 20V6l8-3v17m0-11h6v11M9 8v1m0 3v1m0 3v1m7-5v1m0 3v1'],
  't-street':['الشارع','M12 5.5a2 2 0 1 1 0-4 2 2 0 1 1 0 4ZM9 8h6v6h-1v6h-4v-6H9ZM6 18c-5 2 0 4.500 6 4.500s11-2.500 6-4.500'],
  't-measure':['قياس','M3 16 16 3l5 5L8 21ZM6 13l2 2m1-5 2 2m1-5 2 2'],
  'settings-button':['الإعدادات','M4 6h5m5 0h6M4 12h9m5 0h2M4 18h2m5 0h9M9 4v4h5V4Zm4 6v4h5v-4ZM6 16v4h5v-4Z']
 };
 const dynamic=new Set(['t-full','t-3d','t-measure']);
 function decorate(b){
  const id=b.dataset.part||b.id,item=parts[id];
  if(!item||b.querySelector('svg'))return;
  const original=b.textContent.trim();
  let label=item[0];
  if(id==='t-full')label=original.includes('اطلع')?'اطلع من الشاشة الكاملة':'شاشة كاملة';
  if(id==='t-measure')label=original.replace(/^[^ء-ي]+/u,'').trim()||label;
  if(id==='t-3d'){label='مباني 3D';b.setAttribute('aria-pressed',String(original.includes('✓')));}
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
  const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',item[1]);svg.append(path);
  b.classList.add('tool-action');b.setAttribute('aria-label',label);
  const text=document.createElement('span');text.textContent=label;
  b.replaceChildren(svg,text);
 }
 // Order follows the RTL dock and its keyboard navigation.
 const dockOrder=['t-search','t-flyer','t-pins','t-tour','t-camera','t-measure','t-street','t-3d','t-full','settings-button'];
 for(const key of dockOrder){
  const button=document.querySelector('#tools [data-part="'+key+'"],#tools #'+key);
  if(button)button.parentElement.append(button);
 }
 for(const b of document.querySelectorAll('#tools button')){
  decorate(b);
  if(dynamic.has(b.dataset.part))new MutationObserver(()=>decorate(b)).observe(b,{childList:true});
 }
 // Keep the original buttons and their saved visibility, including fullscreen's
 // direct user gesture. Only the phone groups secondary actions.
 if(DEVICE==='phone'){
  const tools=$('tools'),more=document.createElement('button'),tray=document.createElement('div');
  more.id='phone-more';more.textContent='أدوات';more.type='button';
  tray.id='phone-tools';more.setAttribute('aria-controls',tray.id);
  const setOpen=open=>{tray.hidden=!open;more.setAttribute('aria-expanded',String(open));};
  setOpen(false);
  for(const b of tools.querySelectorAll('button[data-part],#attack-toggle,#attack-mend')){
   if(b.dataset.part!=='t-search'&&b.dataset.part!=='t-flyer')tray.append(b);
  }
  tools.insertBefore(more,$('settings-button'));tools.append(tray);
  const refresh=()=>{
   more.hidden=![...tray.children].some(b=>!b.hidden&&(!b.dataset.part||screenParts[b.dataset.part]));
   if(more.hidden)setOpen(false);
  };
  refresh();
  $('settings-panel').addEventListener('input',refresh);
  for(const id of ['attack-toggle','attack-mend'])if($(id))new MutationObserver(refresh).observe($(id),{attributes:true,attributeFilter:['hidden']});
  more.onclick=()=>setOpen(tray.hidden);
  tray.addEventListener('click',e=>{
   if(!e.target.closest('button'))return;
   const restore=tray.contains(document.activeElement);
   setOpen(false);
   if(restore)more.focus({preventScroll:true});
  });
  document.addEventListener('pointerdown',e=>{
   if(!tray.hidden&&!more.contains(e.target)&&!tray.contains(e.target))setOpen(false);
  },true);
  document.addEventListener('keydown',e=>{
   if(e.key==='Escape'&&!tray.hidden){setOpen(false);more.focus();}
  });
  addEventListener('orientationchange',()=>setOpen(false));
  document.addEventListener('visibilitychange',()=>{if(document.hidden)setOpen(false);});
 }
 const keys=$('keys'),help=document.createElement('details'),title=document.createElement('summary'),copy=document.createElement('div');
 title.textContent='اختصارات الطيران';copy.append(...keys.childNodes);
 help.append(title,copy);keys.append(help);
 help.addEventListener('toggle',()=>{if(help.open)document.querySelector('.legend-toggle').open=false;});
 document.addEventListener('pointerdown',e=>{if(help.open&&!keys.contains(e.target))help.open=false;});
 const legend=$('legend');
 const hints=document.createElement('p');
 hints.textContent='الخط الأعرض للدولة، والملوّن للمحافظة، والفاتح الرفيع لحدود المدن المتوفّرة. افتح اسم الدولة لتشوف محافظاتها.';
 legend.append(hints);
 // The start button retains the browser gesture required for fullscreen.
 const cover=document.getElementById('start-cover');
 if(cover){
  const name=cover.querySelector('b'),cta=cover.querySelector('span');
  name.textContent='درون';
  const sub=document.createElement('small');
  sub.textContent='فوق الدول';name.after(sub);
  if(!recoveredFromCrash)cta.textContent='ابدأ الاستكشاف';
 }
 if(coarse){
  const panel=$('help-panel'),long=document.createElement('details'),summary=document.createElement('summary');
  summary.textContent='كل التعليمات والاختصارات';long.append(summary,...panel.querySelectorAll(':scope > p'));
  const intro=document.createElement('p'),actions=document.createElement('div'),free=document.createElement('button');
  intro.className='flight-primer';
  actions.className='first-actions';free.textContent='بطير لحالي';free.onclick=()=>closePanels();
  actions.append($('first-trip'),free);panel.append(intro,actions,long);refreshTouchPrimer();
  const again=document.createElement('button');again.textContent='كيف بطير؟';again.onclick=openHelp;
  again.className='flight-help-again';$('sensitivity').closest('.set-group')?.append(again);
  if(cover)cover.addEventListener('click',enableTouchPrimer,{once:true});
  else enableTouchPrimer();
 }
 for(const b of document.querySelectorAll('.panel [data-close]')){
  b.title=b.textContent;
  b.setAttribute('aria-label',b.textContent);
  b.classList.add('close-circle');
 }
 const icons={
  'شو بدك تطير':'M2 12 22 4l-6 17-4-7Zm10 2 10-10',
  'الجودة والألوان':'M4 18V6h16v12ZM8 21h8M12 18v3M15 9h2m-10 6 3-3 3 3 2-2 2 2',
  'شو يبيّن عالشاشة':'M3 4h7v7H3ZM14 4h7v7h-7ZM3 15h7v5H3ZM14 15h7v5h-7Z',
  'شو يبيّن عالخريطة':parts['t-tour'][1],
  'الخريطة الصغيرة':'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM16 8l-2.5 5.5L8 16l2.5-5.5Z',
  'التحكم والحساسية':parts['settings-button'][1],
  'الكاميرا والحركة':parts['t-camera'][1],
  'الصوت':'M4 9h4l5-4v14l-5-4H4ZM16 9q3 3 0 6m2-9q6 6 0 12',
  'فحص الخريطة':'M2 12h5l3-7 4 14 3-7h5',
  'shortcut':'M2 5h20v14H2ZM6 9h.2M10 9h.2M14 9h.2M18 9h.2M6 12h.2M10 12h.2M14 12h.2M18 12h.2M8 15h8',
  'legend':'M3 8l9-5 9 5-9 5Zm0 4 9 5 9-5M3 16l9 5 9-5',
  'خريطة':'M12 4v16M4 12h16M7 7l10 10m0-10L7 17',
 };
 function icon(d){
  const s=document.createElementNS('http://www.w3.org/2000/svg','svg');
  s.setAttribute('viewBox','0 0 24 24');s.setAttribute('aria-hidden','true');s.classList.add('line-icon');
  const p=document.createElementNS(s.namespaceURI,'path');p.setAttribute('d',d);s.append(p);
  return s;
 }
 for(const s of document.querySelectorAll('#settings-panel summary'))s.prepend(icon(icons[s.textContent]||icons['خريطة']));
 title.prepend(icon(icons.shortcut));
 document.querySelector('.legend-toggle summary').prepend(icon(icons.legend));
 const visits=$('visits');
 visits.setAttribute('role','button');visits.tabIndex=0;
 visits.setAttribute('aria-expanded','false');
 const fold=()=>visits.setAttribute('aria-expanded',String(visits.getAttribute('aria-expanded')!=='true'));
 visits.addEventListener('click',fold);
 visits.addEventListener('keydown',e=>{
  if(e.key==='Enter'||e.key===' '){e.preventDefault();fold();}
 });
 document.addEventListener('pointerdown',e=>{
  if(!visits.contains(e.target)&&visits.getAttribute('aria-expanded')==='true')fold();
 });
 const gear=document.getElementById('gear-badge');
 gear?.setAttribute('tabindex','0');
 gear?.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();if(!e.repeat)gear.click();}});
 // Font availability can change text extents even without a viewport resize.
 document.fonts?.ready.then(()=>{
  if(typeof PLACES!=='undefined')for(const L of PLACES)L.textWidth=0;
  labelScan=uiTime=-Infinity;
  reflow();
 });
 // Update screen-space exclusions on layout changes, never in the render loop.
 const blockers=['place','compass','tools-rail','map-key','hud','minimap','visits','altimeter','keys','credits','performance-meter','joystick','gear-badge','lift','nav-dock'].map(id=>document.getElementById(id)).filter(Boolean);
 let scheduled=false;
 function sample(){
  scheduled=false;labelExclusions.length=0;
  for(const el of blockers){
   const b=el.getBoundingClientRect();
   if(b.width>1&&b.height>1)labelExclusions.push({left:b.left-3,top:b.top-3,right:b.right+3,bottom:b.bottom+3});
  }
  labelScan=-Infinity;
 }
 function reflow(){if(!scheduled){scheduled=true;requestAnimationFrame(sample);}}
 const observer=new ResizeObserver(reflow);for(const el of blockers)observer.observe(el);
 const dock=document.getElementById('hud-dock');
 dock.addEventListener('scroll',reflow,{passive:true});
 addEventListener('resize',reflow);reflow();
})();
