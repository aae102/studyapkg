'use strict';
/* studyapkg. study anki decks in order, grow a garden, keep phone + laptop linked. */
const $=i=>document.getElementById(i), DAY=864e5, H4=4*36e5;
const el=(t,p={},...c)=>{const e=Object.assign(document.createElement(t),p);e.append(...c);return e};
const rnd=n=>Math.floor(Math.random()*n), pl=(n,w)=>`${n.toLocaleString()} ${w}${n===1?'':'s'}`, gb=b=>b>=1e9?(b/1e9).toFixed(1)+' gb':Math.max(1,Math.round(b/1e6))+' mb';
/* ---------- storage ---------- */
let db;
const idb=(m,s,f)=>new Promise((ok,no)=>{const t=db.transaction(s,m),r=f(t.objectStore(s));t.oncomplete=()=>ok(r&&r.result);t.onerror=t.onabort=()=>no(t.error||Error('storage is full'))});
const openDB=()=>new Promise((ok,no)=>{const r=indexedDB.open('card-garden',2);r.onupgradeneeded=()=>['kv','ev','packs','media','files','notes'].forEach(s=>{if(!r.result.objectStoreNames.contains(s))r.result.createObjectStore(s)});r.onblocked=()=>toast('close your other studyapkg tabs, then reload');r.onsuccess=()=>{db=r.result;db.onversionchange=()=>db.close();ok()};r.onerror=()=>no(r.error)});
const get=(s,k)=>idb('readonly',s,o=>o.get(k)), put=(s,k,v)=>idb('readwrite',s,o=>o.put(v,k)), del=(s,k)=>idb('readwrite',s,o=>o.delete(k)), all=s=>idb('readonly',s,o=>o.getAll());
const disk=()=>navigator.storage.getDirectory(), fileOf=async n=>await get('files',n)||(await(await disk()).getFileHandle(n)).getFile(), rmFile=async n=>{try{await(await disk()).removeEntry(n)}catch{}};
/* ---------- time ---------- */
const dayNum=t=>Math.floor((t-new Date(t).getTimezoneOffset()*6e4-H4)/DAY);
const dayDate=n=>new Date(n*DAY), ymOf=n=>dayDate(n).toISOString().slice(0,7), wd=n=>(dayDate(n).getUTCDay()+6)%7;
const monthName=(m,o={month:'long',year:'numeric'})=>new Date(m+'-15T12:00Z').toLocaleDateString(undefined,o);
/* ---------- state from the event log: [time, device, kind, card, value, ms] ---------- */
let dev, EV=new Map(), S=new Map(), days=new Map(), months=new Map(), seq=0, recent=[], lastTs=0;
let set={goal:40,srs:'missed',quiz:1,clock:1,name:'aniya',scope:'',redo:null,at:0};
const evId=e=>e[0]+e[1];
const blank=()=>({n:0,idk:0,learn:false,step:0,at:0,ivl:0,due:0,day:0,last:0,pool:false});
function step(s,g,ts,sq){ // pure: next schedule for one card
  s={...s};const d=dayNum(ts);s.n++;s.last=ts;s.day=d;
  if(g===0){s.idk++;s.pool=true;s.learn=true;s.step=0;s.ivl=0;s.at=sq+4;return s}
  if(g===1)s.pool=true;
  const hard=s.idk>=3;
  if(s.learn){
    if(g===1){s.at=sq+8;return s}
    s.step+=g===3?2:1;
    if(s.step<(hard?2:1)+1&&g!==3){s.at=sq+12;return s}
    s.learn=false;s.ivl=g===3&&!hard?2:1;
  }else if(!s.ivl)s.ivl=[0,1,3,6][g];
  else s.ivl=Math.max(s.ivl+(g>1?1:0),Math.round(s.ivl*(g===1?1.2:g===2?(hard?1.5:2):(hard?2:3))));
  s.ivl=Math.min(s.ivl,180);s.due=d+s.ivl;return s}
function apply(e){
  const [ts,,k,key,v,ms]=e,d=dayNum(ts);
  const D=days.get(d)||{n:0,idk:0,q:0,ok:0,ms:0};days.set(d,D);
  const m=ymOf(d),M=months.get(m)||new Map();months.set(m,M);
  if(k==='a'){seq++;S.set(key,step(S.get(key)||blank(),v,ts,seq));D.n++;D.ms+=ms;if(!v)D.idk++;
    const c=M.get(key)||{n:0,idk:0};c.n++;if(!v)c.idk++;M.set(key,c)}
  else if(k==='q'){D.q++;if(v)D.ok++;else{const s={...(S.get(key)||blank())};s.pool=s.learn=true;s.step=0;s.at=seq+3;S.set(key,s)}}
}
function replay(){S=new Map();days=new Map();months=new Map();seq=0;
  const gone=new Set;for(const e of EV.values())if(e[2]==='u')gone.add(e[3]);
  [...EV.values()].filter(e=>e[2]!=='u'&&!gone.has(evId(e))).sort((a,b)=>a[0]-b[0]||(a[1]<b[1]?-1:1)).forEach(apply)}
async function log(kind,key,v,ms){lastTs=Math.max(Date.now(),lastTs+1);const e=[lastTs,dev,kind,key,v,Math.round(ms||0)];
  EV.set(evId(e),e);if(kind==='u')replay();else apply(e);queueSync();
  try{await put('ev',evId(e),e)}catch(x){toast("this device is out of storage, so that answer wasn’t saved")}return e}
const okEv=e=>Array.isArray(e)&&e.length===6&&Number.isFinite(e[0])&&/^[a-z0-9]{4,12}$/.test(e[1])&&'aqu'.includes(e[2])&&e[2].length===1&&typeof e[3]==='string'&&Number.isInteger(e[4])&&e[4]>=0&&e[4]<4&&Number.isFinite(e[5]);
async function mergeEv(list){const n=(Array.isArray(list)?list:[]).filter(e=>okEv(e)&&!EV.has(evId(e)));if(!n.length)return 0;
  await idb('readwrite','ev',o=>{n.forEach(e=>o.put(e,evId(e)))});n.forEach(e=>EV.set(evId(e),e));return n.length}
async function saveSet(p){if('name'in p)try{localStorage.setItem('studyapkg-name',p.name)}catch{}
  Object.assign(set,p,{at:Date.now()});await put('kv','set',set);queueSync()}
const pts=d=>{const D=days.get(d);return D?D.n+D.ok*3:0}, growth=d=>pts(d)/set.goal;
/* ---------- decks: only a light index stays in memory. words load 32 notes at a time, pictures one at a time ---------- */
let packs=[], cards=[], byKey=new Map(), decksN=new Map(), ver=0;
const plain=h=>{const d=new DOMParser().parseFromString(String(h).replace(/<(br|div|p|li)[^>]*>/gi,' $&'),'text/html');d.querySelectorAll('script,style').forEach(x=>x.remove());return d.body.textContent.replace(/\[sound:[^\]]*\]/g,'').replace(/\s+/g,' ').trim()};
const leaf=d=>d.split('::').pop().replace(/_/g,' ');
function buildCards(){cards=[];byKey=new Map;decksN=new Map;ver++;scopeMemo={};notesMemo.clear();fullMemo.clear();
  packs.sort((a,b)=>a.at-b.at);
  for(const p of packs){const x=p.ix;for(let i=0;i<x.cn.length;i++){const n=x.cn[i],k=x.guid[n]+':'+x.co[i];if(byKey.has(k))continue;const d=p.decks[x.cd[i]],c={k,p,n,o:x.co[i],d,pos:(decksN.get(d)||0)+1};decksN.set(d,c.pos);byKey.set(k,c);cards.push(c)}}}
let scopeMemo={};
const inDeck=(d,s)=>d===s||d.startsWith(s+'::');
function scoped(s){if(!s)return cards;if(scopeMemo.s===s)return scopeMemo.l;let l;
  if(s.startsWith('tag:')){const t=s.slice(4),on=new Map(packs.map(p=>{const ids=new Set;p.ix.tags.forEach((x,i)=>{if(inDeck(x,t))ids.add(i)});const N=new Uint8Array(p.ix.guid.length);if(ids.size)for(let n=0;n<N.length;n++)for(let j=p.ix.tOff[n];j<p.ix.tOff[n+1];j++)if(ids.has(p.ix.tl[j])){N[n]=1;break}return[p,N]}));l=cards.filter(c=>on.get(c.p)[c.n])}
  else l=cards.filter(c=>inDeck(c.d,s));scopeMemo={s,l};return l}
