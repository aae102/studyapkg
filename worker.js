'use strict';
/* deck importer. reads .apkg files in small pieces so multi-gigabyte decks never sit in memory. */
importScripts('fzstd.js');
const U=new TextDecoder, MB=1048576, say=(s,p)=>postMessage({t:'step',s,p});
let root;const dir=async()=>root||(root=await navigator.storage.getDirectory());
/* two ways to hold files: the browser's file area, or (if that misbehaves) its database */
class Src{constructor(f){this.f=f;this.r=new FileReaderSync}getSize(){return this.f.size}read(b,{at}){const x=new Uint8Array(this.r.readAsArrayBuffer(this.f.slice(at,at+b.length)));b.set(x);return x.length}flush(){}close(){}}
class Mem{constructor(){this.c=[];this.n=0}getSize(){return this.n}write(b,{at}){let o=0;while(o<b.length){const k=Math.floor((at+o)/MB),i=(at+o)%MB,l=Math.min(MB-i,b.length-o);(this.c[k]=this.c[k]||new Uint8Array(MB)).set(b.subarray(o,o+l),i);o+=l}this.n=Math.max(this.n,at+o);return o}read(b,{at}){const m=Math.min(b.length,this.n-at);let o=0;while(o<m){const k=Math.floor((at+o)/MB),i=(at+o)%MB,l=Math.min(MB-i,m-o);b.set(this.c[k].subarray(i,i+l),o);o+=l}return Math.max(0,m)}flush(){}close(){this.c=[]}}
const open=async(n,fresh)=>{const h=await(await(await dir()).getFileHandle(n,{create:true})).createSyncAccessHandle();if(fresh)h.truncate(0);return h};
const rm=async n=>{try{await(await dir()).removeEntry(n)}catch{}};
const put=(h,b,at)=>{let o=0;while(o<b.length){const n=h.write(b.subarray(o),{at:at+o});if(!n)throw new DOMException('full','QuotaExceededError');o+=n}return at+b.length};
const openDB=()=>new Promise((ok,no)=>{const r=indexedDB.open('card-garden',2);r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
const tx=(db,m,s,f)=>new Promise((ok,no)=>{const t=db.transaction(s,m),r=f(t.objectStore(s));t.oncomplete=()=>ok(r&&r.result);t.onerror=t.onabort=()=>no(t.error||new DOMException('full','QuotaExceededError'))});
/* ---------- zip directory, including zip64 ---------- */
class Zip{
  constructor(h){this.h=h;this.size=h.getSize();this.e=new Map;const n=Math.min(this.size,66000),b=this.rd(this.size-n,n),v=new DataView(b.buffer);let i=n-22;while(i>=0&&v.getUint32(i,true)!==0x06054b50)i--;if(i<0)throw Error("that file isn't a complete anki deck. it may not have finished downloading.");
    let cnt=v.getUint16(i+10,true),len=v.getUint32(i+12,true),off=v.getUint32(i+16,true);
    if((cnt===65535||len===0xffffffff||off===0xffffffff)&&i>=20&&v.getUint32(i-20,true)===0x07064b50){const z=new DataView(this.rd(Number(v.getBigUint64(i-12,true)),56).buffer);cnt=Number(z.getBigUint64(32,true));len=Number(z.getBigUint64(40,true));off=Number(z.getBigUint64(48,true))}
    const c=this.rd(off,len),d=new DataView(c.buffer);let p=0;
    for(let k=0;k<cnt;k++){if(d.getUint32(p,true)!==0x02014b50)throw Error('that deck file is damaged. export or download it again.');const m=d.getUint16(p+10,true);let cs=d.getUint32(p+20,true),us=d.getUint32(p+24,true),o=d.getUint32(p+42,true);const nl=d.getUint16(p+28,true),xl=d.getUint16(p+30,true),cl=d.getUint16(p+32,true),name=U.decode(c.subarray(p+46,p+46+nl));
      let x=p+46+nl;const xe=x+xl;while(x+4<=xe){const id=d.getUint16(x,true),l=d.getUint16(x+2,true);if(id===1){let q=x+4;if(us===0xffffffff){us=Number(d.getBigUint64(q,true));q+=8}if(cs===0xffffffff){cs=Number(d.getBigUint64(q,true));q+=8}if(o===0xffffffff)o=Number(d.getBigUint64(q,true))}x+=4+l}
      this.e.set(name,{m,cs,us,o});p=xe+cl}}
  rd(at,n){const b=new Uint8Array(n);let o=0;while(o<n){const r=this.h.read(b.subarray(o),{at:at+o});if(!r)throw Error('that deck file is cut short. download it again.');o+=r}return b}
  start(e){const v=new DataView(this.rd(e.o,30).buffer);return e.o+30+v.getUint16(26,true)+v.getUint16(28,true)}
  stream(e){let at=this.start(e),left=e.cs;const s=new ReadableStream({pull:c=>{if(!left)return c.close();const n=Math.min(left,MB);c.enqueue(this.rd(at,n));at+=n;left-=n}},{highWaterMark:1});if(e.m===0)return s;if(e.m===8)return s.pipeThrough(new DecompressionStream('deflate-raw'));throw Error("this deck uses a compression this app can't read.")}
  async bytes(n){const e=this.e.get(n);return new Uint8Array(await new Response(this.stream(e)).arrayBuffer())}
}
/* ---------- read-only sqlite, one page at a time ---------- */
class Lite{
  constructor(h){this.h=h;this.size=h.getSize();const b=new Uint8Array(100);h.read(b,{at:0});if(U.decode(b.subarray(0,15))!=='SQLite format 3')throw Error("the card list inside that deck can't be read.");const v=new DataView(b.buffer);this.ps=v.getUint16(16)===1?65536:v.getUint16(16);this.us=this.ps-b[20];this.C=Math.max(1,Math.floor(262144/this.ps))*this.ps;this.c=new Map;
    this.t={};this.scan(1,false,null,r=>{if(r[0]==='table')this.t[r[1]]={root:r[3],sql:String(r[4]).replace(/\/\*[\s\S]*?\*\//g,'').replace(/--.*$/gm,'')}})}
  page(n){const a=(n-1)*this.ps,k=Math.floor(a/this.C);let b=this.c.get(k);if(b){this.c.delete(k);this.c.set(k,b)}else{b=new Uint8Array(this.C);this.h.read(b,{at:k*this.C});this.c.set(k,b);if(this.c.size>48)this.c.delete(this.c.keys().next().value)}const o=a-k*this.C;return b.subarray(o,o+this.ps)}
  payload(p,o,P,idx){const us=this.us,X=idx?((us-12)*64/255|0)-23:us-35;if(P<=X)return p.subarray(o,o+P);const M=((us-12)*32/255|0)-23,K=M+(P-M)%(us-4),L=K<=X?K:M,b=new Uint8Array(P);b.set(p.subarray(o,o+L));let at=L,nx=new DataView(p.buffer,p.byteOffset+o+L,4).getUint32(0);while(nx&&at<P){const q=this.page(nx),n=Math.min(us-4,P-at);b.set(q.subarray(4,4+n),at);at+=n;nx=new DataView(q.buffer,q.byteOffset,4).getUint32(0)}return b}
  rec(b,want){let i=0;const vi=()=>{let r=0,k=0,x;do{x=b[i++];if(k===8)return r*256+x;r=r*128+(x&127);k++}while(x&128);return r};const H=vi(),T=[];while(i<H)T.push(vi());let o=H;const out=[],v=new DataView(b.buffer,b.byteOffset,b.byteLength);
    for(let c=0;c<T.length;c++){const t=T[c],L=t>=12?(t-(t&1?13:12))/2:[0,1,2,3,4,6,8,8,0,0][t];if(!want||want.has(c))out[c]=t===0?null:t===1?v.getInt8(o):t===2?v.getInt16(o):t===3?(v.getInt8(o)*65536+v.getUint16(o+1)):t===4?v.getInt32(o):t===5?v.getInt16(o)*4294967296+v.getUint32(o+2):t===6?Number(v.getBigInt64(o)):t===7?v.getFloat64(o):t===8?0:t===9?1:t&1?U.decode(b.subarray(o,o+L)):b.slice(o,o+L);o+=L}return out}
  scan(rootPage,_,want,f){const go=n=>{const p=this.page(n),h=n===1?100:0,ty=p[h],v=new DataView(p.buffer,p.byteOffset,this.ps),cnt=v.getUint16(h+3),inner=ty===5||ty===2,idx=ty===2||ty===10;if(![2,5,10,13].includes(ty))throw Error('the card list inside that deck is damaged.');
      for(let i=0;i<cnt;i++){let o=v.getUint16(h+(inner?12:8)+i*2);const vi=()=>{let r=0,k=0,x;do{x=p[o++];if(k===8)return r*256+x;r=r*128+(x&127);k++}while(x&128);return r};if(inner){go(v.getUint32(o));o+=4;if(ty===5)continue}const P=vi(),id=idx?0:vi();f(this.rec(this.payload(p,o,P,idx),want),id)}
      if(inner)go(v.getUint32(h+8))};go(rootPage)}
  each(name,cols,f){const t=this.t[name];if(!t)return;let body=t.sql.slice(t.sql.indexOf('(')+1),d=0,cur='',L=[];for(const ch of body){if(ch==='(')d++;if(ch===')'&&--d<0)break;if(ch===','&&!d){L.push(cur);cur=''}else cur+=ch}L.push(cur);
    const names=L.map(x=>x.replace(/--.*$/gm,'').trim().split(/\s+/)[0].replace(/["'`\[\]]/g,'').toLowerCase()).filter(x=>!['primary','unique','constraint','check','foreign'].includes(x)),ix=cols.map(c=>names.indexOf(c)),key=L.findIndex(x=>/\binteger\b.*\bprimary\s+key\b/i.test(x)),want=new Set(ix);
    this.scan(t.root,0,want,(r,id)=>f(...ix.map(i=>i===key&&r[i]==null?id:r[i])))}
}
const pb=b=>{const o={};let i=0;const vi=()=>{let r=0,s=1,x;do{x=b[i++];r+=(x&127)*s;s*=128}while(x&128);return r};while(i<b.length){const t=vi(),f=Math.floor(t/8),w=t&7;let v;if(w===0)v=vi();else if(w===2){const l=vi();v=b.subarray(i,i+l);i+=l}else if(w===5)i+=4;else if(w===1)i+=8;else throw Error('that deck file is damaged.');(o[f]=o[f]||[]).push(v)}return o};
const key=(id,c)=>id+'/'+String(c).padStart(7,'0');
async function importDeck(a){
  try{return await importWith(a,false)}catch(e){if(!(e instanceof DOMException)||e.name==='QuotaExceededError')throw e;root=null;say('trying another way to save it',.05);
    try{return await importWith(a,true)}catch(x){if(x.name==='NotReadableError'||x.name==='NotFoundError')throw Error('the browser can’t read that deck file. if it’s in onedrive or icloud, copy it to your downloads folder and pick it again.');throw x}}}
async function importWith({id,name,file},plain){
  const F='pack-'+id+'.apkg',T='tmp-'+id+'.db';let h,db,d;const idb=await openDB();
  try{
    if(plain)h=new Src(file);else{h=await open(F,true);const Z=8*MB;for(let a=0;a<file.size;a+=Z){put(h,new Uint8Array(await file.slice(a,a+Z).arrayBuffer()),a);say('copying the file',a/file.size*.35)}h.flush()}
    const z=new Zip(h),nf=z.e.has('collection.anki21b'),cn=nf?'collection.anki21b':z.e.has('collection.anki21')?'collection.anki21':'collection.anki2';if(!z.e.has(cn))throw Error("there's no anki deck in that file. choose an .apkg or .colpkg exported from anki.");
    say('unpacking the cards',.36);d=plain?new Mem:await open(T,true);let at=0;const E=z.e.get(cn),rd=z.stream(E).getReader();
    if(nf){let fin=false;const x=new fzstd.Decompress(b=>{at=put(d,b,at)});for(;;){const r=await rd.read();if(r.done)break;x.push(r.value,false)}x.push(new Uint8Array(0),true)}
    else for(;;){const r=await rd.read();if(r.done)break;at=put(d,r.value,at)}
    d.flush();db=new Lite(d);
    const models={},decks={};
    if(db.t.notetypes){
      db.each('notetypes',['id','name','config'],(i,n,c)=>{const o=pb(c);models[i]={name:n,css:o[3]?U.decode(o[3][0]):'',cloze:o[1]?.[0]===1,flds:[],tmpls:[]}});
      db.each('fields',['ntid','ord','name'],(i,o,n)=>{if(models[i])models[i].flds[o]=n});
      db.each('templates',['ntid','ord','config'],(i,o,c)=>{if(!models[i])return;const t=pb(c);models[i].tmpls[o]={q:t[1]?U.decode(t[1][0]):'',a:t[2]?U.decode(t[2][0]):''}});
      db.each('decks',['id','name'],(i,n)=>{decks[i]=n.split('\x1f').join('::')});
    }else db.each('col',['models','decks'],(m,k)=>{m=JSON.parse(m);k=JSON.parse(k);for(const i in m)models[i]={name:m[i].name,css:m[i].css,cloze:m[i].type===1,flds:m[i].flds.map(f=>f.name),tmpls:m[i].tmpls.map(t=>({q:t.qfmt,a:t.afmt}))};for(const i in k)decks[i]=k[i].name});
    // notes go straight to storage, 32 at a time
    const nIx=new Map,guid=[],nm=[],tags=[],tix=new Map,tOff=[0],tl=[],mids=[],mIx=new Map;let buf=[],chunk=0,batch=[],n=0,only='';
    const flushers=[];const flush=()=>{if(batch.length){flushers.push(batch);batch=[]}};
    const rows=[];// collect per ~4 MB, then write between scans using a resumable walk
    const drain=async()=>{while(flushers.length){const b=flushers.shift();await tx(idb,'readwrite','notes',o=>{for(const[k,v]of b)o.put(v,k)})}};
    let bytes=0;const walk=walker(db,'notes',['id','guid','mid','tags','flds']);
    for(const r of walk){const[i,g,m,tg,fl]=r;nIx.set(i,n);guid.push(String(g));if(!mIx.has(m)){mIx.set(m,mids.length);mids.push(m)}nm.push(mIx.get(m));
      for(const t of String(tg||'').split(' '))if(t){let x=tix.get(t);if(x===undefined){x=tags.length;tags.push(t);tix.set(t,x)}tl.push(x)}tOff.push(tl.length);
      if(n<2)only+=fl;buf.push(fl);bytes+=String(fl).length;n++;
      if(buf.length===32){batch.push([key(id,chunk++),buf]);buf=[];if(bytes>4e6){flush();bytes=0;await drain();say(`reading cards, ${n.toLocaleString()} notes so far`,.45+.35*Math.min(1,n/40000))}}}
    if(buf.length)batch.push([key(id,chunk++),buf]);flush();await drain();
    say('putting cards in order',.82);
    const dn=[],dIx=new Map,C=[];let fresh=true;
    db.each('cards',['id','nid','did','ord','type','due','odid'],(ci,ni,di,o,ty,due,od)=>{const x=nIx.get(ni);if(x===undefined)return;const dk=decks[od||di]||'deck';let q=dIx.get(dk);if(q===undefined){q=dn.length;dn.push(dk);dIx.set(dk,q)}if(ty!==0)fresh=false;C.push([q,due,ci,x,o])});
    if(!C.length)throw Error('that deck has no cards in it.');if(C.length===1&&/update.{0,40}anki/i.test(only))throw Error('export it again from anki with “support older anki versions” ticked.');
    const col=new Intl.Collator(undefined,{numeric:true}),rank=dn.map((_,i)=>i).sort((a,b)=>col.compare(dn[a],dn[b])),rk=[];rank.forEach((x,i)=>rk[x]=i);C.sort((a,b)=>rk[a[0]]-rk[b[0]]||(fresh?a[1]-b[1]:0)||a[2]-b[2]);
    const N=C.length,cn2=new Int32Array(N),co=new Uint16Array(N),cd=new Int32Array(N);C.forEach((c,i)=>{cn2[i]=c[3];co[i]=c[4];cd[i]=c[0]});
    say('listing pictures',.9);const media=[];
    if(z.e.has('media')){const b=await z.bytes('media');if(nf)(pb(fzstd.decompress(b))[1]||[]).forEach((e,i)=>{const q=pb(e),en=z.e.get(String(q[255]?.[0]??i));if(en)media.push([U.decode(q[1][0]),en])});else for(const[k,f]of Object.entries(JSON.parse(U.decode(b)||'{}')))if(z.e.has(k))media.push([f,z.e.get(k)])}
    const mm={z:nf,names:media.map(x=>x[0].normalize('NFC')),off:Float64Array.from(media,x=>x[1].o),cs:Float64Array.from(media,x=>x[1].cs),m:Uint8Array.from(media,x=>x[1].m)};
    await tx(idb,'readwrite','kv',o=>o.put(mm,'media-'+id));
    if(plain){say('saving the deck file',.93);await tx(idb,'readwrite','files',o=>o.put(file,F))}
    const used={};for(const m of mids)used[m]=models[m]||{name:'',css:'',cloze:false,flds:['Front','Back'],tmpls:[{q:'{{Front}}',a:'{{Back}}'}]};
    return{id,name,size:h.getSize(),full:true,pics:media.length,models:used,decks:dn,ix:{guid,nm:Uint16Array.from(nm),mids,tags,tOff:Uint32Array.from(tOff),tl:Uint32Array.from(tl),cn:cn2,co,cd}};
  }catch(e){h?.close();h=null;await rm(F);await tx(idb,'readwrite','notes',o=>o.delete(IDBKeyRange.bound(id+'/',id+'/\uffff'))).catch(()=>{});throw e}
  finally{h?.close();d?.close();await rm(T);idb.close()}
}
function*walker(db,name,cols){ // same as Lite.each, but can pause between rows
  const t=db.t[name];if(!t)return;const got=[];const names=t.sql.slice(t.sql.indexOf('(')+1).split(',').map(x=>x.trim().split(/\s+/)[0].replace(/["'`\[\]]/g,'').toLowerCase()),ix=cols.map(c=>names.indexOf(c)),want=new Set(ix);
  function*go(n){const p=db.page(n),h=n===1?100:0,ty=p[h],v=new DataView(p.buffer,p.byteOffset,db.ps),cnt=v.getUint16(h+3);if(ty!==5&&ty!==13)throw Error('the card list inside that deck is damaged.');
    for(let i=0;i<cnt;i++){let o=v.getUint16(h+(ty===5?12:8)+i*2);if(ty===5){yield*go(v.getUint32(o));continue}const vi=()=>{let r=0,k=0,x;do{x=p[o++];if(k===8)return r*256+x;r=r*128+(x&127);k++}while(x&128);return r};const P=vi(),id=vi(),r=db.rec(db.payload(p,o,P,false),want);yield ix.map((q,j)=>j===0&&r[q]==null?id:r[q])}
    if(ty===5)yield*go(v.getUint32(h+8))}
  yield*go(t.root)}
/* ---------- words-only copy, for decks too big for github ---------- */
const TA=['nm','tOff','tl','cn','co','cd'],TY={nm:Uint16Array,tOff:Uint32Array,tl:Uint32Array,cn:Int32Array,co:Uint16Array,cd:Int32Array};
async function packText({rec}){const idb=await openDB();try{const enc=new TextEncoder,gz=new CompressionStream('gzip'),w=gz.writable.getWriter(),out=new Response(gz.readable).blob();
    const ix={...rec.ix};for(const k of TA)ix[k]=Array.from(ix[k]);await w.write(enc.encode(JSON.stringify({...rec,ix})+'\n'));const n=Math.ceil(rec.ix.guid.length/32);
    for(let c=0;c<n;c++)await w.write(enc.encode(JSON.stringify(await tx(idb,'readonly','notes',o=>o.get(key(rec.id,c))))+'\n'));await w.close();return await out}finally{idb.close()}}
async function unpackText({id,file}){const idb=await openDB();try{const r=file.stream().pipeThrough(new DecompressionStream('gzip')).pipeThrough(new TextDecoderStream).getReader();let s='',rec,c=0,b=[];const save=()=>{const q=b;b=[];return tx(idb,'readwrite','notes',o=>{for(const[k,v]of q)o.put(v,k)})};
    for(;;){const x=await r.read();if(x.done)break;const parts=(s+x.value).split('\n');s=parts.pop();for(const l of parts){const j=JSON.parse(l);if(!rec){rec=j;for(const k of TA)rec.ix[k]=TY[k].from(rec.ix[k]);rec.full=false;rec.id=id}else{b.push([key(id,c++),j]);if(b.length>=60)await save()}}}
    await save();if(!rec)throw Error('that deck copy is empty.');return rec}finally{idb.close()}}
onmessage=async({data:m})=>{try{const f={import:importDeck,packText,unpackText}[m.t];postMessage({t:'ok',v:await f(m)})}catch(e){postMessage({t:'err',name:e.name,m:e.name==='QuotaExceededError'?'full':e.message||String(e)})}};
