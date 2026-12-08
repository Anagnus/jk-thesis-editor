import mupdf from 'mupdf';
import { PDFDocument, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
export const fontFile={LM:'regular.ttf',LMB:'bold.ttf',LMI:'italic.ttf',LMS:'sans.ttf',LMSB:'sans-bold.ttf',fallback:'fallback.ttf'};
export function open(bytes){return mupdf.Document.openDocument(bytes,'application/pdf');}
export function groups(doc,pageIndex){
 const page=doc.loadPage(pageIndex), st=page.toStructuredText('preserve-whitespace'), data=JSON.parse(st.asJSON()),out=[];
 for(const block of data.blocks){if(block.type!=='text')continue;let current=[];const maxW=Math.max(...block.lines.map(l=>l.bbox.w));
  const flush=()=>{if(!current.length)return;const first=current[0];const x=Math.min(...current.map(l=>l.bbox.x)),y=Math.min(...current.map(l=>l.bbox.y)),right=Math.max(...current.map(l=>l.bbox.x+l.bbox.w)),bottom=Math.max(...current.map(l=>l.bbox.y+l.bbox.h));
   let text='';for(let i=0;i<current.length;i++){const t=current[i].text;if(i&&text.endsWith('-')&&/^\p{Ll}/u.test(t))text=text.slice(0,-1)+t;else text+=(i?' ':'')+t;}
   const n=first.font.name;const font=/Sans|Vafle/i.test(n)?(/Bold/i.test(n)?'LMSB':'LMS'):(/Bold/i.test(n)?'LMB':/Italic|Slant/i.test(n)?'LMI':'LM');
   out.push({id:`p${pageIndex}-g${out.length}`,page:pageIndex,text,rect:[x,y,Math.min(570,right+2),bottom+2],erase:current.map(l=>[Math.max(0,l.bbox.x-.4),Math.max(0,l.bbox.y-.4),l.bbox.x+l.bbox.w+.4,l.bbox.y+l.bbox.h+.4]),size:first.font.size,font,lineHeight:current.length>1?Math.max(first.font.size*1.15,(current[1].y-first.y)):first.font.size*1.35});current=[];};
  for(const l of block.lines){const prev=current.at(-1);if(prev&&(Math.abs(l.y-prev.y)<2||l.y-prev.y>prev.font.size*2||l.font.name!==prev.font.name||l.bbox.x>Math.min(...current.map(q=>q.bbox.x))+8||prev.bbox.w<maxW*.82))flush();current.push(l);}flush();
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
