import {ChannelType} from 'discord.js';
export const MIN=60000, DAY=1440*MIN, BLOCK=15*MIN, RATE=100;
const BRT=180*MIN;
export const dayOf=t=>new Date(t-BRT).toISOString().slice(0,10);
export const time=ms=>{
  const m=Math.floor(ms/MIN),h=Math.floor(m/60);
  return h?h+'h '+String(m%60).padStart(2,'0')+'min':m+'min';
};
export const number=n=>n.toLocaleString('pt-BR');
export function eligible(guild){
  const rooms=new Map(),people=new Set();
  for(const state of guild.voiceStates.cache.values()){
    if(!state.channelId||state.channelId===guild.afkChannelId||!state.member?.user||
      state.member.user.bot||state.selfDeaf||state.serverDeaf||state.deaf||state.channel?.type===ChannelType.GuildStageVoice)continue;
    if(!rooms.has(state.channelId))rooms.set(state.channelId,[]);
    rooms.get(state.channelId).push(state.id);
  }
  for(const ids of rooms.values())if(ids.length>=2)for(const id of ids)people.add(id);
  return people;
}
export function splitDay(start,end){
  const parts=[];
  while(start<end){
    const next=(Math.floor((start-BRT)/DAY)+1)*DAY+BRT;
    const stop=Math.min(next,end);
    parts.push({day:dayOf(start),start,stop});start=stop;
  }
  return parts;
}
// Preserves all unconverted old minutes at their previous rate. Only full blocks
// can be redeemed. The cumulative calculation never rounds on each click.
export function quote(legacyMinutes,newMs,previous={}){
  const old=Math.max(0,legacyMinutes||0)*MIN;
  const total=old+newMs,blocks=Math.floor(total/BLOCK);
  const legacy=Math.min(old,blocks*BLOCK);
  const paid=blocks*RATE+Math.round(legacy*100/(60*MIN));
  return {total,blocks,paid,available:Math.max(0,paid-(previous?.paid??0)),rest:total%BLOCK};
}
export function aggregate(rows,legacy,prior,now=Date.now()){
  const today=dayOf(now);
  const monday=dayOf(now-((new Date(today+'T00:00:00Z').getUTCDay()+6)%7)*DAY);
  const days=new Map(rows.map(r=>[r.day,r.ms]));
  const week=Array.from({length:7},(_,i)=>{
    const day=dayOf(Date.parse(monday+'T00:00:00Z')+BRT+i*DAY);
    return {day,ms:days.get(day)??0};
  });
  return {...quote(legacy,rows.reduce((n,r)=>n+r.ms,0),prior),today,week,
    month:rows.reduce((n,r)=>n+(r.day.slice(0,7)===today.slice(0,7)?r.ms:0),0),
    todayMs:days.get(today)??0,weekMs:week.reduce((n,r)=>n+r.ms,0)};
}
export async function serial(db,fn){
  for(let i=0;;i++){
    try{return await db.$transaction(fn,{isolationLevel:'Serializable'});}
    catch(e){if(i>=3||!['P2034','P2002'].includes(e.code))throw e;}
  }
}
export async function summary(db,guildId,userId,now=Date.now()){
  const where={guildId,userId};
  const [rows,eco,prior]=await Promise.all([
    db.socialVoiceDay.findMany({where,select:{day:true,ms:true}}),
    db.economy.findUnique({where:{userId_guildId:where},select:{callMinutes:true}}),
    db.socialVoiceClaim.findUnique({where:{guildId_userId:where}}),
  ]);
  return aggregate(rows,eco?.callMinutes??0,prior,now);
}
export function claim(db,guildId,userId){
  return serial(db,async tx=>{
    const {blocks,paid,available}=await summary(tx,guildId,userId);
    if(!available)return 0;
    const ids={guildId,userId};
    await tx.socialVoiceClaim.upsert({where:{guildId_userId:ids},create:{...ids,blocks,paid},update:{blocks,paid}});
    await tx.economy.upsert({where:{userId_guildId:ids},create:{...ids,balance:available},update:{balance:{increment:available}}});
    return available;
  });
}
// Each batch contains at most one interval per member/day. PostgreSQL serializes
// conflicts and clips replays and overlapping deployments to the saved watermark.
export async function persist(db,guildId,parts){
  if(!parts.length)return;
  const payload=JSON.stringify(parts);
  await db.$executeRaw`INSERT INTO "SocialVoiceDay" AS d ("guildId","userId",day,ms,"lastEnd")
    SELECT ${guildId},uid,day,(stop_ms-start_ms)::integer,stop_ms
    FROM jsonb_to_recordset(${payload}::jsonb) AS s(uid text,day text,start_ms bigint,stop_ms bigint)
    ORDER BY uid,day
    ON CONFLICT ("guildId","userId",day) DO UPDATE SET
    ms=d.ms+LEAST(EXCLUDED.ms::bigint,EXCLUDED."lastEnd"-d."lastEnd")::integer,
    "lastEnd"=EXCLUDED."lastEnd" WHERE d."lastEnd"<EXCLUDED."lastEnd"`;
}
export function tracker(save){
  const states=new Map();
  function state(id){
    if(!states.has(id))states.set(id,{active:new Map(),pending:[],run:null});
    return states.get(id);
  }
  function observe(guild,now=Date.now(),checkpoint=false){
    const s=state(guild.id),current=eligible(guild),batch=[];
    for(const [uid,start] of s.active){
      if(!checkpoint&&current.has(uid))continue;
      for(const {day,start:a,stop} of splitDay(start,now))batch.push({uid,day,start_ms:a,stop_ms:stop});
      s.active.delete(uid);
    }
    for(const id of current)if(!s.active.has(id))s.active.set(id,now);
    if(batch.length)s.pending.push(batch);
    return current;
  }
  async function flush(id){
    const s=state(id);
    if(s.run)await s.run;
    if(!s.pending.length)return;
    if(s.run)return flush(id);
    s.run=(async()=>{while(s.pending.length){await save(id,s.pending[0]);s.pending.shift();}})();
    try{await s.run;}finally{s.run=null;}
  }
  return {observe,flush,async checkpoint(guild,now=Date.now()){
    const current=observe(guild,now,true);await flush(guild.id);return current;
  }};
}
