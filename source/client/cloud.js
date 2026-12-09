import {gcm} from '@noble/ciphers/aes.js';
let vault,rawKey,subtleKey;
const enc=new TextEncoder(),dec=new TextDecoder();
const STORE='thesis-link-key';
function fail(message,status){const e=new Error(message);e.status=status;throw e;}
function tagFail(){const e=new Error('tag');e.tag=true;throw e;}
function remember(token){
 try{localStorage.setItem(STORE,token);}catch{}
 try{sessionStorage.setItem(STORE,token);}catch{}
 try{window.__thesisKey=token;}catch{}
}
function addToken(list,token){
 if(token&&/^[A-Za-z0-9_-]{20,128}$/.test(token)&&!list.includes(token))list.push(token);
}
function keyCandidates(){
 const list=[];
 addToken(list,new URLSearchParams(location.search).get('k')||'');
 try{addToken(list,window.__thesisKey||'');}catch{}
 try{addToken(list,sessionStorage.getItem(STORE)||'');}catch{}
 try{addToken(list,localStorage.getItem(STORE)||'');}catch{}
 const hash=(location.hash||'').match(/(?:^#|[&#])k=([A-Za-z0-9_-]+)/);
 if(hash)addToken(list,hash[1]);
 return list;
}
function decodeToken(token){
 try{
  if(/^[0-9a-fA-F]{64}$/.test(token)){
   const raw=new Uint8Array(32);
   for(let i=0;i<32;i++)raw[i]=parseInt(token.slice(i*2,i*2+2),16);
   return raw;
  }
  const b64=token.replace(/-/g,'+').replace(/_/g,'/');
  const pad=b64.length%4===0?'':'='.repeat(4-b64.length%4);
  const bin=atob(b64+pad);
  if(bin.length!==32)return null;
  const raw=new Uint8Array(32);
  for(let i=0;i<32;i++)raw[i]=bin.charCodeAt(i)&255;
  return raw;
 }catch{return null;}
}
async function subtleDecrypt(key,iv,data){
 const subtle=globalThis.crypto&&crypto.subtle;
 if(!subtle)tagFail();
 if(!subtleKey||subtleKey.raw!==key){
  subtleKey={raw:key,key:await subtle.importKey('raw',key.slice(),{name:'AES-GCM'},false,['decrypt'])};
 }
 const buf=await subtle.decrypt({name:'AES-GCM',iv:iv.slice()},subtleKey.key,data.slice());
 return new Uint8Array(buf);
}
async function decryptOne(iv,body){
 const nonce=iv.slice(),data=body.slice();
 try{return gcm(rawKey,nonce).decrypt(data);}
 catch{
  try{return await subtleDecrypt(rawKey,nonce,data);}
  catch{tagFail();}
 }
}
async function decryptChunked(bytes){
 const parts=[];
 let o=5;
 while(o<bytes.length){
  if(o+16>bytes.length)fail('A saved file is incomplete.');
  const iv=bytes.subarray(o,o+12);o+=12;
  const len=new DataView(bytes.buffer,bytes.byteOffset+o,4).getUint32(0);o+=4;
  if(len<16||o+len>bytes.length)fail('A saved file is incomplete.');
  const body=bytes.subarray(o,o+len);o+=len;
  parts.push(await decryptOne(iv,body));
  await new Promise(r=>setTimeout(r,0));
 }
 let n=0;for(const p of parts)n+=p.length;
 const out=new Uint8Array(n);let w=0;
 for(const p of parts){out.set(p,w);w+=p.length;}
 return out;
}
async function decryptBytes(buf){
 const bytes=buf instanceof ArrayBuffer?new Uint8Array(buf):buf;
 if(bytes.length>=5&&bytes[0]===0x54&&bytes[1]===0x45&&bytes[2]===0x4e&&bytes[3]===0x43&&bytes[4]===1)return decryptChunked(bytes);
 if(bytes.length<28)fail('A saved file is incomplete.');
 return decryptOne(bytes.subarray(0,12),bytes.subarray(12));
}
async function boot(){
 const res=await fetch('vault.enc?v=7',{cache:'no-store'});
 if(!res.ok)fail('The editor safe could not be opened.');
 const bytes=new Uint8Array(await res.arrayBuffer());
 const tokens=keyCandidates();
 if(!tokens.length)fail('The phone opened this page without its key. Use the private link again.');
 for(const token of tokens){
  const key=decodeToken(token);
  if(!key)continue;
  rawKey=key;subtleKey=null;
  try{
   vault=JSON.parse(dec.decode(await decryptBytes(bytes)));
   if(!vault.scriptUrl||!vault.secret)fail('Cloud saving is not set up yet.');
   remember(token);
   return;
  }catch(e){if(!e.tag)throw e;}
 }
 fail('This private link does not open these files.');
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
 const res=await fetch('docs/'+id+'.enc?v=7',{cache:'no-store'});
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
