import {staffLogSearch} from './superLogsPanel.js';
import {getTicketHours} from './ticketHours.js';
import {parseTime,ticketHoursState} from './ticketHoursCore.js';
import {ContainerBuilder,TextDisplayBuilder,SeparatorBuilder,SectionBuilder,ThumbnailBuilder,ActionRowBuilder,ButtonBuilder,ButtonStyle,UserSelectMenuBuilder,StringSelectMenuBuilder,ModalBuilder,TextInputBuilder,TextInputStyle,MessageFlags,PermissionFlagsBits as P,ChannelType} from 'discord.js';
import prisma from '../database/client.js';
import {NO_MENTIONS,trim,canUseStaff} from './staffAutomationCore.js';
import {startStaffModeration} from '../commands/admin/moderacao.js';
import {getMemberLevel} from './chatLevel.js';
const row=(...items)=>new ActionRowBuilder().addComponents(...items);
const btn=(id,label,style=ButtonStyle.Secondary)=>new ButtonBuilder().setCustomId('staff:'+id).setLabel(label).setStyle(style);
const text=(c,t)=>c.addTextDisplayComponents(new TextDisplayBuilder().setContent(t));
const sep=c=>c.addSeparatorComponents(new SeparatorBuilder());
const add=(c,...items)=>c.addActionRowComponents(row(...items));
const payload=c=>({components:[c],flags:MessageFlags.IsComponentsV2,allowedMentions:NO_MENTIONS});
const privatePayload=c=>({...payload(c),flags:MessageFlags.IsComponentsV2|MessageFlags.Ephemeral});
const num=n=>Number(n??0).toLocaleString('pt-BR');
const date=t=>t?'<t:'+Math.floor(new Date(t).getTime()/1000)+':D>':'—';
const safe=(s,n=350)=>trim(s,n).replace(/[\x00-\x1f]/g,' ').replace(/[@]/g,'＠');
const permission=(i,p)=>i.memberPermissions?.has(p)===true;
const cfg=guildId=>prisma.staffPanelConfig.findUnique({where:{guildId}});
export async function canAccessStaff(i){
 const c=await cfg(i.guildId);if(!c)return false;
 const member=i.member;
 return canUseStaff({manageGuild:permission(i,P.ManageGuild),moderate:permission(i,P.ModerateMembers),kick:permission(i,P.KickMembers),ban:permission(i,P.BanMembers),configured:!!c.roleId,role:!!c.roleId&&member?.roles?.cache?.has(c.roleId)});
}
function home(guild){
 const c=new ContainerBuilder();
 text(c,'## Central da Staff\n-# SUBSTANCY  •  OPERAÇÕES DO SERVIDOR');
 sep(c);text(c,'**'+safe(guild.name,100)+'**\nConsulte membros, acompanhe indicadores, revise ocorrências e aplique medidas de moderação em um ambiente privado.');
 add(c,btn('member','Consultar membro',ButtonStyle.Primary),btn('overview','Visão geral'),btn('history','Ocorrências'));
 add(c,btn('team','Atividade da equipe'),btn('activity','Atividade dos membros'),btn('help','Guia da staff'));
 text(c,'-# Cada consulta abre um painel visível somente para você. Ações administrativas exigem permissões específicas.');
 return payload(c);
}
export async function publishStaffPanel({guild,channel,role=null}){
 if(!guild||!channel||channel.guildId!==guild.id||![ChannelType.GuildText,ChannelType.GuildAnnouncement].includes(channel.type))throw Error('Escolha um canal de texto do servidor.');
 if(channel.permissionsFor(guild.roles.everyone)?.has(P.ViewChannel))throw Error('Escolha um canal privado da staff, sem acesso de @everyone.');
 if(role&&(role.id===guild.id||role.managed))throw Error('Escolha um cargo de staff válido.');
 const bot=channel.permissionsFor(guild.members.me);
 if(!bot?.has(P.ViewChannel)||!bot.has(P.SendMessages))throw Error('O bot precisa visualizar e enviar mensagens nesse canal.');
 const previous=await cfg(guild.id);
 let msg=null;
 if(previous?.channelId===channel.id&&previous.messageId)msg=await channel.messages.fetch(previous.messageId).catch(()=>null);
 if(msg?.author.id===guild.client.user.id)await msg.edit(home(guild));else msg=await channel.send(home(guild));
 await prisma.staffPanelConfig.upsert({where:{guildId:guild.id},create:{guildId:guild.id,channelId:channel.id,messageId:msg.id,roleId:role?.id??null},update:{channelId:channel.id,messageId:msg.id,roleId:role?.id??null}});
 if(previous?.messageId&&previous.messageId!==msg.id){const oldCh=guild.channels.cache.get(previous.channelId)??await guild.channels.fetch(previous.channelId).catch(()=>null);if(oldCh?.isTextBased()){const old=await oldCh.messages.fetch(previous.messageId).catch(()=>null);if(old?.author.id===guild.client.user.id)await old.delete().catch(()=>{});}}
 const pinned=await msg.pin().then(()=>true,()=>false);
 return {channelId:channel.id,pinned};
}
function searchPanel(){const c=new ContainerBuilder();text(c,'## Consultar membro\nPesquise pelo nome de qualquer membro do servidor.');add(c,new UserSelectMenuBuilder().setCustomId('staff:select_member').setPlaceholder('Buscar membro').setMaxValues(1));return c;}
const labels={warn:'Advertência',unwarn:'Remoção de warn',mute:'Silenciamento',unmute:'Remoção de silêncio',kick:'Expulsão',ban:'Banimento',unban:'Desbanimento',note:'Nota interna'};
const details=r=>'- '+date(r.createdAt)+' · **'+(labels[r.action]??safe(r.action))+'** · <@'+r.moderatorId+'>\n  '+safe(r.reason,220)+(r.outcome?' · '+safe(r.outcome,100):'');
async function memberPanel(i,id){
 const m=await i.guild.members.fetch(id).catch(()=>null);if(!m)throw Error('Esse membro não está mais no servidor.');
 const key={guildId:i.guildId,userId:id};
 const [eco,level,warning,open,closed,logs]=await Promise.all([
  prisma.economy.findUnique({where:{userId_guildId:key},select:{balance:true,bank:true,messageCount:true,callMinutes:true}}),
  getMemberLevel(i.guildId,id),prisma.memberWarning.findUnique({where:{guildId_userId:key},select:{count:true}}),
  prisma.ticket.count({where:{...key,status:'open'}}),prisma.ticket.count({where:{...key,status:'closed'}}),
  prisma.staffCase.count({where:{guildId:i.guildId,targetId:id}})
 ]);
 const c=new ContainerBuilder();
 c.addSectionComponents(new SectionBuilder().addTextDisplayComponents(new TextDisplayBuilder().setContent('## '+safe(m.displayName,90)+'\n'+safe(m.user.username,90)+' · <@'+id+'>\n-# ID: '+id)).setThumbnailAccessory(new ThumbnailBuilder().setURL(m.displayAvatarURL({size:128}))));
 sep(c);text(c,'**Conta e servidor**\nConta criada: '+date(m.user.createdAt)+' · Entrada: '+date(m.joinedAt)+'\nBooster: '+(m.premiumSince?'Sim':'Não')+' · Timeout: '+(m.communicationDisabledUntilTimestamp>Date.now()?'<t:'+Math.floor(m.communicationDisabledUntilTimestamp/1000)+':R>':'Não')+'\nCargos: '+([...m.roles.cache.values()].filter(r=>r.id!==i.guildId).sort((a,b)=>b.position-a.position).slice(0,12).map(r=>'<@&'+r.id+'>').join(' · ')||'Nenhum'));
 sep(c);text(c,'**Atividade e economia**\nMensagens: '+num(eco?.messageCount)+' · Call: '+num(Math.floor((eco?.callMinutes??0)/60))+'h '+((eco?.callMinutes??0)%60)+'min\nNível: '+level.level+' · XP: '+num(level.xp)+'\nCarteira: '+num(eco?.balance)+' · Banco: '+num(eco?.bank)+' coins');
 text(c,'**Moderação e atendimento**\nWarns ativos: '+(warning?.count??0)+'/3 · Ocorrências registradas: '+logs+'\nTickets abertos: '+open+' · Encerrados: '+closed);
 const options=[['warn',P.ModerateMembers],['unwarn',P.ModerateMembers],['mute',P.ModerateMembers],['unmute',P.ModerateMembers],['kick',P.KickMembers],['ban',P.BanMembers]].filter(([,p])=>permission(i,p)).map(([value])=>({label:labels[value],value}));
 if(options.length)add(c,new StringSelectMenuBuilder().setCustomId('staff:punish:'+id).setPlaceholder('Aplicar ou remover punição').addOptions(options));
 add(c,btn('memberhistory:'+id,'Histórico'),btn('note:'+id,'Adicionar nota'),btn('refresh:'+id,'Atualizar'),btn('search','Buscar outro'));
 if(permission(i,P.ManageGuild))add(c,btn('superlogs:'+id,'SUPER LOGS'));
 return c;
}
async function overview(i){
 const g=i.guild,k={guildId:g.id};
 const [open,closed,warnings,active,totals,recent]=await Promise.all([prisma.ticket.count({where:{...k,status:'open'}}),prisma.ticket.count({where:{...k,status:'closed'}}),prisma.memberWarning.count({where:{...k,count:{gt:0}}}),prisma.economy.count({where:k}),prisma.economy.aggregate({where:k,_sum:{messageCount:true,callMinutes:true,balance:true,bank:true}}),prisma.staffCase.count({where:{...k,createdAt:{gte:new Date(Date.now()-7*86400000)},action:{not:'note'}}})]);
 const c=new ContainerBuilder();text(c,'## Visão geral · '+safe(g.name,90));sep(c);text(c,'**Comunidade**\nMembros: '+num(g.memberCount)+' · Contas conhecidas na economia: '+num(active)+'\nMensagens contabilizadas: '+num(totals._sum.messageCount)+' · Horas de call acumuladas: '+num(Math.floor((totals._sum.callMinutes??0)/60))+'\nCoins contabilizadas: '+num((totals._sum.balance??0)+(totals._sum.bank??0)));
 text(c,'**Segurança e suporte**\nMembros com warns ativos: '+num(warnings)+' · Punições registradas nos últimos 7 dias: '+recent+'\nTickets abertos: '+open+' · Encerrados: '+closed);
 text(c,'-# Contadores acumulados do banco; não representam usuários online nem atividade diária.');add(c,btn('overview','Atualizar'));return c;
}
async function history(i,target=null,page=0){
 const where={guildId:i.guildId,...(target?{targetId:target}:{})};const size=6,total=await prisma.staffCase.count({where});page=Math.max(0,Math.min(page,Math.max(0,Math.ceil(total/size)-1)));
 const rows=await prisma.staffCase.findMany({where,orderBy:{createdAt:'desc'},skip:page*size,take:size});
 const c=new ContainerBuilder();text(c,'## '+(target?'Histórico de <@'+target+'>':'Ocorrências do servidor')+'\n-# '+total+' registros · Página '+(page+1)+'/'+Math.max(1,Math.ceil(total/size)));
 for(const r of rows)text(c,(target?'':'**Membro:** <@'+r.targetId+'>\n')+details(r));
 if(!rows.length)text(c,'Nenhuma ocorrência registrada pelo novo histórico.');
 const prefix=target?'memberhistory:'+target+':':'historypage:';
 const prev=btn(prefix+(page-1),'Anterior').setDisabled(page===0),next=btn(prefix+(page+1),'Próxima').setDisabled((page+1)*size>=total);add(c,prev,next,...(target?[btn('refresh:'+target,'Voltar ao membro')]:[]));return c;
}
async function activity(i){
 const k={guildId:i.guildId},[messages,voice,xp]=await Promise.all([
 prisma.economy.findMany({where:{...k,messageCount:{gt:0}},orderBy:{messageCount:'desc'},select:{userId:true,messageCount:true},take:10}),
 prisma.economy.findMany({where:{...k,callMinutes:{gt:0}},orderBy:{callMinutes:'desc'},select:{userId:true,callMinutes:true},take:10}),
 prisma.chatLevelCooldown.findMany({where:{...k,chatMessages:{gt:0}},orderBy:{chatMessages:'desc'},select:{userId:true,chatMessages:true},take:10})
 ]);
 const c=new ContainerBuilder();text(c,'## Atividade dos membros\n-# Contadores acumulados · podem incluir antigos membros');
 text(c,'**Mensagens**\n'+(messages.map((r,j)=>(j+1)+'. <@'+r.userId+'> · '+num(r.messageCount)).join('\n')||'Sem dados.'));
 text(c,'**Tempo em call**\n'+(voice.map((r,j)=>(j+1)+'. <@'+r.userId+'> · '+num(Math.floor(r.callMinutes/60))+'h '+r.callMinutes%60+'min').join('\n')||'Sem dados.'));
 text(c,'**Nível de conversa**\n'+(xp.map((r,j)=>(j+1)+'. <@'+r.userId+'> · nível '+Math.floor(r.chatMessages/50)+' · '+num(r.chatMessages)+' XP').join('\n')||'Sem dados.'));
 add(c,btn('activity','Atualizar'),btn('search','Consultar membro'));return c;
}
async function team(i){
 const schedule=await getTicketHours(i.guildId);
 const hours=ticketHoursState(schedule);
 const k={guildId:i.guildId},since=new Date(Date.now()-7*86400000);
 const [cases,tickets,ratings]=await Promise.all([
 prisma.staffCase.groupBy({by:['moderatorId'],where:{...k,createdAt:{gte:since},action:{not:'note'}},_count:{_all:true},orderBy:{_count:{moderatorId:'desc'}},take:10}),
 prisma.ticket.groupBy({by:['claimedBy'],where:{...k,claimedBy:{not:null},status:'closed'},_count:{_all:true},orderBy:{_count:{claimedBy:'desc'}},take:10}),
 prisma.staffRating.groupBy({by:['staffId'],where:k,_avg:{stars:true},_count:{_all:true},orderBy:{_count:{staffId:'desc'}},take:10})
 ]);
 const c=new ContainerBuilder();text(c,'## Atividade da equipe\nIndicadores de atendimento e moderação, sem metas automáticas de punição.');
 text(c,'**Ações registradas · últimos 7 dias**\n'+(cases.map(x=>'<@'+x.moderatorId+'> · '+x._count._all).join('\n')||'Sem registros.'));
 text(c,'**Tickets encerrados atribuídos · acumulado**\n'+(tickets.map(x=>'<@'+x.claimedBy+'> · '+x._count._all).join('\n')||'Sem registros.'));
 text(c,'**Avaliações recebidas · acumulado**\n'+(ratings.map(x=>'<@'+x.staffId+'> · '+Number(x._avg.stars??0).toFixed(1)+'/5 ('+x._count._all+' avaliações)').join('\n')||'Sem avaliações.'));
 sep(c);text(c,'**Horário de atendimento**\n'+(hours.enabled?(hours.open?'🟢 Dentro do expediente':'🔴 Fora do expediente')+' · '+hours.start+' – '+hours.end+' (Brasília)':'Sem restrição de horário · 24 horas'));
 add(c,btn('ticket_hours','Horário de atendimento'));
 return c;
}
async function ticketHoursPanel(i){
 const schedule=await getTicketHours(i.guildId),state=ticketHoursState(schedule),c=new ContainerBuilder();
 text(c,'## Horário de atendimento\n-# SUBSTANCY • EXPEDIENTE DE TICKETS');
 sep(c);text(c,'**Status:** '+(state.enabled?(state.open?'🟢 Atendimento aberto':'🔴 Fora do expediente'):'⚪ Sem restrição de horário'));
 text(c,'**Início:** '+(schedule?.start??'Não definido')+'\n**Encerramento:** '+(schedule?.end??'Não definido')+'\n**Fuso:** Brasília · todos os dias'+(state.overnight?' · encerra no dia seguinte':''));
 text(c,'**Fora do expediente:** '+(schedule?.mode==='notice'?'Permitir abertura com aviso':'Bloquear novas aberturas')+'\nTickets já abertos permanecem disponíveis e não serão encerrados automaticamente.');
 add(c,btn('ticket_hours_edit','Definir horários',ButtonStyle.Primary),btn('ticket_hours_toggle',state.enabled?'Desativar horário':'Ativar horário').setDisabled(!schedule?.start||!schedule?.end));
 if(schedule?.start&&schedule?.end)add(c,new StringSelectMenuBuilder().setCustomId('staff:ticket_hours_mode').setPlaceholder('Ação fora do expediente').addOptions([{label:'Bloquear novas aberturas',description:'O membro poderá abrir durante o expediente',value:'block',default:schedule.mode!=='notice'},{label:'Permitir abertura com aviso',description:'Informa que o atendimento poderá demorar',value:'notice',default:schedule.mode==='notice'}]));
 if(schedule?.updatedBy)text(c,'-# Última alteração: <@'+schedule.updatedBy+'> · '+date(schedule.updatedAt));
 add(c,btn('ticket_hours','Atualizar'),btn('team','Voltar'));return c;
}
function staffGuide(page='menu'){
 const c=new ContainerBuilder();
 if(page==='punishments'){
  text(c,"### 🚨 | Diretrizes de punições\n\n🟢 **Leve — Warn (Advertência)**\n\n> Flood ou spam moderado;\n\n> Provocações e desrespeito leve;\n\n> Uso incorreto dos canais;\n\n> Descumprimento de regras sem grandes consequências.\n\n🟡 **Mediano — Mute (Silenciamento)**\n\n> Ofensas diretas e comportamento tóxico;\n\n> Discussões excessivas e perturbação do servidor;\n\n> Divulgação não autorizada;\n\n> Reincidência de infrações leves.\n\n🔴 **Pesado — Ban (Banimento)**\n\n> Racismo, homofobia ou outras formas graves de discriminação;\n\n> Ameaças, assédio grave ou perseguição;\n\n> Golpes, links maliciosos e exposição de dados pessoais;\n\n> Raid ou tentativa de prejudicar o servidor;\n\n> Reincidência grave e evasão de punições.");
  sep(c);add(c,btn('guide_back','Voltar aos guias'));
 }else if(page==='commands'){
  text(c,'## Guia de comandos de moderação\n-# SUBSTANCY • MANUAL DA EQUIPE');
  sep(c);text(c,"**Advertências e silenciamento**\n`/warn usuario motivo` — Aplica uma advertência.\nExemplo: `s warn @membro Flood no chat`\n`/unwarn usuario` — Remove uma advertência ativa.\nExemplo: `s unwarn @membro`\n\n`/mute usuario duracao motivo` — Silencia temporariamente (1 a 40320 minutos).\nExemplo: `s mute @membro 60 Ofensas diretas`\n`/unmute usuario motivo` — Remove o silenciamento.\nExemplo: `s unmute @membro Revisão da punição`");
  sep(c);text(c,"**Expulsão e banimento**\n`/kick usuario motivo` — Expulsa o membro; ele poderá voltar com um convite válido.\nExemplo: `s kick @membro Descumprimento das regras`\n`/ban usuario motivo mensagens` — Bane o membro. A opção mensagens é facultativa e apaga de 0 a 7 dias de mensagens.\nExemplo: `s ban @membro 0 Golpe confirmado`\n`/unban usuario motivo` — Remove o banimento.\nExemplo: `s unban ID_DO_USUARIO Revisão aprovada`");
  sep(c);text(c,"**Como aplicar pelo painel**\n1. Clique em Consultar membro e escolha o usuário.\n2. Confira o histórico e selecione a ação na gavetinha de moderação.\n3. Informe o motivo e a duração, quando solicitada.\n4. Revise os dados e confirme ou cancele.\n\n**Regras de uso**\n• Confira as provas e a gravidade antes de punir. Registre um motivo objetivo.\n• Ao chegar ao terceiro warn, o sistema tenta aplicar um timeout de 24 horas; se concluído, a contagem é reiniciada.\n• Os comandos exigem permissões de moderação, expulsão ou banimento conforme a ação. Respeite a hierarquia de cargos.\n• Os prefixos `s` e `savage` são aceitos. Nos slash, preencha os campos pelo Discord. Apenas quem iniciou a ação pode confirmá-la.");
  sep(c);add(c,btn('guide_back','Voltar aos guias'));
 }else{
  text(c,'## Guia da Staff\n-# SUBSTANCY • CENTRAL DE ORIENTAÇÕES\nEscolha uma categoria para consultar as diretrizes da equipe.');
  sep(c);text(c,'**🚨 Diretrizes de punições**\nConsulte a classificação de infrações leves, medianas e pesadas.');
  text(c,'**🛡️ Comandos de moderação**\nAprenda a aplicar e remover punições pelos comandos e pelo painel.');
  add(c,new StringSelectMenuBuilder().setCustomId('staff:guide_select').setPlaceholder('Selecione uma categoria').addOptions([{label:'Diretrizes de punições',description:'Warn, mute e ban: critérios de gravidade',value:'punishments',emoji:'🚨'},{label:'Comandos de moderação',description:'Tutorial de comandos e uso do painel',value:'commands',emoji:'🛡️'}]));
 }
 return c;
}
function modal(id,title,inputs){const m=new ModalBuilder().setCustomId('staff:'+id).setTitle(title);for(const input of inputs)m.addComponents(row(input));return m;}
function reasonInput(label='Motivo'){return new TextInputBuilder().setCustomId('reason').setLabel(label).setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(400);}
export async function handleStaffInteraction(i){
 if(!i.guildId||!await canAccessStaff(i))return i.reply({content:'Esta central é exclusiva da staff autorizada.',flags:MessageFlags.Ephemeral,allowedMentions:NO_MENTIONS});
 const [_,key,id,page]=i.customId.split(':');
 if(key==='superlogs'&&i.isButton())return staffLogSearch(i,id);
 const fixed=['member','overview','history','team','activity','help'].includes(key)&&!i.message?.flags?.has(MessageFlags.Ephemeral);
 if(fixed){const current=await cfg(i.guildId);if(current?.messageId!==i.message?.id||current.channelId!==i.channelId)return i.reply({content:'Este painel foi substituído.',flags:MessageFlags.Ephemeral});}
 if(key==='ticket_hours_edit'&&i.isButton()){
  const schedule=await getTicketHours(i.guildId);
  const field=(id,label,value)=>new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(TextInputStyle.Short).setRequired(true).setMinLength(5).setMaxLength(5).setValue(value);
  return i.showModal(modal('ticket_hours_save','Horário de atendimento',[field('start','Início (HH:MM)',schedule?.start??'09:00'),field('end','Encerramento (HH:MM)',schedule?.end??'22:00')]));
 }
 if(key==='ticket_hours_save'&&i.isModalSubmit()){
  const start=i.fields.getTextInputValue('start').trim(),end=i.fields.getTextInputValue('end').trim();
  if(parseTime(start)===null||parseTime(end)===null||start===end)return i.reply({content:'Informe horários diferentes no formato HH:MM, de 00:00 a 23:59.',flags:MessageFlags.Ephemeral});
  await i.deferUpdate();
  await prisma.ticketHoursConfig.upsert({where:{guildId:i.guildId},create:{guildId:i.guildId,start,end,enabled:true,mode:'block',updatedBy:i.user.id},update:{start,end,enabled:true,updatedBy:i.user.id}});
  return i.editReply(payload(await ticketHoursPanel(i)));
 }
 if((key==='ticket_hours_toggle'&&i.isButton())||(key==='ticket_hours_mode'&&i.isStringSelectMenu())){
  await i.deferUpdate();
  const schedule=await getTicketHours(i.guildId);
  if(!schedule)return i.editReply(payload(await ticketHoursPanel(i)));
  const mode=i.values?.[0];
  if(key==='ticket_hours_mode'&&!['block','notice'].includes(mode))return i.editReply(payload(await ticketHoursPanel(i)));
  await prisma.ticketHoursConfig.update({where:{guildId:i.guildId},data:{...(key==='ticket_hours_toggle'?{enabled:!schedule.enabled}:{mode}),updatedBy:i.user.id}});
  return i.editReply(payload(await ticketHoursPanel(i)));
 }
 if(key==='punish'&&i.isStringSelectMenu()){
  const action=i.values[0];if(!['warn','unwarn','mute','unmute','kick','ban'].includes(action))return i.reply({content:'Ação inválida.',flags:MessageFlags.Ephemeral});
  const required={warn:P.ModerateMembers,unwarn:P.ModerateMembers,mute:P.ModerateMembers,unmute:P.ModerateMembers,kick:P.KickMembers,ban:P.BanMembers}[action];
  if(!permission(i,required))return i.reply({content:'Sem permissão para essa ação.',flags:MessageFlags.Ephemeral});
  const inputs=[reasonInput()];if(action==='mute')inputs.push(new TextInputBuilder().setCustomId('duration').setLabel('Duração em minutos (1 a 40320)').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(5).setValue('10'));
  return i.showModal(modal('mod:'+id+':'+action,labels[action],inputs));
 }
 if(key==='note'&&i.isButton())return i.showModal(modal('save_note:'+id,'Nota interna',[reasonInput('Nota objetiva sobre o membro')]));
 if(key==='mod'&&i.isModalSubmit())return startStaffModeration(i,{targetId:id,action:page,reason:i.fields.getTextInputValue('reason'),durationMinutes:page==='mute'?Number(i.fields.getTextInputValue('duration')):10});
 if(key==='save_note'&&i.isModalSubmit()){
  await i.deferReply({flags:MessageFlags.Ephemeral});
  const target=await i.guild.members.fetch(id).catch(()=>null);if(!target)return i.editReply({content:'Membro não encontrado.'});
  const reason=trim(i.fields.getTextInputValue('reason'));if(!reason)return i.editReply({content:'Informe uma nota.'});
  await prisma.staffCase.create({data:{guildId:i.guildId,targetId:id,moderatorId:i.user.id,action:'note',reason,outcome:'Nota interna'}});
  return i.editReply({content:'Nota registrada no histórico privado.',allowedMentions:NO_MENTIONS});
 }
 if(fixed)await i.deferReply({flags:MessageFlags.Ephemeral});else await i.deferUpdate();
 try{
  let c;
  if(key==='member'||key==='search')c=searchPanel();
  else if(key==='select_member')c=await memberPanel(i,i.values[0]);
  else if(key==='refresh')c=await memberPanel(i,id);
  else if(key==='overview')c=await overview(i);
  else if(key==='history'||key==='historypage')c=await history(i,null,Number(id)||0);
  else if(key==='memberhistory')c=await history(i,id,Number(page)||0);
  else if(key==='team')c=await team(i);
  else if(key==='ticket_hours')c=await ticketHoursPanel(i);
  else if(key==='activity')c=await activity(i);
  else if(key==='guide_select'&&i.isStringSelectMenu())c=staffGuide(i.values[0]);
  else if(key==='help'||key==='guide_back')c=staffGuide();
  else{c=new ContainerBuilder();text(c,'## Central da Staff\nAção não reconhecida.');}
  return i.editReply(payload(c));
 }catch(e){const c=new ContainerBuilder();text(c,'## Central da Staff\nNão foi possível carregar esta informação.');add(c,btn('search','Consultar membro'));console.warn('[STAFF]',e?.code??e?.name);return i.editReply(payload(c));}
}
