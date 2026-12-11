import {clean,spotifyCover} from './soundCore.js';
export function actorInput(s){const a=String(s??'').trim().replace(/^@/,'').toLowerCase();if(a.length>253||!(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,62}$/.test(a)))throw Error('Informe seu @ do Bluesky, por exemplo nome.bsky.social.');return a;}
export function parseRocksky(data,did,now=Date.now()){
 if(!Array.isArray(data?.scrobbles))throw Error('O Rocksky não retornou um histórico reconhecido.');
 return data.scrobbles.flatMap(x=>{
  if(x?.did!==did)return [];
  const name=clean(x.title),artist=clean(x.artist),album=clean(x.album),time=Math.floor(Date.parse(x.date??x.createdAt)/1000);
  if(!name||!artist||!Number.isInteger(time)||time<1104537600||time>Math.floor(now/1000)+60)return [];
  let image=null;try{const u=new URL(x.albumArt??x.cover);if(u.origin==='https://i.scdn.co'&&/^\/image\/[0-9a-f]{40,64}$/i.test(u.pathname))image=spotifyCover(u.pathname.slice(7));}catch{}
  return [{name,artist,album,time,image,source:'rocksky'}];
 }).sort((a,b)=>b.time-a.time);
}
export async function publicQuery(origin,nsid,params,fetcher=fetch){
 if(!['https://api.rocksky.app','https://public.api.bsky.app'].includes(origin))throw Error('Origem inválida');
 const u=new URL('/xrpc/'+nsid,origin);for(const [k,v] of Object.entries(params))u.searchParams.set(k,String(v));
 let r;try{r=await fetcher(u,{headers:{Accept:'application/json','User-Agent':'SubstancySound/2.0'},redirect:'error',signal:AbortSignal.timeout(7000)});}catch{throw Error('A fonte musical não respondeu. Nenhuma conexão foi alterada.');}
 if(r.status===429)throw Error('A fonte limitou as consultas. Tente novamente mais tarde.');
 if(!r.ok)throw Error('A fonte retornou HTTP '+r.status+'. Confira a conta e tente novamente.');
 try{return await r.json();}catch{throw Error('A fonte não retornou dados válidos.');}
}
export async function blueskyProfile(actor,fetcher=fetch){const d=await publicQuery('https://public.api.bsky.app','app.bsky.actor.getProfile',{actor},fetcher);if(typeof d?.did!=='string'||!/^did:(plc:[a-z0-9]{24}|web:[a-zA-Z0-9._:%-]{1,230})$/.test(d.did)||typeof d.handle!=='string')throw Error('Perfil Bluesky não encontrado.');return d;}
export async function rockskyHistory(did,offset=0,fetcher=fetch){const data=await publicQuery('https://api.rocksky.app','app.rocksky.actor.getActorScrobbles',{did,limit:100,offset},fetcher);return {tracks:parseRocksky(data,did),size:data.scrobbles.length};}
