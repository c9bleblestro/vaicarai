import {getRocksky} from './soundRocksky.js';
import {presenceTrack,qualifyingDuration,visibleSpotify,rawPresence,rpcDiagnostic} from './soundCore.js';
import {getLink,setNow,clearNow,saveListens,rpcAccounts} from './soundDb.js';
import {getSonosphere} from './soundSonosphere.js';
let enabled=process.env.SOUND_DISCORD_PRESENCE==='true';
export const presenceEnabled=()=>enabled;
// Only request the privileged intent if the application flags explicitly permit it.
export async function detectPresence(client){
 if(process.env.SOUND_DISCORD_PRESENCE==='false'){enabled=false;return false;}
 if(process.env.SOUND_DISCORD_PRESENCE==='true')return true;
 try{const app=await client.rest.setToken(process.env.DISCORD_TOKEN).get('/oauth2/applications/@me');enabled=Boolean(Number(app?.flags??0)&(4096|8192));}catch{enabled=false;}
 return enabled;
}
const active=new Map(),queues=new Map(),fetches=new Map(),lastFetch=new Map(),authorized=new Set(),raw=new Map(),diagnostics=new Map();
const keyOf=(g,u)=>g+':'+u;
function latestPresence(guild,u){const k=keyOf(guild.id,u);const v=raw.get(k);return v?.p??guild.presences.cache.get(u)??guild.members.cache.get(u)?.presence;}
export function authorizeRpc(g,u){authorized.add(keyOf(g,u));}
export function forgetRpc(g,u){const k=keyOf(g,u);authorized.delete(k);raw.delete(k);diagnostics.delete(k);lastFetch.delete(k);}
function serialize(k,fn){const old=queues.get(k)??Promise.resolve();const next=old.catch(()=>{}).then(fn).catch(e=>console.warn('[SOUND PRESENCE]',e?.code??e?.name));queues.set(k,next);next.finally(()=>{if(queues.get(k)===next)queues.delete(k);});return next;}
export function observePresence(p){if(!presenceEnabled()||!p?.guild?.id||!p.userId||p.user?.bot)return;const g=p.guild.id,u=p.userId,k=g+':'+u;return serialize(k,async()=>{
 if(!authorized.has(k))return;
 const t=presenceTrack(p),old=active.get(k);
 if(old&&old.track.key===t?.key)return;
 if(old){clearTimeout(old.timer);active.delete(k);await clearNow(g,u);}
 const r=await getLink(g,u);if(!r||(await getSonosphere(g,u)||await getRocksky(g,u))){forgetRpc(g,u);return;}
 if(!t){const v=visibleSpotify(p);if(v)await setNow(r,v,Date.now()+45000);else await clearNow(g,u);return;}
 const observed=Date.now(),required=qualifyingDuration(t);
 if(required<15000||t.end-observed<required){await setNow(r,t,t.end);return;}
 await setNow(r,t,t.end);
 const entry={track:t,timer:null};active.set(k,entry);
 entry.timer=setTimeout(()=>void serialize(k,async()=>{
 if(active.get(k)!==entry)return;
 const latest=presenceTrack(latestPresence(p.guild,u));
 if(latest?.key!==t.key||!authorized.has(k)||!await getLink(g,u)||(await getSonosphere(g,u)||await getRocksky(g,u)))return;
 await saveListens(r,[t]);
 }),required);entry.timer.unref?.();
 });}
export function stopPresence(g,u){const k=g+':'+u;forgetRpc(g,u);return serialize(k,async()=>{const old=active.get(k);if(old)clearTimeout(old.timer);active.delete(k);await clearNow(g,u);});}

export function installRawRpc(client){
 function ingest(gid,data){
  if(!presenceEnabled()||!data?.user?.id||!authorized.has(keyOf(gid,data.user.id)))return;
  const guild=client.guilds.cache.get(gid);if(!guild)return;
  const p=rawPresence(data,guild);if(!p)return;
  const k=keyOf(gid,p.userId);
  // Keep only Spotify metadata and the status of the consenting member.
  p.activities=p.activities.filter(a=>String(a.name).toLowerCase()==='spotify'&&Number(a.type)===2);
  raw.set(k,{p,at:Date.now()});diagnostics.set(k,{at:Date.now(),received:true});
  void observePresence(p);
 }
 client.ws.on('PRESENCE_UPDATE',d=>ingest(d.guild_id,d));
 client.ws.on('GUILD_MEMBERS_CHUNK',d=>{for(const p of d.presences??[])ingest(d.guild_id,p);});
 client.ws.on('GUILD_CREATE',d=>{for(const p of d.presences??[])ingest(d.id,p);});
 client.on('shardDisconnect',()=>{for(const k of raw.keys())raw.delete(k);});
}
export async function startPresence(client){
 if(!presenceEnabled())return;
 try{for(const r of await rpcAccounts())authorizeRpc(r.guildId,r.userId);}catch(e){console.warn('[SOUND RPC LOAD]',e?.code??e?.name);}
 async function sweep(){for(const k of authorized){const [g,u]=k.split(':'),guild=client.guilds.cache.get(g);if(!guild)continue;const p=latestPresence(guild,u);if(p&&visibleSpotify(p))void observePresence(p);}
 for(const [key,v] of active)if(v.track.end<Date.now()-10000){clearTimeout(v.timer);active.delete(key);}
 }
 const t=setInterval(()=>void sweep().catch(()=>{}),30000);t.unref?.();await sweep();
 console.log('[SOUND RPC] Leitor Gateway ativo; contas autorizadas:',authorized.size);
}
export async function diagnoseRpc(guild,u){const enabled=presenceEnabled();if(!await getLink(guild.id,u))return {enabled,linked:false};if(await getSonosphere(guild.id,u)||await getRocksky(guild.id,u))return {enabled,linked:true,external:true};await currentSpotify(guild,u);const k=keyOf(guild.id,u),d=rpcDiagnostic(latestPresence(guild,u));return {...d,enabled,linked:true,rawReceived:!!diagnostics.get(k),lastPacketAt:diagnostics.get(k)?.at??null,requested:lastFetch.has(k)};}
export async function currentSpotify(guild,userId){
 if(!presenceEnabled()||!guild||!userId||!await getLink(guild.id,userId)||(await getSonosphere(guild.id,userId)||await getRocksky(guild.id,userId)))return null;
 authorizeRpc(guild.id,userId);
 let p=latestPresence(guild,userId);
 let t=visibleSpotify(p);
 const k=guild.id+':'+userId;
 if(!t&&Date.now()-(lastFetch.get(k)??0)>20000){
  if(!fetches.has(k)){
   if(lastFetch.size>=5000)lastFetch.delete(lastFetch.keys().next().value);
   lastFetch.set(k,Date.now());
   const task=guild.members.fetch({user:[userId],withPresences:true,time:5000}).catch(()=>null).finally(()=>fetches.delete(k));
   fetches.set(k,task);
  }
  await fetches.get(k);
  p=latestPresence(guild,userId);t=visibleSpotify(p);
 }
 if(t)await observePresence(p);
 return t;
}
