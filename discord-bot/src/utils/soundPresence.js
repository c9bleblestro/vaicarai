import {presenceTrack,qualifyingDuration} from './soundCore.js';
import {getLink,setNow,clearNow,saveListens} from './soundDb.js';
let enabled=process.env.SOUND_DISCORD_PRESENCE==='true';
export const presenceEnabled=()=>enabled;
// Only request the privileged intent if the application flags explicitly permit it.
export async function detectPresence(client){
 if(process.env.SOUND_DISCORD_PRESENCE==='false'){enabled=false;return false;}
 if(process.env.SOUND_DISCORD_PRESENCE==='true')return true;
 try{const app=await client.rest.setToken(process.env.DISCORD_TOKEN).get('/oauth2/applications/@me');enabled=Boolean(Number(app?.flags??0)&(4096|8192));}catch{enabled=false;}
 return enabled;
}
const active=new Map(),queues=new Map();
function serialize(k,fn){const old=queues.get(k)??Promise.resolve();const next=old.catch(()=>{}).then(fn).catch(e=>console.warn('[SOUND PRESENCE]',e?.code??e?.name));queues.set(k,next);next.finally(()=>{if(queues.get(k)===next)queues.delete(k);});return next;}
export function observePresence(p){if(!presenceEnabled()||!p?.guild?.id||!p.userId||p.user?.bot)return;const g=p.guild.id,u=p.userId,k=g+':'+u;return serialize(k,async()=>{
 const t=presenceTrack(p),old=active.get(k);
 if(old&&old.track.key===t?.key)return;
 if(old){clearTimeout(old.timer);active.delete(k);await clearNow(g,u);}
 if(!t)return;
 const r=await getLink(g,u);if(!r)return;
 const observed=Date.now(),required=qualifyingDuration(t);
 if(required<15000||t.end-observed<required){await setNow(r,t,t.end);return;}
 await setNow(r,t,t.end);
 const entry={track:t,timer:null};active.set(k,entry);
 entry.timer=setTimeout(()=>void serialize(k,async()=>{
 if(active.get(k)!==entry)return;
 const latest=presenceTrack(p.guild.presences.cache.get(u));
 if(latest?.key!==t.key||!await getLink(g,u))return;
 await saveListens(r,[t]);
 }),required);entry.timer.unref?.();
 });}
export function stopPresence(g,u){const k=g+':'+u;return serialize(k,async()=>{const old=active.get(k);if(old)clearTimeout(old.timer);active.delete(k);await clearNow(g,u);});}
export function startPresence(client){if(!presenceEnabled())return;for(const g of client.guilds.cache.values())for(const p of g.presences.cache.values())if(presenceTrack(p))void observePresence(p);
 const timer=setInterval(()=>{for(const [key,v] of active)if(v.track.end<Date.now()-10000){clearTimeout(v.timer);active.delete(key);}},60000);timer.unref?.();}
