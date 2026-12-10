import {CATALOG,COLLECTIONS} from './vipStoreData.js';
import {installVipArtwork} from './vipStoreDb.js';
import {loadImage,createCanvas} from '@napi-rs/canvas';
const MAX=8*1024*1024;
export const ART_KEYS=[...CATALOG.map(x=>x.key),...COLLECTIONS.flatMap(x=>['reward_'+x.key,'cover_'+x.key])];
export async function validateVipArtPack(pack){
 if(pack?.format!=='substancy-vip-art-v1'||!pack.assets||typeof pack.assets!=='object'||Array.isArray(pack.assets))throw Error('Formato de pacote inválido.');
 const keys=Object.keys(pack.assets);if(keys.length!==ART_KEYS.length||!ART_KEYS.every(k=>Object.hasOwn(pack.assets,k)))throw Error('O pacote deve conter as 21 artes originais.');
 const result=[];let size=0;
 for(const key of ART_KEYS){
  const v=pack.assets[key];if(typeof v!=='string'||v.length>2000000||!/^[A-Za-z0-9+/]+={0,2}$/.test(v))throw Error('Arquivo inválido: '+key);
  const data=Buffer.from(v,'base64');size+=data.length;
  if(size>MAX||data.length<33||!data.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||data.toString('ascii',12,16)!=='IHDR')throw Error('PNG inválido: '+key);
  const w=data.readUInt32BE(16),h=data.readUInt32BE(20);if(w<1||h<1||w>1024||h>1024||w*h>1024*1024)throw Error('Dimensões inválidas: '+key);
  const img=await loadImage(data);if(img.width!==w||img.height!==h)throw Error('Imagem inválida: '+key);
  const canvas=createCanvas(w,h),ctx=canvas.getContext('2d');ctx.drawImage(img,0,0);const normalized=canvas.toBuffer('image/png');result.push([key,normalized]);
 }
 if(result.reduce((n,[,b])=>n+b.length,0)>MAX)throw Error('Pacote final excede 8 MB.');
 return result;
}
export async function importVipArtPack(guildId,attachment){
 if(!attachment||!Number.isSafeInteger(attachment.size)||attachment.size<1||attachment.size>MAX||!attachment.name?.toLowerCase().endsWith('.json'))throw Error('Anexe o pacote JSON de artes (até 8 MB).');
 const url=new URL(attachment.url);if(url.protocol!=='https:'||!['cdn.discordapp.com','media.discordapp.net'].includes(url.hostname)||!url.pathname.startsWith('/attachments/'))throw Error('Anexo inválido.');
 const r=await fetch(url.href,{signal:AbortSignal.timeout(20000),redirect:'error'});if(!r.ok||!r.body)throw Error('Não consegui baixar o pacote.');
 const reader=r.body.getReader();let n=0;const chunks=[];
 while(true){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>MAX){await reader.cancel();throw Error('Pacote muito grande.');}chunks.push(Buffer.from(value));}
 let pack;try{pack=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw Error('JSON inválido.');}
 return installVipArtwork(guildId,await validateVipArtPack(pack));
}
