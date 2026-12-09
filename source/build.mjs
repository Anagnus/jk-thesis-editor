import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import {createDecipheriv} from 'node:crypto';
import {build} from 'esbuild';
const root=path.resolve('..');
function decryptRaw(key,data){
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
const scriptUrl=JSON.parse(decryptRaw(fsSync.readFileSync(path.join(root,'.key')),fsSync.readFileSync(path.join(root,'vault.enc'))).toString()).scriptUrl;
if(!scriptUrl.startsWith('https://script.google.com/macros/s/'))throw new Error('missing script');
function mupdfPlugin(){return {name:'mupdf-local',setup(b){b.onResolve({filter:/^mupdf$/},()=>({path:'./vendor/mupdf.js',external:true}));}};}
await fs.mkdir(path.join(root,'vendor'),{recursive:true});
await fs.copyFile('client/style.css',path.join(root,'style.css'));
await fs.copyFile('client/index.html',path.join(root,'index.html'));
await fs.writeFile(path.join(root,'index.html'),'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><meta name="robots" content="noindex"><title>Thesis · PDF editor</title><script>location.replace("go/");</script></head><body><p><a href="go/">Open the thesis editor</a></p></body></html>\n');
await fs.mkdir(path.join(root,'open'),{recursive:true});
await fs.copyFile('client/open.html',path.join(root,'open/index.html'));
await fs.mkdir(path.join(root,'go'),{recursive:true});
await fs.copyFile('client/open.html',path.join(root,'go/index.html'));
await fs.cp('public/fonts',path.join(root,'fonts'),{recursive:true});
for(const f of ['mupdf.js','mupdf-wasm.js','mupdf-wasm.wasm'])await fs.copyFile('node_modules/mupdf/dist/'+f,path.join(root,'vendor',f));
await build({entryPoints:['client/app.js'],outfile:path.join(root,'app.js'),bundle:true,format:'esm',target:'es2022',minify:true,plugins:[mupdfPlugin()]});
const openSource=(await fs.readFile('client/cloud-open.js','utf8')).replaceAll('__SCRIPT_URL__',scriptUrl);
const injected=path.resolve('client/cloud-open.bundle.js');
await fs.writeFile(injected,openSource);
try{
 await build({entryPoints:['client/app.js'],outfile:path.join(root,'open-app.js'),bundle:true,format:'esm',target:'es2022',minify:true,plugins:[{name:'open-cloud',setup(b){b.onResolve({filter:/^\.\/cloud\.js$/},()=>({path:injected}));}},mupdfPlugin()]});
}finally{await fs.rm(injected,{force:true});}
await fs.writeFile(path.join(root,'.nojekyll'),'');
console.log('Built editor.');
