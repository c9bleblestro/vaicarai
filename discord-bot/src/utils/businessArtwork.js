import {createCanvas,loadImage} from '@napi-rs/canvas';
// Small, original vector illustrations: no text, prices, user data or imitation buttons.
const palette={
 barraca:['#e2ab70','#a44b38'],cafeteria:['#c99160','#794d3f'],oficina:['#9ba7b6','#48627c'],
 restaurante:['#70beb7','#226e7a'],agencia:['#a6a0d2','#584d85'],startup:['#8dbce2','#3c658f'],
 resort:['#dfc48c','#967c51'],porto:['#7cabb3','#315d71'],home:['#e3be79','#967041'],store:['#c1b6a2','#847259']
};
const poly=(points,fill,stroke='none')=>'<polygon points="'+points+'" fill="'+fill+'" stroke="'+stroke+'" stroke-width="1.4" stroke-linejoin="round"/>';
const rect=(x,y,w,h,fill,r=0)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+r+'" fill="'+fill+'"/>';
const path=(d,stroke,width=3)=>'<path d="'+d+'" stroke="'+stroke+'" stroke-width="'+width+'" fill="none" stroke-linecap="round" stroke-linejoin="round"/>';
const ellipse=(x,y,rx,ry,fill)=>'<ellipse cx="'+x+'" cy="'+y+'" rx="'+rx+'" ry="'+ry+'" fill="'+fill+'"/>';
function block(x,y,w,d,h,front,side,top){
 const X=x+w,Y=y-d;
 return poly([x,y-h,X,Y-h,X+w*.42,Y-h+d*.55,x+w*.42,y-h+d*.55].join(' '),top)
 +poly([x,y-h,x+w*.42,y-h+d*.55,x+w*.42,y+d*.55,x,y].join(' '),front)
 +poly([x+w*.42,y-h+d*.55,X+w*.42,Y-h+d*.55,X+w*.42,Y+d*.55,x+w*.42,y+d*.55].join(' '),side);
}
// Facades use a consistent perspective and strong silhouettes at Discord thumbnail size.
function facade(x,y,w,h,front,roof,windows=3){
 let out=rect(x,y,w,h,front,3)+rect(x-4,y-9,w+8,12,roof,3)+rect(x+7,y+h-8,w-14,8,'#26333d',2);
 for(let i=0;i<windows;i++){const ww=(w-18)/windows;out+=rect(x+9+i*ww,y+12,ww-5,Math.min(25,h-25),'#263d4a',3)+rect(x+11+i*ww,y+14,ww-9,3,'#b4d1d5',1);}
 return out;
}
function awning(x,y,w,a,b){
 let s='';const n=6;for(let i=0;i<n;i++){const z=x+i*w/n;s+=poly(z+','+y+' '+(z+w/n)+','+y+' '+(z+w/n-3)+','+(y+14)+' '+(z-3)+','+(y+14),i%2?a:b);}
 return s+rect(x-3,y+13,w,4,'#26333d',2);
}
function tree(x,y){return rect(x-2,y-13,4,17,'#785b44',1)+ellipse(x,y-21,10,14,'#4e887c')+ellipse(x-4,y-24,5,9,'#76a795');}
function building(key,a,b){
 switch(key){
 case 'barraca':return rect(51,85,87,57,'#d4aa77',4)+rect(57,93,75,23,'#314451',3)+rect(61,123,67,12,'#e8c795',2)+awning(50,75,90,'#e6d3af','#b65845')+rect(48,141,94,8,b,3)+ellipse(64,111,6,3,'#d6a758')+ellipse(81,111,6,3,'#d6a758')+tree(154,145);
 case 'cafeteria':return facade(39,75,111,73,'#cc9c76',b,2)+awning(40,103,108,'#f0dcc2',b)+rect(85,121,20,27,'#243a44',2)+ellipse(160,134,12,4,'#ad8059')+rect(158,134,4,15,'#705742')+ellipse(160,130,5,3,'#f0e3cc')+tree(28,145);
 case 'oficina':return facade(34,83,130,63,'#9ba7ad',b,1)+rect(47,104,55,42,'#304250',3)+rect(108,104,43,42,'#455865',2)+[0,1,2,3].map(i=>rect(112,108+i*8,35,2,'#a7b5bf',1)).join('')+path('M57 136 L64 121 H84 L91 136 Z','#e5b476',3)+ellipse(65,138,5,5,'#202d38')+ellipse(84,138,5,5,'#202d38');
 case 'restaurante':return facade(36,78,116,70,'#d9c7a9',b,3)+awning(36,108,116,'#e6eee6',b)+rect(82,124,22,24,'#23434c',2)+ellipse(95,68,22,14,'#dce9df')+ellipse(95,68,14,8,b)+path('M86 68 Q95 61 104 68 Q95 75 86 68 M104 68 L109 63 V73 Z','#e6eee6',2)+tree(164,146);
 case 'agencia':return facade(48,65,104,83,a,b,3)+rect(58,96,84,13,'#343a53',2)+path('M66 102 H84 M89 102 H116 M121 102 H133','#c6bbe6',2)+rect(89,121,22,27,'#293b4a',2)+tree(31,145);
 case 'startup':return facade(44,67,57,81,'#8aabc3',b,2)+facade(103,44,54,104,'#6c96b7',b,2)+[0,1,2].map(i=>rect(112,79+i*17,35,9,'#bfdce5',2)).join('')+path('M130 44 V28','#93c8de',3)+ellipse(130,28,4,4,'#d4b976')+tree(28,146);
 case 'resort':return rect(30,130,137,21,'#6faeb5',7)+facade(60,68,78,62,'#e3cfaa',b,3)+facade(34,94,35,35,'#d5bb92',b,1)+facade(129,94,35,35,'#d5bb92',b,1)+ellipse(98,143,26,6,'#b3d5d5')+tree(25,132)+tree(174,132);
 case 'porto':return rect(21,118,158,33,'#5b9ba9',5)+rect(24,117,114,15,'#a99b81',2)+facade(38,84,58,34,'#bac3bd',b,2)+path('M120 116 V51 H162 L145 62 M120 51 L106 70 M151 60 V93','#d3ac67',5)+rect(140,91,21,15,'#b87858',2)+rect(101,133,64,10,'#d3d8cd',4)+poly('109,143 156,143 148,151 118,151','#334e60')+rect(122,122,26,11,'#cfd1c8',2);
 default:return facade(41,81,57,66,'#b8b1a3',b,2)+facade(96,54,60,93,a,b,2)+[0,1,2].map(i=>rect(106,82+i*16,38,8,'#d6c6a0',2)).join('')+tree(27,146)+tree(171,146);
 }
}
export function businessSvg(key){
 const [a,b]=palette[key]??palette.home;
 return '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 200 200"><defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#28323c"/><stop offset="1" stop-color="#171e27"/></linearGradient></defs><rect x="0" y="0" width="200" height="200" rx="24" fill="url(#bg)"/><rect x="4" y="4" width="192" height="192" rx="21" fill="none" stroke="'+a+'" stroke-opacity=".28"/>'+ellipse(100,101,77,77,'#ffffff08')+ellipse(100,158,80,16,'#10171e')+poly('19,145 99,121 181,145 100,174','#44515a')+poly('19,145 100,174 181,145 181,152 100,182 19,152','#293640')+building(key,a,b)+rect(84,187,32,3,a,1.5)+'</svg>';
}
const cache=new Map();
export async function businessThumbnail(key){
 const safe=Object.hasOwn(palette,key)?key:'home';
 if(!cache.has(safe)){
  const promise=(async()=>{const image=await loadImage(Buffer.from(businessSvg(safe)));const canvas=createCanvas(240,240);canvas.getContext('2d').drawImage(image,0,0,240,240);return canvas.toBuffer('image/png');})().catch(e=>{cache.delete(safe);throw e;});
  cache.set(safe,promise);
 }
 return cache.get(safe);
}
