import {createCanvas,loadImage,GlobalFonts} from '@napi-rs/canvas';
import {fileURLToPath} from 'node:url';
import {drawAvatarRing,WALLET_BACKGROUNDS} from './shopData.js';
import {timeLeft,workProgressValue,dailyMilestones} from './economyProgress.js';
import {mint,hex,mix,palette,box,bar,coverImage,ribbon} from './memberArt.js';

for(const face of ['Regular','Bold']){
  GlobalFonts.registerFromPath(fileURLToPath(new URL('../../fonts/Roboto-'+face+'.ttf',import.meta.url)),'WalletFont');
}
const fmt=n=>Number(n??0).toLocaleString('pt-BR',{maximumFractionDigits:2});
export function walletSummary(balance,bank){
  const cash=Number(balance??0),saved=Number(bank??0),total=cash+saved;
  const share=total>0&&saved>=0&&cash>=0?Math.round(100*saved/total):null;
  return {cash:fmt(cash),saved:fmt(saved),total:fmt(total),share};
}
const assetHosts=new Set(['cdn.discordapp.com','media.discordapp.net']);
const presetUrls=new Set(WALLET_BACKGROUNDS.map(bg=>bg.url));
async function image(url){
  if(!url)return null;
  try{
    const u=new URL(url);
    if(u.protocol!=='https:'||u.port||u.username||u.password||(!assetHosts.has(u.hostname)&&!presetUrls.has(url)))return null;
    const r=await fetch(u,{signal:AbortSignal.timeout(4000),redirect:'error'});
    const max=8*1024*1024;
    if(!r.ok||Number(r.headers.get('content-length'))>max){await r.body?.cancel();return null;}
    let length=0;const parts=[];
    for await(const chunk of r.body){length+=chunk.length;if(length>max)return null;parts.push(chunk);}
    return await loadImage(Buffer.concat(parts));
  }catch{return null;}
}
export async function drawWalletView(data){
  const {username,avatarUrl,walletBg,walletRing,walletRingBorder,cardPanelColor,cardBg1,cardBg2,dashboard}=data;
  const [avatar,wall]=await Promise.all([image(avatarUrl),image(walletBg)]);
  const canvas=createCanvas(900,760),c=canvas.getContext('2d');
  const bg=hex(cardBg1,'#0c1015'),bg2=hex(cardBg2,cardBg1?bg:'#151e24');
  const panel=hex(cardPanelColor,'#1b252b'),p=palette(panel,data.accent??mint);
  const summary=walletSummary(data.balance,data.bank);
  const header=wall?'#101821':mix(bg,bg2,.06);
  const tint=palette(header,data.accent??mint);
  const grad=c.createLinearGradient(0,0,0,760);grad.addColorStop(0,bg);grad.addColorStop(1,bg2);
  c.fillStyle=grad;c.fillRect(0,0,900,760);
  if(wall){coverImage(c,wall,0,0,900,760);c.fillStyle='#080c1388';c.fillRect(0,0,900,760);box(c,20,12,860,94,32,header+'dd');}
  function text(str,x,y,size,color,width,bold=false,right=false){
    let v=String(str??'').replace(/[\r\n\t]/g,' ').trim();
    c.textAlign=right?'right':'left';c.fillStyle=color;
    do{c.font=(bold?'bold ':'')+size+'px WalletFont';size--;}while(size>=18&&c.measureText(v).width>width);
    if(c.measureText(v).width>width){
      const chars=Array.from(v);
      while(chars.length&&c.measureText(chars.join('')+'…').width>width)chars.pop();
      v=chars.join('')+'…';
    }
    c.fillText(v,x,y,width);
  }
  function dot(x,y,r,fill){c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fillStyle=fill;c.fill();}
  dot(74,59,39,hex(walletRingBorder,tint.accent));dot(74,59,36,header);
  c.save();c.beginPath();c.arc(74,59,34,0,Math.PI*2);c.clip();
  if(avatar)coverImage(c,avatar,40,25,68,68);
  else {dot(74,59,34,panel);text(Array.from(username||'?')[0].toUpperCase(),62,71,34,p.accent,35,true);}
  c.restore();
  if(walletRing){c.save();try{await drawAvatarRing(c,74,59,37,walletRing);}catch{}finally{c.restore();}}
  text('Carteira',135,51,22,tint.soft,450);
  text(username,134,84,32,tint.ink,490,true);
  text('nicotine',846,74,36,tint.accent,190,true,true);
  const hero=mix(panel,'#080e15',.72),accent=data.accent??mint;
  c.save();box(c,30,118,840,206,28);c.clip();
  if(wall){
    coverImage(c,wall,30,118,840,206);
    const shade=c.createLinearGradient(30,0,870,0);
    shade.addColorStop(0,'#070c13fa');shade.addColorStop(.51,'#070c13ce');shade.addColorStop(1,'#070c131a');
    c.fillStyle=shade;c.fillRect(30,118,840,206);
  }else ribbon(c,30,118,840,206,accent,hero,true);
  c.restore();
  box(c,30,118,840,206,28,null,mix(hero,accent,.4));
  text('Patrimônio total',62,166,24,'#e4edf5',430);
  const totalSize=summary.total.length>13?48:66;
  text(summary.total,59,240,totalSize,'#ffffff',480,true);
  text('coins',62,283,24,mix(accent,'#ffffff',.32),238,true);
  box(c,30,337,840,113,23,panel,p.border);
  box(c,450,357,1,72,0,p.border);
  for(const [i,title,value] of [[0,'Carteira',summary.cash],[1,'Banco',summary.saved]]){
    const x=60+419*i;
    dot(x+6,370,6,i?p.accent:p.soft);text(title,x+24,377,22,p.soft,203);
    if(i&&summary.share!==null)text(summary.share+'% do total',840,377,19,p.accent,155,true,true);
    text(value,x,426,36,p.ink,360,true);
  }
  box(c,30,463,840,132,23,panel,p.border);
  text('Recompensas',59,500,24,p.ink,450,true);
  for(const [i,item] of (dashboard.status??[]).slice(0,4).entries()){
    const x=60+i*204;
    if(i)box(c,x-19,520,1,53,0,p.border);
    text(item.key==='daily'?'Diária':item.label,x,536,20,p.soft,180);
    text(timeLeft(item.remaining),x,570,24,item.ready?p.accent:p.ink,180,true);
  }
  const streak=dashboard.streak??0,work=workProgressValue(dashboard.workXp);
  box(c,30,608,412,127,23,panel,p.border);box(c,456,608,414,127,23,panel,p.border);
  text('Sequência diária',57,643,21,p.soft,215);
  text('+'+Math.min(streak,30)*2+'% bônus',415,643,19,p.accent,130,true,true);
  text(streak+(streak===1?' dia':' dias'),57,687,32,p.ink,345,true);
  for(const [i,m] of dailyMilestones(streak).entries()){
    const x=58+i*121;
    dot(x+5,710,5,m.achieved?p.accent:p.soft);
    text(m.day+' dias',x+18,716,17,m.achieved?p.accent:p.soft,94);
  }
  text('Carreira',484,643,21,p.soft,150);
  text(fmt(dashboard.workXp)+' XP',842,643,20,p.accent,196,true,true);
  text('Nível '+work.level+' / 10',484,687,32,p.ink,353,true);
  bar(c,484,706,356,8,work.progress,p);
  return canvas.toBuffer('image/png');
}
