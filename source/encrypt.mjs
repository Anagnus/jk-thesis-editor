import fs from 'node:fs/promises';
import path from 'node:path';
import {createCipheriv, randomBytes} from 'node:crypto';
const root=path.resolve('..');
const keyFile=path.join(root,'.key');
let key;
try{key=Buffer.from(await fs.readFile(keyFile));}catch{key=randomBytes(32);await fs.writeFile(keyFile,key,{mode:0o600});}
if(key.length!==32)throw new Error('Bad key file');
const secret=(await fs.readFile(path.join(root,'gas/.secret'),'utf8')).trim();
const scriptUrl=(process.env.SCRIPT_URL||'').trim();
if(!secret||!scriptUrl.startsWith('https://script.google.com/macros/s/'))throw new Error('SCRIPT_URL and the gas secret are required');
function encrypt(data){
 const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv);
 const body=Buffer.concat([c.update(data),c.final(),c.getAuthTag()]);
 return Buffer.concat([iv,body]);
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
const link='https://anagnus.github.io/jk-thesis-editor/?k='+key.toString('base64url');
await fs.writeFile('/home/fresh/Desktop/thesis-editor-link.txt',link+'\n',{mode:0o600});
console.log('LINK_WRITTEN');
