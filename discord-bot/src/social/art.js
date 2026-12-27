import {createCanvas,loadImage,GlobalFonts,GifEncoder} from '@napi-rs/canvas';
import {fileURLToPath} from 'node:url';
import {BLOCK,MIN,time,number} from './voice.js';
import {clean} from './orders.js';
const path=s=>fileURLToPath(new URL(s,import.meta.url));
GlobalFonts.registerFromPath(path('../../fonts/Roboto-Regular.ttf'),'ClubText');
GlobalFonts.registerFromPath(path('../../fonts/Roboto-Bold.ttf'),'ClubBold');
let sheet;
const color='#c6b4ff',white='#fcfaff',sub='#b7b6ce',panel='#1b1b30';
function box(c,x,y,w,h,r,fill,stroke){
  c.beginPath();c.roundRect(x,y,w,h,Math.min(w/2,h/2,r));c.fillStyle=fill;c.fill();
  if(stroke){c.strokeStyle=stroke;c.lineWidth=1;c.stroke();}
}
function label(c,v,x,y,size,fill,width,bold=true,align='left'){
  let s=String(v);c.fillStyle=fill;c.textAlign=align;c.textBaseline='alphabetic';
  do{c.font=(bold?'bold ':'')+size+'px '+(bold?'ClubBold':'ClubText');size--;}while(size>=17&&c.measureText(s).width>width);
  if(c.measureText(s).width>width){
    const chars=Array.from(s);
    while(chars.length&&c.measureText(chars.join('')+'…').width>width)chars.pop();
    s=chars.join('')+'…';
  }
  c.fillText(s,x,y,width);
}
function grad(c,x,w,colors){
  const g=c.createLinearGradient(x,0,x+w,0);
  colors.forEach((a,i)=>g.addColorStop(i/(colors.length-1),a));return g;
}
async function scene(c,n,x,y,w,h){
  const img=await (sheet??=loadImage(path('../assets/social/night.webp')));
  c.save();c.beginPath();c.roundRect(x,y,w,h,26);c.clip();
  c.drawImage(img,0,[2,315,630,943][n],1254,n===2?279:307,x,y,w,h);
  c.fillStyle=grad(c,x,w,['#080816fa','#0a0915bf','#0a091500','#0a091500']);c.fillRect(x,y,w,h);c.restore();
}
function brand(c,x,y,col){
  c.save();c.translate(x,y);c.rotate(-.29);
  [13,26,19,9].forEach((h,i)=>box(c,i*7,-h/2,4,h,2,col));c.restore();
  label(c,'nicotine',x+36,y+6,23,white,130);
}
function base(height){
  const canvas=createCanvas(960,height),c=canvas.getContext('2d');
  c.fillStyle=grad(c,0,960,['#0e0e1c','#131325']);c.fillRect(0,0,960,height);
  return {canvas,c};
}
export async function voiceCard(s,name,live){
  const {canvas,c}=base(708);
  await scene(c,0,26,24,908,224);
  brand(c,58,68,color);
  label(c,'Minha call',55,142,55,white,425);
  label(c,clean(name,40),58,185,26,color,355);
  label(c,live?'Contando agora':'Contagem pausada',85,221,20,white,340,false);
  box(c,58,207,14,14,7,live?'#79eac4':'#ffc28d');
  box(c,26,264,908,160,24,panel,'#33304a');
  label(c,'Pronto para resgatar',56,304,23,sub,272,false);
  label(c,number(s.available),54,378,54,white,196);
  label(c,'moedas',56,403,18,color,125);
  box(c,322,290,2,110,1,'#34344a');
  const left=Math.ceil((BLOCK-s.rest)/1000);
  label(c,'Próximas 100 moedas',354,307,23,white,298);
  label(c,Math.floor(left/60)+'min '+String(left%60).padStart(2,'0')+'s',898,307,23,color,175,true,'right');
  for(let i=0;i<15;i++){
    const x=354+i*37,r=Math.min(1,Math.max(0,s.rest/MIN-i));
    box(c,x,333,31,16,5,'#393951');
    if(r>0)box(c,x,333,31*r,16,5,i<8?'#a49afc':'#efaacf');
  }
  label(c,'100 por 15 min',354,389,22,sub,245,false);
  label(c,'400 por hora',898,389,22,color,212,true,'right');
  box(c,26,440,567,242,24,panel,'#33304a');
  label(c,'Esta semana',56,483,26,white,252);
  label(c,time(s.weekMs),562,483,25,color,226,true,'right');
  const max=Math.max(...s.week.map(d=>d.ms),MIN);
  s.week.forEach(({day,ms},i)=>{
    const x=57+74*i,h=Math.max(4,94*ms/max),today=day===s.today;
    box(c,x,514,49,95,10,'#29293f');
    box(c,x,609-h,49,h,10,today?'#f3b0d9':ms?'#a39afb':'#41415a');
    label(c,['SEG','TER','QUA','QUI','SEX','SÁB','DOM'][i],x+24,649,17,today?'#ffd5eb':sub,60,today,'center');
  });
  box(c,609,440,325,242,24,panel,'#33304a');
  for(const [i,k,t] of [[0,'Hoje',s.todayMs],[1,'Mês',s.month],[2,'Total',s.total]]){
    const y=489+i*71;
    label(c,k,636,y,22,sub,88,false);label(c,time(t),906,y,25,i===0?color:white,184,true,'right');
    if(i<2)box(c,636,y+24,270,1,0,'#34334a');
  }
  return canvas.toBuffer('image/png');
}
function wrap(c,str,max){
  c.font='24px ClubText';
  const lines=[''];
  for(const word of str.split(' ')){
    let part=word;
    if(c.measureText((lines.at(-1)+' '+part).trim()).width>max)lines.push('');
    while(c.measureText(part).width>max){
      const chars=Array.from(part);let first='';
      while(chars.length&&c.measureText(first+chars[0]).width<=max)first+=chars.shift();
      lines[lines.length-1]=first;lines.push('');part=chars.join('');
    }
    lines[lines.length-1]=(lines.at(-1)+' '+part).trim();
  }
  return lines.filter(Boolean);
}
export async function giftCard(p,from,to,note,animate=false){
  const {canvas,c}=base(468);
  await scene(c,p.art,24,23,912,227);
  brand(c,57,67,p.accent);
  label(c,p.name,54,151,47,white,423);
  label(c,'Para '+clean(to,36),57,206,26,p.accent,390);
  box(c,24,266,912,178,24,panel,'#34314b');
  box(c,51,294,4,73,2,p.accent);
  const lines=wrap(c,clean(note,140)||'Um presente para você.',818);
  lines.slice(0,3).forEach((s,i)=>label(c,s,78,310+i*29,24,white,815,false));
  label(c,'De '+clean(from,36),77,417,22,p.accent,538);
  label(c,'NICOTINE   /   PRESENTES',904,417,16,sub,230,true,'right');
  if(!animate)return canvas.toBuffer('image/png');
  // The envelope opens once. Only the decoration moves, keeping the card readable.
  const w=672,h=328,f=createCanvas(w,h),g=f.getContext('2d');
  const enc=new GifEncoder(w,h,{repeat:-1,quality:8});
  try{
    for(let n=0;n<=13;n++){
      const t=1-Math.pow(1-n/13,3),span=w*(1-t)/2;
      g.drawImage(canvas,0,0,w,h);
      if(span>1)for(const side of [0,1]){
        g.save();if(side){g.translate(w,0);g.scale(-1,1);}
        g.translate(span-w/2,0);
        box(g,0,0,w/2,h,0,grad(g,0,w/2,['#151124','#332840','#19172d']));
        box(g,0,h/2-15,w/2,30,0,p.accent);
        box(g,w/2-31,0,24,h,0,p.accent);g.restore();
      }
      for(let k=0;k<14;k++){
        const angle=k*2.4,r=35+t*295;
        g.save();g.globalAlpha=1-t;g.translate(w/2+Math.cos(angle)*r,h/2+Math.sin(angle)*r*.62);
        g.rotate(angle+t*3);box(g,-3,-6,6,12,2,k%2?white:p.accent);g.restore();
      }
      const raw=g.getImageData(0,0,w,h).data;
      enc.addFrame(new Uint8Array(raw.buffer,raw.byteOffset,raw.byteLength),w,h,{delay:n===13?3500:65});
    }
    return enc.finish();
  }finally{enc.dispose();}
}
export async function passCard(balance){
  const {canvas,c}=base(494);
  await scene(c,0,24,24,912,222);
  brand(c,56,67,color);
  label(c,'Benefícios',54,146,52,white,415);
  label(c,number(balance)+' moedas',57,202,26,color,379);
  for(const [i,title,price,duration,shade] of [
    [0,'Sala privativa','400 moedas','3 HORAS','#9fdfff'],
    [1,'Cargo de cor','800 moedas','7 DIAS','#efaacf'],
  ]){
    const x=24+i*464;
    box(c,x,264,448,206,22,grad(c,x,448,[panel,i?'#332339':'#182844']),shade+'70');
    box(c,x+24,287,114,35,17,shade+'22');
    label(c,duration,x+81,311,18,shade,96,true,'center');
    label(c,title,x+25,373,33,white,276);
    label(c,price,x+25,438,27,shade,262);
    c.setLineDash([4,7]);c.strokeStyle=shade+'66';c.beginPath();c.moveTo(x+307,273);c.lineTo(x+307,458);c.stroke();c.setLineDash([]);
    for(const y of [264,470]){c.beginPath();c.arc(x+307,y,11,0,Math.PI*2);c.fillStyle='#111122';c.fill();}
    if(!i){
      [31,56,83,42,21].forEach((h,j)=>box(c,x+337+j*18,365-h/2,10,h,5,shade));
    }else{
      for(const [j,col] of ['#ac93fc','#ff8795','#45c7d9'].entries()){
        const yy=336+31*j;
        c.beginPath();c.arc(x+375,yy,21,0,Math.PI*2);c.fillStyle=col;c.fill();
        c.strokeStyle='#291f33';c.lineWidth=3;c.stroke();
      }
    }
  }
  return canvas.toBuffer('image/png');
}
