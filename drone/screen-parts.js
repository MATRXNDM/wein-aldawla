// Screen parts: the player picks which boxes stay on screen, and phones, tablets and computers each keep their own
// choice (owner's request: the phone was covered by boxes). The touch controls are never in this list.
const DEVICE=(()=>{
 if(!matchMedia('(pointer: coarse)').matches)return 'desktop';
 return Math.min(screen.width,screen.height)<600?'phone':'tablet';
})();
document.body.classList.add('dev-'+DEVICE);
const SCREEN_PARTS=[
 ['place','#place','اسم المكان فوق'],
 ['compass','#compass','البوصلة'],
 ['hud','#hud','الارتفاع والسرعة والموقع'],
 ['minimap','#minimap','الخريطة الصغيرة'],
 ['altimeter','#altimeter','شريط الارتفاع'],
 ['regcard','#reg-card','بطاقة المحافظة'],
 ['legend','.legend-toggle','شرح الرموز'],
 ['mapkey','#map-key','مفتاح الدول عالجنب'],
 ['visits','#visits','زياراتك'],
 ['credits','#credits','المصادر'],
];
const SCREEN_DEFAULTS={
 phone:{place:1,compass:1,credits:1},
 tablet:{place:1,compass:1,hud:1,minimap:1,altimeter:1,regcard:1,mapkey:1,credits:1},
 desktop:Object.fromEntries(SCREEN_PARTS.map(([k])=>[k,1])),
};
const screenParts=(()=>{
 const saved=(()=>{try{return JSON.parse(localStorage.getItem('drone-screen-'+DEVICE))||{};}catch(_){return {};}})();
 const out={};for(const [k] of SCREEN_PARTS)out[k]=k in saved?!!saved[k]:!!SCREEN_DEFAULTS[DEVICE][k];return out;
})();
{
 const style=document.createElement('style');
 style.textContent=SCREEN_PARTS.map(([k,sel])=>`body.off-${k} ${sel}{display:none!important}`).join('');
 document.head.append(style);
}
function applyScreenParts(){for(const [k] of SCREEN_PARTS)document.body.classList.toggle('off-'+k,!screenParts[k]);}
applyScreenParts();
{
 const name={phone:'الجوال',tablet:'الآيباد / التابلت',desktop:'الكمبيوتر'}[DEVICE];
 const box=document.createElement('fieldset');box.id='screen-parts';
 const title=document.createElement('legend');title.textContent='شو يبيّن عالشاشة — إعدادات '+name+' لحالها';
 box.append(title);
 for(const [k,,label] of SCREEN_PARTS){
  const row=document.createElement('label'),input=document.createElement('input');
  input.type='checkbox';input.checked=screenParts[k];
  input.oninput=()=>{screenParts[k]=input.checked;applyScreenParts();try{localStorage.setItem('drone-screen-'+DEVICE,JSON.stringify(screenParts));}catch(_){}};
  row.append(input,' '+label);box.append(row);
 }
 const note=document.createElement('p');note.textContent='أزرار التحكم (العصا والأسهم) بتضل ظاهرة دايماً، حتى مع «إخفاء كل شي».';
 box.append(note);
 const anchor=$('hideAll')?.closest('label');
 (anchor?anchor.parentNode:$('settings-panel')).insertBefore(box,anchor?anchor.nextSibling:null);
}
