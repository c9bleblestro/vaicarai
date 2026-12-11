import prisma from '../database/client.js';
import {clean,norm,parseListen} from './soundCore.js';
import {ensureSound,saveListens,setNow} from './soundDb.js';
let next=0,blocked=0;
export class SonosphereError extends Error{constructor(message,status){super(message);this.status=status;}}
async function request(path,query={},token=null,fetcher=fetch){
 const url=new URL(path,'https://sonosphere.fm');for(const [k,v] of Object.entries(query))url.searchParams.set(k,String(v));
 if(fetcher===fetch){const now=Date.now(),at=Math.max(now,next,blocked);if(at-now>10000)throw new SonosphereError('Sonosphere limitou as consultas. Tente mais tarde.',429);next=at+300;if(at>now)await new Promise(r=>setTimeout(r,at-now));}
 let r;try{r=await fetcher(url,{headers:{Accept:'application/json','User-Agent':'SubstancySound/1.0',...(token?{Authorization:'Token '+token}:{})},redirect:'error',signal:AbortSignal.timeout(8000)});}catch{throw new SonosphereError('Não foi possível acessar o Sonosphere agora.',503);}
 if(r.status===429){if(fetcher===fetch)blocked=Date.now()+Math.min(600000,Math.max(10000,Number(r.headers.get('Retry-After')||30)*1000));throw new SonosphereError('Sonosphere limitou as consultas. Tente mais tarde.',429);}
 if(r.status===403||r.status===404)throw new SonosphereError('Perfil privado ou inexistente no Sonosphere. Confira a visibilidade da sua atividade.',r.status);
 if(r.status===401)throw new SonosphereError('Token Sonosphere inválido.',401);
 if(r.status===204)return null;
 if(!r.ok)throw new SonosphereError('Sonosphere indisponível.',r.status);
 try{return await r.json();}catch{throw new SonosphereError('Sonosphere não retornou JSON válido.',502);}
}
const userPath=name=>'/1/user/'+encodeURIComponent(name);
export function sonoImage(v){try{const u=new URL(v);return u.origin==='https://sonosphere.fm'&&/^\/api\/image\/[a-zA-Z0-9_-]{1,180}$/.test(u.pathname)&&!u.search&&!u.hash?u.href:null;}catch{return null;}}
export function mapNow(d){
 const x=d?.nowPlaying;if(x===null)return null;if(!x||typeof x!=='object')throw new SonosphereError('Resposta de música atual desconhecida.',502);
 const name=clean(x.title),artist=clean(x.artist);if(!name||!artist)throw new SonosphereError('Música atual sem metadados suficientes.',502);
 return {name,artist,album:clean(x.album),image:sonoImage(x.imageUrl),source:'sonosphere',playing:true};
}
export function mapHistory(d){
 if(!Array.isArray(d?.payload?.listens))throw new SonosphereError('Resposta de histórico desconhecida.',502);
 return d.payload.listens.map(x=>{const t=parseListen(x,{source:'sonosphere'});return t?{...t,image:sonoImage(x.track_metadata?.additional_info?.image_url)??t.image}:null;}).filter(Boolean).sort((a,b)=>b.time-a.time);
}
export async function verifySonosphere(token,fetcher=fetch){
 token=String(token??'').trim();if(!/^[!-~]{8,256}$/.test(token))throw new Error('Copie o token criado em Settings → Applications do Sonosphere.');
 const d=await request('/1/validate-token',{},token,fetcher);
 if(d?.valid!==true||typeof d.user_name!=='string'||!d.user_name.trim()||d.user_name.length>100)throw new Error('O Sonosphere não reconheceu este token.');
 const name=d.user_name;
 const history=await request(userPath(name)+'/listens',{count:1},null,fetcher);const tracks=mapHistory(history);
 const now=mapNow(await request('/api/user/nowplaying',{name},null,fetcher));
 return {name,tracks,now};
}
export async function getSonosphere(g,u){await ensureSound();return (await prisma.$queryRawUnsafe('SELECT * FROM "SoundSonosphere" WHERE "guildId"=$1 AND "userId"=$2',g,u))[0]??null;}
export async function connectSonosphere(g,u,name){
 await ensureSound();try{await prisma.$transaction(async tx=>{
 await tx.$queryRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1))::text',g+':'+u);
 const old=(await tx.$queryRawUnsafe('SELECT "nameKey" FROM "SoundSonosphere" WHERE "guildId"=$1 AND "userId"=$2',g,u))[0];
 if(old&&old.nameKey!==norm(name))throw Error('Desconecte o Sound antes de trocar para outro perfil musical, para não misturar históricos.');
 await tx.$executeRawUnsafe('INSERT INTO "SoundSonosphere" ("guildId","userId","name","nameKey") VALUES ($1,$2,$3,$4) ON CONFLICT ("guildId","userId") DO UPDATE SET "name"=EXCLUDED."name","status"=\'pending\',"checkedAt"=NULL',g,u,name,norm(name));
 });}catch(e){if(e.meta?.code==='23505')throw Error('Este perfil Sonosphere já foi vinculado neste servidor.');throw e;}
}
const running=new Map();
export async function syncSonosphere(r,{force=false}={}){
 const key=r.guildId+':'+r.userId;const old=running.get(key);if(old)return old;
 const job=(async()=>{
 const cfg=await getSonosphere(r.guildId,r.userId);if(!cfg)return null;
 if(cfg.status==='private')return {linked:true,error:'Perfil privado ou indisponível. Refaça a vinculação quando estiver público.'};
 if(!force&&cfg.checkedAt&&Date.now()-new Date(cfg.checkedAt).getTime()<60000)return {linked:true,cached:true};
 try{
 const live=mapNow(await request('/api/user/nowplaying',{name:cfg.name}));
 const latest=mapHistory(await request(userPath(cfg.name)+'/listens',{count:100}));
 const still=await getSonosphere(r.guildId,r.userId);if(!still||still.nameKey!==cfg.nameKey)return null;
 await saveListens({...r,sonoName:cfg.nameKey},latest);
 if(live)await setNow({...r,sonoName:cfg.nameKey},live,Date.now()+100000);
 else await prisma.$executeRawUnsafe('DELETE FROM "SoundNow" WHERE "guildId"=$1 AND "userId"=$2 AND "data"->>\'source\'=\'sonosphere\' AND EXISTS (SELECT 1 FROM "SoundSonosphere" WHERE "guildId"=$1 AND "userId"=$2 AND "nameKey"=$3)',r.guildId,r.userId,cfg.nameKey);
 // Backfill historical pages gradually, from oldest imported timestamp.
 const oldest=latest.at(-1)?.time;
 let cursor=cfg.cursor??oldest??0,done=cfg.backfillDone;
 if(!done&&cursor>0){
 const older=mapHistory(await request(userPath(cfg.name)+'/listens',{count:100,max_ts:cursor}));
 await saveListens({...r,sonoName:cfg.nameKey},older);
 const bottom=older.at(-1)?.time;
 if(!bottom||bottom>=cursor||older.length<100)done=true;
 if(bottom&&bottom<cursor)cursor=bottom;
 }
 await prisma.$executeRawUnsafe('UPDATE "SoundSonosphere" SET "checkedAt"=now(),"status"=\'ok\',"cursor"=$4,"backfillDone"=$5 WHERE "guildId"=$1 AND "userId"=$2 AND "nameKey"=$3',r.guildId,r.userId,cfg.nameKey,cursor,done);
 return {linked:true,live,latest:latest[0]??null};
 }catch(e){
 const status=e.status===403||e.status===404?'private':'error';
 await prisma.$executeRawUnsafe('UPDATE "SoundSonosphere" SET "checkedAt"=now(),"status"=$4 WHERE "guildId"=$1 AND "userId"=$2 AND "nameKey"=$3',r.guildId,r.userId,cfg.nameKey,status);
 await prisma.$executeRawUnsafe('DELETE FROM "SoundNow" WHERE "guildId"=$1 AND "userId"=$2 AND "data"->>\'source\'=\'sonosphere\' AND EXISTS (SELECT 1 FROM "SoundSonosphere" WHERE "guildId"=$1 AND "userId"=$2 AND "nameKey"=$3)',r.guildId,r.userId,cfg.nameKey);
 return {linked:true,error:e instanceof SonosphereError?e.message:'Não consegui sincronizar seu histórico agora.'};
 }
 })();running.set(key,job);try{return await job;}finally{running.delete(key);}
}
export function startSonosphere(client){let busy=false;async function tick(){if(busy)return;busy=true;try{await ensureSound();const rows=await prisma.$queryRawUnsafe('SELECT s."guildId",s."userId" FROM "SoundSonosphere" s JOIN "SoundAccount" a USING ("guildId","userId") WHERE a."enabled"=true AND s."status"<>\'private\' AND (s."checkedAt" IS NULL OR s."checkedAt"<now()-interval \'90 seconds\') ORDER BY s."checkedAt" NULLS FIRST LIMIT 15');for(const r of rows){if(client.guilds.cache.has(r.guildId))await syncSonosphere(r).catch(()=>{});}}catch(e){console.warn('[SOUND SONOSPHERE]',e?.code??e?.name);}finally{busy=false;}}const timer=setInterval(tick,60000);timer.unref?.();void tick();}
