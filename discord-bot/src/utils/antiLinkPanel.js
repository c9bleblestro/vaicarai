import {ActionRowBuilder,ButtonBuilder,ButtonStyle,ChannelSelectMenuBuilder,RoleSelectMenuBuilder,StringSelectMenuBuilder,ContainerBuilder,TextDisplayBuilder,SeparatorBuilder,MessageFlags,PermissionFlagsBits,ModalBuilder,TextInputBuilder,TextInputStyle} from 'discord.js';
import prisma from '../database/client.js';
import {ids,scopes,changeIds} from './antiLinkScopes.js';
import {strictPolicy} from './antiLinkCore.js';
const noMentions={parse:[],users:[],roles:[],repliedUser:false};
const fields={all:'antiLinkBlockAll',discord:'antiLinkBlockDiscord',social:'antiLinkBlockSocial',shorteners:'antiLinkBlockShorteners'};
const filterLabels={all:'Todos os links',discord:'Convites do Discord',social:'Redes sociais',shorteners:'Encurtadores'};
const actions={delete:'Apagar silenciosamente',delete_warn:'Apagar e avisar',timeout:'Apagar e silenciar por 5 minutos'};
const button=(id,label,style=ButtonStyle.Secondary,disabled=false)=>new ButtonBuilder().setCustomId('antilink_'+id).setLabel(label).setStyle(style).setDisabled(disabled);
const row=(...items)=>new ActionRowBuilder().addComponents(...items);
const text=(c,s)=>c.addTextDisplayComponents(new TextDisplayBuilder().setContent(s));
const sep=c=>c.addSeparatorComponents(new SeparatorBuilder());
const add=(c,...items)=>c.addActionRowComponents(row(...items));
const back=()=>row(new ButtonBuilder().setCustomId('painel_voltar').setLabel('Voltar ao painel').setStyle(ButtonStyle.Secondary));
const payload=(c)=>({components:[c,back()],flags:MessageFlags.IsComponentsV2,allowedMentions:noMentions});
const count=(v)=>ids(v).length;
const refs=(v,role=false)=>{const list=ids(v);return list.length?list.slice(0,20).map(id=>role?'<@&'+id+'>':'<#'+id+'>').join(' · ')+(list.length>20?' e mais '+(list.length-20):''):'Nenhum';};
const domains=cfg=>String(cfg.antiLinkAllowedDomains??'').split(',').filter(Boolean);
async function get(guildId){return prisma.guildConfig.upsert({where:{guildId},create:{guildId},update:{}});}
async function save(guildId,data){const cfg=await prisma.guildConfig.update({where:{guildId},data});const {invalidateGuildCfgCache}=await import('../events/messageCreate.js');invalidateGuildCfgCache(guildId);return cfg;}
const allowed=i=>i.guildId&&i.memberPermissions?.has(PermissionFlagsBits.ManageGuild);
const deny=i=>i.reply({content:'Você precisa da permissão Gerenciar Servidor.',flags:MessageFlags.Ephemeral,allowedMentions:noMentions});
const warn=(i,content)=>i.followUp({content,flags:MessageFlags.Ephemeral,allowedMentions:noMentions});
export function buildAntiLinkConfigPayload(cfg,page='main'){
 const c=new ContainerBuilder();
 if(page==='main'){
  text(c,'## Anti-link\n'+(cfg.antiLinkEnabled?'🟢 Proteção ativa':'🔴 Proteção desativada')+'\n'+(cfg.antiLinkTicketsOnly?'**Modo: Todos os chats, exceto tickets e canais liberados**\nBloqueia links e GIFs; figurinhas normais e animadas são permitidas. Tickets ativos e canais selecionados nas exceções são liberados. Cargos permitidos podem enviar links comuns e GIFs, mas não convites nos outros chats. Exceções de categorias, fóruns e domínios ficam suspensas.':'Modo personalizado · tickets ativos liberados automaticamente.'));
  sep(c);
  text(c,'**Filtros de links**\n'+(cfg.antiLinkTicketsOnly?'Todos os links e GIFs · convites bloqueados fora dos tickets e canais liberados':cfg.antiLinkBlockAll?'Todos os links':Object.keys(fields).filter(k=>cfg[fields[k]]).map(k=>filterLabels[k]).join(' · ')||'Nenhum filtro ativo'));
  const filters=new StringSelectMenuBuilder().setCustomId('antilink_select_filters').setPlaceholder('Escolha os tipos de links bloqueados').setMinValues(0).setMaxValues(4).addOptions(Object.entries(filterLabels).map(([value,label])=>({value,label,default:!!cfg[fields[value]]})));
  if(!cfg.antiLinkTicketsOnly)add(c,filters);
  text(c,'**Ação automática**');
  add(c,new StringSelectMenuBuilder().setCustomId('antilink_select_action').setPlaceholder('Escolha a punição').addOptions(Object.entries(actions).map(([value,label])=>({value,label,default:(cfg.antiLinkAction??'delete_warn')===value}))));
  sep(c);
  text(c,'**Exceções**\nCategorias: '+count(cfg.antiLinkAllowedCategories)+' · Fóruns: '+count(cfg.antiLinkAllowedForums)+' · Canais: '+count(cfg.antiLinkAllowedChannels)+'\nCargos: '+count(cfg.antiLinkAllowedRoles)+' · Domínios: '+domains(cfg).length+'\n**Registros:** '+(cfg.antiLinkLogChannel?'<#'+cfg.antiLinkLogChannel+'>':'Desativados'));
  add(c,button('toggle',cfg.antiLinkEnabled?'Desativar':'Ativar',cfg.antiLinkEnabled?ButtonStyle.Danger:ButtonStyle.Success),button('exceptions','Exceções'),button('log','Registros'));
  add(c,button('strict',cfg.antiLinkTicketsOnly?'Reativar proteção geral':'Proteger geral (com exceções)',ButtonStyle.Primary,!!cfg.antiLinkTicketsOnly&&!!cfg.antiLinkEnabled),button('custom','Modo personalizado',ButtonStyle.Secondary,!cfg.antiLinkTicketsOnly));
 }else if(page==='exceptions'){
  text(c,'## Anti-link › Exceções\nTickets ativos são liberados automaticamente. Cargos permitidos podem enviar links comuns e GIFs nos dois modos, mas não ignoram o filtro de convites. Canais individuais liberam todos os links e GIFs, inclusive convites, para quem pode escrever neles. Categorias, fóruns e domínios só valem no modo personalizado. Categorias e fóruns abrangem seus canais e tópicos.');
  sep(c);
  for(const [key,scope] of Object.entries(scopes)){
   text(c,'**'+scope.label+' ('+count(cfg[scope.field])+')**\n'+refs(cfg[scope.field],key==='roles'));
  }
  text(c,'**Domínios ('+domains(cfg).length+')**\n'+(domains(cfg).join(', ').slice(0,850)||'Nenhum'));
  add(c,button('scope_categories','Categorias'),button('scope_forums','Fóruns'),button('scope_channels','Canais'),button('scope_roles','Cargos'));
  add(c,button('domains','Domínios'),button('main','Voltar'));
 }else if(page==='log'){
  text(c,'## Anti-link › Registros\n**Canal atual:** '+(cfg.antiLinkLogChannel?'<#'+cfg.antiLinkLogChannel+'>':'Nenhum')+'\nSelecione um canal de texto ou anúncios para registrar bloqueios.');
  add(c,new ChannelSelectMenuBuilder().setCustomId('antilink_select_log').setPlaceholder('Escolher canal de registros').setChannelTypes(0,5).setMaxValues(1));
  add(c,button('clear_log','Desativar registros',ButtonStyle.Secondary,!cfg.antiLinkLogChannel),button('main','Voltar'));
 }else if(page==='confirm'){
  text(c,'## Limpar exceções\nIsso remove todas as exceções manuais de categorias, fóruns, canais, cargos e domínios. A exceção automática de tickets será preservada. No modo geral, adicione o canal de parcerias em Canais para liberá-lo.');
  add(c,button('reset_confirm','Confirmar limpeza',ButtonStyle.Danger),button('exceptions','Cancelar'));
 }else if(scopes[page]){
  const scope=scopes[page],current=cfg[scope.field];
  text(c,'## Anti-link › '+scope.label+'\n**'+count(current)+' selecionado(s)**\n'+refs(current,page==='roles')+'\n\nSelecione até 25 itens por vez. As escolhas são adicionadas ou removidas da lista atual, sem apagar as outras.');
  for(const op of ['add','remove']){
   const menu=page==='roles'?new RoleSelectMenuBuilder():new ChannelSelectMenuBuilder().setChannelTypes(...scope.types);
   menu.setCustomId('antilink_select_'+op+'_'+page).setPlaceholder((op==='add'?'Adicionar ':'Remover ')+scope.label.toLowerCase()).setMinValues(1).setMaxValues(25);
   add(c,menu);
  }
  add(c,button('clear_'+page,'Limpar esta lista',ButtonStyle.Danger,!count(current)),button('exceptions','Voltar'));
 }else return buildAntiLinkConfigPayload(cfg);
 if(page==='exceptions')add(c,button('reset','Limpar todas as exceções',ButtonStyle.Danger));
 return payload(c);
}
async function validate(i,key,values){
 const scope=scopes[key];
 if(key==='roles'){for(const id of values){const r=i.guild.roles.cache.get(id)??await i.guild.roles.fetch(id).catch(()=>null);if(!r||r.id===i.guildId)return false;}return true;}
 for(const id of values){const ch=i.guild.channels.cache.get(id)??await i.guild.channels.fetch(id).catch(()=>null);if(!ch||ch.guildId!==i.guildId||!scope.types.includes(ch.type))return false;}return true;
}
export async function handleAntiLinkCfgBtn(i){
 if(!allowed(i))return deny(i);
 const key=i.customId.slice('antilink_'.length);
 if(key==='domains'){
  const cfg=await get(i.guildId);
  const input=new TextInputBuilder().setCustomId('domains').setLabel('Domínios separados por vírgulas').setStyle(TextInputStyle.Paragraph).setRequired(false).setMaxLength(2000).setPlaceholder('youtube.com, github.com');
  if(cfg.antiLinkAllowedDomains)input.setValue(cfg.antiLinkAllowedDomains.slice(0,2000));
  return i.showModal(new ModalBuilder().setCustomId('antilink_modal_domains').setTitle('Domínios permitidos').addComponents(row(input)));
 }
 await i.deferUpdate();
 let cfg=await get(i.guildId),page='main';
 if(key==='toggle')cfg=await save(i.guildId,{antiLinkEnabled:!cfg.antiLinkEnabled});
 else if(key==='strict')cfg=await save(i.guildId,strictPolicy());
 else if(key==='custom')cfg=await save(i.guildId,{antiLinkTicketsOnly:false});
 else if(key==='exceptions')page='exceptions';
 else if(key==='log')page='log';
 else if(key==='clear_log'){cfg=await save(i.guildId,{antiLinkLogChannel:null});page='log';}
 else if(key.startsWith('scope_'))page=key.slice(6);
 else if(key==='reset')page='confirm';
 else if(key==='reset_confirm'){cfg=await save(i.guildId,Object.fromEntries([...Object.values(scopes).map(s=>s.field),'antiLinkAllowedDomains'].map(k=>[k,null])));page='exceptions';}
 else if(key.startsWith('clear_')&&scopes[key.slice(6)]){page=key.slice(6);cfg=await save(i.guildId,{[scopes[page].field]:null});}
 return i.editReply(buildAntiLinkConfigPayload(cfg,page));
}
export async function handleAntiLinkCfgSelect(i){
 if(!allowed(i))return deny(i);
 await i.deferUpdate();
 const key=i.customId.slice('antilink_select_'.length),values=i.values??[];
 let cfg=await get(i.guildId),page='main';
 if(key==='filters'){if(values.some(v=>!Object.hasOwn(fields,v)))return warn(i,'Seleção inválida.');cfg=await save(i.guildId,Object.fromEntries(Object.entries(fields).map(([k,v])=>[v,values.includes(k)])));}
 else if(key==='action'){if(!Object.hasOwn(actions,values[0]))return warn(i,'Ação inválida.');cfg=await save(i.guildId,{antiLinkAction:values[0]});}
 else if(key==='log'){const ch=i.guild.channels.cache.get(values[0])??await i.guild.channels.fetch(values[0]).catch(()=>null);if(!ch||ch.guildId!==i.guildId||![0,5].includes(ch.type))return warn(i,'Escolha um canal de texto deste servidor.');cfg=await save(i.guildId,{antiLinkLogChannel:ch.id});page='log';}
 else{const [op,scope]=key.split('_');if(!['add','remove'].includes(op)||!scopes[scope])return warn(i,'Seleção inválida.');page=scope;if(op==='add'&&!await validate(i,scope,values))return warn(i,'Há um item inválido na seleção. O cargo @everyone não pode ser liberado.');const field=scopes[scope].field;cfg=await save(i.guildId,{[field]:changeIds(cfg[field],values,op)});}
 return i.editReply(buildAntiLinkConfigPayload(cfg,page));
}
export async function handleAntiLinkCfgModal(i){
 if(!allowed(i))return deny(i);
 if(i.customId!=='antilink_modal_domains')return i.reply({content:'Este painel antigo foi substituído. Abra a configuração novamente.',flags:MessageFlags.Ephemeral});
 await i.deferUpdate();
 const input=i.fields.getTextInputValue('domains'),items=[...new Set(input.split(/[,;\s]+/).map(x=>x.trim().toLowerCase()).filter(Boolean).map(x=>x.replace(/^https?:\/\//,'').replace(/^www\./,'').replace(/\/$/,'')))];
 if(items.some(x=>! /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/.test(x)))return warn(i,'Informe somente domínios válidos, como youtube.com, sem caminhos ou curingas.');
 const cfg=await save(i.guildId,{antiLinkAllowedDomains:items.join(',')||null});return i.editReply(buildAntiLinkConfigPayload(cfg,'exceptions'));
}
