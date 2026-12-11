import {createCanvas,loadImage,GlobalFonts} from '@napi-rs/canvas';
import {fileURLToPath} from 'node:url';
try{
 GlobalFonts.registerFromPath(fileURLToPath(new URL('../../fonts/Roboto-Regular.ttf',import.meta.url)),'GibiRegular');
 GlobalFonts.registerFromPath(fileURLToPath(new URL('../../fonts/Roboto-Bold.ttf',import.meta.url)),'GibiBold');
}catch{}
export const GIBI_COLOR=0xb593f4;
export const GIBI_WIDTH=1000,GIBI_HEIGHT=756;
const INK='#161322',PAPER='#f7f2ff',LILAC='#b593f4';
const cache=new Map();
async function avatar(u){
 try{
 const url=u?.displayAvatarURL?.({extension:'png',size:256,forceStatic:true})??u?.user?.displayAvatarURL?.({extension:'png',size:256,forceStatic:true});
 if(!url)return null;
 const p=new URL(url);if(p.protocol!=='https:'||!['cdn.discordapp.com','media.discordapp.net'].includes(p.hostname))return null;
 const now=Date.now(),hit=cache.get(url);if(hit&&hit.until>now)return hit.promise;
 if(cache.size>=128)cache.delete(cache.keys().next().value);
 const promise=(async()=>{try{const r=await fetch(url,{signal:AbortSignal.timeout(3500),redirect:'error'});if(!r.ok)return null;const buf=Buffer.from(await r.arrayBuffer());return buf.length<2e6?await loadImage(buf):null;}catch{return null;}})();
 cache.set(url,{promise,until:now+60000});return promise;
 }catch{return null;}
}
function round(ctx,x,y,w,h,r,fill,stroke=null,width=2){ctx.beginPath();ctx.roundRect(x,y,w,h,r);if(fill){ctx.fillStyle=fill;ctx.fill();}if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke();}}
function circle(ctx,x,y,r,fill,stroke=null,width=2){ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);if(fill){ctx.fillStyle=fill;ctx.fill();}if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke();}}
function line(ctx,pts,color,width=3){ctx.beginPath();ctx.moveTo(...pts[0]);for(const p of pts.slice(1))ctx.lineTo(...p);ctx.lineCap='round';ctx.lineJoin='round';ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();}
function poly(ctx,pts,fill,stroke=INK,width=2.5){ctx.beginPath();ctx.moveTo(...pts[0]);for(const p of pts.slice(1))ctx.lineTo(...p);ctx.closePath();ctx.fillStyle=fill;ctx.fill();if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke();}}
function text(ctx,str,x,y,size,color=PAPER,align='left',bold=true){ctx.font=size+'px '+(bold?'GibiBold':'GibiRegular')+', sans-serif';ctx.fillStyle=color;ctx.textAlign=align;ctx.textBaseline='middle';ctx.fillText(str,x,y);}
function star(ctx,x,y,r,color){poly(ctx,[[x,y-r],[x+3,y-3],[x+r,y],[x+3,y+3],[x,y+r],[x-3,y+3],[x-r,y],[x-3,y-3]],color,null);}
export function makeGibiEmoji(){
 const c=createCanvas(128,128),ctx=c.getContext('2d');
 round(ctx,9,22,110,88,13,null,LILAC,8);
 line(ctx,[[17,23],[31,9],[115,9],[115,23]],LILAC,7);
 line(ctx,[[64,29],[64,102]],LILAC,6);
 line(ctx,[[16,65],[112,65]],LILAC,6);
 star(ctx,39,47,10,LILAC);star(ctx,88,83,11,LILAC);
 return c.toBuffer('image/png');
}
function backdrop(ctx,w,h,scene,frame){
 const colors={office:['#514369','#252139'],food:['#714c57','#332634'],game:['#3c3a68','#222238'],gym:['#566878','#2a3444'],street:['#575477','#293346'],room:['#65516c','#2d263a']}[scene]??['#514369','#252139'];
 const g=ctx.createLinearGradient(0,0,0,h);g.addColorStop(0,colors[0]);g.addColorStop(1,colors[1]);ctx.fillStyle=g;ctx.fillRect(0,0,w,h);
 // Illustrated scenery, kept behind the speech and actors.
 if(scene==='street'){
  for(let i=0;i<6;i++){const x=i*91-20,y=100+(i%3)*24;round(ctx,x,y,80,h-y,4,'#252a43','#827c9d',1);for(let j=0;j<3;j++)round(ctx,x+9+j*21,y+15,12,25,2,'#8c809d');}
  poly(ctx,[[0,h-65],[w,h-65],[w,h],[0,h]],'#555166',null);line(ctx,[[0,h-53],[w,h-53]],'#91849c',2);
 }else if(scene==='food'){
  round(ctx,20,94,w-40,57,6,'#35283f','#c393aa',2);
  for(let i=0;i<4;i++){round(ctx,37+i*105,105,89,34,4,'#b18a99');line(ctx,[[49+i*105,116],[107+i*105,116]],'#e9ced8',3);line(ctx,[[49+i*105,128],[84+i*105,128]],'#e9ced8',2);}
  round(ctx,0,h-77,w,77,8,'#724858','#2a2031',3);line(ctx,[[0,h-42],[w,h-42]],'#a16a7c',3);
 }else if(scene==='office'){
  round(ctx,17,94,145,124,6,'#2c3048','#9588a9',2);line(ctx,[[89,96],[89,214]],'#746d8c',2);line(ctx,[[19,152],[160,152]],'#746d8c',2);
  round(ctx,w-132,108,112,69,6,'#c8b9df','#2b2336',3);for(let i=0;i<3;i++)line(ctx,[[w-121,125+i*16],[w-34-i*8,125+i*16]],'#8876a6',2);
  round(ctx,0,h-65,w,65,7,'#52405c','#2a2338',3);
 }else if(scene==='game'){
  round(ctx,20,108,153,88,8,'#1a1929','#8174bf',3);round(ctx,27,115,139,74,4,'#414b77');poly(ctx,[[36,178],[64,142],[89,161],[118,132],[156,175]],'#7767bc',null);
  round(ctx,w-166,108,145,88,8,'#1a1929','#8174bf',3);round(ctx,w-157,117,127,68,4,'#48405f');for(let i=0;i<3;i++)line(ctx,[[w-146,131+i*18],[w-46-i*15,131+i*18]],'#a28ac7',2);
  line(ctx,[[0,h-62],[w,h-62]],'#a38bd5',3);
 }else if(scene==='gym'){
  round(ctx,18,99,w-36,105,8,'#435060','#8795aa',2);
  for(let i=0;i<3;i++){const x=58+i*177;line(ctx,[[x-30,180],[x+30,180]],'#221e2b',7);round(ctx,x-39,165,15,30,4,'#8b80aa',INK);round(ctx,x+24,165,15,30,4,'#8b80aa',INK);}
  line(ctx,[[0,h-60],[w,h-60]],'#a9b0bd',2);
 }else{
  round(ctx,26,111,126,102,7,'#2a2b42','#a18ba7',2);circle(ctx,112,135,13,'#d7c7a6');for(let i=0;i<7;i++)circle(ctx,36+i*15,151+(i%2)*24,1.5,'#e9d7f3');
  round(ctx,w-126,98,100,112,6,'#44344e','#9f85a6',2);for(let i=0;i<4;i++)line(ctx,[[w-115,116+i*22],[w-38,116+i*22]],'#ae93b7',2);
  round(ctx,25,h-100,w-50,91,20,'#624e75','#241b32',3);
 }
 ctx.fillStyle='rgba(15,12,27,.17)';ctx.fillRect(0,0,w,h);
 // Subtle printed comic dots.
 for(let i=0;i<12;i++)for(let j=0;j<3;j++){circle(ctx,w-8-i*9,85+j*9,1.2,'rgba(230,210,255,.13)');}
}
function character(ctx,x,y,img,label,shirt,pose,side){
 const r=56;
 // Body is a hand-drawn hoodie, with gestures independent of the original avatar.
 ctx.save();ctx.translate(x,y);
 ctx.beginPath();ctx.moveTo(-43,45);ctx.quadraticCurveTo(-78,62,-77,130);ctx.lineTo(77,130);ctx.quadraticCurveTo(78,62,43,45);ctx.closePath();ctx.fillStyle=shirt;ctx.fill();ctx.strokeStyle=INK;ctx.lineWidth=4;ctx.stroke();
 ctx.beginPath();ctx.moveTo(-37,44);ctx.quadraticCurveTo(0,82,37,44);ctx.lineTo(26,73);ctx.quadraticCurveTo(0,84,-26,73);ctx.closePath();ctx.fillStyle='#302b43';ctx.fill();ctx.stroke();
 line(ctx,[[-16,76],[-13,99]],'#e0d8ef',2.8);line(ctx,[[16,76],[13,99]],'#e0d8ef',2.8);
 round(ctx,-27,103,54,24,9,null,'#272238',2);
 if(pose==='talk'||pose==='point'){
  const d=side;
  line(ctx,[[d*55,86],[d*83,71],[d*96,42]],INK,21);
  line(ctx,[[d*55,86],[d*83,71],[d*96,42]],shirt,14);
  circle(ctx,d*96,37,10,'#e6c5b3',INK,2.5);
  if(pose==='point')line(ctx,[[d*96,37],[d*108,23]],'#e6c5b3',7);
 }else if(pose==='shrug'){
  for(const d of [-1,1]){line(ctx,[[d*54,89],[d*79,75],[d*90,64]],INK,19);line(ctx,[[d*54,89],[d*79,75],[d*90,64]],shirt,13);circle(ctx,d*90,62,9,'#e6c5b3',INK,2);}
 }else if(pose==='cross'){
  line(ctx,[[-54,87],[-25,109],[40,91]],INK,18);line(ctx,[[-54,87],[-25,109],[40,91]],shirt,12);line(ctx,[[54,87],[25,109],[-40,91]],INK,18);line(ctx,[[54,87],[25,109],[-40,91]],shirt,12);
 }
 circle(ctx,0,0,r+3,INK);
 ctx.save();ctx.beginPath();ctx.arc(0,0,r,0,Math.PI*2);ctx.clip();ctx.fillStyle='#47405a';ctx.fillRect(-r,-r,r*2,r*2);
 if(img){const s=Math.min(img.width,img.height);ctx.drawImage(img,(img.width-s)/2,(img.height-s)/2,s,s,-r,-r,2*r,2*r);}
 else text(ctx,(Array.from(label)[0]??'?').toUpperCase(),0,1,46,'#e9d8ff','center');
 ctx.restore();circle(ctx,0,0,r+1,null,'#d1baf6',2.5);
 ctx.restore();
}
function wrap(ctx,body,max){
 let rows=[],line='';for(const word of body.split(/\s+/)){const next=line?line+' '+word:word;if(line&&ctx.measureText(next).width>max){rows.push(line);line=word;}else line=next;}if(line)rows.push(line);return rows;
}
function bubble(ctx,body,speaker,w){
 let size=23,rows;
 do{ctx.font=size+'px GibiBold, sans-serif';rows=wrap(ctx,body,w-70);if(rows.length<=2)break;size--;}while(size>15);
 const bw=Math.min(w-24,Math.max(196,...rows.map(r=>ctx.measureText(r).width+34))),bh=rows.length*(size+3)+18;
 const x=speaker===0?12:w-bw-12,y=12,tail=Math.max(x+22,Math.min(x+bw-24,speaker===0?134:346));
 poly(ctx,[[tail-14,y+bh-3],[tail+16,y+bh-3],[tail-8,y+bh+18]],PAPER,INK,3);
 round(ctx,x,y,bw,bh,17,PAPER,INK,3);
 poly(ctx,[[tail-12,y+bh-5],[tail+13,y+bh-5],[tail-8,y+bh+14]],PAPER,null);
 rows.forEach((r,i)=>text(ctx,r,x+bw/2,y+10+(size+3)*(i+.5),size,INK,'center'));
}
function prop(ctx,scene,frame,w,h){
 if(frame<2)return;
 const x=w/2,y=h-30;
 if(scene==='food'){
  round(ctx,x-43,y-12,86,23,5,'#ad6b51',INK);circle(ctx,x,y-18,27,'#d9a060',INK);round(ctx,x-30,y-17,60,9,4,'#77915d',INK);round(ctx,x-30,y-8,60,9,4,'#a85d4e',INK);round(ctx,x-30,y+1,60,9,4,'#d9a060',INK);
 }else if(scene==='game'){
  round(ctx,x-47,y-21,94,40,16,'#b5a7d3',INK,3);line(ctx,[[x-26,y-10],[x-26,y+8]],INK,4);line(ctx,[[x-35,y-1],[x-17,y-1]],INK,4);circle(ctx,x+27,y-5,4,'#d97da6');circle(ctx,x+35,y+4,4,'#7656bd');
 }else if(scene==='office'){
  poly(ctx,[[x-40,y-32],[x+23,y-32],[x+41,y+13],[x-23,y+13]],'#b7add0',INK);line(ctx,[[x-28,y-23],[x+20,y-23]],'#6f627e',2);line(ctx,[[x-25,y-15],[x+22,y-15]],'#6f627e',2);
 }else if(scene==='gym'){
  line(ctx,[[x-40,y],[x+40,y]],INK,9);for(const d of [-1,1])round(ctx,x+d*31-9,y-17,18,34,4,'#9085ad',INK);
 }
}
function panel(ctx,x,y,w,h,story,frame,avatars,names){
 ctx.save();ctx.translate(x,y);ctx.beginPath();ctx.roundRect(0,0,w,h,12);ctx.clip();backdrop(ctx,w,h,story.scene,frame);
 const speaker=frame%2;
 character(ctx,132,160,avatars[0],names[0],'#4e426d',speaker===0?(frame===2?'shrug':'talk'):'cross',1);
 character(ctx,w-132,160,avatars[1],names[1],'#393748',speaker===1?(frame===3?'point':'shrug'):'cross',-1);
 if(frame===3){star(ctx,w-65,95,10,'#dfc8ff');star(ctx,w-45,111,5,'#dfc8ff');}
 prop(ctx,story.scene,frame,w,h);bubble(ctx,story.lines[frame],speaker,w);ctx.restore();
 round(ctx,x,y,w,h,12,null,'#e1d6f4',3);
}
export async function renderGibi(a,b,story){
 const avatars=await Promise.all([avatar(a),avatar(b)]);
 const names=[a,b].map(u=>String(u?.user?.username??u?.username??'Membro'));
 const c=createCanvas(GIBI_WIDTH,GIBI_HEIGHT),ctx=c.getContext('2d');
 round(ctx,0,0,1000,756,22,'#191521');round(ctx,6,6,988,744,20,null,'#49405c',2);
 text(ctx,'GIBI',25,33,38,'#e6d9ff');text(ctx,'SUBSTANCY / TIRINHAS',974,35,15,'#a99abf','right');star(ctx,135,33,12,LILAC);
 for(let i=0;i<4;i++)panel(ctx,22+(i%2)*484,66+Math.floor(i/2)*332,472,320,story,i,avatars,names);
 text(ctx,'@'+names[0].slice(0,30)+'  +  @'+names[1].slice(0,30),500,737,16,'#c1b2db','center',false);
 return c.toBuffer('image/png');
}
