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
export async function loadOriginal(id){
 const status=document.getElementById('status');
 const first=await jsonp({op:'pdf',id,i:'0'});
 if(first.error)fail(first.error==='denied'?'That code was refused.':'The PDF could not be downloaded.');
 const parts=Number(first.parts)||0;
 if(!parts||!first.b64)fail('The PDF could not be downloaded.');
 const chunks=new Array(parts);
 chunks[0]=b64ToBytes(first.b64);
 let done=1;
 if(status)status.textContent='Opening the PDF… '+done+'/'+parts;
 const pending=[];
 for(let i=1;i<parts;i++)pending.push(i);
 async function worker(){
  while(pending.length){
   const i=pending.shift();
   const data=await jsonp({op:'pdf',id,i:String(i)});
   if(data.error||!data.b64)fail('The PDF could not be downloaded.');
   chunks[i]=b64ToBytes(data.b64);
   done++;
   if(status)status.textContent='Opening the PDF… '+done+'/'+parts;
  }
 }
 await Promise.all([worker(),worker(),worker()]);
 let n=0;for(const c of chunks)n+=c.length;
 const out=new Uint8Array(n);let w=0;
 for(const c of chunks){out.set(c,w);w+=c.length;}
 if(out[0]!==0x25||out[1]!==0x50||out[2]!==0x44||out[3]!==0x46)fail('The downloaded file is not a PDF.');
 return out;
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
