import {loadImage} from '@napi-rs/canvas';
import {fileURLToPath} from 'node:url';
import {COLLECTIONS} from './atelierCatalog.js';
const cache=new Map();
export function atlas(name){
  if(!cache.has(name)){
    const file=fileURLToPath(new URL('../assets/atelier/'+name+'.webp',import.meta.url));
    cache.set(name,loadImage(file).catch(err=>{
      cache.delete(name);
      console.warn('[atelier]',name,err.code??err.name);
      return null;
    }));
  }
  return cache.get(name);
}
export function collection(style){
  return COLLECTIONS[style?.scene?.index??style?.frame?.index??style?.pin?.index??0];
}
export async function loadArt(style={}){
  const [scenes,frames,pins]=await Promise.all([atlas('scenes'),style.frame&&atlas('frames'),style.pin&&atlas('pins')]);
  return {scenes,frames,pins};
}
export function panorama(c,sheet,index,x,y,w,h){
  if(!sheet)return false;
  const top=[2,315,628,942][index];
  const sw=sheet.width,sh=308;
  const scale=Math.max(w/sw,h/sh);
  c.drawImage(sheet,(sw-w/scale)/2,top+(sh-h/scale)/2,w/scale,h/scale,x,y,w,h);
  return true;
}
// Bounds measured against the 1254px original sheets. Transparent margins are asymmetric.
const frames=[
  [4,0,607,603,312,300,207],
  [618,0,628,602,920,301,202],
  [2,607,613,647,319,921,217],
  [616,604,638,650,902,902,202],
];
const pins=[[0,0,668,555],[700,0,554,541],[0,590,658,645],[690,544,506,680]];
export function drawFrame(c,img,index,cx,cy,r){
  if(!img)return;
  const [x,y,w,h,ax,ay,inner]=frames[index],f=img.width/1254,s=(r+3)/inner;
  c.drawImage(img,x*f,y*f,w*f,h*f,cx+(x-ax)*s,cy+(y-ay)*s,w*s,h*s);
}
export function drawPin(c,img,index,cx,cy,size){
  if(!img)return;
  const [x,y,w,h]=pins[index],f=img.width/1254,s=size/Math.max(w,h);
  c.drawImage(img,x*f,y*f,w*f,h*f,cx-w*s/2,cy-h*s/2,w*s,h*s);
}
export function blend(c,x,y,end,colors){
  const grad=c.createLinearGradient(x,y,end,y);
  colors.forEach((v,i)=>grad.addColorStop(i/(colors.length-1),v));
  return grad;
}