const scopeName=s=>s?leaf(s.replace(/^tag:/,'')).toLowerCase():'everything';
const notesMemo=new Map(), fullMemo=new Map(), lru=(m,k,v,n)=>{m.delete(k);m.set(k,v);if(m.size>n)m.delete(m.keys().next().value);return v};
async function note(p,n){const k=p.id+'/'+String(n>>5).padStart(7,'0');const b=notesMemo.has(k)?notesMemo.get(k):await get('notes',k);lru(notesMemo,k,b,60);return b?.[n&31]??''}
async function full(c){ // words of one card
  if(fullMemo.has(c.k))return lru(fullMemo,c.k,fullMemo.get(c.k),500);
  const f=(await note(c.p,c.n)).split('\x1f'),m=c.p.models[c.p.ix.mids[c.p.ix.nm[c.n]]],x={k:c.k,c,p:c.p.id,d:c.d,o:c.o,n:c.n,m,f},at=n=>m.flds.findIndex(g=>n.includes(g?.toLowerCase()));
  const qi=Math.max(0,at(['question','front','text'])),ai=at(['answer','back']);
  if(IO.test(f.join())){x.io=true;x.a='';x.q=plain(f[Math.max(0,at(['header']))]||'').replace(/^.*image-occlusion.*$/,'')||'picture card'}
  else if(m.cloze){const src=f[qi]||'',re=new RegExp('\\{\\{c'+(c.o+1)+'::(.*?)(?:::.*?)?\\}\\}','gs'),h=[...src.matchAll(re)].map(z=>z[1]);x.a=plain(h.join(', '));x.q=plain(src.replace(re,'____').replace(/\{\{c\d+::(.*?)(?:::.*?)?\}\}/gs,'$1'))}
  else{x.q=plain(f[qi]||'');x.a=plain(f[ai<0?1:ai]||'');if(c.o>0&&m.tmpls.length>1){const t=m.tmpls[c.o]?.q||'';if(ai>=0&&t.includes('{{'+m.flds[ai]+'}}')&&!t.includes('{{'+m.flds[qi]+'}}'))[x.q,x.a]=[x.a,x.q]}}
  const ti=at(['topic']);x.t=ti<0?leaf(c.d):plain(f[ti]);const fi=at(['frontimage']);x.img=((fi<0?f[qi]:f[fi])||'').match(/<img[^>]*src\s*=\s*["']?([^"'>]+)/i)?.[1];
  return lru(fullMemo,c.k,x,500)}
/* ---------- adding decks ---------- */
let wk=null,wkNo=null;
function job(m,quiet){return new Promise((ok,no)=>{if(wk)return no(Error('a deck is already being added.'));wk=new Worker('worker.js');const end=()=>{wk?.terminate();wk=null;wkNo=null};wkNo=()=>{end();no(Error('cancelled'))};
  wk.onmessage=({data:d})=>{if(d.t==='step'){if(!quiet)step2(d.s,d.p)}else{end();d.t==='ok'?ok(d.v):no(Object.assign(Error(d.m),{name:d.name}))}};wk.onerror=e=>{e.preventDefault?.();end();no(Error("this device ran out of memory or can't run the deck reader. close other tabs and try again."))};wk.postMessage(m)})}
const step2=(s,p)=>{$('workS').textContent=s;$('workB').style.width=Math.round((p||0)*100)+'%'};
const newId=()=>Date.now().toString(36)+dev;
async function clean(id){await rmFile('pack-'+id+'.apkg');await idb('readwrite','files',o=>o.delete(IDBKeyRange.bound('pack-'+id,'pack-'+id+'\uffff')));await idb('readwrite','files',o=>o.delete(IDBKeyRange.bound('part-'+id,'part-'+id+'\uffff')));await rmFile('tmp-'+id+'.db');await del('kv','media-'+id);await idb('readwrite','notes',o=>o.delete(IDBKeyRange.bound(id+'/',id+'/\uffff')))}
async function dropPack(id,tell=true){const was=packs.find(p=>p.id===id);packs=packs.filter(p=>p.id!==id);await del('packs',id);mediaMemo.delete(id);await clean(id);if(tell){const g=(await get('kv','gone'))||{};g[was?sid(was):id]=Date.now();await put('kv','gone',g)}}
async function store(rec){await put('packs',rec.id,rec);packs=packs.filter(p=>p.id!==rec.id);packs.push(rec);mediaMemo.delete(rec.id);buildCards()}
const dupes=rec=>{const g=new Set(rec.ix.guid);return packs.filter(p=>p.id!==rec.id&&p.ix.guid.reduce((a,x)=>a+g.has(x),0)>p.ix.guid.length*.5)};
async function addFile(f){
  const est=await navigator.storage?.estimate?.().catch(()=>null);if(est?.quota&&est.quota-est.usage<f.size*1.15)throw Error(`this deck needs about ${gb(f.size*1.15)}, but the browser only has ${gb(Math.max(0,est.quota-est.usage))} free here. free up some space and try again.`);
  const id=newId();await put('kv','adding',id);let rec;try{rec=await job({t:'import',id,name:f.name.replace(/\.(apkg|colpkg)$/i,''),file:f})}catch(e){await clean(id);await del('kv','adding');throw e.m==='full'||e.message==='full'?Error(`this device ran out of space for a ${gb(f.size)} deck. free up some space and try again.`):e}
  rec.at=Date.now();const old=dupes(rec);if(old[0])rec.at=old[0].at;
  const same=old.find(p=>!p.full&&p.size===rec.size);if(same)rec.stands=same.sid||same.id; // same deck, now with its pictures
  await store(rec);await del('kv','adding');for(const p of old)await dropPack(p.id,p!==same);buildCards();return rec}
const sid=p=>p.stands||p.id;
/* pictures are read straight out of the deck file */
const mediaMemo=new Map();
async function mediaIx(id){if(!mediaMemo.has(id)){const m=await get('kv','media-'+id);mediaMemo.set(id,m?{...m,ix:new Map(m.names.map((n,i)=>[n,i])),f:await fileOf('pack-'+id+'.apkg')}:null)}return mediaMemo.get(id)}
let urls=[];
async function mediaURL(c,n,again){try{const M=await mediaIx(c.p);if(!M)return null;n=n.normalize('NFC');let i=M.ix.get(n);if(i===undefined){try{i=M.ix.get(decodeURIComponent(n))}catch{}}if(i===undefined)return null;
  const f=M.f,v=new DataView(await f.slice(M.off[i],M.off[i]+30).arrayBuffer()),s=M.off[i]+30+v.getUint16(26,true)+v.getUint16(28,true);let b=f.slice(s,s+M.cs[i]);
  if(M.m[i]===8)b=await new Response(b.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();if(M.z)b=new Blob([fzstd.decompress(new Uint8Array(await b.arrayBuffer()))]);
  const x=n.split('.').pop().toLowerCase(),t={svg:'image/svg+xml',jpg:'image/jpeg',mp3:'audio/mpeg',wav:'audio/wav',ogg:'audio/ogg',m4a:'audio/mp4'}[x]||'image/'+x,u=URL.createObjectURL(b.slice(0,b.size,t));urls.push(u);return u}catch{mediaMemo.delete(c.p);return again?null:mediaURL(c,n,1)}}
/* ---------- card rendering ---------- */
function fill(t,c,front){
  const F={};c.m.flds.forEach((n,i)=>F[n]=c.f[i]||'');F.Deck=c.d;F.Subdeck=leaf(c.d);F.Tags='';F.Type=c.m.name;F.Card='';F.FrontSide=front||'';
  const sec=/\{\{([#^])([^}]+)\}\}((?:(?!\{\{[#^])[\s\S])*?)\{\{\/\2\}\}/;let m;
  while(m=t.match(sec)){const n=m[2].trim(),on=/^c\d+$/.test(n)?n==='c'+(c.o+1):!!(F[n]||'').trim();t=t.replace(m[0],()=>on===(m[1]==='#')?m[3]:'')}
  return t.replace(/\{\{([^}]+)\}\}/g,(_,x)=>{const q=x.trim().split(':'),n=q.pop().trim();let v=F[n]??'';
    if(q.includes('cloze'))v=v.replace(/\{\{c(\d+)::([\s\S]*?)(?:::([\s\S]*?))?\}\}/g,(_,i,a,h)=>+i!==c.o+1?a:front==null?`<b class="cloze">[${h||'...'}]</b>`:`<b class="cloze">${a}</b>`);
    if(q.includes('text'))v=plain(v);if(q.includes('type'))v=front==null?'':v;if(q.includes('hint'))v=v?`<details><summary>${n}</summary>${v}</details>`:'';return v})}
const IO=/\{\{c\d+::image-occlusion:/;
function masks(c,back){ // Anki image occlusion: {{c1::image-occlusion:rect:left=.1:top=.2:width=.3:height=.1:oi=1}}
  const src=c.f.find(f=>IO.test(f))||'',num=v=>{const n=parseFloat(v);return Number.isFinite(n)?n:0};let s='';
  for(const m of src.matchAll(/\{\{c(\d+)::image-occlusion:(\w+):?(.*?)\}\}/gs)){const p={};for(const kv of m[3].split(/(?<!\\):/)){const i=kv.indexOf('=');if(i>0)p[kv.slice(0,i)]=kv.slice(i+1)}
    const on=+m[1]===c.o+1;if(+m[1]&&!on&&p.oi!=='1')continue;const L=num(p.left)*1000,T=num(p.top)*1000,k=!+m[1]?'txt':on?(back?'open':'ask'):'other',rot=p.angle?` transform="rotate(${num(p.angle)} ${L} ${T})"`:'';
    if(m[2]==='rect')s+=`<rect class="${k}" x="${L}" y="${T}" width="${num(p.width)*1000}" height="${num(p.height)*1000}"${rot}/>`;
    else if(m[2]==='ellipse'){const x=num(p.rx)*1000,y=num(p.ry)*1000;s+=`<ellipse class="${k}" cx="${L+x}" cy="${T+y}" rx="${x}" ry="${y}"${rot}/>`}
    else if(m[2]==='polygon')s+=`<polygon class="${k}" points="${(p.points||'').trim().split(/\s+/).map(q=>q.split(',').map(v=>num(v)*1000).join(',')).join(' ')}"/>`}
  return`<svg viewBox="0 0 1000 1000" preserveAspectRatio="none">${s}</svg>`}
async function paintIO(c,back){const F=c.m.flds.map((n,i)=>[n.toLowerCase(),c.f[i]||'']),g=n=>F.find(f=>f[0]===n)?.[1]||'',img=(g('image')||c.f.find(f=>/<img/i.test(f))||'').match(/<img[^>]*>/i)?.[0]||'';
  const pic=el('div',{className:'io'},...await safe(img,c));pic.insertAdjacentHTML('beforeend',masks(c,back));
  return[...await safe(`<div class="ioh">${g('header')}</div>`,c),pic,...(back?await safe(`<div class="iob">${g('back extra')}</div>`,c):[])]}
async function safe(html,c){const d=new DOMParser().parseFromString(html,'text/html');
  d.querySelectorAll('script,iframe,object,embed,link,meta,base,form,input,textarea,dialog').forEach(x=>x.remove());
  for(const x of d.body.querySelectorAll('*'))for(const a of[...x.attributes])if(/^on/i.test(a.name)||a.name==='srcset'||(/^(href|xlink:href|action|formaction)$/i.test(a.name)&&!/^(https?:|#)/i.test(a.value.trim())))x.removeAttribute(a.name);
  d.body.querySelectorAll('a').forEach(a=>{a.target='_blank';a.rel='noopener noreferrer'});
  for(const i of d.body.querySelectorAll('img')){const s=i.getAttribute('src')||'',u=await mediaURL(c,s);i.removeAttribute('src');if(u){i.src=u;i.alt=i.alt||'card picture'}else i.replaceWith(el('em',{textContent:c.c.p.full?'picture missing: '+s:'picture is on your other device'}))}
  const w=d.createTreeWalker(d.body,NodeFilter.SHOW_TEXT),ts=[];while(w.nextNode())if(/\[sound:/.test(w.currentNode.data))ts.push(w.currentNode);
  for(const t of ts){for(const m of t.data.matchAll(/\[sound:([^\]]+)\]/g)){const u=await mediaURL(c,m[1]);if(u)t.before(el('audio',{src:u,controls:true}))}t.data=t.data.replace(/\[sound:[^\]]+\]/g,'')}
  return[...d.body.childNodes]}
const IOCSS='.io{position:relative;width:fit-content;margin:12px auto}.io img{display:block!important;margin:0!important;max-height:none!important;max-width:100%;cursor:default}.io svg{position:absolute;inset:0;width:100%;height:100%}.io svg *{vector-effect:non-scaling-stroke;stroke:#6e460a;stroke-width:1.5}.ask{fill:#f0a030}.other{fill:#ffeba2}.open{fill:none;stroke:#2c7a4b!important;stroke-width:3!important}.ioh{font-weight:700;font-size:20px;text-align:left}.iob{text-align:left}';
const WARM=`.card.card{color:var(--ink)!important;font-family:var(--body)}`;
const MINE=`.t{color:var(--dim)!important}.q{font-family:var(--serif)}.a{color:var(--leaf)!important;font-family:var(--serif)}hr{border-color:var(--line)!important}.cr{color:var(--dim)!important}.D{background:color-mix(in srgb,var(--bad) 17%,var(--card))!important}.K{background:color-mix(in srgb,var(--leaf) 15%,var(--card))!important}.F{background:color-mix(in srgb,var(--sun) 20%,var(--card))!important}.D,.K,.F{border-radius:16px!important}img{border-radius:12px!important}`;
async function paint(c,back){const t=c.m.tmpls[c.m.cloze?0:c.o]||c.m.tmpls[0]||{q:'',a:''};let h=fill(t.q,c);if(back)h=fill(t.a,c,h);
  const kids=c.io?await paintIO(c,back):await safe(h,c),host=el('div'),r=host.attachShadow({mode:'closed'}),dark=look.dark(),mine=/\.D,\.K,\.F/.test(c.m.css);
  const box=el('div',{className:'card'+(dark?' nightMode night_mode':'')},...kids);
  r.append(el('style',{textContent:c.m.css.replace(/@import[^;]+;/g,'')+`\n.card{background:transparent!important;max-width:680px;margin:0 auto!important;padding:20px;overflow-wrap:anywhere}${c.io?IOCSS:''}.cloze{color:var(--pink)!important}img{cursor:zoom-in;max-width:100%!important;height:auto}em{opacity:.75}button,summary{font:inherit;color:inherit;cursor:pointer;background:var(--soft);border:0;border-radius:14px;padding:8px 14px;margin:4px 0}`+(dark||mine?WARM:'')+(mine?MINE:'')}),box);
  box.addEventListener('click',e=>{const x=e.target;if(x.tagName==='IMG'&&!c.io)return zoom(x.src);const h=x.closest('a:not([href^=http]),button');if(h){e.preventDefault();const n=h.nextElementSibling||h.parentElement.nextElementSibling;if(n){const off=getComputedStyle(n).display==='none';n.style.display=off?'block':'none'}}});return host}
function zoom(u){$('zoom').querySelector('img').src=u;$('zoom').showModal()}
/* ---------- picking the next card ---------- */
const wants=s=>set.srs==='all'||s.pool;
function redoList(r=set.redo){if(!r)return[];if(r.t==='stubborn')return cards.filter(c=>(S.get(c.k)?.idk||0)>=3);if(r.t==='block')return scoped(r.v);const M=months.get(r.v);return M?cards.filter(c=>{const x=M.get(c.k);return x&&(r.t==='month'||x.idk)}):[]}
const redoLeft=()=>redoList().filter(c=>(S.get(c.k)?.last||0)<set.redo.since);
function queue(){const today=dayNum(Date.now()),list=set.redo?redoList():scoped(set.scope),L=[],W=[],R=[];let N=null,left=0;
  for(const c of list){const s=S.get(c.k);
    if(s&&s.learn){(s.at<=seq||s.day<today?L:W).push(c);continue}
    if(set.redo){if((s?.last||0)<set.redo.since){left++;N=N||c}continue}
    if(!s||!s.n){left++;N=N||c}else if(wants(s)&&s.due<=today)R.push(c)}
  const by=(a,b)=>S.get(a.k).at-S.get(b.k).at;L.sort(by);W.sort(by);return{L,W,R,N,left}}
/* ---------- timer advice ---------- */
const readMs=c=>1200+Math.min(60,c.q.split(' ').length)*280+(c.img||c.io?2000:0);
function advise(ms,c){const r=[...recent].sort((a,b)=>a-b),k=r.length<15?1:Math.min(2,Math.max(.6,r[r.length>>1]/5000)),t=Math.max(0,ms-readMs(c))/k;return t<=3000?3:t<=9000?2:t<=25000?1:0}
/* ---------- pop quiz ---------- */
const norm=s=>s.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim(), W4=s=>new Set(norm(s).split(' ').filter(w=>w.length>3));
const quizable=c=>c.a&&c.a.length<=130&&c.q&&c.q.length<=600&&!/^(yes|no|true|false)\b/i.test(c.a);
async function choices(c){ // wrong answers come from the same topic, tags or part of the deck
  const p=c.c.p,ix=p.ix,near=new Set;
  if(ix.cn.length<=1500)for(const x of cards)if(x.p===p)near.add(x);
  if(near.size===0){const i=cards.indexOf(c.c),mine=[];for(let j=ix.tOff[c.n];j<ix.tOff[c.n+1];j++)mine.push(ix.tl[j]);
    if(mine.length){const want=new Set(mine),sc=[];for(let n=0;n<ix.guid.length;n++){let h=0;for(let j=ix.tOff[n];j<ix.tOff[n+1];j++)if(want.has(ix.tl[j]))h++;if(h&&n!==c.n)sc.push([n,h])}sc.sort((a,b)=>b[1]-a[1]);const ns=new Set(sc.slice(0,70).map(x=>x[0]));for(const x of cards)if(x.p===p&&ns.has(x.n))near.add(x)}
    for(let j=Math.max(0,i-60);j<Math.min(cards.length,i+60);j++)near.add(cards[j])}
  const A=norm(c.a),aw=W4(c.a),num=/\d/.test(c.a),L=[];
  for(const y of near){if(y===c.c||(y.p===p&&y.n===c.n))continue;const x=await full(y);if(!quizable(x))continue;
    L.push([x,(x.t===c.t?4:0)+(x.q===c.q?4:0)+(x.d===c.d?1:0)+(/\d/.test(x.a)===num?1.5:0)-Math.abs(Math.log((x.a.length+4)/(c.a.length+4)))*3+Math.random()*1.5])}
  const seen=new Set([A]),out=[];for(const[x]of L.sort((a,b)=>b[1]-a[1])){const n=norm(x.a);if(!n||[...seen].some(s=>s===n||(' '+s+' ').includes(' '+n+' ')||(' '+n+' ').includes(' '+s+' ')))continue;const both=[...W4(x.a)].filter(w=>aw.has(w)).length;if(aw.size>1&&both/aw.size>.6)continue;seen.add(n);out.push(x.a);if(out.length===3)break}
  if(out.length<3)return null;out.splice(rnd(4),0,c.a);return out}
async function quizPick(){const near=new Set(hist.slice(-3)),now=Date.now();let pool=[];for(const[k,s]of S)if(s.n&&!near.has(k)&&byKey.has(k))pool.push([k,(1+Math.min(s.idk,5)*1.5)*(now-s.last<DAY?3:now-s.last<7*DAY?1.5:.6)]);if(pool.length<5)return null;
  for(let i=0;i<5;i++){let r=Math.random()*pool.reduce((a,b)=>a+b[1],0);const x=(pool.find(x=>(r-=x[1])<=0)||pool[0])[0],c=await full(byKey.get(x));if(!quizable(c))continue;const o=await choices(c);if(o)return{c,o}}return null}
/* ---------- study screen ---------- */
let cur,shown=false,t0=0,acc=0,tick,hist=[],sinceQ=0,quizOn=false,busy=false,undoStack=[],turn=0;
const GR=['idk','hard','good','easy'];
const elapsed=()=>Math.min(acc+(t0?Date.now()-t0:0),180000);
document.addEventListener('visibilitychange',()=>{if(document.hidden){if(t0){acc+=Date.now()-t0;t0=0}if(dirty)sync()}else{if(cur&&!shown&&!quizOn&&!$('study').hidden)t0=Date.now();if(auth)sync()}});
function openStudy(){if(!cards.length)return;$('home').hidden=true;$('study').hidden=false;undoStack=[];hist=[];sinceQ=0;next()}
function closeStudy(){turn++;clearInterval(tick);cur=null;t0=0;quizOn=false;$('study').hidden=true;$('home').hidden=false;home();scrollTo(0,0);if(dirty)sync()}
function status(){const d=dayNum(Date.now()),g=growth(d);$('meter').style.width=Math.min(100,g*100)+'%';$('mini').innerHTML=plantIn(wd(d),pts(d));$('undo').disabled=!undoStack.length;
  if(!cur){$('where').textContent='';return}const s=S.get(cur.k);
  $('where').textContent=(set.redo?`redo, ${pl(redoLeft().length,'card')} left`:`${cur.c.pos.toLocaleString()} of ${decksN.get(cur.d).toLocaleString()}, ${leaf(cur.d).toLowerCase()}`)+(s?.idk>=3?', stubborn':'')}
async function next(){const my=++turn;clearInterval(tick);urls.forEach(URL.revokeObjectURL);urls=[];shown=false;quizOn=false;t0=0;acc=0;cur=null;
  if(set.quiz>0&&sinceQ>=(set.quiz>1?3:5)&&Math.random()<(set.quiz>1?.4:.22)){const q=await quizPick();if(my!==turn)return;if(q){sinceQ=0;return quiz(q)}}
  const Q=queue(),nx=Q.L[0]||Q.R[0]||Q.N||Q.W[0]||null,fc=nx&&await full(nx);if(my!==turn)return;cur=fc;
  if(!cur){const was=set.redo;if(was)await saveSet({redo:null});if(my!==turn)return;status();
    $('foot').replaceChildren();$('stage').replaceChildren(el('div',{className:'done'},el('h2',{textContent:was?'redo finished':'nothing left for today'}),el('p',{textContent:was?'you went through every card on that list.':'cards you missed come back on their next day. you can also redo a month or a whole deck from home.'}),el('button',{className:'go',textContent:'back to the garden',onclick:closeStudy})));return}
  const c=cur,v=await paint(c,false);if(my!==turn)return;$('stage').replaceChildren(v);$('stage').scrollTop=0;status();
  const clock=el('b',{textContent:'0 s'}),th=el('div',{className:'think'},el('span',{textContent:'think of the answer first.'}),clock);clock.hidden=!+set.clock;
  $('foot').replaceChildren(th,el('button',{className:'big go',id:'show',textContent:'show answer',onclick:reveal}));
  if(!document.hidden)t0=Date.now();tick=setInterval(()=>clock.textContent=Math.floor(elapsed()/1000)+' s',250)}
const eta=g=>{const s=step(S.get(cur.k)||blank(),g,Date.now(),seq+1);return s.learn?`in ${s.at-seq-1} cards`:!wants(s)?'moves on':s.ivl===1?'tomorrow':`in ${s.ivl} days`};
async function reveal(){if(!cur||shown||quizOn)return;shown=true;clearInterval(tick);const ms=elapsed();acc=ms;t0=0;const c=cur,my=turn,g=advise(ms,c);
  const v=await paint(c,true);if(my!==turn)return;$('stage').replaceChildren(v);
  $('foot').replaceChildren(el('div',{className:'think'},el('span',{},'you took ',el('b',{textContent:(ms/1000).toFixed(ms<1e4?1:0)+' s'}),`. if you got it, press ${GR[g]}. if not, idk.`)),
   el('div',{className:'grades'},...GR.map((n,i)=>el('button',{className:`g${i}${i===g?' pick':''}`,onclick:()=>answer(i)},n,el('small',{textContent:eta(i)})))));
  $('foot').dataset.pick=g}
async function answer(g){if(!shown||!cur||busy)return;busy=true;const d=dayNum(Date.now()),b=growth(d),c=cur;if(g>1){recent.push(Math.max(300,acc-readMs(c)));if(recent.length>40)recent.shift();put('kv','pace',recent)}const p=log('a',c.k,g,acc);hist.push(c.k);sinceQ++;
  const e=await p;undoStack.push(evId(e));busy=false;bloom(b,growth(d));next()}
function bloom(a,b){if(a<1&&b>=1)toast('full bloom! today’s flower is open.');else if(a<.6&&b>=.6)toast('today’s flower has a bud.')}
async function undo(){const id=undoStack.pop();if(!id||busy)return;const key=EV.get(id)?.[3];await log('u',id,0,0);hist.pop();sinceQ=0;turn++;
  if(!byKey.has(key))return next();const my=turn,c=await full(byKey.get(key));if(my!==turn)return;cur=c;clearInterval(tick);quizOn=false;shown=true;acc=EV.get(id)[5];t0=0;const v=await paint(c,true);if(my!==turn)return;$('stage').replaceChildren(v);status();
  $('foot').replaceChildren(el('div',{className:'think',textContent:'undone. pick again.'}),el('div',{className:'grades'},...GR.map((n,i)=>el('button',{className:'g'+i,onclick:()=>answer(i)},n,el('small',{textContent:eta(i)})))));$('foot').dataset.pick=''}
async function quiz({c,o}){const my=turn;quizOn=true;status();const im=c.img&&await mediaURL(c,c.img);if(my!==turn)return;
  const box=el('div',{className:'quiz'},el('p',{className:'tag',textContent:'pop quiz, +3 growth'}),el('p',{className:'mute',textContent:c.t}),el('h2',{textContent:c.q}));
  if(im)box.append(el('img',{src:im,alt:'quiz picture',onclick:()=>zoom(im)}));
  const bs=o.map((a,i)=>el('button',{onclick:()=>pick(i)},`${i+1}. ${a}`));box.append(el('div',{className:'opts'},...bs));$('stage').replaceChildren(box);$('stage').scrollTop=0;
  $('foot').replaceChildren(el('button',{className:'big',textContent:'skip',onclick:next}));
  async function pick(i){if(bs[0].disabled)return;const ok=o[i]===c.a,d=dayNum(Date.now()),b=growth(d);bs.forEach((x,j)=>{x.disabled=true;if(o[j]===c.a)x.className='ok';else if(j===i)x.className='no'});
    const e=await log('q',c.k,ok?1:0,0);undoStack=[];if(my!==turn)return;status();bloom(b,growth(d));
    const n=el('button',{className:'big go',textContent:'keep going',onclick:next});$('foot').replaceChildren(el('div',{className:'think'},el('b',{textContent:ok?'right! +3 growth.':'not this time. that card is coming back soon.'})),n);n.focus()}
  quiz.pick=pick}
addEventListener('keydown',e=>{if($('study').hidden||document.querySelector('dialog[open]')||e.metaKey||e.ctrlKey||e.altKey||e.repeat)return;const k=e.key;
  if(quizOn){if('1234'.includes(k)&&quiz.pick)quiz.pick(+k-1);return}
  if(k===' '||k==='Enter'){if(k==='Enter'&&document.activeElement?.closest('.stop'))return;e.preventDefault();if(!cur)return;if(!shown)reveal();else if($('foot').dataset.pick&&$('foot').querySelector('.grades'))answer(+$('foot').dataset.pick)}
  else if(shown&&'1234'.includes(k)){e.preventDefault();answer(+k-1)}else if(k==='z')undo()});
/* ---------- plants, same as medwniya. mon to sun each get their own ---------- */
const DAYP=[['#8a5148','#f2b233','#ff3fa4','peony'],['#5a6b2f','#f4c04a','#39ff88','coin'],['#a04e25','#eda544','#ff9a2e','sun'],['#8a5a0b','#fffaf0','#ffee3d','lily'],['#4c675e','#f8dc8c','#2fd0ff','daisy'],['#97493a','#fbe9c0','#ff6161','tulip'],['#6b5040','#fff3d6','#bf8cff','spike']];
const sunf=(x,y,s,c)=>{const p=(l,w,o,n)=>Array.from({length:n},(_,i)=>`<path d="M0 0C${-w} ${-l*.45} ${-w*.8} ${-l*.8} 0 ${-l}C${w*.8} ${-l*.8} ${w} ${-l*.45} 0 0Z" fill="${c}" stroke="#b98a45" stroke-width=".7" transform="rotate(${360/n*i+o})"/>`).join('');return`<g transform="translate(${x} ${y}) scale(${s})">${p(17,4.6,12,13)}${p(14,4,26,13)}<circle r="6.600" fill="#6b4426"/><circle r="4" fill="#4a2e1a"/>${Array.from({length:8},(_,i)=>`<circle cx="${(5.2*Math.cos(i*.785)).toFixed(1)}" cy="${(5.2*Math.sin(i*.785)).toFixed(1)}" r=".7" fill="#d9a441"/>`).join('')}</g>`};
const petalsN=(n,l,w,c,x,y,o=0)=>Array.from({length:n},(_,i)=>`<ellipse cx="${x}" cy="${y-l*.62}" rx="${w}" ry="${l*.6}" fill="${c}" stroke="#0002" transform="rotate(${360/n*i+o} ${x} ${y})"/>`).join('');
const headN=(i,x,y,s)=>{const c=DAYP[i][2],k=DAYP[i][3];return  k==='lily'?petalsN(6,15*s,4.4*s,c,x,y)+`<circle cx="${x}" cy="${y}" r="${3*s}" fill="#f2c14e"/>`:k==='sun'?petalsN(14,15*s,3.2*s,c,x,y)+`<circle cx="${x}" cy="${y}" r="${6.5*s}" fill="#3a1c00"/>`:k==='daisy'?petalsN(9,13*s,3.6*s,c,x,y)+`<circle cx="${x}" cy="${y}" r="${4*s}" fill="#ffe9a8"/>`:k==='coin'?petalsN(5,11*s,6*s,c,x,y)+`<circle cx="${x}" cy="${y}" r="${3.4*s}" fill="#0a7a3c"/>`:k==='peony'?petalsN(8,14*s,6*s,'#d4147a',x,y)+petalsN(7,9*s,5*s,c,x,y,20)+`<circle cx="${x}" cy="${y}" r="${3*s}" fill="#ffe1ec"/>`:k==='tulip'?`<g transform="translate(${x} ${y+5*s}) scale(${s})"><path d="M-10-14Q-12 4 0 5 12 4 10-14L5-7 0-17-5-7Z" fill="${c}"/><path d="M0-17Q-6-4 0 5 6-4 0-17" fill="#ff9c9c"/></g>`:Array.from({length:9},(_,i)=>`<circle cx="${x+(i%2?4:-4)*s*(1-i/13)}" cy="${y+16*s-i*3.7*s}" r="${(4.6-i*.3)*s}" fill="${i%3?c:'#8f4dff'}"/>`).join('')};
const head=(i,x,y,s)=>look.style()==='neon'?headN(i,x,y,s):sunf(x,y,s,DAYP[i][1]);
function plantIn(i,p){const N=look.style()==='neon',g=Math.min(p/set.goal,1.5),h=g?14+58*Math.min(g,1):0,top=100-h,b=[4,-6,6,-7,4,-4,7][i],st=N?'#1fc466':'#7d8f4e',lf=N?['#39ff88','#12994c']:['#9bab63','#6c7d42'],pot=N?'#0a0a0d':DAYP[i][0],ps=N?` stroke="${DAYP[i][2]}" stroke-width="2"`:'';let s='';
  if(g){s+=`<path d="M50 101Q${50+b*2} ${100-h/2} 50 ${top}" fill="none" stroke="${st}" stroke-width="3.4" stroke-linecap="round"/>`;const n=Math.max(2,Math.round(Math.min(g,1)*7));
    for(let j=0;j<n;j++){const f=(j+.6)/(n+.6),y=100-h*f,x=50+b*4*f*(1-f),d=j%2?1:-1,l=(9+9*Math.min(g,1))*(1.15-f*.5);s+=`<g transform="translate(${x} ${y}) scale(${d} 1) rotate(-24)"><path d="M0 0Q${l*.5} ${-l*.55} ${l} 0Q${l*.5} ${l*.4} 0 0" fill="${lf[0]}"/><path d="M0 0Q${l*.5} ${l*.4} ${l} 0Z" fill="${lf[1]}"/></g>`}
    if(g>=1.25)s+=`<path d="M52 72Q66 66 71 52" fill="none" stroke="${st}" stroke-width="2.6"/>`+head(i,71,48,.66);
    if(g>=1)s+=head(i,50,top-1,1);else if(g>=.6)s+=`<ellipse cx="50" cy="${top-3}" rx="5" ry="7.5" fill="${DAYP[i][N?2:1]}" stroke="#b98a45" stroke-width=".7"/><path d="M45 ${top-1}Q50 ${top+8} 55 ${top-1}L50 ${top+2}Z" fill="${st}"/>`}
  else s=`<path d="M50 100q-1-6 3-9" stroke="${lf[0]}" stroke-width="2.4" fill="none" stroke-linecap="round"/>`;
  return s+`<path d="M30 103H70L65.5 126H34.5Z" fill="${pot}"${ps}/><rect x="27" y="96" width="46" height="8" rx="2" fill="${pot}"${ps}/>`}
const plant=(i,p,l)=>`<svg viewBox="0 2 100 126" role="img" aria-label="${l}">${plantIn(i,p)}</svg>`;
const stage=p=>{const g=p/set.goal;return!p?'a seed':g<.3?'sprouting':g<.6?'growing':g<1?'budding':g<1.25?'in bloom':'thriving'};
const big=()=>{const P=(n,l,o,c)=>Array.from({length:n},(_,i)=>`<g transform="rotate(${i*360/n+o})"><path class="hp" style="animation-delay:${(i*.03+o/60).toFixed(2)}s" d="M0 0C${-l*.2} ${-l*.45} ${-l*.16} ${-l*.8} 0 ${-l}C${l*.16} ${-l*.8} ${l*.2} ${-l*.45} 0 0Z" fill="${c}" stroke="#c99a3f" stroke-width=".6"/></g>`).join('');return P(16,46,11,'#f4c04a')+P(16,38,0,'#f8d274')+'<circle r="15.5" fill="#6b4426"/>'+Array.from({length:44},(_,i)=>{const r=Math.sqrt(i+3)*2,a=i*2.4;return`<circle cx="${(r*Math.cos(a)).toFixed(1)}" cy="${(r*Math.sin(a)).toFixed(1)}" r=".85" fill="${i<22?'#9a6a38':'#d9a441'}"/>`}).join('')};
function heyArt(){const n=look.style()==='neon',P=n?['#2fd0ff','#ff3fa4','#ffee3d']:['#fffaf0','#f4c04a','#eda544'];$('heyArt').innerHTML=[[34,84,1.25,P[0],6],[78,44,1.75,P[1],-4],[116,96,1.15,P[2],-6]].map(([x,y,k,c,b])=>`<path d="M${x+b} 180Q${x-b} ${(y+180)/2} ${x} ${y}" fill="none" stroke="${n?'#1fc466':'#7d8f4e'}" stroke-width="${3*k}"/><path d="M${x+b*.3} ${y+62}q14 -16 26 -8q-8 14 -26 8zM${x+b*.3} ${y+78}q-14 -14 -24 -5q8 12 24 5z" fill="${n?'#39ff88':'#8f9f5a'}"/>${sunf(x,y,k,c)}`).join('')}
/* ---------- home ---------- */
let mSel=null,tk=0;
const lineOf=c=>c.io?c.q+' (picture card)':c.img&&/orange box/i.test(c.q)?`${c.a} (${c.t.replace(/^.*?: /,'')})`:c.q.length>150?c.q.slice(0,150)+'…':c.q;
async function fillList(ul,l,my){const x=await Promise.all(l.slice(0,8).map(async([c,n])=>[await full(c),n]));if(my!==tk)return;ul.replaceChildren(...x.map(([c,n])=>el('li',{},el('span',{className:'grow',textContent:lineOf(c)}),el('b',{textContent:n+' idk'}))))}
const redoName=r=>r.t==='block'?scopeName(r.v):r.t==='stubborn'?'stubborn cards':(r.t==='missed'?'missed cards from ':'')+monthName(r.v).toLowerCase();
function home(){const my=++tk,has=cards.length>0,t=dayNum(Date.now()),m=t-wd(t);
  $('clock').textContent=new Date().toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'}).toLowerCase();$('syncBtn').textContent=auth?syncMsg:'not linked';
  $('empty').hidden=has;$('hey').hidden=$('scopeSec').hidden=!has;heyArt();$('hi').textContent=set.name?`hello, ${set.name}`:'hello';
  let n=0,q=0,b=0;$('shelf').innerHTML=Array.from({length:7},(_,i)=>{const d=m+i,D=days.get(d),p=pts(d);if(D){n+=D.n;q+=D.ok}if(growth(d)>=1)b++;const nm=dayDate(d).toLocaleDateString('en-US',{weekday:'short',timeZone:'UTC'}).toLowerCase();return`<div class="${d===t?'now':''}">${plant(i,p,`${nm}: ${stage(p)}`)}<b>${nm}</b><small>${D?D.n:d>t?'&nbsp;':0}</small></div>`}).join('');
  $('todayLine').textContent=pts(t)>=set.goal?'today is in full bloom':`${pts(t)} of ${set.goal} growth today`;$('weekLine').textContent=`${pl(n,'card')}, +${q*3} quiz boost, ${b} in bloom`;
  const now=ymOf(t),keys=[...new Set([now,...months.keys()])].sort().reverse(),ys={};$('monthSec').hidden=!has&&!months.size;if(!keys.includes(mSel))mSel=now;for(const k of keys)(ys[k.slice(0,4)]=ys[k.slice(0,4)]||[]).push(k);
  $('month').replaceChildren(...Object.keys(ys).sort().reverse().map(y=>{const g=el('optgroup',{label:y});g.append(...ys[y].map(k=>el('option',{value:k,textContent:monthName(k).toLowerCase(),selected:k===mSel})));return g}));monthView();
  const st=[];for(const[k,s]of S)if(s.idk>=3&&byKey.has(k))st.push([byKey.get(k),s.idk]);st.sort((a,b)=>b[1]-a[1]);$('stubSec').hidden=!st.length;fillList($('stub'),st,my);
  if(!has)return;if(set.scope&&!scoped(set.scope).length)set.scope='';
  const Q=queue(),back=Q.L.length+Q.W.length+Q.R.length,r=set.redo,sc=scoped(set.scope);let seen=0;for(const c of sc)if(S.get(c.k)?.n)seen++;
  $('nextUp').textContent=r?`redoing ${redoName(r)}. ${pl(Q.left+Q.L.length+Q.W.length,'card')} left.`:back?`${pl(back,'card')} coming back${Q.left?', then new ones':''}. one at a time.`:Q.left?'new cards are ready. one at a time.':'nothing left for today. rest easy.';
  $('startBtn').textContent=r?'continue redo':seen?'keep studying':'start studying';$('redoStop').hidden=!r;$('scopeName').textContent=scopeName(set.scope);$('seen').textContent=`${seen.toLocaleString()} of ${pl(sc.length,'card')} seen`;$('seenBar').style.width=seen/sc.length*100+'%';$('redoBlock').disabled=!seen||!!r}
function monthView(){const my=tk,[y,m]=mSel.split('-').map(Number),first=Date.UTC(y,m-1,1)/DAY,len=new Date(Date.UTC(y,m,0)).getUTCDate(),t=dayNum(Date.now());let h=['mon','tue','wed','thu','fri','sat','sun'].map(d=>`<small>${d}</small>`).join('')+'<span></span>'.repeat(wd(first)),n=0,idk=0,ok=0,q=0,ms=0;
  for(let i=0;i<len;i++){const d=first+i,D=days.get(d);if(D){n+=D.n;idk+=D.idk;ok+=D.ok;q+=D.q;ms+=D.ms}h+=`<div class="${d===t?'now':''}" title="${D?pl(D.n,'card'):'no cards'}"><i>${i+1}</i>${D?plant(wd(d),pts(d),`${i+1}: ${pl(D.n,'card')}, ${stage(pts(d))}`):''}</div>`}$('cal').innerHTML=h;
  const mins=Math.round(ms/6e4);$('figs').innerHTML=[[n.toLocaleString(),'answered'],[idk.toLocaleString(),'idk'],[`${ok} of ${q}`,'quizzes right'],[mins>=90?(mins/60).toFixed(1)+'h':mins+'m','thinking']].map(([a,b])=>`<div><b>${a}</b><small>${b}</small></div>`).join('');
  const M=months.get(mSel)||new Map,bad=[];let mine=0;for(const[k,x]of M)if(byKey.has(k)){mine++;if(x.idk)bad.push([byKey.get(k),x.idk])}bad.sort((a,b)=>b[1]-a[1]);
  $('redoMissed').textContent=`redo missed (${bad.length})`;$('redoMissed').disabled=!bad.length;$('redoMonth').textContent=`redo whole month (${mine})`;$('redoMonth').disabled=$('expMonth').disabled=!mine;fillList($('missed'),bad,my)}
async function redo(t,v){await saveSet({redo:{t,v,since:Date.now()}});openStudy()}
function toast(t,stay){const x=$('toast');x.textContent=t;x.classList.add('on');clearTimeout(toast.t);if(!stay)toast.t=setTimeout(()=>x.classList.remove('on'),3800)}
function saveFile(name,parts,type='application/json'){const u=URL.createObjectURL(new Blob(parts,{type}));const a=el('a',{href:u,download:name});document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),2e4)}
/* deck + tag picker */
let tree=null;
function buildTree(){if(tree?.ver===ver)return tree;const D=new Map,T=new Map,ups=t=>{const p=t.split('::');return p.map((_,i)=>p.slice(0,i+1).join('::'))};for(const[d,n]of decksN)for(const u of ups(d))D.set(u,(D.get(u)||0)+n);
  for(const p of packs){const per=new Uint16Array(p.ix.guid.length);for(const n of p.ix.cn)per[n]++;const U=p.ix.tags.map(ups);for(let n=0;n<per.length;n++){const s=new Set;for(let j=p.ix.tOff[n];j<p.ix.tOff[n+1];j++)for(const u of U[p.ix.tl[j]])s.add(u);for(const u of s)T.set(u,(T.get(u)||0)+per[n])}}
  const c=new Intl.Collator(undefined,{numeric:true}).compare,L=(M,p)=>[...M].map(([k,n])=>({k:p+k,n,l:k})).sort((a,b)=>c(a.l,b.l));return tree={ver,D:L(D,''),T:L(T,'tag:')}}
function showPick(){const t=buildTree(),w=$('pickQ').value.toLowerCase().trim().split(/\s+/).filter(Boolean),hit=x=>{const s=x.l.toLowerCase().replace(/_/g,' ');return w.every(y=>s.includes(y))},out=[],row=x=>{const p=x.l.split('::'),b=el('button',{className:'pk',onclick:async()=>{await saveSet({scope:x.k,redo:null});$('pick').close();home()}},el('span',{textContent:w.length?p.map(y=>y.replace(/_/g,' ')).join(' › '):leaf(x.l)}),el('small',{textContent:x.n.toLocaleString()}));if(!w.length)b.style.paddingLeft=4+Math.min(6,p.length-1)*16+'px';b.setAttribute('aria-current',set.scope===x.k);return b};
  const sec=(n,l,max)=>{if(!l.length)return;out.push(el('h3',{textContent:n}),...l.slice(0,max).map(row));if(l.length>max)out.push(el('p',{className:'dim',textContent:`${(l.length-max).toLocaleString()} more. type to narrow it down.`}))};
  if(!w.length)out.push(row({k:'',l:'everything, in order',n:cards.length}));sec('decks',t.D.filter(hit),150);sec('tags',(w.length?t.T:t.T.filter(x=>x.l.split('::').length<3)).filter(hit),150);if(!out.length)out.push(el('p',{className:'dim',style:'padding:20px 0',textContent:'nothing matches that. try fewer words.'}));$('pickList').replaceChildren(...out)}
/* ---------- github sync ---------- */
let auth=null,syncMsg='synced',syncing=null,dirty=false,qT;
class GH extends Error{constructor(s,m){super(m);this.s=s}}
const why=e=>e.s===401?'github no longer accepts this token. it may have expired. unlink, then link again with a new one.':e.s===403?"this token can’t write to the repository, or github is limiting requests. check that contents is set to read and write.":e.s===404?"github can’t find that repository with this token. check the name and that the token includes it.":e.s?`github had a problem (${e.s}). it will try again.`:e instanceof TypeError?"can’t reach github. your answers are saved here and will sync later.":e.message;
async function gh(path,o={}){const r=await fetch(`https://api.github.com/repos/${auth.repo}${path}`,{method:o.method||'GET',cache:'no-store',headers:{Authorization:'Bearer '+auth.token,Accept:o.raw?'application/vnd.github.raw+json':'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'},body:o.body&&JSON.stringify(o.body)});
  if(!r.ok){if(r.status===404&&o.maybe)return null;throw new GH(r.status,'')}return o.raw==='bytes'?r.arrayBuffer():o.raw?JSON.parse(await r.text()):r.json()}
const b64=b=>new Promise((ok,no)=>{const f=new FileReader;f.onload=()=>ok(f.result.split(',')[1]||'');f.onerror=()=>no(f.error);f.readAsDataURL(b)});
const list=async p=>Object.fromEntries(((await gh('/contents/'+p,{maybe:true}))||[]).map(f=>[f.name,f.sha]));
const write=async(p,blob,sha,msg)=>(await gh('/contents/'+p,{method:'PUT',body:{message:msg,content:await b64(blob),...(sha?{sha}:{})}})).content.sha;
const J=o=>new Blob([JSON.stringify(o)]);
function queueSync(){dirty=true;if(!auth)return;syncMsg='saving soon';if(!$('home').hidden)$('syncBtn').textContent=syncMsg;clearTimeout(qT);qT=setTimeout(sync,45000)}
function sync(){if(!auth)return Promise.resolve();return syncing||(syncing=(async()=>{clearTimeout(qT);say('syncing');let err;
  for(let i=0;i<4;i++){try{dirty=false;await pass();err=null;break}catch(e){err=e;dirty=true;if(e.s!==409&&e.s!==422)break;await new Promise(r=>setTimeout(r,600*(i+1)))}}
  if(err){say(err.s===401||err.s===403||err.s===404?'needs a look':'paused',why(err));if(!err.s||err.s>=500)qT=setTimeout(sync,120000)}else{say('synced','last synced '+new Date().toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'}).toLowerCase());if(dirty)queueSync()}
  if(!$('home').hidden)home();return err})().finally(()=>syncing=null))}
function say(m,d){syncMsg=m;$('syncBtn').textContent=auth?m:'not linked';if(d!=null)$('connMsg').textContent=d}
const WHOLE=4e8, ROOM=9e8, Z=8e6; // decks up to 400 mb go to github whole. bigger ones send their words only
async function pass(){
  const known=(await get('kv','known'))||{},keep=()=>put('kv','known',known);
  const root=await list('card-garden'),prog=await list('card-garden/progress');
  // progress: one small file per month, merged by event id
  let got=0;const remote={};
  for(const n in prog)if(/^\d{4}-\d\d\.json$/.test(n)&&known[n]?.sha!==prog[n]){const l=await gh('/contents/card-garden/progress/'+n,{raw:1});remote[n]=l.length;got+=await mergeEv(l);known[n]={sha:prog[n],n:l.length}}
  if(got)replay();await keep();
  const by={};for(const e of EV.values()){const n=new Date(e[0]).toISOString().slice(0,7)+'.json';(by[n]=by[n]||[]).push(e)}
  for(const n in by)if(!prog[n]||known[n]?.n!==by[n].length){const l=by[n].sort((a,b)=>a[0]-b[0]);known[n]={sha:await write('card-garden/progress/'+n,J(l),prog[n],'Study progress '+n.slice(0,7)),n:l.length};await keep()}
  // settings: newest wins
  if(root['settings.json']&&known.set!==root['settings.json']){const s=await gh('/contents/card-garden/settings.json',{raw:1});if(s.at>set.at){for(const k of Object.keys(set))if(k in s)set[k]=s[k];set.goal=Math.min(1000,Math.max(5,+set.goal||40));await put('kv','set',set)}known.set=root['settings.json'];known.setAt=s.at}
  if(set.at&&known.setAt!==set.at){const at=set.at;known.set=await write('card-garden/settings.json',J(set),root['settings.json'],'Settings');known.setAt=at}await keep();
  // decks
  const raw=root['decks.json']?await gh('/contents/card-garden/decks.json',{raw:1}):{packs:[],gone:{}},gone={...raw.gone,...((await get('kv','gone'))||{})};let changed=Object.keys(gone).length!==Object.keys(raw.gone||{}).length;
  for(const p of [...packs])if(gone[sid(p)])await dropPack(p.id,false);
  let rp=(Array.isArray(raw.packs)?raw.packs:[]).filter(p=>!gone[p.id]&&/^[a-z0-9]+$/.test(p.id)&&Number.isInteger(p.parts));const before=packs.length;
  for(const p of rp)if(!packs.some(q=>sid(q)===p.id)&&!wk){let dl=await get('kv','dl2');if(dl?.id!==p.id)dl={id:p.id,i:0};const pk=i=>'part-'+p.id+'-'+String(i).padStart(4,'0');
    for(;dl.i<p.parts;dl.i++){say(`getting deck ${Math.round(dl.i/p.parts*100)}%`);await put('files',pk(dl.i),new Blob([await gh(`/contents/card-garden/decks/${p.id}${p.v===2?'.':'-'}${dl.i}.bin`,{raw:'bytes'})]));await put('kv','dl2',{id:p.id,i:dl.i+1})}
    say('opening deck');let rec;try{const bits=[];for(let i=0;i<p.parts;i++)bits.push(await get('files',pk(i)));const file=new Blob(bits);rec=await job(p.kind==='words'?{t:'unpackText',id:p.id,file}:{t:'import',id:p.id,name:p.name,file},1)}catch(e){await del('kv','dl2');await clean(p.id);throw e}
    for(let i=0;i<p.parts;i++)await del('files',pk(i));delete rec.stands;delete rec.sid;rec.name=String(p.name);rec.at=p.at;rec.size=p.size;await del('kv','dl2');await store(rec)}
  if(packs.length!==before)buildCards();
  let used=rp.reduce((a,p)=>a+(p.kind==='words'?0:p.size||0),0);
  for(const p of packs)if(!rp.some(q=>q.id===sid(p))&&!wk){const whole=p.full&&p.size<=WHOLE&&used+p.size<=ROOM;if(!whole)say('packing deck');
    const f=whole?await fileOf('pack-'+p.id+'.apkg'):await job({t:'packText',rec:p},1),n=Math.ceil(f.size/Z),ex=await list('card-garden/decks');
    for(let i=0;i<n;i++){const nm=`${p.id}.${i}.bin`;say(`sending deck ${Math.round(i/n*100)}%`);if(!(nm in ex)){const t=Date.now();await write('card-garden/decks/'+nm,f.slice(i*Z,(i+1)*Z),null,`deck part ${i+1} of ${n}`);await new Promise(r=>setTimeout(r,Math.max(0,GAP-(Date.now()-t))))}}
    if(whole)used+=p.size;rp.push({id:p.id,name:p.name,at:p.at,size:p.size,parts:n,v:2,kind:whole?'file':'words'});changed=true}
  if(changed)await write('card-garden/decks.json',J({packs:rp,gone}),root['decks.json'],'deck list');await put('kv','gone',gone)}
let GAP=900;
async function connect(){const e=$('connErr'),repo=$('repo').value.trim().replace(/^https:\/\/github\.com\//,'').replace(/(\.git)?\/?$/,''),token=$('token').value.trim();e.textContent='';
  if(!/^[\w.-]+\/[\w.-]+$/.test(repo))return e.textContent='write the repository as yourname/studyapkgpriv.';if(!token)return e.textContent='paste your token first.';
  $('connBtn').disabled=true;$('connBtn').textContent='linking';auth={repo,token};
  try{const r=await gh('');if(!r.private)throw Error('that repository is public, so anyone could see your progress. make it private on github, then link again.');
    await put('kv','known',{});await put('kv','auth',auth);$('token').value='';showSet();toast('linked. your decks and answers are syncing.');sync()}
  catch(x){auth=null;say('');e.textContent=why(x)}
  $('connBtn').disabled=false;$('connBtn').textContent='link this device';home()}
/* ---------- settings ---------- */
const LOOKS=[['sunflower','sunflower','#f7f0e3','#f4c04a'],['neutral','neutral','#e8e3dc','#a39482'],['mono','black + white','#fff','#111'],['neon','neon','#000','#ff3fa4']];
async function showSet(){for(const k of['name','goal','srs','quiz'])$(k).value=set[k];$('clockSet').value=set.clock;$('connected').hidden=!auth;$('connect').hidden=!!auth;if(!auth&&!$('repo').value&&/\.github\.io$/.test(location.hostname))$('repo').value=location.hostname.split('.')[0]+'/studyapkgpriv';if(auth)$('connTxt').textContent='linked to '+auth.repo;
  $('styles').innerHTML=LOOKS.map(([k,l,a,b])=>`<button data-s="${k}" aria-pressed="${look.style()===k}"><i style="background:linear-gradient(135deg,${a} 50%,${b} 50%)"></i>${l}</button>`).join('');$('modes').innerHTML=look.style()==='neon'?'<p class="dim">neon is always dark.</p>':[['light','light'],['dark','dark'],['auto','match my device']].map(([k,l])=>`<button data-m="${k}" aria-pressed="${look.mode()===k}">${l}</button>`).join('');
  $('packs').replaceChildren(...packs.map(p=>el('li',{},el('span',{className:'grow'},p.name,el('small',{style:'display:block',textContent:`${pl(p.ix.cn.length,'card')}, ${gb(p.size)}${p.full?'':'. words only. add the same file here to get its pictures.'}${p.full&&p.size>WHOLE&&auth?'. only its words sync, since github can’t hold a deck this big.':''}`})),el('button',{className:'pill',textContent:'remove',onclick:async()=>{if(!confirm(`Remove "${p.name}" from all your linked devices? Your answers are kept, so adding the deck again picks up where you left off.`))return;const g=(await get('kv','gone'))||{};g[sid(p)]=Date.now();await put('kv','gone',g);await dropPack(p.id,false);buildCards();queueSync();showSet();home()}}))));
  const e=await navigator.storage?.estimate?.().catch(()=>null);$('space').textContent=e?.quota?`using ${gb(e.usage)} of about ${gb(e.quota)} this browser allows here.`:''}
async function takeFile(f){if(!f)return;if(syncing&&wk)return toast('a deck is still coming over from github. try again when that finishes.');step2('starting',0);$('work').showModal();let lock;try{lock=await navigator.wakeLock?.request('screen')}catch{}
  try{const p=await addFile(f);$('work').close();toast(`added ${pl(p.ix.cn.length,'card')}`);dirty=true;if(auth)sync()}catch(e){$('work').close();if(e.message!=='cancelled'){toast(e.message||'that deck couldn’t be added.',1);toast.t=setTimeout(()=>$('toast').classList.remove('on'),9000)}}
  lock?.release();if($('settings').open)showSet();home()}
$('workX').onclick=()=>wkNo?.();$('work').oncancel=e=>{e.preventDefault()};
$('file').onchange=e=>{takeFile(e.target.files[0]);e.target.value=''};$('addFirst').onclick=$('addDeck').onclick=()=>$('file').click();
addEventListener('dragover',e=>e.preventDefault());addEventListener('drop',e=>{e.preventDefault();if($('study').hidden&&!$('work').open)takeFile(e.dataTransfer.files[0])});
const openSet=()=>{showSet();$('settings').showModal()};$('setBtn').onclick=openSet;$('connFirst').onclick=()=>{openSet();$('repo').focus()};
$('syncBtn').onclick=()=>{if(auth&&!/look/.test(syncMsg))sync();else{openSet();if(!auth)$('repo').focus()}};
for(const[b,d]of[['setX','settings'],['zoomX','zoom'],['pickX','pick']])$(b).onclick=()=>$(d).close();$('syncNow').onclick=()=>sync();$('connBtn').onclick=connect;
$('styles').onclick=e=>{const b=e.target.closest('button');if(b){look.setStyle(b.dataset.s);showSet()}};$('modes').onclick=e=>{const b=e.target.closest('button');if(b){look.setMode(b.dataset.m);showSet()}};window.onlook=()=>{if(db&&!$('home').hidden)home()};
$('disc').onclick=async()=>{if(!confirm('Unlink this device? Your progress stays here and on GitHub.'))return;auth=null;clearTimeout(qT);await del('kv','auth');showSet();home()};
$('goal').onchange=()=>{const v=Math.min(1000,Math.max(5,Math.round(+$('goal').value)||40));$('goal').value=v;saveSet({goal:v}).then(home)};$('name').onchange=()=>saveSet({name:$('name').value.trim()}).then(home);
$('srs').onchange=()=>saveSet({srs:$('srs').value}).then(home);$('quiz').onchange=()=>saveSet({quiz:+$('quiz').value});$('clockSet').onchange=()=>saveSet({clock:+$('clockSet').value});
$('scopeBtn').onclick=()=>{$('pickQ').value='';showPick();$('pick').showModal()};let pT;$('pickQ').oninput=()=>{clearTimeout(pT);pT=setTimeout(showPick,150)};$('month').onchange=()=>{mSel=$('month').value;monthView()};
$('startBtn').onclick=openStudy;$('quit').onclick=closeStudy;$('undo').onclick=undo;$('redoStop').onclick=()=>saveSet({redo:null}).then(home);
$('redoMissed').onclick=()=>redo('missed',mSel);$('redoMonth').onclick=()=>redo('month',mSel);$('stubBtn').onclick=()=>redo('stubborn','');$('redoBlock').onclick=()=>{if(confirm('Go through these cards again from the first one? Your history is kept.'))redo('block',set.scope)};
$('expMonth').onclick=async()=>{const M=months.get(mSel),q=s=>'"'+String(/^[=+\-@]/.test(s)?"'"+s:s).replace(/"/g,'""')+'"',out=['\ufeff'+['deck','topic','question','answer','times answered','times idk'].join(',')];for(const c of cards)if(M.has(c.k)){const x=await full(c);out.push('\r\n'+[c.d,x.t,x.q,x.a,M.get(c.k).n,M.get(c.k).idk].map(q).join(','))}saveFile(`cards-${mSel}.csv`,out,'text/csv')};
$('backup').onclick=()=>saveFile(`studyapkg-backup-${new Date().toISOString().slice(0,10)}.json`,[JSON.stringify({app:'card-garden',set,events:[...EV.values()]})]);
$('restore').onclick=()=>$('bfile').click();$('bfile').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;try{const j=JSON.parse(await f.text());if(j.app!=='card-garden')throw 0;const n=await mergeEv(j.events);replay();queueSync();toast(`loaded ${pl(n,'answer')}`);home()}catch{toast('that isn’t a studyapkg backup file.')}};
/* ---------- start ---------- */
(()=>{const h=$('hello');h.querySelector('svg').innerHTML=big();let nm='aniya';try{nm=localStorage.getItem('studyapkg-name')??nm}catch{}$('helloName').textContent=nm?`hello, ${nm}`:'hello';const bye=()=>{h.classList.add('bye');setTimeout(()=>h.hidden=true,450)};h.onclick=bye;setTimeout(bye,1900)})();
(async()=>{if(location.protocol==='file:'||typeof DecompressionStream==='undefined')return document.querySelector('main').replaceChildren(el('section',{textContent:location.protocol==='file:'?'open studyapkg from its github pages link. it can’t run as a file on your computer.':'this browser is too old for studyapkg. update it, or use a current safari, chrome, edge or firefox.'}));
  try{await openDB()}catch{return document.querySelector('main').replaceChildren(el('section',{textContent:'this browser is blocking storage, so progress can’t be saved. turn off private browsing and reload.'}))}
  dev=await get('kv','dev');if(!dev){dev=Math.random().toString(36).slice(2,8).padEnd(6,'0');await put('kv','dev',dev)}
  Object.assign(set,await get('kv','set'));recent=await get('kv','pace')||[];auth=await get('kv','auth')||null;for(const e of await all('ev'))EV.set(evId(e),e);
  const half=await get('kv','adding');if(half){await clean(half);await del('kv','adding')}
  const recs=await all('packs');packs=recs.filter(p=>p.ix);buildCards();replay();home();
  for(const p of recs.filter(p=>!p.ix)){const b=await get('files',p.id);if(b){toast('updating your deck for the new version',1);try{const r=await job({t:'import',id:p.id,name:p.name,file:b},1);r.at=p.at;await store(r)}catch{continue}}else await del('packs',p.id);await del('files',p.id);await idb('readwrite','media',o=>o.delete(IDBKeyRange.bound(p.id+'/',p.id+'/\uffff')));$('toast').classList.remove('on');home()}
  navigator.storage.persist?.().catch(()=>{});if(auth)sync()})();
if('serviceWorker'in navigator&&/^https?:$/.test(location.protocol))navigator.serviceWorker.register('sw.js').catch(()=>{});
