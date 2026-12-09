import mupdf from 'mupdf';
import { PDFDocument, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
export const fontFile={LM:'regular.ttf',LMB:'bold.ttf',LMI:'italic.ttf',LMS:'sans.ttf',LMSB:'sans-bold.ttf',fallback:'fallback.ttf'};
export function open(bytes){return mupdf.Document.openDocument(bytes,'application/pdf');}
function sameRow(row,line){
 const cy=line.bbox.y+Math.min(line.bbox.h,line.font.size)/2;
 if(Math.abs(row.cy-cy)>Math.max(3,line.font.size*0.45))return false;
 if(row.fontName!==line.font.name||Math.abs(row.size-line.font.size)>0.6)return false;
 const gap=Math.min(...row.parts.map(p=>{
  const left=line.bbox.x,right=line.bbox.x+line.bbox.w,pl=p.bbox.x,pr=p.bbox.x+p.bbox.w;
  if(left>=pr)return left-pr;if(pl>=right)return pl-right;return 0;
 }));
 return gap<24;
}
export function groups(doc,pageIndex){
 const page=doc.loadPage(pageIndex), st=page.toStructuredText('preserve-whitespace'), data=JSON.parse(st.asJSON()),out=[];
 for(const block of data.blocks){if(block.type!=='text')continue;const rows=[];
  for(const line of block.lines){const raw=(line.text||'').replace(/\s+/g,' ').trim();if(!raw)continue;let row=rows.find(r=>sameRow(r,line));
   if(!row){row={cy:line.bbox.y+Math.min(line.bbox.h,line.font.size)/2,fontName:line.font.name,size:line.font.size,parts:[]};rows.push(row);}
   row.parts.push(line);row.cy=row.parts.reduce((s,p)=>s+p.bbox.y+Math.min(p.bbox.h,p.font.size)/2,0)/row.parts.length;}
  for(const row of rows){row.parts.sort((a,b)=>a.bbox.x-b.bbox.x);let text='';
   for(const part of row.parts){const t=part.text.replace(/\s+/g,' ').trim();if(!t)continue;if(text.endsWith('-')&&/^\p{Ll}/u.test(t))text=text.slice(0,-1)+t;else text+=(text?' ':'')+t;}
   if(!text)continue;const x=Math.min(...row.parts.map(p=>p.bbox.x)),right=Math.max(...row.parts.map(p=>p.bbox.x+p.bbox.w)),glyphTop=Math.min(...row.parts.map(p=>p.bbox.y));
   const padTop=row.size*0.5, textH=row.size*1.28;
   const n=row.fontName;const font=/Sans|Vafle/i.test(n)?(/Bold/i.test(n)?'LMSB':'LMS'):(/Bold/i.test(n)?'LMB':/Italic|Slant/i.test(n)?'LMI':'LM');
   const rect=[Math.max(0,x-1),glyphTop,Math.min(575,right+2),glyphTop+textH];
   const erase=[rect[0],Math.max(0,glyphTop-padTop),rect[2],glyphTop+textH];
   out.push({id:`p${pageIndex}-g${out.length}`,page:pageIndex,text,rect,erase:[erase],size:row.size,font,lineHeight:textH});
  }
 }st.destroy();page.destroy();return out;
}
export function render(doc,index,scale){const page=doc.loadPage(index);const pix=page.toPixmap(mupdf.Matrix.scale(scale,scale),mupdf.ColorSpace.DeviceRGB,true);const result={width:pix.getWidth(),height:pix.getHeight(),pixels:new Uint8ClampedArray(pix.getPixels())};pix.destroy();page.destroy();return result;}
export function wrapText(text,width,size,measure){
 const result=[];
 for(const para of text.split('\n')){
  if(!para){result.push('');continue;}let line='';for(const word of para.split(/\s+/)){
   if(!line){line=word;}else if(measure(line+' '+word,size)<=width){line+=' '+word;}else{result.push(line);line=word;}
   while(line&&measure(line,size)>width){let end=1;while(end<line.length&&measure(line.slice(0,end+1),size)<=width)end++;result.push(line.slice(0,end));line=line.slice(end);}
  }if(line)result.push(line);
 }return result;
}
export async function exportPDF(original,edits,loadFont){
 if(!edits.length)return new Uint8Array(original);
 const doc=open(original);const pages=new Map();
 for(const e of edits){if(!pages.has(e.page))pages.set(e.page,doc.loadPage(e.page));for(const r of e.erase){const a=pages.get(e.page).createAnnotation('Redact');a.setRect(r);a.destroy();}}
 for(const page of pages.values()){page.applyRedactions(false,0,0);page.destroy();}
 const buf=doc.saveToBuffer('garbage=4,compress');const cleaned=new Uint8Array(buf.asUint8Array());buf.destroy();doc.destroy();
 const pdf=await PDFDocument.load(cleaned);pdf.registerFontkit(fontkit);const fonts={};
 const getFont=async(name)=>{if(!fonts[name])fonts[name]=await pdf.embedFont(await loadFont(fontFile[name]||fontFile.LM),{subset:true});return fonts[name];};
 for(const e of edits){if(!e.text)continue;let font=await getFont(e.font||'LM');try{font.encodeText(e.text)}catch{font=await getFont('fallback');}
  const lines=wrapText(e.text,e.rect[2]-e.rect[0],e.size,(t,s)=>font.widthOfTextAtSize(t,s));const page=pdf.getPage(e.page);const h=page.getHeight();let y=h-e.rect[1]-e.size*.85;
  for(const line of lines){if(line)page.drawText(line,{x:e.rect[0],y,size:e.size,font,color:rgb(0,0,0)});y-=e.lineHeight||e.size*1.45;}
 }
 return await pdf.save();
}
