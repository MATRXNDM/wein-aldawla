// Updates players' copy of the game by itself when a newer build is online. The public site build
// (launcher/make-site.ps1) stamps the page with <meta name="game-version"> and writes version.json next to it; this file
// compares the two now and then and reloads (with ?v= so no cached copy is used) after a short notice.
// The local copy has no stamp, so nothing happens there.
(function(){
 const mine=document.querySelector('meta[name="game-version"]')?.content;
 if(!mine)return;
 let busy=false;
 async function check(){
  if(busy)return;busy=true;
  try{
   const r=await fetch('version.json?t='+Date.now(),{cache:'no-store'});
   if(!r.ok)return;
   const v=String((await r.json()).v||'');
   if(!v||v===mine)return;
   // This very address was already reloaded for this version and is still old (stale cache): don't loop. The home-screen
   // icon reopens the plain address, whose cached page may be old again, so that one always gets another try (26 Dec).
   if(new URL(location.href).searchParams.get('v')===v)return;
   update(v);return;
  }catch(_){}finally{busy=false;}
 }
 function update(v){
  busy=true;
  const box=document.createElement('div');
  box.dir='rtl';
  box.style.cssText='position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:100000;background:#123;color:#fff;'+
   'border:1px solid #4cc3ff;border-radius:12px;padding:10px 16px;font:15px system-ui,sans-serif;box-shadow:0 6px 24px #0008;max-width:92vw';
  box.textContent='نزل تحديث جديد للعبة، عم نحدّثها…';
  document.body.append(box);
  setTimeout(()=>{const u=new URL(location.href);u.searchParams.set('v',v);location.replace(u.href);},2500);
 }
 check();
 setInterval(check,5*60*1000);
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')check();});
})();
