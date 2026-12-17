// Local search only. The bilingual index is requested on the first visit to
// the places tab. Keep the normalised strings off the rendering thread.
function fold(s){
 return (s||'').normalize('NFKD').toLowerCase()
  .replace(/[\u0300-\u036f\u0640\u064b-\u065f\u0670]/g,'').replace(/ٱ/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه')
  .replace(/['’]/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
}
function category(k){
 if(k==='مدينة')return 'مدن';
 if(/طبيع|محمية|شلال|حديقة|جبل|بحيرة|شاطئ|نهر|كهف|وادي|منتزه/.test(k))return 'طبيعة';
 if(/أثري|تاريخ|تراث|قلعة|حصن|تحصين/.test(k))return 'آثار';
 if(/متحف|مسرح|سوق|مكتبة|تمثال|نصب|ساحة/.test(k))return 'ثقافة';
 if(/معماري|جامع|كنيسة|معبد|كنيس|كاتدرائية|برج|ناطحة|قصر|جسر|دير|نافورة/.test(k))return 'عمارة';
 return 'معالم أخرى';
}
const hints={'طبيعة':'nature','عمارة':'architecture','آثار':'history','مدن':'city','ثقافة':'culture',
 'شلال':'شلالات waterfall falls','متحف':'متاحف museum','جامع':'مسجد مساجد mosque','قلعة':'قلاع castle',
 'برج':'أبراج tower','جسر':'جسور bridge','قصر':'قصور palace','محمية وطنية':'متنزه منتزه national park'};
function prepare(catalogue){
 const rows=[];
 for(const [iso,country,entries,enCountry] of catalogue){
  const countryNames=[iso,country,enCountry].map(fold).filter(Boolean);
  for(const [id,ar,en,kind,x,y,rank,extra] of entries){
   const group=category(kind),terms=[ar,en,...(extra?.aliases||[])].map(fold).filter(Boolean);
   // Let the user type either أبو ظبي or أبوظبي; retain the source spelling.
   const joined=terms.filter(v=>/[\u0600-\u06ff] [\u0600-\u06ff]/.test(v)).map(v=>v.replaceAll(' ',''));
   const names=terms.concat(joined).join(' ');
   const text=names+' '+fold([kind,group,hints[kind],hints[group]].join(' '))+' '+countryNames.join(' ');
   const p={iso,country,id,ar:ar.trim(),en:en.trim(),kind,c:[x,y],category:group,
    metres:extra?.metres,desc:extra?.desc,wide:extra?.wide,outline:!!extra?.outline};
   rows.push({p,text,names,countryNames,aliases:extra?.aliases?.map(fold),rank:rank||0});
  }
 }
 return rows;
}
function distance(lon,lat,cos,point){
 const rad=Math.PI/180;
 const a=Math.sin((point[1]-lat)*rad/2)**2+cos*Math.cos(point[1]*rad)*Math.sin((point[0]-lon)*rad/2)**2;
 return 12742*Math.asin(Math.sqrt(Math.min(1,a)));
}
function search(all,{q='',scope='near',filter='',lon=0,lat=0,limit=20,offset=0,exclude}){
 const term=fold(q),words=term.split(' ').filter(Boolean);
 const tokens=words.map(w=>w.startsWith('ال')&&w.length>=6?w.slice(2):w);
 const cos=Math.cos(lat*Math.PI/180),hits=[],seen=new Map();
 for(const {p,text,names,rank,countryNames,aliases} of all){
  if(scope&&scope!=='near'&&scope!==p.iso||filter&&p.category!==filter)continue;
  if(exclude&&(exclude.id&&exclude.id===p.id||exclude.c?.[0]===p.c[0]&&exclude.c[1]===p.c[1]))continue;
  if(term&&!tokens.every(w=>text.includes(w)))continue;
  let match=0;
  if(term){
   if(countryNames.includes(term))match=5;
   else if(fold(p.ar)===term||fold(p.en)===term||aliases?.includes(term)||fold(p.ar).replaceAll(' ','')===term)match=4;
   else if(names.startsWith(term)||names.includes(' '+term))match=3;
   else if(names.includes(term))match=2;
   else if(tokens.every(w=>names.includes(w)))match=1;
  }
  // A shared landmark belongs to each country's list. When searching
  // globally, keep the record for the country the user actually typed.
  const hit={p,km:distance(lon,lat,cos,p.c),match,rank};
  if(p.id){
   const key=p.id+(p.kind==='مدينة'?'c':'s');
   const i=seen.get(key);
   if(i!==undefined){if(hits[i].match<match)hits[i]=hit;continue;}
   seen.set(key,hits.length);
  }
  hits.push(hit);
 }
 hits.sort((a,b)=>b.match-a.match||(scope==='near'?a.km-b.km:b.rank-a.rank||a.km-b.km));
 return {total:hits.length,items:hits.slice(offset,offset+limit).map(({p,km})=>({p,km}))};
}
if(typeof module!=='undefined')module.exports={prepare,search,category,fold};
else{
 let places,newest=0;
 async function build(){
  const r=await fetch('selection-data/discover.json');
  if(!r.ok)throw Error('index');
  return prepare(await r.json());
 }
 self.onmessage=async({data})=>{
  const seq=newest=data.seq;
  try{
   const all=await (places??=build());
   if(newest===seq)postMessage({seq,...search(all,data)});
  }catch{
   places=null;
   if(newest===seq)postMessage({seq,error:true});
  }
 };
}
