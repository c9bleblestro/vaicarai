import {ActionRowBuilder,ButtonBuilder,ButtonStyle,ContainerBuilder,TextDisplayBuilder,SectionBuilder,ThumbnailBuilder,SeparatorBuilder,MessageFlags,escapeMarkdown} from 'discord.js';
import prisma from '../database/client.js';
import {getMemberLevel} from './chatLevel.js';
import {BADGE_DEFS,computeEarnedBadgeKeys} from './profileCard.js';
import {instaWinCount} from './instaAwards.js';
import {getEmoji} from './emojiManager.js';
import {getIdentityHistory} from './userIdentityHistory.js';
const FLAG_LABELS={ActiveDeveloper:'Desenvolvedor ativo',BugHunterLevel1:'Bug Hunter',BugHunterLevel2:'Bug Hunter nível 2',CertifiedModerator:'Moderador certificado',HypeSquadOnlineHouse1:'Bravery',HypeSquadOnlineHouse2:'Brilliance',HypeSquadOnlineHouse3:'Balance',PremiumEarlySupporter:'Apoiador inicial',Staff:'Equipe do Discord',VerifiedBot:'Bot verificado',VerifiedDeveloper:'Desenvolvedor verificado',Partner:'Parceiro do Discord'};
export const IDENTITY_TABS=[['identity','Identidade'],['activity','Atividade'],['roles','Cargos'],['badges','Conquistas'],['history','Histórico']];
const names=new Map(IDENTITY_TABS);
const fmt=new Intl.NumberFormat('pt-BR');
const safe=(s,max=100)=>escapeMarkdown(String(s??'').replace(/[\r\n]/g,' ').slice(0,max)).replace(/</g,'‹').replace(/>/g,'›').replace(/@/g,'＠');
const number=n=>n==null?'Indisponível':fmt.format(n);
const date=t=>t?' <t:'+Math.floor(new Date(t).getTime()/1000)+':D> • <t:'+Math.floor(new Date(t).getTime()/1000)+':R>':' Não disponível';
function duration(n){if(n==null)return 'Indisponível';const m=Math.max(0,Math.floor(n));return (Math.floor(m/60)?fmt.format(Math.floor(m/60))+'h ':'')+(m%60)+'min';}
function tabRow(userId,ownerId,tab){
 return new ActionRowBuilder().addComponents(...IDENTITY_TABS.map(([key,label])=>new ButtonBuilder().setCustomId('identity:'+key+':'+userId+':'+ownerId).setLabel(label).setStyle(key===tab?ButtonStyle.Primary:ButtonStyle.Secondary).setDisabled(key===tab)));
}
function rolesFor(member){return member?[...member.roles.cache.values()].filter(r=>r.id!==member.guild.id).sort((a,b)=>b.position-a.position):[];}
const avatarUrl=(u,m)=>m?.displayAvatarURL({size:256,forceStatic:false})??u.displayAvatarURL({size:256,forceStatic:false});
const txt=s=>new TextDisplayBuilder().setContent(s);
function assetsRow(user,member){
 const row=new ActionRowBuilder();
 const buttons=[['Avatar',user.displayAvatarURL({size:4096,forceStatic:false})],['Avatar do servidor',member?.avatar?member.displayAvatarURL({size:4096,forceStatic:false}):null],['Banner',user.bannerURL?.({size:4096,forceStatic:false})]];
 for(const [label,url] of buttons)if(url)row.addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(label).setURL(url));
 return row;
}
export function buildIdentityPanel({user,member,ownerId,tab='identity',data={}}){
 if(!names.has(tab)||tab==='history')tab='identity';
 const title=safe(member?.displayName??user.globalName??user.username,80),roles=rolesFor(member);
 const c=new ContainerBuilder().setAccentColor(0xb8a4e7);
 c.addSectionComponents(new SectionBuilder().addTextDisplayComponents(txt('### SUBSTANCY / IDENTIDADE\n## '+title+'\n@'+safe(user.username)+' · '+(user.bot?'Bot':member?'Membro':'Usuário'))).setThumbnailAccessory(new ThumbnailBuilder().setURL(avatarUrl(user,member))));
 c.addActionRowComponents(tabRow(user.id,ownerId,tab));
 c.addSeparatorComponents(new SeparatorBuilder());
 if(tab==='identity'){
  const flags=user.flags?.toArray?.().map(x=>FLAG_LABELS[x]??x)??[];
  c.addTextDisplayComponents(txt('### Informações da conta\n**ID:** '+user.id+'\n**Nome de exibição:** '+safe(user.globalName??'Não definido')+'\n**Apelido no servidor:** '+safe(member?.nickname??'Não definido')+'\n**Conta criada:**'+date(user.createdTimestamp)+'\n**Entrada no servidor:**'+date(member?.joinedTimestamp)));
  c.addSeparatorComponents(new SeparatorBuilder());
  c.addTextDisplayComponents(txt('**Insígnias do Discord:** '+(flags.length?flags.map(x=>safe(x)).join(' · '):'Nenhuma disponível')+'\n**Cargo principal:** '+(roles[0]?'<@&'+roles[0].id+'>':'Nenhum')+'\n**Impulsionando desde:**'+(member?.premiumSinceTimestamp?date(member.premiumSinceTimestamp):' Não consta')));
  c.addActionRowComponents(assetsRow(user,member));
 }
 if(tab==='activity'){
  if(!member)c.addTextDisplayComponents(txt('### Atividade\nEste usuário não é membro atual do servidor.'));
  else{
   const level=data.level,progress=level?('━'.repeat(Math.floor(level.percent*10))+'─'.repeat(10-Math.floor(level.percent*10)))+' '+Math.round(level.percent*100)+'%':'Indisponível';
   c.addTextDisplayComponents(txt('### Atividade no servidor\n**Mensagens registradas:** '+number(data.messages)+'\n**Tempo em call registrado:** '+duration(data.minutes)+'\n**Nível de chat:** '+number(level?.level)+'\n'+progress+'\n'+(level?level.current+' / '+level.required+' mensagens válidas para o próximo nível':'')+'\n**Membros que deram reputação:** '+number(data.reps)));
   c.addSeparatorComponents(new SeparatorBuilder());
   c.addTextDisplayComponents(txt('-# Contadores acumulados pelo bot. O tempo de call em andamento só entra no total após o encerramento da sessão. Não inclui conteúdo de mensagens, canais ou atividade de outros servidores.'));
  }
 }
 if(tab==='roles'){
  const page=Math.max(0,Math.min(Math.ceil(roles.length/18)-1,Number(data.page)||0));
  const chunk=roles.slice(page*18,page*18+18);
  c.addTextDisplayComponents(txt('### Cargos do servidor · '+roles.length+'\n'+(chunk.length?chunk.map(r=>'<@&'+r.id+'>').join('  '):'Nenhum cargo disponível.')));
  if(roles.length>18)c.addActionRowComponents(new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('identity:roles'+Math.max(0,page-1)+':'+user.id+':'+ownerId).setStyle(ButtonStyle.Secondary).setLabel('Anterior').setDisabled(page===0),new ButtonBuilder().setCustomId('identity:roles'+(page+1)+':'+user.id+':'+ownerId).setStyle(ButtonStyle.Secondary).setLabel('Próxima').setDisabled((page+1)*18>=roles.length)));
  if(roles.length>18)c.addTextDisplayComponents(txt('-# Página '+(page+1)+' de '+Math.ceil(roles.length/18)));
 }
 if(tab==='badges'){
  const lines=(data.badges??[]).map(b=>b.emoji+' **'+safe(b.name)+'** · '+safe(b.description,150));
  if(data.instaWins>=3)lines.push(getEmoji('insta_verified')+' **Verificado do Instagram** · '+number(data.instaWins)+' vitórias semanais');
  else if(data.instaWins!=null)lines.push('**Instagram:** '+data.instaWins+'/3 vitórias para conquistar o verificado.');
  c.addTextDisplayComponents(txt('### Conquistas\n'+(member?(data.available===false?'Não foi possível consultar as conquistas agora.':lines.join('\n')||'Nenhuma conquista registrada.'):'Disponível apenas para membros atuais.')));
 }
 c.addSeparatorComponents(new SeparatorBuilder());
 c.addTextDisplayComponents(txt('-# '+names.get(tab)+' · Dados consultados agora · Substancy'));
 return {components:[c],flags:MessageFlags.IsComponentsV2,allowedMentions:{parse:[],repliedUser:false}};
}
async function read(p){try{return await p;}catch(e){console.warn('[USERINFO]',e.code??e.name);return undefined;}}
async function loadData(guild,user,tab,page){
 if(tab==='roles')return {page};
 if(tab==='activity'){
  const [eco,level,reps]=await Promise.all([read(prisma.economy.findUnique({where:{userId_guildId:{userId:user.id,guildId:guild.id}},select:{messageCount:true,callMinutes:true}})),read(getMemberLevel(guild.id,user.id)),read(prisma.reputationGive.count({where:{guildId:guild.id,receiverId:user.id}}))]);
  return {messages:eco===undefined?null:eco?.messageCount??0,minutes:eco===undefined?null:eco?.callMinutes??0,level,reps};
 }
 if(tab==='badges'){
  const [eco,profile,purchases,overrides,instaWins]=await Promise.all([read(prisma.economy.findUnique({where:{userId_guildId:{userId:user.id,guildId:guild.id}},select:{balance:true,bank:true}})),read(prisma.userProfile.findUnique({where:{userId:user.id},select:{activePet:true,activeBanner:true,activeRing:true}})),read(prisma.userPurchase.count({where:{userId:user.id}})),read(prisma.guildBadgeEmoji.findMany({where:{guildId:guild.id}})),read(instaWinCount(guild.id,user.id))]);
  const available=[eco,profile,purchases,overrides].every(x=>x!==undefined);
  const keys=available?computeEarnedBadgeKeys({balance:eco?.balance,bank:eco?.bank,purchases,activePet:profile?.activePet,activeBanner:profile?.activeBanner,activeRing:profile?.activeRing}):[];
  return {available,instaWins,badges:BADGE_DEFS.filter(b=>keys.includes(b.key)).map(b=>({...b,emoji:overrides?.find(o=>o.badgeKey===b.key)?.emoji??b.defaultEmoji}))};
 }
 return {};
}
export async function resolveIdentity(guild,user,ownerId,tab='identity',page=0){
 const member=await guild.members.fetch({user:user.id,force:true}).catch(()=>null);
 const fresh=await user.fetch(true).catch(()=>user);
 const data=member||tab==='roles'?await loadData(guild,fresh,tab,page):{};
 return buildIdentityPanel({user:fresh,member,ownerId,tab,data});
}
const HISTORY_LABEL={username:'Nome de usuário',display:'Nome de exibição',nickname:'Apelido no servidor',avatar:'Avatar global',guildAvatar:'Avatar do servidor'};
export function buildHistoryText(rows){
 if(!rows.length)return '### Histórico de identidade\nNenhuma alteração registrada desde que o recurso foi instalado.';
 return '### Histórico de identidade\n'+rows.map(r=>{
  const label=HISTORY_LABEL[r.kind]??'Perfil',isAvatar=['avatar','guildAvatar'].includes(r.kind);
  const value=v=>v?(isAvatar&&/^https:\/\/cdn\.discordapp\.com\//.test(v)?'[Ver imagem]('+v+')':safe(v,55)):'Não definido';
  return '**'+label+'** · <t:'+Math.floor(new Date(r.observedAt).getTime()/1000)+':R>\n'+value(r.before)+' → '+value(r.after);
 }).join('\n\n')+'\n\n-# Apenas mudanças observadas neste servidor nos últimos 90 dias. Imagens antigas podem não estar mais disponíveis.';
}
export async function handleIdentityInteraction(interaction){
 const match=/^identity:(identity|activity|roles\d*|badges|history):(\d{15,22}):(\d{15,22})$/.exec(interaction.customId);
 if(!match)return false;
 const [,raw,userId,ownerId]=match;
 if(!interaction.guild||interaction.user.id!==ownerId){await interaction.reply({content:'Use /userinfo para abrir seu próprio painel.',flags:MessageFlags.Ephemeral});return true;}
 if(raw==='history'){
  if(interaction.user.id!==userId){await interaction.reply({content:'O histórico de alterações é privado e só pode ser consultado pelo titular.',flags:MessageFlags.Ephemeral});return true;}
  await interaction.deferReply({flags:MessageFlags.Ephemeral});
  try{
   const rows=await getIdentityHistory(interaction.guildId,userId,interaction.user.id);
   await interaction.editReply({embeds:[{color:0xb8a4e7,description:buildHistoryText(rows).slice(0,4000)}],allowedMentions:{parse:[]}});
  }catch(e){await interaction.editReply('Não foi possível consultar o histórico agora.');}
  return true;
 }
 await interaction.deferUpdate();
 try{
  const user=await interaction.client.users.fetch(userId);
  const tab=raw.startsWith('roles')?'roles':raw;
  await interaction.editReply(await resolveIdentity(interaction.guild,user,ownerId,tab,Number(raw.slice(5))||0));
 }catch(e){await interaction.followUp({content:'Não foi possível atualizar as informações. Tente novamente.',flags:MessageFlags.Ephemeral});}
 return true;
}
