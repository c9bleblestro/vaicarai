import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
const prisma=new PrismaClient();
const guildId='1502898258610225304';
const normalize=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function get(path){
 for(let attempt=0;attempt<3;attempt++){
  const r=await fetch('https://discord.com/api/v10'+path,{headers:{Authorization:'Bot '+process.env.DISCORD_TOKEN},signal:AbortSignal.timeout(10000)});
  if(r.status===403||r.status===404)return null;
  if(r.status===429){const body=await r.json();await wait(Math.min(5000,Math.ceil((body.retry_after??1)*1000)));continue;}
  if(!r.ok)throw Error('Discord API '+r.status);
  return r.json();
 }
 return null;
}
function customIds(nodes){return (nodes??[]).flatMap(n=>[n.custom_id,...customIds(n.components),...customIds(n.accessory?[n.accessory]:[])]).filter(Boolean);}
async function main(){
 if(process.env.RECOVERY_MODE!=='true')return;
 const cfg=await prisma.guildConfig.findUnique({where:{guildId}});
 if(!cfg)throw Error('Guild config missing');
 await prisma.$executeRawUnsafe('CREATE TABLE IF NOT EXISTS substancy_recovery.audits (id text PRIMARY KEY, report jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now())');
 const prior=await prisma.$queryRawUnsafe("SELECT report FROM substancy_recovery.audits WHERE id='channel-audit-v1'");
 if(prior.length){console.log('[RECOVERY AUDIT]',JSON.stringify(prior[0].report));return;}
 const [me,guild,channels,roles]=await Promise.all([get('/users/@me'),get('/guilds/'+guildId),get('/guilds/'+guildId+'/channels'),get('/guilds/'+guildId+'/roles')]);
 if(!me||!guild||!Array.isArray(channels)||!Array.isArray(roles))throw Error('Could not verify guild');
 const byId=new Map(channels.map(c=>[c.id,c])),byRole=new Map(roles.map(r=>[r.id,r]));
 const fields=['ticketChannel','ticketCategory','welcomeChannel','partnerChannel','aiChannelId','antiLinkLogChannel','instaChannel','tellonymChannel','bumpChannel','callRankChannelId'];
 const report={guild:guild.name,config:Object.fromEntries(fields.map(k=>[k,cfg[k]?byId.has(cfg[k])?'valid':'stale':'unset'])),antiLink:{enabled:cfg.antiLinkEnabled,strict:cfg.antiLinkTicketsOnly,channels:String(cfg.antiLinkAllowedChannels??'').split(',').filter(id=>byId.has(id)).map(id=>byId.get(id).name),roles:String(cfg.antiLinkAllowedRoles??'').split(',').filter(id=>byRole.has(id)).map(id=>byRole.get(id).name)},drops:String(cfg.dropAllowedRoles??'').split(',').filter(id=>byRole.has(id)).map(id=>byRole.get(id).name),counts:{},candidates:{},actions:[]};
 for(const model of ['staffPanelConfig','superLogConfig','ticketHoursConfig','substancyAssistantConfig','automationRule','reactionTrigger','memberWarning','staffCase']){
  report.counts[model]=await prisma[model].count({where:{guildId}});
 }
 const patterns={ticket:/\b(ticket|tickets|atendimento|suporte)\b/,welcome:/\b(boas vindas|bem vindo|bem vindos|welcome|entrada|chegadas)\b/,staff:/\b(staff|equipe|moderacao|central)\b/,logs:/\b(log|logs|registros|auditoria)\b/,ai:/\b(ia|assistente|chatbot)\b/,partner:/\b(parceria|parcerias|partnership)\b/};
 const textChannels=channels.filter(c=>[0,5].includes(c.type));
 const relevant=textChannels.filter(c=>Object.values(patterns).some(p=>p.test(normalize(c.name)))||fields.some(k=>cfg[k]===c.id));
 for(const [name,p] of Object.entries(patterns))report.candidates[name]=textChannels.filter(c=>p.test(normalize(c.name))).map(c=>({id:c.id,name:c.name}));
 const panels={ticket:new Map(),staff:new Map()};
 // Only read candidate channels, and only process component identifiers on this bot's own messages.
 for(const c of relevant.slice(0,32)){
  const messages=await get('/channels/'+c.id+'/messages?limit=50');
  const pins=await get('/channels/'+c.id+'/pins');
  const pinned=Array.isArray(pins)?pins:Array.isArray(pins?.items)?pins.items.map(i=>i.message):[];
  for(const m of [...(messages??[]),...pinned]){
   if(m?.author?.id!==me.id)continue;
   const buttons=customIds(m.components);
   if(buttons.some(id=>['ticket_open','ticket_menu_sel'].includes(id)))panels.ticket.set(m.id,{channelId:c.id,messageId:m.id,pinned:!!m.pinned});
   if(['staff:member','staff:overview','staff:team'].every(id=>buttons.includes(id)))panels.staff.set(m.id,{channelId:c.id,messageId:m.id,pinned:!!m.pinned});
  }
  await wait(120);
 }
 report.panels={ticket:[...panels.ticket.values()],staff:[...panels.staff.values()]};
 const uniqueTicketChannels=[...new Set(report.panels.ticket.map(p=>p.channelId))];
 // A surviving, bot-authored ticket launcher proves the intended panel channel.
 // Never replace a valid choice, create a channel, or change permissions.
 if(!byId.has(cfg.ticketChannel)&&uniqueTicketChannels.length===1){
  const updated=await prisma.guildConfig.updateMany({where:{guildId,ticketChannel:cfg.ticketChannel},data:{ticketChannel:uniqueTicketChannels[0]}});
  if(updated.count){report.config.ticketChannel='rebound_to_existing_panel';report.actions.push('ticketChannel restored from actual existing bot panel');}
 }
 if(!report.counts.staffPanelConfig&&report.panels.staff.length)report.actions.push('Staff panel found; authorization role not recoverable without evidence, not changed.');
 console.log('[RECOVERY AUDIT]',JSON.stringify(report));
 await prisma.$executeRawUnsafe("INSERT INTO substancy_recovery.audits (id,report) VALUES ('channel-audit-v1',$1::jsonb) ON CONFLICT DO NOTHING",JSON.stringify(report));
}
main().catch(e=>console.warn('[RECOVERY AUDIT] Incomplete:',String(e.message).split('\n')[0].replace(/postgres(?:ql)?:\/\/\S+/g,'[redacted]'))).finally(()=>prisma.$disconnect());
