import {AttachmentBuilder,EmbedBuilder,PermissionsBitField} from 'discord.js';
import prisma from '../database/client.js';
import {getEmoji} from './emojiManager.js';
import {renderInstaAward} from './instaAwardArt.js';
const WEEK=7*86400000,OFFSET=3*3600000,ROLE_NAME='「 Destaque 」';
export function instaWeekStart(now=Date.now()){
 const local=new Date(Number(now)-OFFSET);
 local.setUTCHours(0,0,0,0);local.setUTCDate(local.getUTCDate()-(local.getUTCDay()+6)%7);
 return local.getTime()+OFFSET;
}
export function pickInstaWinner(posts){
 return [...posts].filter(p=>p.votes>0).sort((a,b)=>b.votes-a.votes||a.createdAt-b.createdAt||a.messageId.localeCompare(b.messageId))[0]??null;
}
const exec=(sql,...params)=>prisma.$executeRawUnsafe(sql,...params);
const query=(sql,...params)=>prisma.$queryRawUnsafe(sql,...params);
let schema;
export function ensureInstaAwardsSchema(){
 if(!schema)schema=(async()=>{
 await exec('CREATE TABLE IF NOT EXISTS "InstaAwardState" ("guildId" TEXT PRIMARY KEY, "nextClose" BIGINT NOT NULL, "roleId" TEXT, "roleOwner" TEXT)');
 await exec('CREATE TABLE IF NOT EXISTS "InstaWeeklyAward" ("guildId" TEXT NOT NULL, "weekEnd" BIGINT NOT NULL, "userId" TEXT, "postId" TEXT, "messageId" TEXT, "channelId" TEXT NOT NULL, "votes" INTEGER NOT NULL DEFAULT 0, "announcementId" TEXT, PRIMARY KEY ("guildId","weekEnd"))');
 await exec('CREATE INDEX IF NOT EXISTS "InstaWeeklyAward_winner_idx" ON "InstaWeeklyAward" ("guildId","userId")');
 })().catch(e=>{schema=null;throw e;});
 return schema;
}
export async function instaWinCount(guildId,userId){
 await ensureInstaAwardsSchema();
 const [r]=await query('SELECT count(*)::int AS n FROM "InstaWeeklyAward" WHERE "guildId"=$1 AND "userId"=$2',guildId,userId);
 return Number(r?.n??0);
}
export async function isInstaVerified(guildId,userId){return (await instaWinCount(guildId,userId))>=3;}
export function parseAwardPost(message,botId){
 if(message.author?.id!==botId)return null;
 const ids=[];const walk=c=>{const d=typeof c.toJSON==='function'?c.toJSON():c;if(d.custom_id)ids.push(d.custom_id);for(const child of d.components??[])walk(child);};
 for(const c of message.components??[])walk(c);
 const yes=ids.find(id=>/^insta_v2_yes_\d+_\d+$/.test(id));if(!yes)return null;
 const postId=yes.slice('insta_v2_yes_'.length),del=ids.find(id=>id.startsWith('insta_del_'+postId+'_'));
 const authorId=del?.slice(('insta_del_'+postId+'_').length);
 if(!authorId||!/^\d{15,22}$/.test(authorId))return null;
 return {postId,authorId,messageId:message.id,createdAt:message.createdTimestamp};
}
async function readWeek(channel,botId,start,end){
 let before=((BigInt(end)-1420070400000n)<<22n).toString();
 const candidates=[];
 while(true){
  const batch=await channel.messages.fetch({limit:100,before,cache:false});
  if(!batch.size)break;
  let oldest=null,done=false;
  for(const m of batch.values()){
   if(!oldest||BigInt(m.id)<BigInt(oldest.id))oldest=m;
   if(m.createdTimestamp<start){done=true;continue;}
   if(m.createdTimestamp>=end)continue;
   const p=parseAwardPost(m,botId);if(p)candidates.push(p);
  }
  if(done||batch.size<100||!oldest||oldest.id===before)break;
  before=oldest.id;
 }
 for(let i=0;i<candidates.length;i+=200){
  const chunk=candidates.slice(i,i+200);
  // All positive votes count, including the author's own vote.
  const rows=await prisma.instaVote.groupBy({by:['postId'],where:{postId:{in:chunk.map(p=>p.postId)},vote:1},_count:{_all:true}});
  const counts=new Map(rows.map(r=>[r.postId,r._count._all]));
  for(const p of chunk)p.votes=counts.get(p.postId)??0;
 }
 return candidates;
}
async function stateFor(guildId,now){
 await exec('INSERT INTO "InstaAwardState" ("guildId","nextClose") VALUES ($1,$2) ON CONFLICT ("guildId") DO NOTHING',guildId,BigInt(instaWeekStart(now)+WEEK));
 const [s]=await query('SELECT * FROM "InstaAwardState" WHERE "guildId"=$1',guildId);return s;
}
async function settle(guild,channel,state,now){
 const end=Number(state.nextClose);if(now<end)return;
 const candidates=await readWeek(channel,guild.client.user.id,end-WEEK,end);
 let winner=null;
 while(candidates.length){
  const best=pickInstaWinner(candidates);if(!best)break;
  let member;try{member=await guild.members.fetch({user:best.authorId,force:true});}catch(e){if(e.code===10007){candidates.splice(candidates.indexOf(best),1);continue;}throw e;}
  if(!member.user.bot){winner=best;break;}candidates.splice(candidates.indexOf(best),1);
 }
 await prisma.$transaction(async tx=>{
  await tx.$executeRawUnsafe('INSERT INTO "InstaWeeklyAward" ("guildId","weekEnd","userId","postId","messageId","channelId","votes") VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT ("guildId","weekEnd") DO NOTHING',guild.id,BigInt(end),winner?.authorId??null,winner?.postId??null,winner?.messageId??null,channel.id,winner?.votes??0);
  await tx.$executeRawUnsafe('UPDATE "InstaAwardState" SET "nextClose"=$1 WHERE "guildId"=$2 AND "nextClose"=$3',BigInt(end+WEEK),guild.id,BigInt(end));
 });
}
async function syncRole(guild,state,active){
 const me=guild.members.me??await guild.members.fetchMe();
 if(!me.permissions.has(PermissionsBitField.Flags.ManageRoles))throw Error('Bot precisa de Gerenciar Cargos');
 let role=null;
 if(state.roleId){try{role=await guild.roles.fetch(state.roleId);}catch(e){if(e.code!==10011)throw e;}}
 if(!role){
  role=await guild.roles.create({name:ROLE_NAME,color:0xd4b77d,permissions:[],mentionable:false,hoist:false,reason:'Instagram: prêmio semanal automático'});
  await exec('UPDATE "InstaAwardState" SET "roleId"=$1,"roleOwner"=NULL WHERE "guildId"=$2',role.id,guild.id);
 }
 if(!role.editable)throw Error('Cargo Destaque precisa ficar abaixo do cargo do bot');
 let owner=active?.userId??null,member=null;
 if(owner){try{member=await guild.members.fetch({user:owner,force:true});}catch(e){if(e.code!==10007)throw e;owner=null;}}
 const removeIds=new Set([...role.members.keys(),state.roleOwner].filter(id=>id&&id!==owner));
 for(const id of removeIds){let old;try{old=await guild.members.fetch({user:id,force:true});}catch(e){if(e.code===10007)continue;throw e;}if(old.roles.cache.has(role.id))await old.roles.remove(role,'Instagram: destaque anterior expirado');}
 if(member&&!member.roles.cache.has(role.id))await member.roles.add(role,'Instagram: publicação mais curtida da semana');
 if(state.roleOwner!==owner)await exec('UPDATE "InstaAwardState" SET "roleOwner"=$1 WHERE "guildId"=$2',owner,guild.id);
}
async function announce(guild,award){
 const channel=await guild.channels.fetch(award.channelId);if(!channel?.isTextBased())throw Error('Canal do Instagram indisponível');
 const user=await guild.client.users.fetch(award.userId),wins=await instaWinCount(guild.id,award.userId);
 const link='https://discord.com/channels/'+guild.id+'/'+award.channelId+'/'+award.messageId;
 const footer='Instagram • Substancy • '+award.weekEnd;
 // Recover announcements already sent before an interrupted database write.
 const recent=await channel.messages.fetch({limit:50,cache:false});
 const existing=recent.find(m=>m.author.id===guild.client.user.id&&m.embeds.some(e=>e.footer?.text===footer));
 if(existing){await exec('UPDATE "InstaWeeklyAward" SET "announcementId"=$1 WHERE "guildId"=$2 AND "weekEnd"=$3',existing.id,guild.id,award.weekEnd);return;}
 const embed=new EmbedBuilder().setColor(0xd4b77d).setTitle('Destaque da semana').setDescription('<@'+award.userId+'> conquistou o destaque com **'+award.votes+' curtidas!**\n[Ver publicação vencedora]('+link+')\n\n'+(wins>=3?getEmoji('insta_verified')+' **Verificado conquistado**':'**'+wins+'/3** conquistas para o verificado')).setFooter({text:footer});
 const payload={embeds:[embed],allowedMentions:{parse:[]},nonce:'ig'+award.messageId,enforceNonce:true};
 try{const png=await renderInstaAward(user,award.votes,wins);embed.setImage('attachment://destaque.png');payload.files=[new AttachmentBuilder(png,{name:'destaque.png'})];}catch(e){console.warn('[INSTA AWARD ART]',e.message);}
 const sent=await channel.send(payload);
 await exec('UPDATE "InstaWeeklyAward" SET "announcementId"=$1 WHERE "guildId"=$2 AND "weekEnd"=$3',sent.id,guild.id,award.weekEnd);
}
let running=false,timer;
export async function runInstaAwards(client,now=Date.now()){
 if(running)return;running=true;
 try{
 await ensureInstaAwardsSchema();
 const configs=await prisma.guildConfig.findMany({where:{instaChannel:{not:null}},select:{guildId:true,instaChannel:true}});
 for(const cfg of configs){
  try{
   const guild=client.guilds.cache.get(cfg.guildId);if(!guild)continue;
   const channel=await guild.channels.fetch(cfg.instaChannel);if(!channel?.isTextBased()||!channel.messages)continue;
   let state=await stateFor(guild.id,now);
   for(let i=0;i<4&&Number(state.nextClose)<=now;i++){await settle(guild,channel,state,now);state=await stateFor(guild.id,now);}
   const [active]=await query('SELECT * FROM "InstaWeeklyAward" WHERE "guildId"=$1 AND "weekEnd"<=$2 ORDER BY "weekEnd" DESC LIMIT 1',guild.id,BigInt(now));
   const valid=active&&Number(active.weekEnd)+WEEK>now?active:null;
   try{await syncRole(guild,state,valid);}catch(e){console.warn('[INSTA AWARD ROLE]',guild.id,e.message);}
   const pending=await query('SELECT * FROM "InstaWeeklyAward" WHERE "guildId"=$1 AND "userId" IS NOT NULL AND "announcementId" IS NULL ORDER BY "weekEnd" ASC LIMIT 4',guild.id);
   for(const award of pending)await announce(guild,award);
  }catch(e){console.warn('[INSTA AWARDS]',cfg.guildId,e.message);}
 }
 }finally{running=false;}
}
export function startInstaAwards(client){
 if(timer)return;
 const tick=()=>runInstaAwards(client).catch(e=>console.warn('[INSTA AWARDS]',e.message));
 void tick();timer=setInterval(tick,60_000);timer.unref?.();
}
