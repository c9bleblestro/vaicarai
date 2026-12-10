import {createCanvas,loadImage} from '@napi-rs/canvas';
import {normalizePalette} from './vipStoreData.js';
import {STUDIO_LAYOUT as L} from './profileLayout.js';
const tau=Math.PI*2;
function gradient(ctx,x,y,w,h,colors){const g=ctx.createLinearGradient(x,y,x+w,y+h);colors.forEach((c,i)=>g.addColorStop(i/(colors.length-1),c));return g;}
function star(ctx,x,y,r,color){ctx.fillStyle=color;ctx.beginPath();ctx.moveTo(x,y-r);ctx.quadraticCurveTo(x+r*.16,y-r*.16,x+r,y);ctx.quadraticCurveTo(x+r*.16,y+r*.16,x,y+r);ctx.quadraticCurveTo(x-r*.16,y+r*.16,x-r,y);ctx.quadraticCurveTo(x-r*.16,y-r*.16,x,y-r);ctx.fill();}
function heart(ctx,x,y,r){ctx.beginPath();ctx.moveTo(x,y+r*.8);ctx.bezierCurveTo(x-r*1.5,y-r*.2,x-r*.8,y-r*1.25,x,y-r*.4);ctx.bezierCurveTo(x+r*.8,y-r*1.25,x+r*1.5,y-r*.2,x,y+r*.8);ctx.closePath();ctx.fill();ctx.stroke();}
function wing(ctx,x,y,r,flip=1){ctx.save();ctx.translate(x,y);ctx.scale(flip,1);for(let k=0;k<7;k++){const t=k/7;ctx.beginPath();ctx.moveTo(0,r*.3);ctx.bezierCurveTo(r*.35,-r*.2,r*(1.55-t*.8),-r*(.95-t*.08),r*(1.65-t*.13),-r*(.9-t*.19));ctx.bezierCurveTo(r*(1.3-t*.11),r*(.1+t*.7),r*.4,r*.75,0,r*.3);ctx.fill();ctx.stroke();}ctx.restore();}
function moon(ctx,x,y,r){ctx.beginPath();ctx.arc(x,y,r,0,tau);ctx.arc(x+r*.38,y-r*.28,r*.81,0,tau,true);ctx.fill('evenodd');ctx.stroke();}
function bow(ctx,x,y,r){for(const s of [-1,1]){ctx.beginPath();ctx.moveTo(x,y);ctx.bezierCurveTo(x+s*r*.65,y-r*1.1,x+s*r*1.35,y-r*.85,x+s*r*1.1,y);ctx.bezierCurveTo(x+s*r*1.35,y+r*.85,x+s*r*.65,y+r*.65,x,y);ctx.fill();ctx.stroke();ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+s*r*.7,y+r*1.25);ctx.lineTo(x+s*r*.25,y+r);ctx.closePath();ctx.fill();}ctx.beginPath();ctx.arc(x,y,r*.24,0,tau);ctx.fill();ctx.stroke();}
function gem(ctx,x,y,r){ctx.beginPath();ctx.moveTo(x,y-r);ctx.lineTo(x+r*.78,y-r*.18);ctx.lineTo(x,y+r);ctx.lineTo(x-r*.78,y-r*.18);ctx.closePath();ctx.fill();ctx.stroke();ctx.beginPath();ctx.moveTo(x,y-r);ctx.lineTo(x+r*.15,y-r*.18);ctx.lineTo(x,y+r);ctx.moveTo(x-r*.78,y-r*.18);ctx.lineTo(x+r*.78,y-r*.18);ctx.stroke();}
function pet(ctx,x,y,r,symbol,colors){ctx.save();ctx.translate(x,y);ctx.scale(r/100,r/100);ctx.lineWidth=2.5;ctx.strokeStyle=colors[2];ctx.fillStyle=gradient(ctx,-80,-90,160,180,[colors[1],colors[0]]);ctx.beginPath();ctx.ellipse(0,42,48,41,0,0,tau);ctx.fill();ctx.stroke();
 if(symbol==='heart'){for(const x of [-32,32]){ctx.beginPath();ctx.ellipse(x,-70,16,47,x<0?-.22:.22,0,tau);ctx.fill();ctx.stroke();ctx.fillStyle=colors[2];ctx.beginPath();ctx.ellipse(x,-70,7,31,x<0?-.22:.22,0,tau);ctx.fill();ctx.fillStyle=gradient(ctx,-80,-90,160,180,[colors[1],colors[0]]);}}
 else{for(const s of [-1,1]){ctx.beginPath();ctx.moveTo(s*53,-25);ctx.lineTo(s*(symbol==='moon'?68:58),-96);ctx.quadraticCurveTo(s*25,-83,s*17,-42);ctx.closePath();ctx.fill();ctx.stroke();ctx.fillStyle=colors[1];ctx.beginPath();ctx.moveTo(s*48,-43);ctx.lineTo(s*53,-77);ctx.lineTo(s*29,-48);ctx.fill();ctx.fillStyle=gradient(ctx,-80,-90,160,180,[colors[1],colors[0]]);}}
 ctx.beginPath();ctx.ellipse(0,-15,62,48,0,0,tau);ctx.fill();ctx.stroke();ctx.fillStyle=colors[2];for(const s of [-1,1]){ctx.beginPath();ctx.ellipse(s*23,-20,5,8,0,0,tau);ctx.fill();}ctx.beginPath();ctx.ellipse(0,-7,4,3,0,0,tau);ctx.fill();ctx.strokeStyle=colors[2];ctx.beginPath();ctx.moveTo(-9,0);ctx.quadraticCurveTo(-3,6,0,0);ctx.quadraticCurveTo(4,6,9,0);ctx.stroke();ctx.fillStyle=colors[1];for(const s of [-1,1]){ctx.beginPath();ctx.ellipse(s*38,-5,9,4,0,0,tau);ctx.fill();}ctx.fillStyle=colors[2];star(ctx,0,37,12,colors[2]);ctx.restore();}
