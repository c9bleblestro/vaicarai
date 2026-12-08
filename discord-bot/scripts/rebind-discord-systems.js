// One-time, non-destructive recovery from surviving Discord panels and channels.
import 'dotenv/config';
import {Client,GatewayIntentBits,PermissionFlagsBits as P,Events} from 'discord.js';
import {PrismaClient} from '@prisma/client';
import {CATEGORIES,DEFAULT} from '../src/utils/superLogsCore.js';
const db=new PrismaClient(),client=new Client({intents:[GatewayIntentBits.Guilds]});
const gid='1502898258610225304',auditId='rebind-systems-v2';
const norm=s=>String(s??'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const unique=a=>[...new Set(a.filter(Boolean))];
function componentIds(nodes){return (nodes??[]).flatMap(n=>[n.custom_id??n.customId,...componentIds(n.components),...componentIds(n.accessory?[n.accessory]:[])]).filter(Boolean);}
function messageText(m){const walk=nodes=>(nodes??[]).flatMap(n=>[n.content,...walk(n.components)]);return norm([m.content,...m.embeds.flatMap(e=>[e.title,e.description]),...walk(m.components.map(c=>c.toJSON()))].filter(Boolean).join(' '));}
async function main(){
 if(process.env.RECOVERY_MODE!=='true')return;
 await db.$executeRawUnsafe('CREATE TABLE IF NOT EXISTS substancy_recovery.audits (id text PRIMARY KEY, report jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now())');
 const previous=await db.$queryRawUnsafe('SELECT report FROM substancy_recovery.audits WHERE id=$1',auditId);
 if(previous.length){console.log('[SYSTEM REBIND]',JSON.stringify(previous[0].report));return;}
 const ready=new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Discord ready timeout')),25000);client.once(Events.ClientReady,()=>{clearTimeout(timer);resolve();});});
 await client.login(process.env.DISCORD_TOKEN);await ready;
 const guild=await client.guilds.fetch(gid);await guild.roles.fetch();await guild.members.fetchMe();await guild.channels.fetch();
 const cfg=await db.guildConfig.findUniqueOrThrow({where:{guildId:gid}});
 const ch=guild.channels.cache;
 const canRead=c=>c?.isTextBased()&&[0,5].includes(c.type)&&c.permissionsFor(guild.members.me)?.has([P.ViewChannel,P.ReadMessageHistory]);
 const canSend=c=>c?.isTextBased()&&[0,5].includes(c.type)&&c.permissionsFor(guild.members.me)?.has([P.ViewChannel,P.SendMessages]);
 const privateChannel=c=>canSend(c)&&c.permissionsFor(guild.roles.everyone)?.has(P.ViewChannel)===false;
 const report={guild:guild.name,staff:'not restored',logs:'not restored',changes:{},ticketsRecovered:0,unresolved:[],channelsScanned:0,readFailures:0};
 // Exact message ID discovered by the preceding audit; verify identity, component IDs and privacy again.
 if(await db.staffPanelConfig.findUnique({where:{guildId:gid}}))report.staff='already configured';
 else {
  const c=ch.get('1576761951651106837');
  const m=privateChannel(c)&&canRead(c)?await c.messages.fetch('1576762138435911773').catch(()=>null):null;
  const ids=m?componentIds(m.components.map(c=>c.toJSON())):[];
  if(m?.author.id===client.user.id&&['staff:member','staff:overview','staff:team'].every(id=>ids.includes(id))){
   await db.staffPanelConfig.create({data:{guildId:gid,channelId:c.id,messageId:m.id,roleId:null}});
   report.staff='original message reconnected; access requires existing moderation permissions or ManageGuild';
  }else report.unresolved.push('Staff original message or private permissions could not be verified');
 }
 // One existing private logs destination, no new channels, no capture of message text.
 if(await db.superLogConfig.findUnique({where:{guildId:gid}}))report.logs='already configured';
 else{
  const c=ch.get('1502919733199114432');
  if(privateChannel(c)){
   const settings={...DEFAULT,enabled:true,content:false,categories:Object.fromEntries(Object.keys(CATEGORIES).map(k=>[k,{enabled:true,channelId:c.id}]))};
   await db.superLogConfig.create({data:{guildId:gid,settings}});
   report.logs='enabled: all '+Object.keys(CATEGORIES).length+' categories in existing private logs channel; content off, 30 days retention';
  }else report.unresolved.push('Logs destination must be private and writable');
 }
 const textChannels=[...ch.values()].filter(canRead);
 const ticketPanels=new Set(),welcomeChannels=new Set(),tellonymPanels=new Set(),ticketCategories=new Set();
 const relevant=c=>/ticket|atendimento|suporte|parceria|welcome|boas|bem vindo|entrada|staff|config|painel|tellonym/.test(norm(c.name+' '+(c.topic??'')))||!!c.topic?.startsWith('Iniciada por');
 textChannels.sort((a,b)=>Number(relevant(b))-Number(relevant(a)));
 const selected=textChannels.slice(0,120);
 const started=Date.now(),welcomeTitle=norm(cfg.welcomeTitle);
 const candidates=[];
 for(let i=0;i<selected.length&&Date.now()-started<85000;i+=4){
  await Promise.all(selected.slice(i,i+4).map(async c=>{
   let messages;
   try{messages=await c.messages.fetch({limit:40});report.channelsScanned++;}catch{report.readFailures++;return;}
   const own=[...messages.values()].filter(m=>m.author.id===client.user.id);
   let welcomeCount=0,activeTicket=false;
   for(const m of own){
    const ids=componentIds(m.components.map(x=>x.toJSON()));
    if(ids.some(x=>x==='ticket_open'||x==='ticket_menu_sel')&&canSend(c))ticketPanels.add(c.id);
    if(ids.includes('tellonym_send')&&canSend(c))tellonymPanels.add(c.id);
    if(ids.some(x=>['ticket_actions_','ticket_close_','ticket_assume_'].some(prefix=>x===prefix+c.id)))activeTicket=true;
    if(!ids.length&&canSend(c)){
     const t=messageText(m);
     if(/\bbem vind[oa]s?\b|\bboas vindas\b|\bwelcome\b/.test(t)||(welcomeTitle.length>9&&t.includes(welcomeTitle)))welcomeCount++;
    }
   }
   if(welcomeCount>=2)welcomeChannels.add(c.id);
   if(activeTicket&&c.topic?.startsWith('Iniciada por')&&privateChannel(c)){
    const owners=[...c.permissionOverwrites.cache.values()].filter(o=>o.type===1&&o.id!==client.user.id&&o.allow.has([P.ViewChannel,P.SendMessages])&&!o.deny.has(P.ViewChannel));
    // Multiple member overwrites (e.g. staff) are ambiguous; do not assign ownership.
    if(owners.length===1)candidates.push({channelId:c.id,userId:owners[0].id,parentId:c.parentId});
   }
  }));
 }
 for(const t of candidates){
  const old=await db.ticket.findUnique({where:{channelId:t.channelId}});
  if(old?.status==='open'||old?.status==='closing'){if(t.parentId)ticketCategories.add(t.parentId);continue;}
  if(old)continue;
  // A live, bot-authored control panel with the exact channel ID plus a single
  // member overwrite and original topic confirms this is a surviving ticket.
  await db.ticket.create({data:{guildId:gid,channelId:t.channelId,userId:t.userId,status:'open'}});
  report.ticketsRecovered++;if(t.parentId)ticketCategories.add(t.parentId);
 }
 const changes={};
 if(!canSend(ch.get(cfg.ticketChannel))&&ticketPanels.size===1)changes.ticketChannel=[...ticketPanels][0];
 if(ch.get(cfg.ticketCategory)?.type!==4&&ticketCategories.size===1)changes.ticketCategory=[...ticketCategories][0];
 if(!canSend(ch.get(cfg.welcomeChannel))&&welcomeChannels.size===1)changes.welcomeChannel=[...welcomeChannels][0];
 if(!canSend(ch.get(cfg.tellonymChannel))&&tellonymPanels.size===1)changes.tellonymChannel=[...tellonymPanels][0];
 // Restore the requested anti-link role exceptions only from exact known role labels
 // or Discord's official booster tag; preserve all valid existing role IDs.
 const existing=String(cfg.antiLinkAllowedRoles??'').split(',').filter(id=>guild.roles.cache.has(id)&&id!==gid);
 const extra=[...guild.roles.cache.values()].filter(r=>r.id!==gid&&(r.tags?.premiumSubscriberRole===true||['booster','boosters','server booster','permissao de imagem','permissao de imagens','permissao imagem'].includes(norm(r.name)))).map(r=>r.id);
 const next=unique([...existing,...extra]).join(',')||null;
 if(next!==cfg.antiLinkAllowedRoles)changes.antiLinkAllowedRoles=next;
 // Keep existing channel exceptions. Do not exempt an unrelated channel merely
 // because the word 'parceria' occurs in a ticket's channel name.
 const partnerNames=textChannels.filter(c=>/^(parceria|parcerias|partnership|partnerships)$/.test(norm(c.name))&&!c.topic?.startsWith('Iniciada por')&&canSend(c));
 if(partnerNames.length===1){
  const p=partnerNames[0].id;
  const allow=unique([...String(cfg.antiLinkAllowedChannels??'').split(',').filter(id=>ch.has(id)),p]).join(',');
  if(allow!==cfg.antiLinkAllowedChannels)changes.antiLinkAllowedChannels=allow;
 }else report.unresolved.push('Exact anti-link partnership exception not independently established');
 if(Object.keys(changes).length){
  // Compare-and-set each field so an administrator's newer selection wins.
  for(const [field,value] of Object.entries(changes)){
   const r=await db.guildConfig.updateMany({where:{guildId:gid,[field]:cfg[field]},data:{[field]:value}});
   if(r.count)report.changes[field]=value;
  }
 }
 const final=await db.guildConfig.findUniqueOrThrow({where:{guildId:gid}});
 report.ticketPanels=ticketPanels.size;report.welcomeCandidates=welcomeChannels.size;report.ticketCategories=ticketCategories.size;
 for(const f of ['ticketChannel','welcomeChannel','tellonymChannel'])if(!canSend(ch.get(final[f])))report.unresolved.push(f+' not confirmed');
 if(ch.get(final.ticketCategory)?.type!==4)report.unresolved.push('ticketCategory not confirmed');
 report.unresolved.push('Original staff role, exact ticket hours, previous automation rules, AI channel restrictions and old moderation history not recoverable from available records');
 report.partialScan=selected.length!==textChannels.length||report.channelsScanned+report.readFailures<selected.length;
 await db.$executeRawUnsafe('INSERT INTO substancy_recovery.audits (id,report) VALUES ($1,$2::jsonb) ON CONFLICT DO NOTHING',auditId,JSON.stringify(report));
 console.log('[SYSTEM REBIND]',JSON.stringify(report));
}
main().catch(e=>console.warn('[SYSTEM REBIND] incomplete',e.code??e.name,String(e.message).split('\n')[0].replace(/postgres(?:ql)?:\/\/\S+/g,'[redacted]'))).finally(async()=>{client.destroy();await db.$disconnect();});
