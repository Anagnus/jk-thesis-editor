import {open,groups,render,wrapText,exportPDF,fontFile} from './pdf-engine.js';
import {boot,loadOriginal,loadEdits,saveEdits} from './cloud.js';
const $=id=>document.getElementById(id);let id,original,doc,page=0,scale=1,manualScale=null,edits=[],etag='"initial"',selection=null,undoStack=[],saveTimer,saving=false,dirty=false,conflict=false,mode='edit',renderGeneration=0;
const cache=new Map(),fontCache=new Map();
const status=t=>{$('status').textContent=t;};
function notice(t){$('notice').hidden=!t;$('notice').textContent=t;}
const clone=x=>JSON.parse(JSON.stringify(x));
async function loadFont(name){if(!fontCache.has(name))fontCache.set(name,fetch(new URL('fonts/'+name,import.meta.url)).then(r=>{if(!r.ok)throw Error('Could not load a font');return r.arrayBuffer()}));return fontCache.get(name);}
const measureCanvas=document.createElement('canvas'),mc=measureCanvas.getContext('2d');
function layout(e){mc.font=`${e.size}px ${e.font||'LM'}`;return wrapText(e.text,e.rect[2]-e.rect[0],e.size,t=>mc.measureText(t).width);}
function snapshot(){undoStack.push(clone(edits));if(undoStack.length>60)undoStack.shift();$('undo').disabled=false;}
function pending(){dirty=true;status('Saving to cloud…');clearTimeout(saveTimer);saveTimer=setTimeout(save,850);}
async function save(){
 clearTimeout(saveTimer);if(saving){await new Promise(r=>setTimeout(r,150));return save();}if(!dirty)return !conflict;if(conflict)return false;
 saving=true;const sent=JSON.stringify(edits);try{
  const r=await saveEdits(id,JSON.parse(sent),etag);
  etag=r.etag;dirty=JSON.stringify(edits)!==sent;status(dirty?'Saving to cloud…':'Saved to cloud');notice('');return true;
 }catch(e){if(e.status===409)conflict=true;status('Not saved');notice(e.message+' Your changes remain on this screen. Download the PDF before reloading.');return false;}finally{saving=false;if(dirty&&!conflict){clearTimeout(saveTimer);saveTimer=setTimeout(save,6000);}}
}
function showFile(file,data){
 edits=data?data.edits||[]:[];if(data)etag=data.etag;original=file;if(doc)doc.destroy();doc=open(original);
 $('total').textContent='/ '+doc.countPages();$('pageNumber').max=doc.countPages();$('original').href=URL.createObjectURL(new Blob([original],{type:'application/pdf'}));$('original').download=id+'_original.pdf';$('download').disabled=false;
 status(edits.length?'Saved to cloud':'Original · ready to edit');const keep=new URLSearchParams(location.search);keep.set('document',id);history.replaceState(null,'',location.pathname+'?'+keep.toString()+location.hash);
}
async function loadDocument(next){
 if(doc){finish();if(dirty&&!(await save())){$('document').value=id;return;}}
 id=next;page=0;selection=null;undoStack=[];cache.clear();conflict=false;dirty=false;$('undo').disabled=true;$('loading').hidden=false;$('paper').style.display='none';$('download').disabled=true;notice('');status('Loading cloud document…');
 const requested=id;
 try{
  const editsPromise=loadEdits(requested).then(d=>({ok:d})).catch(e=>({error:e}));
  const file=await loadOriginal(requested);
  if(id!==requested)return;
  let early=null;editsPromise.then(v=>{early=v;});
  await Promise.resolve();
  const data=early&&early.ok?early.ok:null;
  showFile(file,data);$('loading').hidden=true;await draw();if(data&&data.pending)pending();
  if(!data){
   const late=await editsPromise;
   if(id!==requested||dirty)return;
   if(late.error){notice(late.error.message);return;}
   if(!(late.ok.edits||[]).length){etag=late.ok.etag;if(late.ok.pending)pending();return;}
   cache.clear();showFile(file,late.ok);await draw();if(late.ok.pending)pending();
  }
 }catch(e){if(id===requested){notice(e.message);status('Could not open');}}finally{if(id===requested)$('loading').hidden=true;}
}
async function draw(){
 if(!doc)return;const generation=++renderGeneration;const p=doc.loadPage(page),bounds=p.getBounds();p.destroy();scale=manualScale||Math.min(1.45,Math.max(.35,($('viewport').clientWidth-30)/bounds[2]));
 const width=bounds[2]*scale,height=bounds[3]*scale;$('paper').style.cssText=`width:${width}px;height:${height}px;display:block`;await new Promise(requestAnimationFrame);if(generation!==renderGeneration)return;
 const ratio=Math.min(window.devicePixelRatio||1,2),pix=render(doc,page,scale*ratio),canvas=$('pageCanvas');canvas.width=pix.width;canvas.height=pix.height;canvas.getContext('2d').putImageData(new ImageData(pix.pixels,pix.width,pix.height),0,0);
 if(!cache.has(page))cache.set(page,groups(doc,page));paint();$('pageNumber').value=page+1;$('prev').disabled=page===0;$('next').disabled=page===doc.countPages()-1;
}
function position(el,rect){el.style.left=rect[0]*scale+'px';el.style.top=rect[1]*scale+'px';el.style.width=(rect[2]-rect[0])*scale+'px';el.style.height=(rect[3]-rect[1])*scale+'px';}
let copyEditTimer;
function paint(){
 const layer=$('textLayer');layer.replaceChildren();
 for(const e of edits.filter(e=>e.page===page)){
  for(const r of e.erase){const white=document.createElement('div');white.className='newText';position(white,r);layer.append(white);}
  const text=document.createElement('div');text.className='newText';const ls=layout(e);const rect=[...e.rect];rect[3]=Math.max(rect[3],rect[1]+ls.length*(e.lineHeight||e.size*1.45));position(text,rect);text.style.fontFamily=e.font||'LM';text.style.fontSize=e.size*scale+'px';text.style.lineHeight=(e.lineHeight||e.size*1.45)*scale+'px';text.textContent=ls.join('\n');layer.append(text);
 }
 const all=[...(cache.get(page)||[]),...edits.filter(e=>e.page===page&&e.id.startsWith('new-'))];
 for(const base of all){const e=edits.find(x=>x.id===base.id)||base;const hit=document.createElement('div');hit.className='textHit'+(selection?.id===e.id?' selected':'');hit.dataset.editId=e.id;let rect=[...e.rect];rect[3]=Math.max(rect[3],rect[1]+e.size*1.15);position(hit,rect);hit.textContent=e.text+'\n';hit.style.fontFamily=e.font||'LM';hit.style.fontSize=e.size*scale+'px';hit.style.lineHeight=((rect[3]-rect[1])*scale)+'px';hit.addEventListener('pointerdown',ev=>{hit._down=true;hit._x=ev.clientX;hit._y=ev.clientY;hit._sel=window.getSelection().toString();});hit.addEventListener('dblclick',()=>clearTimeout(copyEditTimer));hit.addEventListener('click',ev=>{ev.stopPropagation();if(mode==='add')return;const moved=hit._down&&Math.hypot(ev.clientX-hit._x,ev.clientY-hit._y)>5;const before=hit._sel||'';hit._down=false;if(moved)return;clearTimeout(copyEditTimer);copyEditTimer=setTimeout(()=>{const now=window.getSelection().toString();if(now&&now!==before)return;begin(e);},300);});layer.append(hit);const target=(rect[2]-rect[0])*scale;if(hit.scrollWidth>target+1){hit.style.transformOrigin='left top';hit.style.transform=`scaleX(${target/hit.scrollWidth})`;}}
}
function begin(e){
 finish();snapshot();selection={...clone(e),before:clone(edits)};if(window.innerWidth<700&&scale<1.2){manualScale=1.35;draw().then(showEditor);}else showEditor();
}
function showEditor(){if(!selection)return;const editor=$('inlineEditor');editor.value=selection.text;editor.hidden=false;$('fontSize').value=selection.size;$('editbar').hidden=false;updateEditorStyle();editor.focus({preventScroll:true});editor.scrollIntoView({block:'center',inline:'center',behavior:'smooth'});paint();}
function updateEditorStyle(){const e=selection;if(!e)return;const ed=$('inlineEditor');let r=[...e.rect];r[3]=Math.max(r[3],r[1]+e.size*1.45);position(ed,r);ed.style.fontFamily=e.font||'LM';ed.style.fontSize=e.size*scale+'px';ed.style.lineHeight=(e.lineHeight||e.size*1.45)*scale+'px';ed.style.height=Math.max((r[3]-r[1])*scale,ed.scrollHeight+3)+'px';const needed=layout(e).length*(e.lineHeight||e.size*1.45);$('fitHint').textContent=needed>(e.rect[3]-e.rect[1])+e.size*.5?'This text is longer than its original area. Shorten it or reduce Size to avoid covering the next paragraph.':'';}
function changed(){if(!selection)return;selection.text=$('inlineEditor').value;selection.size=Math.max(4,Math.min(72,Number($('fontSize').value)||12));selection.lineHeight=selection.size*1.45;const e=clone(selection);delete e.before;const i=edits.findIndex(x=>x.id===e.id);if(i<0)edits.push(e);else edits[i]=e;updateEditorStyle();paint();pending();}
function finish(){if(!selection)return;selection=null;$('inlineEditor').hidden=true;$('editbar').hidden=true;paint();}
$('inlineEditor').addEventListener('input',changed);$('fontSize').addEventListener('input',changed);
$('apply').onclick=()=>{finish();save()};$('cancel').onclick=()=>{if(!selection)return;edits=selection.before;undoStack.pop();finish();pending();$('undo').disabled=!undoStack.length;};
$('undo').onclick=()=>{finish();if(undoStack.length){edits=undoStack.pop();paint();pending();}$('undo').disabled=!undoStack.length;};
function setMode(m){finish();mode=m;$('editMode').classList.toggle('active',m==='edit');$('addText').classList.toggle('active',m==='add');notice(m==='add'?'Tap a place on the page to add text.':'');}
$('editMode').onclick=()=>setMode('edit');$('addText').onclick=()=>setMode('add');
$('textLayer').onclick=ev=>{
 if(!doc)return;
 if(mode==='add'){const r=$('paper').getBoundingClientRect();const x=Math.max(0,(ev.clientX-r.left)/scale),y=Math.max(0,(ev.clientY-r.top)/scale);setMode('edit');begin({id:'new-'+crypto.randomUUID(),page,text:'',rect:[x,y,Math.min(570,x+230),y+35],erase:[],size:12,font:'LM',lineHeight:17.4});return;}
 if(ev.target.closest('.textHit')||selection)return;
 let best=null,bestD=36;
 for(const hit of $('textLayer').querySelectorAll('.textHit')){const b=hit.getBoundingClientRect();const cx=Math.min(Math.max(ev.clientX,b.left),b.right),cy=Math.min(Math.max(ev.clientY,b.top),b.bottom);const d=Math.hypot(ev.clientX-cx,ev.clientY-cy);if(d<bestD){best=hit;bestD=d;}}
 if(best)best.click();
};
async function go(n){finish();page=Math.max(0,Math.min(doc.countPages()-1,n));await draw();$('viewport').scrollTop=0;}
$('prev').onclick=()=>go(page-1);$('next').onclick=()=>go(page+1);$('pageNumber').onchange=()=>go(Number($('pageNumber').value)-1);
$('zoomIn').onclick=()=>{finish();manualScale=Math.min(3,scale+.25);draw()};$('zoomOut').onclick=()=>{finish();manualScale=Math.max(.35,scale-.25);draw()};$('fit').onclick=()=>{finish();manualScale=null;draw()};
$('document').onchange=()=>loadDocument($('document').value);
$('reload').onclick=async()=>{finish();if(dirty&&!await save())return;const keep=page;await loadDocument(id);await go(keep);};
$('download').onclick=async()=>{finish();$('download').disabled=true;status('Preparing edited PDF…');try{await save();const bytes=await exportPDF(original,edits,loadFont);const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));const a=document.createElement('a');a.href=url;a.download=id+'_edited.pdf';a.click();setTimeout(()=>URL.revokeObjectURL(url),120000);status(dirty?'PDF downloaded · cloud save pending':'PDF downloaded · saved to cloud');}catch(e){notice('PDF export failed: '+e.message);status('Export failed');}finally{$('download').disabled=false;}};
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden'&&dirty)save();});
let resizeTimer;window.addEventListener('resize',()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(()=>{if(!selection)draw()},250)});
await Promise.all(['LM','LMB','LMI','LMS','LMSB'].map(f=>document.fonts.load(`12px ${f}`)));
let opened=false;
try{await boot();opened=true;}catch(e){$('loading').hidden=true;const gate=document.getElementById('gate');if(gate&&e.message==='Enter the 12-digit code.'){gate.hidden=false;gate.style.display='flex';}notice(e.message);status('Could not open');}
if(opened){const requested=new URLSearchParams(location.search).get('document');if([...$('document').options].some(o=>o.value===requested))$('document').value=requested;loadDocument($('document').value);}
