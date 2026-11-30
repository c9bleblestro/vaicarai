export const NO_MENTIONS={parse:[],users:[],roles:[],repliedUser:false};
export const MAX_RULES=25;
export const trim=(v,n=400)=>String(v??'').trim().slice(0,n);
export function validRule(d){
 if(!['join','level'].includes(d.trigger)||!['role','message'].includes(d.action)||!/^\d{17,20}$/.test(d.targetId??''))return false;
 if(d.trigger==='level'&&(!Number.isInteger(d.threshold)||d.threshold<1||d.threshold>10000))return false;
 return d.action==='role'||!!trim(d.message,900);
}
export function matchesRule(r,event){
 if(!r.enabled||r.trigger!==event.trigger)return false;
 return event.trigger==='join'||(Number.isInteger(event.previous)&&Number.isInteger(event.level)&&event.previous<r.threshold&&event.level>=r.threshold);
}
export function eventKey(event){return event.trigger==='join'?'join:'+event.joinedTimestamp:'level:'+event.level;}
export function renderTemplate(template,{memberId,username,server,level}){return trim(template,900).replace(/\{(member|username|server|level)\}/g,(_,key)=>({member:'<@'+memberId+'>',username,server,level:String(level??0)})[key]??'').slice(0,1600);}
export function canUseStaff({manageGuild=false,moderate=false,kick=false,ban=false,role=false,configured=false}){return manageGuild||(configured?role:moderate||kick||ban);}
export function makeDrafts({now=Date.now,ttl=20*60_000,limit=400}={}){
 const map=new Map();return {get(token,guildId,userId){const d=map.get(token);if(!d||d.guildId!==guildId||d.userId!==userId)return null;if(now()-d.at>ttl){map.delete(token);return null;}return d;},set(token,d){for(const [k,v] of map)if(now()-v.at>ttl)map.delete(k);map.delete(token);while(map.size>=limit)map.delete(map.keys().next().value);map.set(token,{...d,at:now()});},delete(token){map.delete(token);}};
}