function symbol(ctx,x,y,r,item){const c=normalizePalette(item.palette);ctx.save();ctx.fillStyle=gradient(ctx,x-r,y-r,r*2,r*2,[c[2],c[1],c[2]]);ctx.strokeStyle=c[2];ctx.lineWidth=Math.max(1,r*.025);if(item.kind==='pet')pet(ctx,x,y,r,item.symbol,c);
 else if(item.kind==='badge'){ctx.beginPath();ctx.arc(x,y,r*.87,0,tau);ctx.fill();ctx.stroke();ctx.fillStyle=c[0];ctx.beginPath();ctx.arc(x,y,r*.67,0,tau);ctx.fill();ctx.fillStyle=c[2];if(item.symbol==='heart')heart(ctx,x,y,r*.45);else if(item.symbol==='moon')moon(ctx,x,y,r*.45);else star(ctx,x,y,r*.46,c[2]);}
 else if(item.kind==='effect'){ctx.strokeStyle=c[2];for(let i=0;i<3;i++){ctx.beginPath();ctx.ellipse(x,y,r*(.45+i*.17),r*(.25+i*.15),-.65+i*.55,.2+i,5.8-i*.3);ctx.stroke();}star(ctx,x+r*.67,y-r*.48,r*.16,c[2]);star(ctx,x-r*.6,y+r*.48,r*.11,c[2]);}
 else if(item.symbol==='wing'){wing(ctx,x-4,y,r*.65,-1);wing(ctx,x+4,y,r*.65,1);star(ctx,x,y-r*.45,r*.15,c[2]);}
 else if(item.symbol==='heart'){if(item.kind==='decor')bow(ctx,x,y,r*.7);else heart(ctx,x,y,r*.8);}
 else if(item.symbol==='moon'){if(item.kind==='decor')gem(ctx,x,y,r*.8);else moon(ctx,x,y,r*.85);}
 else star(ctx,x,y,r,c[2]);ctx.restore();}
export function drawVipSymbol(ctx,item,x,y,r){symbol(ctx,x,y,r,item);}
function backdrop(ctx,w,h,item){const c=normalizePalette(item.palette);ctx.fillStyle=gradient(ctx,0,0,w,h,[c[0],c[1],c[0]]);ctx.fillRect(0,0,w,h);const g=ctx.createRadialGradient(w*.5,h*.48,0,w*.5,h*.48,w*.48);g.addColorStop(0,c[1]+'99');g.addColorStop(1,c[0]+'00');ctx.fillStyle=g;ctx.fillRect(0,0,w,h);
 ctx.save();ctx.globalAlpha=.27;ctx.strokeStyle=c[2];ctx.lineWidth=1;for(let i=0;i<12;i++){ctx.beginPath();ctx.ellipse(w*.5,h*.5,w*(.35+i*.023),h*(.22+i*.031),-.3,0,tau);ctx.stroke();}ctx.restore();for(let i=0;i<26;i++){const x=(Math.sin(i*91.27)*.5+.5)*w,y=(Math.cos(i*73.91)*.5+.5)*h;ctx.globalAlpha=.3+(i%4)*.17;star(ctx,x,y,2+i%4,c[2]);}ctx.globalAlpha=1;}
