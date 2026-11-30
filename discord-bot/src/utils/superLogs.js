import {auditTitle,titleFor,formatDetails,permissionNames,permissionChanges} from './superLogsLanguage.js';
import {randomUUID} from 'node:crypto';
import {ContainerBuilder,TextDisplayBuilder,SeparatorBuilder,MessageFlags,PermissionFlagsBits as P} from 'discord.js';
import prisma from '../database/client.js';
import {CATEGORIES,EVENTS,configOf,enabledEvent,excluded,sourceIds,changed,safeContent,clean,groups,NO_MENTIONS} from './superLogsCore.js';
const cache=new Map(),voice=new Map(),TTL=10_000;
export async function logConfig(guildId,fresh=false){
 const c=cache.get(guildId);if(!fresh&&c&&c.until>Date.now())return c.value;
 const row=await prisma.superLogConfig.findUnique({where:{guildId}});const value=configOf(row?.settings);
 if(cache.size>1000)cache.clear();cache.set(guildId,{value,until:Date.now()+TTL});return value;
}
export function invalidateLogs(guildId){cache.delete(guildId);}
export async function modifyLogs(guildId,fn){
 const value=await prisma.$transaction(async tx=>{
  await tx.$queryRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1))::text AS locked','superlogs:'+guildId);
  const prev=await tx.superLogConfig.findUnique({where:{guildId}}),next=fn(configOf(prev?.settings));
  await tx.superLogConfig.upsert({where:{guildId},create:{guildId,settings:next},update:{settings:next}});return next;
 });invalidateLogs(guildId);return value;
}
const id=v=>/^\d{17,20}$/.test(String(v??''))?String(v):null;
const roleIds=m=>[...(m?.roles?.cache?.keys()??[])];
const publicSource=(g,ch)=>!!ch?.permissionsFor?.(g.roles.everyone)?.has(P.ViewChannel)&&![10,11,12].includes(ch.type);
export async function logEvent(guild,category,event,data={}){
 if(!guild?.id)return false;
 try{
  const cfg=await logConfig(guild.id);
  const channel=data.channel,member=data.member;
  const channelId=id(channel?.id??data.channelId),targetId=id(data.targetId??member?.id);
  if(!enabledEvent(cfg,category,event)||excluded(cfg,{channelIds:sourceIds(channel).concat(channelId??[]),roleIds:roleIds(member),bot:data.bot===true}))return false;
  if(Object.values(cfg.categories).some(c=>c?.channelId===channelId))return false;
  const fields=(data.fields??[]).slice(0,12).map(([label,value])=>[clean(label,60),clean(value,700)]);
  await prisma.superLogEntry.create({data:{id:randomUUID(),guildId:guild.id,category,event,title:clean(data.title??EVENTS[category][event],100),targetId,actorId:id(data.actorId),channelId,details:fields,delivery:cfg.categories[category]?.channelId?'pending':'history'}});
  return !!cfg.categories[category]?.channelId;
 }catch(e){console.warn('[SUPER LOGS RECORD]',e?.code??e?.name);return false;}
}
export function renderLog(c,record,compact=false){
 const cat=CATEGORIES[record.category]??['📋',record.category];
 c.addTextDisplayComponents(new TextDisplayBuilder().setContent('### '+cat[0]+' '+clean(titleFor(record),100)+'\n-# '+cat[1].toUpperCase()+' · <t:'+Math.floor(new Date(record.createdAt).getTime()/1000)+':F>'));
 const fields=[record.targetId?'**'+(record.event==='transfer'?'Destinatário':record.category==='messages'?'Autor da mensagem':'Membro envolvido')+':** <@'+record.targetId+'>':null,record.actorId?'**'+(record.event==='transfer'?'Remetente':'Responsável')+':** <@'+record.actorId+'>':null,record.channelId?'**Canal de origem:** <#'+record.channelId+'>':null,...formatDetails(record,compact)].filter(Boolean);
 const body=fields.join('\n')||'Sem detalhes adicionais.',limit=compact?650:3300;
 const truncated=body.length>limit||(compact&&Array.isArray(record.details)&&record.details.length>3);
 c.addTextDisplayComponents(new TextDisplayBuilder().setContent(body.slice(0,limit)+(truncated?'\n-# '+(compact?'Mais detalhes em /logs → Pesquisar.':'Registro extenso: parte dos detalhes foi abreviada.'):'')+'\n-# Protocolo: '+record.id));
}
export function allowedDestination(guild,ch){return !!(ch&&ch.guildId===guild.id&&[0,5].includes(ch.type)&&ch.permissionsFor(guild.roles.everyone)?.has(P.ViewChannel)===false&&ch.permissionsFor(guild.members.me)?.has([P.ViewChannel,P.SendMessages]));}
let draining=false;
async function drain(client){
 if(draining)return;draining=true;
 try{
  // History survives delivery failures; no resend after uncertain Discord send.
  const pending=await prisma.superLogEntry.findMany({where:{delivery:'pending'},orderBy:{createdAt:'asc'},take:150});
  const perChannel=new Map();
  for(const chunk of groups(pending)){
   const first=chunk[0],guild=client.guilds.cache.get(first.guildId),cfg=await logConfig(first.guildId,true),channelId=cfg.categories[first.category]?.channelId;
   const usable=chunk.filter(r=>{const ch=guild?.channels.cache.get(r.channelId),member=guild?.members.cache.get(r.targetId);return enabledEvent(cfg,r.category,r.event)&&!excluded(cfg,{channelIds:[r.channelId,...sourceIds(ch)],roleIds:roleIds(member),bot:member?.user?.bot===true});});
   const skipped=chunk.filter(r=>!usable.includes(r));
   if(skipped.length)await prisma.superLogEntry.updateMany({where:{id:{in:skipped.map(r=>r.id)},delivery:'pending'},data:{delivery:'suppressed'}});
   if(!usable.length)continue;
   const channel=guild&&channelId?(guild.channels.cache.get(channelId)??await guild.channels.fetch(channelId).catch(()=>null)):null;
   if(!guild||!allowedDestination(guild,channel)){await prisma.superLogEntry.updateMany({where:{id:{in:usable.map(r=>r.id)},delivery:'pending'},data:{delivery:channelId?'unavailable':'history'}});continue;}
   if((perChannel.get(channelId)??0)>=3)continue;
   const batch=usable.slice(0,4),ids=batch.map(r=>r.id);
   // Claim before send so two instances cannot both publish the same batch.
   const claim=await prisma.superLogEntry.updateMany({where:{id:{in:ids},delivery:'pending'},data:{delivery:'sending'}});
   if(claim.count!==ids.length){await prisma.superLogEntry.updateMany({where:{id:{in:ids},delivery:'sending'},data:{delivery:'uncertain'}});continue;}
   const c=new ContainerBuilder();c.addTextDisplayComponents(new TextDisplayBuilder().setContent('## SUPER LOGS\n-# '+CATEGORIES[first.category][1]+' • '+batch.length+' ocorrência(s)'));
   for(const r of batch){c.addSeparatorComponents(new SeparatorBuilder());const record=!cfg.content&&r.category==='messages'?{...r,details:r.details.filter(([key])=>!['Conteúdo','Antes','Depois'].includes(key))}:r;renderLog(c,record,batch.length>1||cfg.style==='compact');}
   let status='sent';try{await channel.send({components:[c],flags:MessageFlags.IsComponentsV2,allowedMentions:NO_MENTIONS});}catch{status='failed';}
   await prisma.superLogEntry.updateMany({where:{id:{in:ids}},data:{delivery:status}});
   perChannel.set(channelId,(perChannel.get(channelId)??0)+1);
  }
 }catch(e){console.warn('[SUPER LOGS QUEUE]',e?.code??e?.name);}finally{draining=false;}
}
async function purge(){
 try{const configs=await prisma.superLogConfig.findMany();for(const c of configs){const days=[7,30,90].includes(c.settings?.retention)?c.settings.retention:30;await prisma.superLogEntry.deleteMany({where:{guildId:c.guildId,createdAt:{lt:new Date(Date.now()-days*86400000)}}});}}catch(e){console.warn('[SUPER LOGS RETENTION]',e?.code??e?.name);}
}
const channelData=ch=>({channel:ch,fields:[['Nome',ch.name],['Tipo',ch.type],['ID',ch.id]]});
const roleData=r=>({fields:[['Cargo',r.name],['ID',r.id],['Permissões',permissionNames(r.permissions?.bitfield?.toString())]]});
const diffRole=(a,b)=>[...changed({name:a.name,color:a.hexColor,permissions:a.permissions?.bitfield,position:a.position,hoist:a.hoist,mentionable:a.mentionable},{name:b.name,color:b.hexColor,permissions:b.permissions?.bitfield,position:b.position,hoist:b.hoist,mentionable:b.mentionable},[['name','Nome'],['color','Cor'],['position','Posição'],['hoist','Separado'],['mentionable','Mencionável']]),...permissionChanges(a.permissions?.bitfield?.toString(),b.permissions?.bitfield?.toString())];
const overwrite=c=>new Map([...(c.permissionOverwrites?.cache?.values()??[])].map(o=>[o.id,o]));
function channelPermissions(a,b){
 const before=overwrite(a),after=overwrite(b),out=[];
 for(const id of new Set([...before.keys(),...after.keys()])){
  const x=before.get(id),y=after.get(id),type=(y??x)?.type===0?'@&':'@',target='<'+type+id+'>';
  for(const [key,label] of [['allow','Permissões permitidas'],['deny','Permissões negadas']]){
   const old=x?.[key]?.bitfield??0n,now=y?.[key]?.bitfield??0n;
   if(old===now)continue;
   const added=now&~old,removed=old&~now;
   if(added)out.push([label+' · '+target,'Adicionadas: '+permissionNames(String(added))]);
   if(removed)out.push([label+' · '+target,'Retiradas: '+permissionNames(String(removed))]);
  }
  if(!x||!y)out.push(['Regra de acesso',target+(y?' — adicionada':' — removida')]);
 }
 return out;
}
const diffChannel=(a,b)=>[...changed(a,b,[['name','Nome'],['parentId','Categoria'],['nsfw','NSFW'],['rateLimitPerUser','Modo lento'],['bitrate','Bitrate'],['userLimit','Limite']]),...channelPermissions(a,b)];
const memberData=m=>({member:m,targetId:m.id,bot:m.user?.bot===true,fields:[['Conta',m.user?.username],['ID',m.id]]});
const voiceKey=m=>m.guild.id+':'+m.id;
const auditCategory=a=>[20,21,22,23,24,25,26,27].includes(a)?'moderation':[10,11,12,13,14,15,30,31,32,40,41,42,50,51,52,72,73,74,75,83,84,85,110,111,112,121,122,123,140,141,142,143,144,145,146].includes(a)?'security':'server';
export function registerSuperLogs(client){
 const on=(name,fn)=>client.on(name,(...args)=>Promise.resolve().then(()=>fn(...args)).catch(e=>console.warn('[SUPER LOGS EVENT]',name,e?.code??e?.name)));
 on('guildMemberAdd',m=>logEvent(m.guild,'members','join',{...memberData(m),title:'Membro entrou'}));
 on('guildMemberRemove',m=>{voice.delete(voiceKey(m));return logEvent(m.guild,'members','leave',{...memberData(m),title:'Membro saiu (motivo não confirmado)'});});
 on('guildMemberUpdate',async(a,b)=>{
  const fields=changed(a,b,[['nickname','Apelido']]);if(fields.length)await logEvent(b.guild,'members','nickname',{...memberData(b),title:'Apelido alterado',fields});
  const profile=changed({avatar:a.guildAvatarURL?.(),banner:a.guildBannerURL?.()},{avatar:b.guildAvatarURL?.(),banner:b.guildBannerURL?.()},[['avatar','Avatar do servidor'],['banner','Banner do servidor']]);if(profile.length)await logEvent(b.guild,'members','profile',{...memberData(b),fields:profile});
  if(a.pending!==b.pending)await logEvent(b.guild,'members','screening',{...memberData(b),fields:[['Pendente',String(a.pending)+' → '+String(b.pending)]]});
  const added=[...b.roles.cache.keys()].filter(x=>!a.roles.cache.has(x)),removed=[...a.roles.cache.keys()].filter(x=>!b.roles.cache.has(x));
  if(added.length||removed.length)await logEvent(b.guild,'roles','member',{...memberData(b),title:'Cargos do membro alterados',fields:[['Adicionados',added.map(x=>'<@&'+x+'>').join(' ')||'—'],['Removidos',removed.map(x=>'<@&'+x+'>').join(' ')||'—']]});
  if(a.premiumSinceTimestamp!==b.premiumSinceTimestamp)await logEvent(b.guild,'benefits','boost',{...memberData(b),title:b.premiumSince?'Impulso iniciado/alterado':'Impulso encerrado'});
  if(a.communicationDisabledUntilTimestamp!==b.communicationDisabledUntilTimestamp)await logEvent(b.guild,'moderation','timeout',{...memberData(b),fields:[['Até',b.communicationDisabledUntilTimestamp?'<t:'+Math.floor(b.communicationDisabledUntilTimestamp/1000)+':F>':'Sem silenciamento']]});
 });
 on('messageDelete',async m=>{if(!m.guild||m.author?.bot)return;const cfg=await logConfig(m.guild.id);return logEvent(m.guild,'messages','delete',{channel:m.channel,member:m.member,targetId:m.author?.id,title:'Mensagem excluída',fields:[['ID da mensagem',m.id],['Conteúdo',safeContent(m,cfg,publicSource(m.guild,m.channel))],['Anexos',m.partial?'Indisponível':String(m.attachments?.size??0)],['Responsável','Não identificado neste evento']]});});
 on('messageUpdate',async(a,b)=>{if(!b.guild||b.author?.bot||(!a.partial&&a.content===b.content&&a.attachments?.size===b.attachments?.size))return;const cfg=await logConfig(b.guild.id),pub=publicSource(b.guild,b.channel);return logEvent(b.guild,'messages','edit',{channel:b.channel,member:b.member,targetId:b.author?.id,title:'Mensagem editada',fields:[['ID',b.id],['Antes',safeContent(a,cfg,pub)],['Depois',safeContent(b,cfg,pub)],['Anexos',String(a.attachments?.size??'?')+' → '+String(b.attachments?.size??'?')]]});});
 on('messageDeleteBulk',(messages,ch)=>logEvent(ch.guild,'messages','bulk',{channel:ch,title:'Exclusão em massa',fields:[['Quantidade',messages.size],['Responsável','Não identificado neste evento']]}));
 on('voiceStateUpdate',async(a,b)=>{const m=b.member??a.member;if(!m||m.user.bot)return;const key=voiceKey(m),now=Date.now();if(a.channelId!==b.channelId){const start=voice.get(key);if(b.channelId){if(voice.size>20000)voice.clear();voice.set(key,now);}else voice.delete(key);const fields=[['Origem',a.channelId?'<#'+a.channelId+'>':'—'],['Destino',b.channelId?'<#'+b.channelId+'>':'—']];if(a.channelId)fields.push(['Duração no canal',start?Math.floor((now-start)/60000)+' min':'Indisponível (sessão iniciada antes de o bot conectar)']);await logEvent(m.guild,'voice',a.channelId?(b.channelId?'move':'leave'):'join',{...memberData(m),channel:b.channel??a.channel,fields});}else if(b.channelId){const fields=changed(a,b,[['selfMute','Microfone'],['selfDeaf','Áudio'],['serverMute','Mute servidor'],['serverDeaf','Deaf servidor'],['streaming','Transmissão'],['selfVideo','Câmera']]);if(fields.length)await logEvent(m.guild,'voice','state',{...memberData(m),channel:b.channel,fields});}});
 on('guildBanAdd',b=>logEvent(b.guild,'moderation','ban',{targetId:b.user.id,fields:[['Conta',b.user.username]]}));
 on('guildBanRemove',b=>logEvent(b.guild,'moderation','unban',{targetId:b.user.id,fields:[['Conta',b.user.username]]}));
 for(const [name,event] of [['roleCreate','create'],['roleDelete','delete']])on(name,r=>logEvent(r.guild,'roles',event,roleData(r)));
 on('roleUpdate',(a,b)=>{const fields=diffRole(a,b);if(fields.length)return logEvent(b.guild,'roles','update',{fields:[['Cargo',b.name],['ID',b.id],...fields]});});
 for(const [name,event] of [['channelCreate','create'],['channelDelete','delete']])on(name,ch=>logEvent(ch.guild,'channels',event,channelData(ch)));
 on('channelUpdate',(a,b)=>{const fields=diffChannel(a,b);if(fields.length)return logEvent(b.guild,'channels','update',{channel:b,fields});});
 for(const name of ['threadCreate','threadDelete','threadUpdate'])on(name,(a,b)=>{const ch=name==='threadUpdate'?b:a;return logEvent(ch.guild,'channels','thread',{...channelData(ch),title:name==='threadCreate'?'Tópico criado':name==='threadDelete'?'Tópico excluído':'Tópico alterado'});});
 for(const [name,event] of [['inviteCreate','create'],['inviteDelete','delete']])on(name,i=>logEvent(i.guild,'invites',event,{channel:i.channel,actorId:i.inviter?.id,fields:[['Código','[omitido]'],['Usos',i.uses??'—']]}));
 on('guildUpdate',(a,b)=>{const fields=changed(a,b,[['name','Nome'],['icon','Ícone'],['banner','Banner'],['verificationLevel','Verificação'],['explicitContentFilter','Filtro'],['afkChannelId','Canal AFK'],['afkTimeout','Tempo AFK'],['ownerId','Proprietário']]);if(fields.length)return logEvent(b,'server','update',{fields});});
 for(const kind of ['emoji','sticker'])for(const action of ['Create','Delete','Update'])on(kind+action,(a,b)=>{const obj=action==='Update'?b:a;return logEvent(obj.guild,'server',kind,{title:kind+' · '+({Create:'criação',Delete:'exclusão',Update:'alteração'})[action],fields:[['Nome',obj.name],['ID',obj.id],...(action==='Update'?changed(a,b,[['name','Nome']]):[])]});});
 // Audit events are separate, precise Discord records, never guessed from nearby messages.
 on('guildAuditLogEntryCreate',(entry,guild)=>{const category=auditCategory(entry.action),targetId=category==='moderation'?entry.targetId:null;return logEvent(guild,category,'audit',{title:auditTitle(entry.action),actorId:entry.executorId,targetId,channelId:entry.extra?.channel?.id??entry.extra?.channelId,fields:[['Alvo ID',entry.targetId??'—'],['Motivo',entry.reason??'Não informado'],['Auditoria ID',entry.id]]});});
 on('error',e=>Promise.all([...client.guilds.cache.values()].map(g=>logEvent(g,'bot','error',{fields:[['Tipo',clean(e?.name,60)],['Código',clean(e?.code??'—',60)]]}))));
 client.once('clientReady',()=>{for(const g of client.guilds.cache.values())void logEvent(g,'bot','ready',{title:'Bot inicializado'});const timer=setInterval(()=>void drain(client),12_000);timer.unref?.();const retention=setInterval(()=>void purge(),3600000);retention.unref?.();void purge();});
}
