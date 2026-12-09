import fs from 'node:fs/promises';
import path from 'node:path';
import {createCipheriv, createDecipheriv, randomBytes} from 'node:crypto';
const root=path.resolve('..');
const keyFile=path.join(root,'.key');
let key;
try{key=Buffer.from(await fs.readFile(keyFile));}catch{key=randomBytes(32);await fs.writeFile(keyFile,key,{mode:0o600});}
if(key.length!==32)throw new Error('Bad key file');
const secret=(await fs.readFile(path.join(root,'gas/.secret'),'utf8')).trim();
function decryptRaw(data){
 if(data.subarray(0,4).toString()==='TENC'&&data[4]===1){
  const parts=[];let o=5;
  while(o<data.length){
   const iv=data.subarray(o,o+12);o+=12;
   const len=data.readUInt32BE(o);o+=4;
   const body=data.subarray(o,o+len);o+=len;
   const c=createDecipheriv('aes-256-gcm',key,iv);
   c.setAuthTag(body.subarray(body.length-16));
   parts.push(Buffer.concat([c.update(body.subarray(0,body.length-16)),c.final()]));
  }
  return Buffer.concat(parts);
 }
 const iv=data.subarray(0,12),body=data.subarray(12);
 const c=createDecipheriv('aes-256-gcm',key,iv);
 c.setAuthTag(body.subarray(body.length-16));
 return Buffer.concat([c.update(body.subarray(0,body.length-16)),c.final()]);
}
let scriptUrl=(process.env.SCRIPT_URL||'').trim();
if(!scriptUrl)scriptUrl=JSON.parse(decryptRaw(await fs.readFile(path.join(root,'vault.enc'))).toString()).scriptUrl;
if(!secret||!scriptUrl.startsWith('https://script.google.com/macros/s/'))throw new Error('SCRIPT_URL and the gas secret are required');
const CHUNK=256*1024;
function encrypt(data){
 const parts=[Buffer.from('TENC'),Buffer.from([1])];
 for(let off=0;off<data.length||off===0;off+=CHUNK){
  const slice=data.subarray(off,Math.min(data.length,off+CHUNK));
  const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv);
  const body=Buffer.concat([c.update(slice),c.final(),c.getAuthTag()]);
  const len=Buffer.alloc(4);len.writeUInt32BE(body.length);
  parts.push(iv,len,body);
  if(data.length===0)break;
 }
 return Buffer.concat(parts);
}
const names=['Bakalarska_prace_CZ','Bakalarska_prace_EN','Semestralni_prace_CZ','Semestralni_prace_EN'];
await fs.mkdir(path.join(root,'docs'),{recursive:true});
for(const name of names){
 const pdf=await fs.readFile(path.join('public/originals',name+'.pdf'));
 await fs.writeFile(path.join(root,'docs',name+'.enc'),encrypt(pdf));
 console.log(name,pdf.length);
}
const vault={scriptUrl,secret};
await fs.writeFile(path.join(root,'vault.enc'),encrypt(Buffer.from(JSON.stringify(vault))));
const link='https://anagnus.github.io/jk-thesis-editor/?k='+key.toString('hex');
await fs.writeFile('/home/fresh/Desktop/thesis-editor-link.txt',link+'\n',{mode:0o600});
console.log('LINK_WRITTEN');