export async function vipBanner(item){if(item.imageData)return Buffer.from(item.imageData);const c=createCanvas(960,280),ctx=c.getContext('2d');backdrop(ctx,c.width,c.height,item);symbol(ctx,480,132,115,item);for(const x of [105,855])symbol(ctx,x,140,36,item);return c.toBuffer('image/png');}
function fitImage(ctx,img,x,y,w,h){const scale=Math.min(w/img.width,h/img.height);const dw=img.width*scale,dh=img.height*scale;ctx.drawImage(img,x+(w-dw)/2,y+(h-dh)/2,dw,dh);}
export async function vipProductArt(item){
 if(item.kind==='banner')return vipBanner(item);
 const c=createCanvas(640,400),ctx=c.getContext('2d');
 const colors=normalizePalette(item.palette);
 ctx.fillStyle=gradient(ctx,0,0,640,400,[colors[0],'#17181c',colors[0]]);ctx.fillRect(0,0,640,400);
 if(item.imageData){fitImage(ctx,await loadImage(Buffer.from(item.imageData)),142,20,356,360);}
 else symbol(ctx,320,200,120,item);
 return c.toBuffer('image/png');
}
export async function vipShowcase(items){const c=createCanvas(960,340),ctx=c.getContext('2d');ctx.fillStyle='#101218';ctx.fillRect(0,0,960,340);ctx.fillStyle='#f5f4f6';ctx.font='bold 29px sans-serif';ctx.fillText('SUBSTANCY / VIP',24,42);ctx.font='14px sans-serif';ctx.fillStyle='#aeb5c0';ctx.fillText('DAILY COLLECTION',25,65);const list=items.slice(0,3);for(let i=0;i<list.length;i++){const item=list[i],x=24+i*306;const img=await loadImage(await vipProductArt(item));ctx.save();ctx.beginPath();if(typeof ctx.roundRect==='function')ctx.roundRect(x,86,294,190,13);else ctx.rect(x,86,294,190);ctx.clip();const scale=Math.max(294/img.width,190/img.height);ctx.drawImage(img,x+(294-img.width*scale)/2,86+(190-img.height*scale)/2,img.width*scale,img.height*scale);ctx.restore();ctx.font='bold 17px sans-serif';ctx.fillStyle='#ffffff';ctx.fillText(item.name.slice(0,29),x,303);ctx.font='13px sans-serif';ctx.fillStyle='#aeb5c0';ctx.fillText(item.kind.toUpperCase(),x,324);}return c.toBuffer('image/png');}
// The same transparent art used in the item card is rendered on the actual profile.
export async function drawVipProfile(ctx,visual){
 if(!visual)return;
 for(const [kind,positions] of Object.entries({decor:[L.decor],pet:[L.pet],badge:[L.badge]})){
  const item=visual[kind];if(!item)continue;
  let img=null;if(item.imageData)try{img=await loadImage(Buffer.from(item.imageData));}catch{}
  if(img){for(const [x,y,w,h] of positions){ctx.save();ctx.beginPath();ctx.rect(x,y,w,h);ctx.clip();fitImage(ctx,img,x,y,w,h);ctx.restore();}}
  else for(const [x,y,w,h] of positions)symbol(ctx,x+w/2,y+h/2,Math.min(w,h)*.35,item);
 }
}
export async function prepareVipMotion(item){
 if(!item?.imageData)return null;try{return await loadImage(Buffer.from(item.imageData));}catch{return null;}
}
export function drawVipMotion(ctx,item,phase,img){
 if(!item)return;
 const [cx,cy,r]=L.avatar;
 if(img){const side=2*(r+19)+3*Math.sin(phase*tau);ctx.save();ctx.beginPath();ctx.arc(cx,cy,r+21,0,tau);ctx.moveTo(cx+r+3,cy);ctx.arc(cx,cy,r+3,0,tau,true);ctx.clip('evenodd');ctx.globalAlpha=.76+.20*Math.sin(phase*tau);fitImage(ctx,img,cx-side/2,cy-side/2,side,side);ctx.restore();return;}
 const c=normalizePalette(item.palette);ctx.save();for(let i=0;i<9;i++){const a=phase*tau+i*tau/9,x=cx+Math.cos(a)*(r+12),y=cy+Math.sin(a)*(r+12);ctx.globalAlpha=.35+.55*(.5+.5*Math.sin(a*3));star(ctx,x,y,3+i%3,c[2]);}ctx.restore();
}
