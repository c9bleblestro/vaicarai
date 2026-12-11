import prisma from '../database/client.js';
import {randomBytes} from 'node:crypto';
import {actorInput,blueskyProfile,rockskyHistory} from './soundRockskyCore.js';
import {ensureSound,saveListens} from './soundDb.js';
const pending=new Map(),jobs=new Map(),checks=new Map();
const key=(g,u)=>g+':'+u;
export async function getRocksky(g,u){await ensureSound();return (await prisma.$queryRawUnsafe('SELECT * FROM "SoundRocksky" WHERE "guildId"=$1 AND "userId"=$2',g,u))[0]??null;}
export async function prepareRocksky(g,u,input){
 const k=key(g,u);if(Date.now()-(checks.get(k)??0)<5000)throw Error('Aguarde alguns segundos antes de consultar novamente.');
 if(checks.size>=3000)checks.delete(checks.keys().next().value);checks.set(k,Date.now());
 const p=await blueskyProfile(actorInput(input)),history=await rockskyHistory(p.did);
 if(!history.tracks.length)throw Error('Nenhuma reprodução válida no Rocksky. Conecte o Spotify no site, ouça uma música e confira se ela aparece lá. Não houve vinculação.');
 const code='SOUND-'+randomBytes(5).toString('hex').toUpperCase();
 if(pending.size>=3000)pending.delete(pending.keys().next().value);
 pending.set(k,{did:p.did,handle:p.handle,code,expires:Date.now()+15*60000});
 return {handle:p.handle,code,track:history.tracks[0]};
}
export async function confirmRocksky(g,u,name){
 const k=key(g,u),p=pending.get(k);if(!p||p.expires<Date.now()){pending.delete(k);throw Error('Verificação expirada. Inicie a conexão novamente.');}
 const profile=await blueskyProfile(p.did);if(profile.did!==p.did||!String(profile.description??'').split(/\s+/).includes(p.code))throw Error('O código ainda não está na bio do Bluesky. Salve o perfil e tente novamente.');
 const h=await rockskyHistory(p.did);if(!h.tracks.length)throw Error('Nenhuma música recebida; a conta não foi vinculada.');
 await ensureSound();
 try{await prisma.$transaction(async tx=>{
 await tx.$queryRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1))::text',k);
 const existing=(await tx.$queryRawUnsafe('SELECT "did" FROM "SoundRocksky" WHERE "guildId"=$1 AND "userId"=$2',g,u))[0];
 if(existing&&existing.did!==p.did)throw Error('Para trocar de perfil Rocksky, desconecte o Sound primeiro.');
 await tx.$executeRawUnsafe('INSERT INTO "SoundAccount" ("guildId","userId","name") VALUES ($1,$2,$3) ON CONFLICT ("guildId","userId") DO UPDATE SET "enabled"=true,"name"=EXCLUDED."name"',g,u,name.slice(0,100));
 await tx.$executeRawUnsafe('DELETE FROM "SoundSonosphere" WHERE "guildId"=$1 AND "userId"=$2',g,u);
 await tx.$executeRawUnsafe('DELETE FROM "SoundNow" WHERE "guildId"=$1 AND "userId"=$2',g,u);
 await tx.$executeRawUnsafe('INSERT INTO "SoundRocksky" ("guildId","userId","did","handle") VALUES ($1,$2,$3,$4) ON CONFLICT ("guildId","userId") DO UPDATE SET "handle"=EXCLUDED."handle","status"=\'pending\',"checkedAt"=NULL',g,u,p.did,profile.handle);
 });}catch(e){if(e.meta?.code==='23505')throw Error('Esse perfil já está vinculado a outro membro neste servidor.');throw e;}
 await saveListens({guildId:g,userId:u,rockDid:p.did},h.tracks);
 pending.delete(k);
 await prisma.$executeRawUnsafe('UPDATE "SoundRocksky" SET "status"=\'ok\',"checkedAt"=now() WHERE "guildId"=$1 AND "userId"=$2 AND "did"=$3',g,u,p.did);
 return {handle:profile.handle,track:h.tracks[0]};
}
export async function syncRocksky(r,{force=false}={}){
 const k=key(r.guildId,r.userId);if(jobs.has(k))return jobs.get(k);
 const job=(async()=>{
 const cfg=await getRocksky(r.guildId,r.userId);if(!cfg)return null;
 if(cfg.checkedAt&&Date.now()-new Date(cfg.checkedAt).getTime()<(force?15000:120000))return {linked:true,status:cfg.status};
 try{
 const first=await rockskyHistory(cfg.did);if(first.tracks.length)await saveListens({...r,rockDid:cfg.did},first.tracks);
 let offset=cfg.offset,done=cfg.done;
 if(!done&&first.size===100){const page=await rockskyHistory(cfg.did,offset);await saveListens({...r,rockDid:cfg.did},page.tracks);if(page.size<100)done=true;else offset=Math.max(100,offset+80);}
 else if(first.size<100)done=true;
 await prisma.$executeRawUnsafe('UPDATE "SoundRocksky" SET "status"=$4,"checkedAt"=now(),"offset"=$5,"done"=$6 WHERE "guildId"=$1 AND "userId"=$2 AND "did"=$3',r.guildId,r.userId,cfg.did,first.tracks.length?'ok':'empty',offset,done);
 return {linked:true,status:first.tracks.length?'ok':'empty',track:first.tracks[0]};
 }catch(e){await prisma.$executeRawUnsafe('UPDATE "SoundRocksky" SET "status"=\'error\',"checkedAt"=now() WHERE "guildId"=$1 AND "userId"=$2 AND "did"=$3',r.guildId,r.userId,cfg.did);return {linked:true,status:'error',error:e.message};}
 })();jobs.set(k,job);try{return await job;}finally{jobs.delete(k);}
}
export function startRocksky(client){let busy=false;const tick=async()=>{if(busy)return;busy=true;try{await ensureSound();const rows=await prisma.$queryRawUnsafe('SELECT s."guildId",s."userId" FROM "SoundRocksky" s JOIN "SoundAccount" a USING ("guildId","userId") WHERE a."enabled"=true AND (s."checkedAt" IS NULL OR s."checkedAt"<now()-interval \'3 minutes\') ORDER BY s."checkedAt" NULLS FIRST LIMIT 12');for(const row of rows){if(client.guilds.cache.has(row.guildId))await syncRocksky(row);}}catch(e){console.warn('[SOUND ROCKSKY]',e?.code??e?.name);}finally{busy=false;}};const timer=setInterval(tick,60000);timer.unref?.();void tick();}
