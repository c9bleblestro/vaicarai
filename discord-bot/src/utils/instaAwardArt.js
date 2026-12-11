import {createCanvas,loadImage,GlobalFonts} from '@napi-rs/canvas';
import {fileURLToPath} from 'node:url';
try{GlobalFonts.registerFromPath(fileURLToPath(new URL('../../fonts/Roboto-Regular.ttf',import.meta.url)),'InstaAwardRegular');GlobalFonts.registerFromPath(fileURLToPath(new URL('../../fonts/Roboto-Bold.ttf',import.meta.url)),'InstaAwardBold');}catch{}
export function makeInstaVerifiedEmoji(){
 const c=createCanvas(128,128),ctx=c.getContext('2d');
 ctx.beginPath();for(let i=0;i<24;i++){const a=-Math.PI/2+i*Math.PI/12,r=i%2?48:59,x=64+Math.cos(a)*r,y=64+Math.sin(a)*r;if(!i)ctx.moveTo(x,y);else ctx.lineTo(x,y);}ctx.closePath();ctx.fillStyle='#389bf4';ctx.fill();
 ctx.beginPath();ctx.moveTo(39,64);ctx.lineTo(55,80);ctx.lineTo(90,45);ctx.lineCap='round';ctx.lineJoin='round';ctx.lineWidth=12;ctx.strokeStyle='#ffffff';ctx.stroke();
 return c.toBuffer('image/png');
}
async function avatar(user){
 try{const r=await fetch(user.displayAvatarURL({extension:'png',size:256,forceStatic:true}),{signal:AbortSignal.timeout(3000)});if(!r.ok)return null;return await loadImage(Buffer.from(await r.arrayBuffer()));}catch{return null;}
}
function label(ctx,s,x,y,size,color,bold,max=Infinity){ctx.font=size+'px '+(bold?'InstaAwardBold':'InstaAwardRegular')+', sans-serif';ctx.fillStyle=color;ctx.textBaseline='middle';let t=String(s);while(t.length>1&&ctx.measureText(t).width>max)t=t.slice(0,-1);ctx.fillText(t===String(s)?t:t.slice(0,-1)+'…',x,y);}
export async function renderInstaAward(user,votes,wins){
 const image=await avatar(user),c=createCanvas(760,264),ctx=c.getContext('2d');
 ctx.beginPath();ctx.roundRect(0,0,760,264,20);ctx.fillStyle='#17161a';ctx.fill();
 ctx.beginPath();ctx.roundRect(10,10,740,244,14);ctx.strokeStyle='#554c3c';ctx.lineWidth=1.5;ctx.stroke();
 ctx.fillStyle='#d4b77d';ctx.fillRect(28,31,4,202);
 ctx.save();ctx.beginPath();ctx.arc(125,132,78,0,Math.PI*2);ctx.clip();ctx.fillStyle='#39343a';ctx.fillRect(47,54,156,156);
 if(image){const s=Math.min(image.width,image.height);ctx.drawImage(image,(image.width-s)/2,(image.height-s)/2,s,s,47,54,156,156);}ctx.restore();
 ctx.beginPath();ctx.arc(125,132,81,0,Math.PI*2);ctx.strokeStyle='#d4b77d';ctx.lineWidth=2;ctx.stroke();
 label(ctx,'INSTAGRAM  /  SUBSTANCY',234,40,14,'#a59da1',true);
 label(ctx,'Destaque da semana',234,83,34,'#f4e8d3',true,490);
 label(ctx,'@'+user.username,234,124,25,'#f6f3f2',true,490);
 ctx.fillStyle='#51483b';ctx.fillRect(234,153,477,1);
 label(ctx,String(votes),234,185,34,'#d4b77d',true);label(ctx,'curtidas',234,223,16,'#bcb5b4',false);
 label(ctx,String(Math.min(wins,3))+'/3',485,185,34,'#f5f1ef',true);label(ctx,wins>=3?'Verificado conquistado':'Progresso do verificado',485,223,16,'#bcb5b4',false);
 return c.toBuffer('image/png');
}
