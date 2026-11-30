import {titleFor,DELIVERY,categoryLabel,eventLabel} from './superLogsLanguage.js';
import {randomUUID} from 'node:crypto';
import {ContainerBuilder,TextDisplayBuilder,SeparatorBuilder,ActionRowBuilder,ButtonBuilder,ButtonStyle,StringSelectMenuBuilder,ChannelSelectMenuBuilder,RoleSelectMenuBuilder,UserSelectMenuBuilder,ModalBuilder,TextInputBuilder,TextInputStyle,MessageFlags,PermissionFlagsBits as P} from 'discord.js';
import prisma from '../database/client.js';
import {CATEGORIES,EVENTS,NO_MENTIONS,mergeIds,clean} from './superLogsCore.js';
import {logConfig,modifyLogs,allowedDestination,renderLog} from './superLogs.js';
const row=(...a)=>new ActionRowBuilder().addComponents(...a),btn=(id,label,style=ButtonStyle.Secondary)=>new ButtonBuilder().setCustomId('slogs:'+id).setLabel(label).setStyle(style),txt=(c,t)=>c.addTextDisplayComponents(new TextDisplayBuilder().setContent(t)),add=(c,...a)=>c.addActionRowComponents(row(...a)),sep=c=>c.addSeparatorComponents(new SeparatorBuilder()),payload=c=>({components:[c],flags:MessageFlags.IsComponentsV2,allowedMentions:NO_MENTIONS});
const admin=i=>i.guildId&&i.memberPermissions?.has(P.ManageGuild);
const categoryMenu=(id,all=false)=>new StringSelectMenuBuilder().setCustomId('slogs:'+id).setPlaceholder('Selecione a categoria').addOptions([...(all?[{label:'Todas as categorias',value:'all'}]:[]),...Object.entries(CATEGORIES).map(([value,[emoji,label]])=>({label,value,emoji}))]);
export function logsLauncher(){const c=new ContainerBuilder();txt(c,'## SUPER LOGS\nCentral de registros do Substancy.');add(c,btn('home','Abrir central',ButtonStyle.Primary));return payload(c);}
export async function logsHome(guildId){
 const cfg=await logConfig(guildId,true),c=new ContainerBuilder(),total=await prisma.superLogEntry.count({where:{guildId}});
 txt(c,'## SUPER LOGS\n-# SUBSTANCY • CENTRAL DE REGISTROS\n**'+(cfg.enabled?'🟢 Ativo':'⚪ Desativado')+'** · '+total+' registros · retenção '+cfg.retention+' dias');
 sep(c);txt(c,Object.entries(CATEGORIES).map(([key,[emoji,label]])=>emoji+' **'+label+'** · '+(cfg.categories[key]?.enabled===false?'Pausado':cfg.categories[key]?.channelId?'<#'+cfg.categories[key].channelId+'>':'Somente histórico')).join('\n'));
 add(c,categoryMenu('category'));add(c,btn('toggle',cfg.enabled?'Desativar':'Ativar',ButtonStyle.Primary),btn('search','Pesquisar'),btn('stats','Estatísticas'));add(c,btn('exceptions','Exceções'),btn('privacy','Privacidade e design'),btn('destination_all','Destino único'));txt(c,'-# Nenhum canal é criado. Todos os destinos são opcionais e devem ser privados.');return c;
}
async function categoryPanel(i,key){
 const cfg=await logConfig(i.guildId,true),r=cfg.categories[key]??{},[emoji,label]=CATEGORIES[key],c=new ContainerBuilder();txt(c,'## '+emoji+' '+label+'\n**Status:** '+(r.enabled===false?'Pausado':'Ativo')+'\n**Destino:** '+(r.channelId?'<#'+r.channelId+'>':'Somente histórico'));
 add(c,new ChannelSelectMenuBuilder().setCustomId('slogs:destination:'+key).setChannelTypes(0,5).setPlaceholder('Escolher canal privado existente').setMaxValues(1));
 const events=Object.entries(EVENTS[key]);add(c,new StringSelectMenuBuilder().setCustomId('slogs:events:'+key).setPlaceholder('Eventos registrados').setMinValues(0).setMaxValues(events.length).addOptions(events.map(([value,label])=>({value,label,default:!r.events||r.events.includes(value)}))));
 add(c,btn('category_toggle:'+key,r.enabled===false?'Ativar categoria':'Pausar categoria'),btn('clear:'+key,'Somente histórico'),btn('home','Voltar'));return c;
}
async function exceptions(i,kind='menu',remove=false){
 const cfg=await logConfig(i.guildId,true),c=new ContainerBuilder(),e=cfg.exceptions;
 txt(c,'## Exceções\nCanais/categorias/fóruns: '+e.channels.length+' · Cargos: '+e.roles.length+'\nBots: '+(e.bots===false?'incluídos quando disponíveis':'ignorados'));
 if(kind==='menu'){txt(c,'**Canais**\n'+(e.channels.slice(0,20).map(id=>'<#'+id+'>').join(' · ')||'Nenhum')+'\n**Cargos**\n'+(e.roles.slice(0,20).map(id=>'<@&'+id+'>').join(' · ')||'Nenhum'));add(c,btn('except:channels:add','Adicionar canais'),btn('except:channels:remove','Remover canais'),btn('except:roles:add','Adicionar cargos'),btn('except:roles:remove','Remover cargos'));add(c,btn('bots',e.bots===false?'Ignorar bots':'Incluir bots'),btn('home','Voltar'));}
 else{const id='slogs:except_select:'+kind+':'+(remove?'remove':'add');const menu=kind==='roles'?new RoleSelectMenuBuilder().setCustomId(id):new ChannelSelectMenuBuilder().setCustomId(id).setChannelTypes(0,2,4,5,10,11,12,13,15,16);add(c,menu.setPlaceholder(remove?'Remover exceções':'Adicionar exceções').setMaxValues(25));add(c,btn('exceptions','Voltar'));}return c;
}
async function privacy(i){
 const cfg=await logConfig(i.guildId,true),c=new ContainerBuilder();txt(c,'## Privacidade e aparência\n**Conteúdo de mensagens:** '+(cfg.content?'Ativado apenas para canais públicos':'Desativado')+'\n**Retenção do banco:** '+cfg.retention+' dias\n**Design:** '+(cfg.style==='compact'?'Compacto':'Detalhado')+'\n-# A retenção do banco não apaga mensagens de logs já publicadas. Não são registrados DMs nem texto de canais privados.');
 add(c,btn('content',cfg.content?'Desativar conteúdo':'Ativar conteúdo'),btn('style',cfg.style==='compact'?'Design detalhado':'Design compacto'));
 add(c,new StringSelectMenuBuilder().setCustomId('slogs:retention').setPlaceholder('Retenção do histórico').addOptions([7,30,90].map(n=>({label:n+' dias',value:String(n),default:cfg.retention===n}))));add(c,btn('home','Voltar'));return c;
}
const filters=new Map(),TTL=15*60_000;
function put(i,query){for(const [k,v] of filters)if(v.until<Date.now())filters.delete(k);if(filters.size>500)filters.delete(filters.keys().next().value);const key=randomUUID().replaceAll('-','');filters.set(key,{guildId:i.guildId,userId:i.user.id,query,until:Date.now()+TTL});return key;}
function read(i,key){const r=filters.get(key);return r&&r.guildId===i.guildId&&r.userId===i.user.id&&r.until>Date.now()?r.query:null;}
async function searchMenu(i,query={},key=null){
 key=key??put(i,query);const c=new ContainerBuilder();txt(c,'## Pesquisar logs\nSelecione filtros ou abra o histórico recente. Filtros acumulam nesta pesquisa.');
 const cat=categoryMenu('search_cat:'+key,true);add(c,cat);
 if(query.category&&EVENTS[query.category])add(c,new StringSelectMenuBuilder().setCustomId('slogs:search_event:'+key).setPlaceholder('Tipo de ocorrência').addOptions([{label:'Todos os eventos',value:'all',default:!query.event},...Object.entries(EVENTS[query.category]).map(([value,label])=>({label,value,default:query.event===value}))]));
 else txt(c,'-# Escolha uma categoria para filtrar por tipo de ocorrência.');
 add(c,new UserSelectMenuBuilder().setCustomId('slogs:search_user:'+key).setPlaceholder('Membro ou responsável').setMaxValues(1));
 add(c,new ChannelSelectMenuBuilder().setCustomId('slogs:search_channel:'+key).setPlaceholder('Canal de origem').setMaxValues(1));
 txt(c,'**Filtros:** '+categoryLabel(query.category)+(query.user?' · <@'+query.user+'>':'')+(query.channel?' · <#'+query.channel+'>':'')+(query.event?' · '+eventLabel(query.category,query.event):'')+(query.protocol?' · '+query.protocol:'')+(query.days?' · '+query.days+' dias':''));
 add(c,btn('search_text:'+key,'Período ou protocolo'),btn('results:'+key+':0','Ver resultados',ButtonStyle.Primary),btn('search','Limpar'),btn('home','Voltar'));return c;
}
async function results(i,key,page){
 const q=read(i,key);if(!q)throw Error('Pesquisa expirada.');
 const where={guildId:i.guildId,...(q.category?{category:q.category}:{}),...(q.user?{OR:[{targetId:q.user},{actorId:q.user}]}:{}),...(q.channel?{channelId:q.channel}:{}),...(q.event?{event:q.event}:{}),...(q.protocol?{id:q.protocol}:{}),...(q.days?{createdAt:{gte:new Date(Date.now()-q.days*86400000)}}:{})};
 const total=await prisma.superLogEntry.count({where});page=Math.max(0,Math.min(Number(page)||0,Math.max(0,Math.ceil(total/4)-1)));
 const entries=await prisma.superLogEntry.findMany({where,orderBy:[{createdAt:'desc'},{id:'desc'}],skip:page*4,take:4});
 const c=new ContainerBuilder();txt(c,'## Histórico de registros\n-# '+total+' resultados · Página '+(page+1)+'/'+Math.max(1,Math.ceil(total/4)));for(const r of entries){sep(c);renderLog(c,r,true);}if(!entries.length)txt(c,'Nenhum resultado.');else add(c,new StringSelectMenuBuilder().setCustomId('slogs:detail:'+key).setPlaceholder('Abrir registro completo').addOptions(entries.map(r=>({label:clean(titleFor(r),95),value:r.id,description:r.id}))));
 add(c,btn('results:'+key+':'+(page-1),'Anterior').setDisabled(!page),btn('results:'+key+':'+(page+1),'Próxima').setDisabled((page+1)*4>=total),btn('search_edit:'+key,'Filtros'));return c;
}
async function stats(i){const c=new ContainerBuilder(),where={guildId:i.guildId,createdAt:{gte:new Date(Date.now()-7*86400000)}},counts=await prisma.superLogEntry.groupBy({by:['category'],where,_count:{_all:true}}),delivery=await prisma.superLogEntry.groupBy({by:['delivery'],where,_count:{_all:true}});txt(c,'## Estatísticas · últimos 7 dias\n'+(counts.map(r=>(CATEGORIES[r.category]?.[1]??r.category)+' · **'+r._count._all+'**').join('\n')||'Sem registros'));sep(c);txt(c,'**Publicação**\n'+(delivery.map(r=>(DELIVERY[r.delivery]??'Situação desconhecida')+' · '+r._count._all).join('\n')||'Sem registros'));add(c,btn('home','Voltar'));return c;}
export async function staffLogSearch(i,user){if(!admin(i))return i.reply({content:'A pesquisa de logs exige Gerenciar Servidor.',flags:MessageFlags.Ephemeral});await i.deferReply({flags:MessageFlags.Ephemeral});return i.editReply(payload(await searchMenu(i,{user})));}
export async function handleSuperLogs(i){
 if(!admin(i))return i.reply({content:'A central exige Gerenciar Servidor.',flags:MessageFlags.Ephemeral});
 const [_,key,a,b]=i.customId.split(':');const fail=text=>i.followUp({content:text,flags:MessageFlags.Ephemeral});
 if(key==='search_text'){
  const q=read(i,a);if(!q)return i.reply({content:'Pesquisa expirada.',flags:MessageFlags.Ephemeral});
  const m=new ModalBuilder().setCustomId('slogs:search_save:'+a).setTitle('Filtros avançados');for(const [id,label,val,max] of [['days','Últimos dias (1–90)',q.days?String(q.days):'',2],['protocol','Protocolo completo',q.protocol,64]]){const field=new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(max);if(val)field.setValue(val);m.addComponents(row(field));}return i.showModal(m);
 }
 if(key==='home'&&!i.message?.flags?.has(MessageFlags.Ephemeral))await i.deferReply({flags:MessageFlags.Ephemeral});else await i.deferUpdate();
 try{
  let c;const change=fn=>modifyLogs(i.guildId,fn);
  if(key==='home')c=await logsHome(i.guildId);
  else if(key==='toggle'){await change(v=>({...v,enabled:!v.enabled}));c=await logsHome(i.guildId);}
  else if(key==='category'){const cat=i.values[0];if(!CATEGORIES[cat])return fail('Categoria inválida.');c=await categoryPanel(i,cat);}
  else if(key==='destination_all'){
   const cfg=await logConfig(i.guildId,true),assigned=Object.values(cfg.categories).filter(r=>r?.channelId),unique=[...new Set(assigned.map(r=>r.channelId))];
   c=new ContainerBuilder();txt(c,'## Destino único\nEscolha um canal privado existente para receber registros de todas as categorias habilitadas do servidor. O canal selecionado é o destino, não um filtro de origem.');
   sep(c);txt(c,'**Destinos atuais:** '+(assigned.length?assigned.length+' categoria(s) encaminhadas para '+unique.map(id=>'<#'+id+'>').join(' · '):'Nenhum · somente histórico'));
   add(c,new ChannelSelectMenuBuilder().setCustomId('slogs:destination:all').setChannelTypes(0,5).setPlaceholder('Selecionar canal').setMaxValues(1));
   add(c,btn('reset_destinations','Limpar todos os destinos',ButtonStyle.Danger).setDisabled(!assigned.length),btn('home','Voltar'));
  }
  else if(key==='reset_destinations'){
   c=new ContainerBuilder();txt(c,'## Limpar todos os destinos?\nEsta ação remove os canais de destino de todas as categorias. Os logs continuarão sendo registrados no histórico quando o sistema estiver ativo.\nNenhum canal, mensagem publicada, registro do banco, filtro ou configuração de evento será apagado.');
   add(c,btn('reset_destinations_confirm','Confirmar limpeza',ButtonStyle.Danger),btn('destination_all','Cancelar'));
  }
  else if(key==='reset_destinations_confirm'){
   await change(v=>{for(const r of Object.values(v.categories)){if(r&&typeof r==='object')delete r.channelId;}return v;});
   c=new ContainerBuilder();txt(c,'## Destinos limpos\n✅ Todas as categorias estão sem canal de destino. As configurações e o histórico foram preservados.\n-# Os registros continuarão no histórico enquanto o SUPER LOGS estiver ativo.');
   add(c,btn('destination_all','Configurar destinos'),btn('home','Voltar à central'));
  }
  else if(['destination','clear','category_toggle','events'].includes(key)){
   if(a!=='all'&&!CATEGORIES[a])return fail('Categoria inválida.');
   let channelId;if(key==='destination'){channelId=i.values[0];const ch=await i.guild.channels.fetch(channelId).catch(()=>null);if(!allowedDestination(i.guild,ch))return fail('Escolha um canal privado existente onde o bot possa enviar mensagens.');}
   await change(v=>{for(const cat of a==='all'?Object.keys(CATEGORIES):[a]){const r=v.categories[cat]??{};if(key==='destination')r.channelId=channelId;else if(key==='clear')delete r.channelId;else if(key==='category_toggle')r.enabled=r.enabled===false;else r.events=i.values.filter(x=>Object.hasOwn(EVENTS[cat],x));v.categories[cat]=r;}return v;});c=a==='all'?await logsHome(i.guildId):await categoryPanel(i,a);
  }else if(key==='exceptions')c=await exceptions(i);
  else if(key==='except'&&['roles','channels'].includes(a))c=await exceptions(i,a,b==='remove');
  else if(key==='except_select'&&['roles','channels'].includes(a)){await change(v=>{v.exceptions[a]=mergeIds(v.exceptions[a],i.values,b==='remove');return v;});c=await exceptions(i);}
  else if(key==='bots'){await change(v=>{v.exceptions.bots=v.exceptions.bots===false;return v;});c=await exceptions(i);}
  else if(key==='privacy')c=await privacy(i);
  else if(['content','style','retention'].includes(key)){await change(v=>{if(key==='content')v.content=!v.content;else if(key==='style')v.style=v.style==='compact'?'detailed':'compact';else if([7,30,90].includes(Number(i.values[0])))v.retention=Number(i.values[0]);return v;});c=await privacy(i);}
  else if(key==='search')c=await searchMenu(i);
  else if(key==='search_edit'){const q=read(i,a);if(!q)return fail('Pesquisa expirada.');c=await searchMenu(i,q,a);}
  else if(['search_cat','search_event','search_user','search_channel','search_save'].includes(key)){const q=read(i,a);if(!q)return fail('Pesquisa expirada.');if(key==='search_cat'){q.category=i.values[0]==='all'?null:i.values[0];q.event=null;}else if(key==='search_event'){q.event=Object.hasOwn(EVENTS[q.category]??{},i.values[0])?i.values[0]:null;}else if(key==='search_user')q.user=i.values[0];else if(key==='search_channel')q.channel=i.values[0];else{q.protocol=clean(i.fields.getTextInputValue('protocol'),64).trim()||null;const d=Number(i.fields.getTextInputValue('days'));q.days=Number.isInteger(d)&&d>=1&&d<=90?d:null;}c=await searchMenu(i,q,a);}
  else if(key==='results')c=await results(i,a,b);
  else if(key==='detail'){if(!read(i,a))return fail('Pesquisa expirada.');const record=await prisma.superLogEntry.findFirst({where:{guildId:i.guildId,id:i.values[0]}});if(!record)return fail('Registro não encontrado.');c=new ContainerBuilder();txt(c,'## Registro completo');sep(c);renderLog(c,record,false);add(c,btn('results:'+a+':0','Voltar aos resultados'));}
  else if(key==='stats')c=await stats(i);
  else return fail('Ação desconhecida.');
  return i.editReply(payload(c));
 }catch(e){console.warn('[SUPER LOGS UI]',e?.code??e?.name);return fail('Não foi possível concluir. Reabra a central.');}
}
