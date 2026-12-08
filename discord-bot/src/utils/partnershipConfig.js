import {ChannelType, PermissionFlagsBits as P, MessageFlags} from 'discord.js';
import prisma from '../database/client.js';
import {buildPartnerConfigPayload, PARTNER_ROLE_FIELDS} from './partnershipPanels.js';

const priv={flags:MessageFlags.Ephemeral,allowedMentions:{parse:[]}};
const ids=v=>String(v??'').split(',').map(x=>x.trim()).filter(Boolean);
const elevated=[P.Administrator,P.ManageGuild,P.ManageRoles,P.ManageChannels,P.ManageWebhooks,P.ManageMessages,P.ManageThreads,P.ManageNicknames,P.KickMembers,P.BanMembers,P.ModerateMembers,P.MentionEveryone,P.ViewAuditLog,P.ManageEvents];
export function partnerRoleError(role,guild,member,key){
 if(!role||role.guild.id!==guild.id||role.id===guild.id||role.managed)return 'Escolha um cargo normal deste servidor, não @everyone ou um cargo gerenciado.';
 if(key==='cargo_parceiro'){
  if(!guild.members.me?.permissions.has(P.ManageRoles)||!role.editable)return 'O bot precisa ter Gerenciar Cargos e estar acima do cargo selecionado.';
  if(elevated.some(p=>role.permissions.has(p)))return 'Não é permitido distribuir cargos com permissões administrativas ou de moderação automaticamente.';
  if(member.id!==guild.ownerId&&member.roles.highest.comparePositionTo(role)<=0)return 'Escolha um cargo abaixo do seu cargo mais alto.';
 }
 return null;
}
export function validPartnerChannel(channel,guild){
 return !!(channel&&channel.guildId===guild.id&&channel.type===ChannelType.GuildText&&channel.permissionsFor(guild.members.me)?.has([P.ViewChannel,P.SendMessages,P.EmbedLinks]));
}
export function normalizePartnerNumber(raw){
 if(!/^\d+$/.test(raw))return null;
 const n=Number(raw);return Number.isSafeInteger(n)&&n>=0&&n<=2147483647?n:null;
}
export async function handlePartnerSelection(i){
 if(!i.guildId||!i.memberPermissions?.has(P.ManageGuild))return i.reply({content:'Você precisa da permissão Gerenciar Servidor.',...priv});
 const key=i.customId==='chansel_pc'?'channel':i.customId.slice('pcfg_pick_'.length);
 if(key==='links'&&!i.isButton()||key==='channel'&&!i.isChannelSelectMenu()||Object.hasOwn(PARTNER_ROLE_FIELDS,key)&&!i.isRoleSelectMenu())return i.reply({content:'Controle inválido. Abra /parceria config.',...priv});
 await i.deferUpdate();
 const fail=content=>i.followUp({content,...priv});
 const cfg=await prisma.guildConfig.upsert({where:{guildId:i.guildId},create:{guildId:i.guildId},update:{}});
 const update={};
 if(key==='channel'){
  if(i.values.length!==1)return fail('Selecione um canal de texto.');
  const c=await i.guild.channels.fetch(i.values[0]).catch(()=>null);
  if(!validPartnerChannel(c,i.guild))return fail('Escolha um canal de texto onde o bot possa visualizar, enviar mensagens e incorporar links.');
  update.partnerChannel=c.id;
 }else if(Object.hasOwn(PARTNER_ROLE_FIELDS,key)){
  if(i.values.length>1)return fail('Escolha somente um cargo.');
  if(i.values.length){
   const role=await i.guild.roles.fetch(i.values[0]).catch(()=>null);
   const error=partnerRoleError(role,i.guild,i.member,key);
   if(error)return fail(error);
   update[PARTNER_ROLE_FIELDS[key]]=role.id;
  }else update[PARTNER_ROLE_FIELDS[key]]=null;
 }else if(key==='links'){
  const c=cfg.partnerChannel?await i.guild.channels.fetch(cfg.partnerChannel).catch(()=>null):null;
  if(!validPartnerChannel(c,i.guild))return fail('Configure primeiro um canal de parcerias válido.');
  // Update only the configured channel, preserving all unrelated exceptions.
  const set=new Set(ids(cfg.antiLinkAllowedChannels));
  if(set.has(c.id))set.delete(c.id);else set.add(c.id);
  update.antiLinkAllowedChannels=[...set].join(',')||null;
 }else return fail('Opção desconhecida. Abra /parceria config.');
 // A stale anti-link panel must not overwrite concurrent administrator changes.
 const where={guildId:i.guildId,...(key==='links'?{partnerChannel:cfg.partnerChannel,antiLinkAllowedChannels:cfg.antiLinkAllowedChannels}:{})};
 const changed=await prisma.guildConfig.updateMany({where,data:update});
 const refreshed=await prisma.guildConfig.findUnique({where:{guildId:i.guildId}});
 await i.editReply(buildPartnerConfigPayload(refreshed));
 if(!changed.count)return fail('A configuração foi alterada por outro administrador. Tente novamente.');
}
