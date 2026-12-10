// Tells players when a newer copy of the game is online. The public site build (launcher/make-site.ps1) stamps the
// page with <meta name="game-version"> and writes version.json next to it; this file compares the two now and then.
// The local copy has no stamp, so nothing happens there.
(function(){
 const mine=document.querySelector('meta[name="game-version"]')?.content;
 if(!mine)return;
 let shown=false,checking=false,snooze=0;
 async function check(){
  if(shown||checking||Date.now()<snooze)return;checking=true;
  try{
   const r=await fetch('version.json?t='+Date.now(),{cache:'no-store'});
   if(!r.ok)return;
   const v=String((await r.json()).v||'');
   if(v&&v!==mine)show(v);
  }catch(_){}finally{checking=false;}
 }
 function show(v){
  shown=true;
  const box=document.createElement('div');
  box.dir='rtl';
  box.style.cssText='position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:100000;background:#123;color:#fff;'+
   'border:1px solid #4cc3ff;border-radius:12px;padding:10px 14px;font:15px system-ui,sans-serif;box-shadow:0 6px 24px #0008;'+
   'display:flex;gap:10px;align-items:center;max-width:92vw';
  const text=document.createElement('span');text.textContent='نزل تحديث جديد للعبة.';
  const go=document.createElement('button');go.textContent='حدّث هلأ';
  const later=document.createElement('button');later.textContent='بعدين';
  for(const b of [go,later])b.style.cssText='border:0;border-radius:8px;padding:6px 12px;font:inherit;cursor:pointer';
  go.style.background='#4cc3ff';go.style.color='#012';later.style.background='#345';later.style.color='#fff';
  go.onclick=()=>{const u=new URL(location.href);u.searchParams.set('v',v);location.replace(u.href);};
  later.onclick=()=>{box.remove();shown=false;snooze=Date.now()+30*60*1000;};
  box.append(text,go,later);document.body.append(box);
 }
 check();
 setInterval(check,5*60*1000);
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')check();});
})();
