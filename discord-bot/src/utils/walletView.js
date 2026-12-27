import {collection,loadArt,panorama,drawFrame,blend} from './atelierArt.js';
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
  const style={scene:data.atelier?.scene,frame:data.atelier?.frame},design=collection(style);
  const [avatar,wall,art]=await Promise.all([image(avatarUrl),style.scene?null:image(walletBg),loadArt(style)]);
  const canvas=createCanvas(900,760),c=canvas.getContext('2d');
  const bg=hex(cardBg1,design.bg),bg2=hex(cardBg2,cardBg1?bg:mix(design.bg,design.panel,.5));
  const accent=!data.accent||data.accent===mint?design.accent:data.accent;
  const panel=hex(cardPanelColor,design.panel),p=palette(panel,accent);
  const summary=walletSummary(data.balance,data.bank);
  const header=wall?'#101821':mix(bg,bg2,.06);
  const tint=palette(header,accent);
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
  if(art.frames)drawFrame(c,art.frames,style.frame.index,74,59,style.frame.index===3?29:34);
  else if(walletRing){c.save();try{await drawAvatarRing(c,74,59,37,walletRing);}catch{}finally{c.restore();}}
  text('Carteira de',142,49,21,tint.soft,450);
  text(username,141,84,32,tint.ink,490,true);
  text('nicotine',860,71,39,tint.ink,190,true,true);
  c.save();c.translate(691,57);c.rotate(-.35);
  for(const [x,h] of [[-13,16],[-4,33],[5,24],[14,12]])box(c,x,-h/2,6,h,3,tint.accent);
  c.restore();
  const hero=mix(panel,'#080e15',.72);
  c.save();box(c,30,118,840,206,28);c.clip();
  if(wall||art.scenes){
    if(wall)coverImage(c,wall,30,118,840,206);
    else panorama(c,art.scenes,style.scene?.index??0,30,118,840,206);
    const shade=c.createLinearGradient(30,0,870,0);
    shade.addColorStop(0,'#070c13fa');shade.addColorStop(.35,'#070c13ce');shade.addColorStop(.75,'#070c1300');
    c.fillStyle=shade;c.fillRect(30,118,840,206);
  }else ribbon(c,30,118,840,206,accent,hero,true);
  c.restore();
  box(c,30,118,840,206,28,null,mix(hero,accent,.4));
  text('Patrimônio total',62,166,24,'#e4edf5',430);
  const totalSize=summary.total.length>13?48:66;
  text(summary.total,59,240,totalSize,'#ffffff',480,true);
  dot(76,276,14,'#ffcc76');dot(76,276,11,'#9b5a25');dot(76,276,9,'#ffcf80');
  box(c,74,270,4,12,2,'#996120');
  text('coins',100,284,24,'#ffdc96',238,true);
  box(c,30,337,840,113,23,blend(c,30,0,870,[panel,mix(panel,p.accent,.11)]),p.border);
  box(c,450,357,1,72,0,p.border);
  for(const [i,title,value] of [[0,'Carteira',summary.cash],[1,'Banco',summary.saved]]){
    const x=60+419*i;
    c.save();c.translate(x,356);c.strokeStyle=p.accent;c.lineWidth=2.4;c.lineJoin='round';
    if(i){
      c.beginPath();c.moveTo(0,9);c.lineTo(14,1);c.lineTo(28,9);c.closePath();c.stroke();
      for(const dx of [4,14,24])box(c,dx-1.5,12,3,10,1,p.accent);
      box(c,0,25,28,2,1,p.accent);
    }else{
      box(c,0,4,28,21,5,null,p.accent);c.lineWidth=2;c.stroke();
      box(c,17,11,12,8,2,null,p.accent);dot(21,15,1.6,p.accent);
    }
    c.restore();text(title,x+42,378,22,p.soft,203);
    if(i&&summary.share!==null)text(summary.share+'% do total',840,377,19,p.accent,155,true,true);
    text(value,x,426,36,p.ink,360,true);
  }
  box(c,30,463,840,132,23,panel,p.border);
  text('Recompensas',59,500,24,p.ink,450,true);
  for(const [i,item] of (dashboard.status??[]).slice(0,4).entries()){
    const x=60+i*204;
    if(i)box(c,x-19,520,1,53,0,p.border);
    dot(x+6,530,5,item.ready?p.accent:p.soft);
    text(item.key==='daily'?'Diária':item.label,x+21,536,20,p.soft,157);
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
  bar(c,484,706,356,8,work.progress,{...p,accent:blend(c,484,0,840,[p.accent,palette(panel,design.second).accent])});
  return canvas.toBuffer('image/png');
}
