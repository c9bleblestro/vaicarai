import {createCanvas,loadImage,GlobalFonts} from '@napi-rs/canvas';
import {fileURLToPath} from 'node:url';
try{GlobalFonts.registerFromPath(fileURLToPath(new URL('../../fonts/Roboto-Bold.ttf',import.meta.url)),'ShipRoboto');}catch{}
export const SHIP_COLOR=0xed92b9;
export const SHIP_PINK='#ed92b9';
export const SHIP_WIDTH=760,SHIP_HEIGHT=264;
function heart(ctx,x,y,w,h){
 ctx.beginPath();ctx.moveTo(x,y+h*.19);
 ctx.bezierCurveTo(x-w*.18,y-h*.19,x-w*.5,y-h*.12,x-w*.5,y+h*.18);
 ctx.bezierCurveTo(x-w*.5,y+h*.47,x-w*.22,y+h*.65,x,y+h*.88);
 ctx.bezierCurveTo(x+w*.22,y+h*.65,x+w*.5,y+h*.47,x+w*.5,y+h*.18);
 ctx.bezierCurveTo(x+w*.5,y-h*.12,x+w*.18,y-h*.19,x,y+h*.19);ctx.closePath();
}
function star(ctx,x,y,r){ctx.beginPath();ctx.moveTo(x,y-r);ctx.quadraticCurveTo(x+r*.13,y-r*.15,x+r,y);ctx.quadraticCurveTo(x+r*.13,y+r*.15,x,y+r);ctx.quadraticCurveTo(x-r*.13,y+r*.15,x-r,y);ctx.quadraticCurveTo(x-r*.13,y-r*.15,x,y-r);ctx.closePath();}
export function makeShipEmoji(kind){
 const c=createCanvas(128,128),ctx=c.getContext('2d');
 ctx.strokeStyle=SHIP_PINK;ctx.lineWidth=9;ctx.lineJoin='round';ctx.lineCap='round';
 if(kind==='heart'){heart(ctx,64,24,100,98);ctx.stroke();}
 else if(kind==='sparkles'){
  star(ctx,54,73,34);ctx.stroke();
  star(ctx,98,29,17);ctx.stroke();
  ctx.beginPath();ctx.moveTo(23,13);ctx.lineTo(23,36);ctx.moveTo(11.5,24.5);ctx.lineTo(34.5,24.5);ctx.stroke();
 }else throw Error('Unknown ship emoji');
 return c.toBuffer('image/png');
}
const nameOf=u=>String(u?.displayName??u?.globalName??u?.username??u?.user?.username??'Membro');
const avatarCache=new Map();
async function getAvatar(user){
 try{
 const url=user?.displayAvatarURL?.({extension:'png',size:256,forceStatic:true})??user?.user?.displayAvatarURL?.({extension:'png',size:256,forceStatic:true});
 if(!url)return null;
 const parsed=new URL(url);if(parsed.protocol!=='https:'||!['cdn.discordapp.com','media.discordapp.net'].includes(parsed.hostname))return null;
 const now=Date.now(),hit=avatarCache.get(url);if(hit&&hit.until>now)return hit.promise;
 if(avatarCache.size>=128)avatarCache.delete(avatarCache.keys().next().value);
 const promise=(async()=>{try{const r=await fetch(url,{signal:AbortSignal.timeout(3000),redirect:'error'});if(!r.ok)return null;const data=Buffer.from(await r.arrayBuffer());if(data.length>2000000)return null;return await loadImage(data);}catch{return null;}})();
 avatarCache.set(url,{until:now+60000,promise});return promise;
 }catch{return null;}
}
function portrait(ctx,img,name,x,y,r){
 ctx.save();ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.clip();
 ctx.fillStyle='#29232a';ctx.fillRect(x-r,y-r,2*r,2*r);
 if(img){const side=Math.min(img.width,img.height);ctx.drawImage(img,(img.width-side)/2,(img.height-side)/2,side,side,x-r,y-r,2*r,2*r);}
 else{ctx.font='bold 64px ShipRoboto, sans-serif';ctx.fillStyle='#e9c4d7';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(Array.from(name)[0]?.toUpperCase()??'?',x,y);}
 ctx.restore();ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.strokeStyle='#ef9bbf';ctx.lineWidth=2.1;ctx.stroke();
}
export async function renderShip(a,b,score){
 const [avA,avB]=await Promise.all([getAvatar(a),getAvatar(b)]);
 const c=createCanvas(SHIP_WIDTH,SHIP_HEIGHT),ctx=c.getContext('2d');
 ctx.beginPath();ctx.roundRect(0,0,760,264,23);ctx.fillStyle='#141214';ctx.fill();
 ctx.save();ctx.beginPath();ctx.roundRect(10,12,740,240,22);ctx.clip();
 const bg=ctx.createLinearGradient(0,0,760,264);bg.addColorStop(0,'#19151a');bg.addColorStop(.47,'#141214');bg.addColorStop(1,'#251a22');ctx.fillStyle=bg;ctx.fillRect(0,0,760,264);
 const ribbon=ctx.createLinearGradient(0,0,760,264);ribbon.addColorStop(0,'rgba(237,146,185,.27)');ribbon.addColorStop(.5,'rgba(110,42,73,.10)');ribbon.addColorStop(1,'rgba(237,146,185,.37)');
 ctx.beginPath();ctx.moveTo(-10,150);ctx.bezierCurveTo(190,-75,207,152,380,238);ctx.bezierCurveTo(500,280,617,167,780,90);ctx.lineTo(780,115);ctx.bezierCurveTo(650,188,540,286,380,254);ctx.bezierCurveTo(200,179,180,-10,-10,175);ctx.closePath();ctx.fillStyle=ribbon;ctx.fill();
 ctx.beginPath();ctx.moveTo(-10,181);ctx.bezierCurveTo(168,-20,234,160,380,244);ctx.bezierCurveTo(505,289,651,165,780,108);ctx.strokeStyle='rgba(237,146,185,.25)';ctx.lineWidth=1.3;ctx.stroke();
 ctx.restore();ctx.beginPath();ctx.roundRect(10,12,740,240,22);ctx.strokeStyle='#55494f';ctx.lineWidth=1.15;ctx.stroke();
 portrait(ctx,avA,nameOf(a),155,132,99);portrait(ctx,avB,nameOf(b),605,132,99);
 heart(ctx,380,68,174,170);ctx.fillStyle='#1c151a';ctx.fill();
 ctx.save();ctx.shadowColor='rgba(237,146,185,.65)';ctx.shadowBlur=9;ctx.strokeStyle=SHIP_PINK;ctx.lineWidth=2;ctx.stroke();ctx.restore();
 ctx.fillStyle=SHIP_PINK;star(ctx,273,132,10);ctx.fill();star(ctx,487,132,10);ctx.fill();
 ctx.fillStyle='#fff5fa';ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='bold 48px ShipRoboto, sans-serif';ctx.fillText(String(score)+'%',380,132);
 return c.toBuffer('image/png');
}
