let codeValue='';
const enc=new TextEncoder();
const SCRIPT_URL='__SCRIPT_URL__';
function fail(message,status){const e=new Error(message);e.status=status;throw e;}
function rememberCode(code){try{sessionStorage.setItem('thesis-code',code);}catch{}}
function currentCode(){
 const query=new URLSearchParams(location.search).get('c')||'';
 if(/^[0-9]{12}$/.test(query)){rememberCode(query);return query;}
 try{const saved=sessionStorage.getItem('thesis-code')||'';if(/^[0-9]{12}$/.test(saved))return saved;}catch{}
 return '';
}
function backupKey(id){return 'thesis-edits:'+id;}
function readBackup(id){try{return JSON.parse(localStorage.getItem(backupKey(id))||'null');}catch{return null;}}
function writeBackup(id,edits,updatedAt){try{localStorage.setItem(backupKey(id),JSON.stringify({edits,updatedAt}));}catch{}}
function b64ToBytes(b64){
 const bin=atob(b64);const out=new Uint8Array(bin.length);
 for(let i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i)&255;
 return out;
}
function jsonp(params){
 return new Promise((resolve,reject)=>{
  const cb='thesis_cb_'+Math.random().toString(36).slice(2);
  const s=document.createElement('script');
  const timer=setTimeout(()=>{cleanup();reject(new Error('The cloud did not answer.'));},60000);
  function cleanup(){clearTimeout(timer);try{delete window[cb];}catch{}s.remove();}
  window[cb]=data=>{cleanup();resolve(data);};
  s.onerror=()=>{cleanup();reject(new Error('The cloud could not be reached.'));};
  const q=new URLSearchParams();
  for(const [k,v] of Object.entries(params))q.set(k,v==null?'':String(v));
  q.set('code',codeValue);
  q.set('callback',cb);
  q.set('_',String(Date.now())+Math.random().toString(36).slice(2));
  s.src=SCRIPT_URL+'?'+q.toString();
  document.head.appendChild(s);
 });
}
async function boot(){
 codeValue=currentCode();
 if(!codeValue)fail('Enter the 12-digit code.');
 if(!SCRIPT_URL.startsWith('https://script.google.com/macros/s/'))fail('Cloud saving is not set up yet.');
}
const PDF_REV='1';
function idb(){
 return new Promise((resolve,reject)=>{
  const req=indexedDB.open('thesis-pdf-v1',1);
  req.onupgradeneeded=()=>{req.result.createObjectStore('files');};
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>reject(req.error);
 });
}
function idbGet(key){
 return idb().then(db=>new Promise((resolve,reject)=>{
  const r=db.transaction('files','readonly').objectStore('files').get(key);
  r.onsuccess=()=>resolve(r.result||null);
  r.onerror=()=>reject(r.error);
 })).catch(()=>null);
}
function idbSet(key,value){
 return idb().then(db=>new Promise((resolve,reject)=>{
  const tx=db.transaction('files','readwrite');
  tx.objectStore('files').put(value,key);
  tx.oncomplete=()=>resolve();
  tx.onerror=()=>reject(tx.error);
 })).catch(()=>{});
}
function idbDel(key){
 return idb().then(db=>new Promise((resolve,reject)=>{
  const tx=db.transaction('files','readwrite');
  tx.objectStore('files').delete(key);
  tx.oncomplete=()=>resolve();
  tx.onerror=()=>reject(tx.error);
 })).catch(()=>{});
}
function concatBytes(parts){
 let n=0;for(const p of parts)n+=p.length;
 const out=new Uint8Array(n);let w=0;
 for(const p of parts){out.set(p,w);w+=p.length;}
 return out;
}
function isPdf(bytes){return bytes&&bytes.length>4&&bytes[0]===0x25&&bytes[1]===0x50&&bytes[2]===0x44&&bytes[3]===0x46;}
async function downloadOriginal(id,resume){
 const status=document.getElementById('status');
 const fullKey='full:'+PDF_REV+':'+id;
 const partKey='part:'+PDF_REV+':'+id;
 const saved=await idbGet(fullKey);
 if(isPdf(saved)){if(status)status.textContent='Opening the saved PDF…';return saved;}
 const url=new URL('originals/'+id+'.pdf?v='+PDF_REV,import.meta.url);
 let have=new Uint8Array(0);
 if(resume){
  const partial=await idbGet(partKey);
  if(partial&&partial.bytes)have=partial.bytes;
 }
 const headers={};
 if(have.length)headers.Range='bytes='+have.length+'-';
 if(status)status.textContent=have.length&&resume?'Opening the PDF… '+Math.floor(have.length/1024)+' KB saved':'Opening the PDF…';
 let res;
 try{res=await fetch(url,{headers});}catch{fail('The PDF could not be downloaded.');}
 if(res.status===416&&isPdf(have)){await idbSet(fullKey,have);await idbDel(partKey);return have;}
 if(!res.ok&&res.status!==206)fail('The PDF could not be downloaded.');
 if(res.status===200)have=new Uint8Array(0);
 const range=res.headers.get('content-range')||'';
 const rangeTotal=/\/(\d+)\s*$/.exec(range);
 let total=rangeTotal?Number(rangeTotal[1]):have.length+(Number(res.headers.get('content-length'))||0);
 const reader=res.body&&res.body.getReader?res.body.getReader():null;
 if(!reader)fail('The PDF could not be downloaded.');
 const chunks=[have];
 let got=have.length,sinceSave=0;
 while(true){
  const step=await reader.read();
  if(step.done)break;
  chunks.push(step.value);got+=step.value.length;sinceSave+=step.value.length;
  if(status&&total)status.textContent='Opening the PDF… '+Math.min(100,Math.floor(got*100/total))+'%';
  if(sinceSave>=1024*1024){
   have=concatBytes(chunks);chunks.length=0;chunks.push(have);sinceSave=0;
   await idbSet(partKey,{bytes:have,total});
  }
 }
 const out=concatBytes(chunks);
 if(!isPdf(out))fail('The downloaded file is not a PDF.');
 await idbSet(fullKey,out);
 await idbDel(partKey);
 return out;
}
export async function loadOriginal(id){
 try{return await downloadOriginal(id,true);}
 catch(e){
  await idbDel('part:'+PDF_REV+':'+id);
  if(e&&e.message==='The downloaded file is not a PDF.')return downloadOriginal(id,false);
  throw e;
 }
}
export async function loadEdits(id){
 const data=await jsonp({op:'load',id});
 if(data.error)fail(data.error==='denied'?'That code was refused.':data.error);
 const cloud={edits:data.edits||[],etag:String(data.version||0),updatedAt:data.updatedAt||null};
 const local=readBackup(id);
 if(local&&Array.isArray(local.edits)&&local.updatedAt&&(!cloud.updatedAt||local.updatedAt>cloud.updatedAt))return {...cloud,edits:local.edits,pending:true};
 return cloud;
}
function bytesToB64(bytes){
 let s='';const chunk=0x8000;
 for(let i=0;i<bytes.length;i+=chunk)s+=String.fromCharCode.apply(null,bytes.subarray(i,i+chunk));
 return btoa(s);
}
export async function saveEdits(id,edits,etag){
 const updatedAt=new Date().toISOString(),writeId=crypto.randomUUID();
 writeBackup(id,edits,updatedAt);
 const b64=bytesToB64(enc.encode(JSON.stringify(edits)));
 const pieces=[];
 for(let i=0;i<b64.length;i+=800)pieces.push(b64.slice(i,i+800));
 const begin=await jsonp({op:'begin',id,baseVersion:String(etag??'0'),parts:String(pieces.length),updatedAt,writeId});
 if(begin.error)fail(begin.error==='denied'?'That code was refused.':begin.error);
 if(begin.conflict)fail('This document changed on another device. Reload before editing again.',409);
 for(let i=0;i<pieces.length;i++){
  const chunk=await jsonp({op:'chunk',writeId,i:String(i),data:pieces[i]});
  if(chunk.error)fail(chunk.error);
 }
 const done=await jsonp({op:'commit',writeId});
 if(done.error)fail(done.error);
 if(done.conflict)fail('This document changed on another device. Reload before editing again.',409);
 writeBackup(id,edits,updatedAt);
 return {etag:String(done.version)};
}
export {boot};
