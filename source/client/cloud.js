import {gcm} from '@noble/ciphers/aes.js';
let vault,rawKey;
const enc=new TextEncoder(),dec=new TextDecoder();
function fail(message,status){const e=new Error(message);e.status=status;throw e;}
function keyToken(){
 const hash=(location.hash||'').match(/(?:^#|[&#])k=([A-Za-z0-9_-]+)/);
 const query=new URLSearchParams(location.search).get('k')||'';
 let stored='';
 try{stored=localStorage.getItem('thesis-link-key')||'';}catch{}
 const token=(hash&&hash[1])||query||stored;
 if(!/^[A-Za-z0-9_-]{20,128}$/.test(token))fail('The phone opened this page without its key. Use the private link again.');
 try{localStorage.setItem('thesis-link-key',token);}catch{}
 if(!hash){
  const params=new URLSearchParams(location.search);
  params.delete('k');
  const qs=params.toString();
  history.replaceState(null,'',location.pathname+(qs?'?'+qs:'')+'#k='+token);
 }
 return token;
}
function keyFromHash(){
 const b64=keyToken().replace(/-/g,'+').replace(/_/g,'/');
 const pad=b64.length%4===0?'':'='.repeat(4-b64.length%4);
 const bin=atob(b64+pad);const raw=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)raw[i]=bin.charCodeAt(i);
 if(raw.length!==32)fail('This private link is incomplete.');
 return raw;
}
async function decryptBytes(buf){
 const bytes=buf instanceof ArrayBuffer?new Uint8Array(buf):buf;
 if(bytes.length<12+16)fail('A saved file is incomplete.');
 await new Promise(r=>setTimeout(r,0));
 try{return gcm(rawKey,bytes.subarray(0,12)).decrypt(bytes.subarray(12));}
 catch{fail('This private link does not open these files.');}
}
async function boot(){
 rawKey=keyFromHash();
 const res=await fetch('vault.enc',{cache:'no-store'});
 if(!res.ok)fail('The editor safe could not be opened.');
 vault=JSON.parse(dec.decode(await decryptBytes(await res.arrayBuffer())));
 if(!vault.scriptUrl||!vault.secret)fail('Cloud saving is not set up yet.');
}
function backupKey(id){return 'thesis-edits:'+id;}
function readBackup(id){try{return JSON.parse(localStorage.getItem(backupKey(id))||'null');}catch{return null;}}
function writeBackup(id,edits,updatedAt){try{localStorage.setItem(backupKey(id),JSON.stringify({edits,updatedAt}));}catch{}}
function jsonp(params){
 return new Promise((resolve,reject)=>{
  const cb='thesis_cb_'+Math.random().toString(36).slice(2);
  const s=document.createElement('script');
  const timer=setTimeout(()=>{cleanup();reject(new Error('The cloud did not answer.'));},25000);
  function cleanup(){clearTimeout(timer);try{delete window[cb];}catch{}s.remove();}
  window[cb]=data=>{cleanup();resolve(data);};
  s.onerror=()=>{cleanup();reject(new Error('The cloud could not be reached.'));};
  const q=new URLSearchParams();
  for(const [k,v] of Object.entries(params))q.set(k,v==null?'':String(v));
  q.set('secret',vault.secret);
  q.set('callback',cb);
  q.set('_',String(Date.now())+Math.random().toString(36).slice(2));
  s.src=vault.scriptUrl+'?'+q.toString();
  document.head.appendChild(s);
 });
}
function bytesToB64(bytes){
 let s='';
 const chunk=0x8000;
 for(let i=0;i<bytes.length;i+=chunk)s+=String.fromCharCode.apply(null,bytes.subarray(i,i+chunk));
 return btoa(s);
}
export async function loadOriginal(id){
 const res=await fetch('docs/'+id+'.enc');
 if(!res.ok)fail('The original PDF could not be loaded.');
 return decryptBytes(await res.arrayBuffer());
}
export async function loadEdits(id){
 const data=await jsonp({op:'load',id});
 if(data.error)fail(data.error==='denied'?'The cloud refused this link.':data.error);
 const cloud={edits:data.edits||[],etag:String(data.version||0),updatedAt:data.updatedAt||null};
 const local=readBackup(id);
 if(local&&Array.isArray(local.edits)&&local.updatedAt&&(!cloud.updatedAt||local.updatedAt>cloud.updatedAt))return {...cloud,edits:local.edits,pending:true};
 return cloud;
}
export async function saveEdits(id,edits,etag){
 const updatedAt=new Date().toISOString(),writeId=crypto.randomUUID();
 writeBackup(id,edits,updatedAt);
 const b64=bytesToB64(enc.encode(JSON.stringify(edits)));
 const parts=[];
 for(let i=0;i<b64.length;i+=800)parts.push(b64.slice(i,i+800));
 const begin=await jsonp({op:'begin',id,baseVersion:String(etag??'0'),parts:String(parts.length),updatedAt,writeId});
 if(begin.error)fail(begin.error==='denied'?'The cloud refused this link.':begin.error);
 if(begin.conflict)fail('This document changed on another device. Reload before editing again.',409);
 for(let i=0;i<parts.length;i++){
  const chunk=await jsonp({op:'chunk',writeId,i:String(i),data:parts[i]});
  if(chunk.error)fail(chunk.error);
 }
 const done=await jsonp({op:'commit',writeId});
 if(done.error)fail(done.error);
 if(done.conflict)fail('This document changed on another device. Reload before editing again.',409);
 writeBackup(id,edits,updatedAt);
 return {etag:String(done.version)};
}
export {boot};
