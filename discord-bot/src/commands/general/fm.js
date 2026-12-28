import { randomUUID } from 'node:crypto';
import {
  SlashCommandBuilder, ChannelType, PermissionFlagsBits, MessageFlags,
  ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder, UserSelectMenuBuilder, ModalBuilder,
  TextInputBuilder, TextInputStyle, escapeMarkdown,
} from 'discord.js';
import prisma from '../../database/client.js';
import { rememberSpotify } from '../../utils/fmCatalog.js';
import { checkFmRuntime } from '../../utils/fmAudio.js';
import { fmSourceLabel, fmSessions, startFm, stopFm, rankQueue, STATIONS, canDj, resolveStartVoice } from '../../utils/communityRadio.js';

const PRIVATE=MessageFlags.Ephemeral;
const clip=(v,n=120)=>String(v??'').slice(0,n);
const safe=(v,n=120)=>clip(escapeMarkdown(clip(v,n)),n);
const admin=m=>Boolean(m?.permissions?.has(PermissionFlagsBits.ManageGuild));
const stationChoices=Object.entries(STATIONS).map(([value,name])=>({name,value}));
const textResult=content=>({content,allowedMentions:{parse:[],repliedUser:false}});
const usage='**Nicotine FM**\nUse `/fm iniciar` na sua call. Informe uma música se quiser começar por ela. Use `/fm painel` para publicar o painel.\nPedidos: `/fm pedir`, `/fm dedicar`, `/fm fila` ou os botões do painel.';
const needsRadio='A Nicotine FM não está ativa. Peça à administração para usar /fm iniciar.';
const inVoice=(member,s)=>member?.voice?.channelId===s.config.voiceChannelId;
const friendly=e=>clip(e?.message||'Não foi possível concluir a ação.',350);
function panelLink(s){return s.config.textChannelId&&s.config.panelMessageId?'https://discord.com/channels/'+s.guild.id+'/'+s.config.textChannelId+'/'+s.config.panelMessageId:null;}
function panelNotice(s){return panelLink(s)?'Painel: '+panelLink(s):'Nenhum painel publicado. Use /fm painel no canal desejado.';}
function startNotice(s){return '✅ Nicotine FM conectada em <#'+s.config.voiceChannelId+'>!'+(s.openingItem?'\nPrimeira música: **'+safe(s.openingItem.track.title)+'** · '+fmSourceLabel(s.openingItem.track):'\nProgramação automática quando não houver pedidos.')+'\n'+panelNotice(s);}
function initialRequest(user,member,query){return query?.trim()?{userId:user.id,name:member?.displayName??user.globalName??user.username,query:query.trim()}:null;}
function selectOption(item){
  return new StringSelectMenuOptionBuilder().setLabel(clip(item.track.title||'Música',100)).setDescription(clip(item.votes.length+' voto(s) • '+item.track.uploader,100)).setValue(item.id);
}
export function buildQueuePayload(s,member){
  const queue=rankQueue(s.queue);
  const content='**♫ Fila da Nicotine FM**\n'+(s.current?'Agora: **'+safe(s.current.track.title)+'**\n':'Programação de rádio ao vivo.\n')+'\n'+(queue.slice(0,15).map((x,i)=>(i+1)+'. **'+safe(x.track.title,65)+'** — '+x.votes.length+' voto(s)'+(x.recipientName?' 💌':'')).join('\n')||'Nenhum pedido na fila.')+(queue.length>15?'\n-# Mais '+(queue.length-15)+' pedido(s).':'')+'\n-# Selecione uma faixa para votar. Escolha novamente para retirar o voto. É necessário estar na call da rádio.';
  const components=[];
  if(queue.length){
    components.push(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('fm:vote').setPlaceholder('Votar em uma música').addOptions(queue.map(selectOption))));
    if(canDj(member,s.config.djRoleId))components.push(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('fm:remove').setPlaceholder('DJ • Retirar pedido da fila').addOptions(queue.map(selectOption))));
  }
  return {...textResult(content),components};
}
export function buildRequestModal(recipientId=null,anonymous=false){
  const modal=new ModalBuilder().setCustomId(recipientId?'fm:submit:'+recipientId+':'+(anonymous?'1':'0'):'fm:submit:request').setTitle(recipientId?'Dedicar uma música':'Pedir uma música');
  modal.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('query').setLabel('Nome, link da faixa ou playlist').setPlaceholder('YouTube, Spotify ou SoundCloud • até 15 min').setStyle(TextInputStyle.Short).setMaxLength(2048).setRequired(true)));
  if(recipientId)modal.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('message').setLabel('Recado público, lido pelo locutor (opcional)').setStyle(TextInputStyle.Paragraph).setMaxLength(240).setRequired(false)));
  return modal;
}
async function makeRequest(s,user,member,query,recipient,message,anonymous){
  if(recipient?.user?.bot)throw new Error('Escolha um membro, não um bot.');
  if(recipient&&recipient.id===user.id)throw new Error('Escolha outra pessoa para dedicar a música.');
  const item=await s.request({userId:user.id,name:member?.displayName??user.globalName??user.username,query,recipientName:recipient?.displayName??null,message,anonymous});
  return '✅ **'+safe(item.track.title)+'** adicionada à fila!\n'+fmSourceLabel(item.track)+'.'+(recipient?' A dedicatória aparecerá quando tocar.':'')+'\n'+panelNotice(s);
}
const pendingChoices=new Map();
export function buildTrackChoicePayload(id,tracks,collection=false){
  return {...textResult(collection?'**♫  Nicotine FM  •  Seleção da lista**\nEscolha uma faixa entre as primeiras '+tracks.length+' opções. Só ela entra na fila.': '🎵 Encontrei estas opções. Escolha a faixa que você queria.'),components:[new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder().setCustomId('fm:choose:'+id).setPlaceholder('Escolher música').addOptions(tracks.map((t,index)=>new StringSelectMenuOptionBuilder()
      .setLabel(clip(t.title||'Música',100)).setDescription(clip((t.uploader||'Artista desconhecido')+' • '+(t.platform==='youtube'?'YouTube':t.platform==='spotify'?'Spotify':'SoundCloud')+' • '+(t.duration||''),100)).setValue(String(index))))
  )]};
}
async function withTrackChoice(guildId,userId,query,action){
  try{return textResult(await action(query));}
  catch(error){
    if(!error?.suggestions?.length)throw error;
    const id=randomUUID(),tracks=error.suggestions.slice(0,error.collection?25:5);
    for(const [key,p] of pendingChoices)if(p.expires<Date.now()||p.guildId===guildId&&p.userId===userId)pendingChoices.delete(key);
    while(pendingChoices.size>=200)pendingChoices.delete(pendingChoices.keys().next().value);
    pendingChoices.set(id,{guildId,userId,tracks,action,expires:Date.now()+120000});
    return buildTrackChoicePayload(id,tracks,error.collection);
  }
}
async function chooseTrack(i,id){
  const p=pendingChoices.get(id);
  if(!p||p.expires<Date.now()||p.guildId!==i.guildId||p.userId!==i.user.id)return i.reply({...textResult('Essa seleção expirou ou pertence a outro membro. Faça um novo pedido.'),flags:PRIVATE});
  const t=p.tracks[Number(i.values?.[0])];
  if(!t)return i.reply({...textResult('Opção inválida.'),flags:PRIVATE});
  pendingChoices.delete(id);
  await i.deferUpdate();
  try{
    const result=await withTrackChoice(i.guildId,i.user.id,t.url,p.action);
    if(t.spotifyRequest)rememberSpotify(i.guildId,{spotify:t.spotifyRequest,title:t.title,artist:t.uploader});
    return i.editReply({components:[],...result});
  }
  catch(e){return i.editReply({...textResult('❌ '+friendly(e)),components:[]});}
}
async function memberById(guild,id){if(!/^\d{17,20}$/.test(id??''))return null;return guild.members.fetch(id).catch(()=>null);}
async function djAction(s,member,action,station){
  if(!canDj(member,s.config.djRoleId))throw new Error('Apenas a administração ou o cargo DJ pode controlar a rádio.');
  if(action==='skip'){s.skip();return '⏭️ Próxima programação.';}
  if(action==='toggle'){return s.toggle()?'⏸️ Rádio pausada.':'▶️ Rádio retomada.';}
  if(action==='station'){await s.changeStation(station);return '🎙️ Programação alterada para '+STATIONS[station]+'.';}
  throw new Error('Ação desconhecida.');
}
export async function handleFmInteraction(i){
  if(!i.guildId)return i.reply({...textResult(needsRadio),flags:PRIVATE});
  const [,action,a,b]=i.customId.split(':');
  if(i.isStringSelectMenu()&&action==='choose')return chooseTrack(i,a);
  const s=fmSessions.get(i.guildId);
  if(!s||s.stopped)return i.reply({...textResult(needsRadio),flags:PRIVATE});
  if(i.isButton()){
    if(i.message?.id!==s.config.panelMessageId)return i.reply({...textResult('Este painel não está mais ativo. Use /fm painel.'),flags:PRIVATE});
    if(action==='request')return i.showModal(buildRequestModal());
    if(action==='dedicate'||action==='anonymous'){
      const select=new UserSelectMenuBuilder().setCustomId('fm:recipient:'+(action==='anonymous'?'1':'0')).setPlaceholder('Escolha quem receberá a música').setMaxValues(1);
      return i.reply({...textResult('Escolha um membro. O recado será público e poderá ser lido por voz na call.'+(action==='anonymous'?' Seu nome não será exibido ao público.':'')),components:[new ActionRowBuilder().addComponents(select)],flags:PRIVATE});
    }
    if(action==='queue')return i.reply({...buildQueuePayload(s,i.member),flags:PRIVATE});
    await i.deferReply({flags:PRIVATE});
    try{
      if(action==='stop'){
        if(!admin(i.member))throw new Error('Somente a administração pode encerrar a rádio.');
        await stopFm(i.guildId);return i.editReply('Rádio encerrada.');
      }
      return i.editReply(await djAction(s,i.member,action));
    }catch(e){return i.editReply(textResult('❌ '+friendly(e)));}
  }
  if(i.isUserSelectMenu()&&action==='recipient'){
    if(!i.values?.[0])return i.reply({...textResult('Escolha um membro.'),flags:PRIVATE});
    return i.showModal(buildRequestModal(i.values[0],a==='1'));
  }
  if(i.isStringSelectMenu()&&(action==='vote'||action==='remove')){
    await i.deferUpdate();
    try{
      if(action==='vote'){
        if(!inVoice(i.member,s))throw new Error('Entre na call da rádio para votar.');
        await s.vote(i.values[0],i.user.id);
      }else{
        if(!canDj(i.member,s.config.djRoleId))throw new Error('Apenas DJs podem retirar pedidos.');
        await s.remove(i.values[0]);
      }
      return i.editReply(buildQueuePayload(s,i.member));
    }catch(e){return i.followUp({...textResult('❌ '+friendly(e)),flags:PRIVATE});}
  }
  if(i.isModalSubmit()&&action==='submit'){
    await i.deferReply({flags:PRIVATE});
    try{
      const recipient=a==='request'?null:await memberById(i.guild,a);
      if(a!=='request'&&!recipient)throw new Error('Não encontrei esse membro no servidor.');
      const msg=recipient?i.fields.getTextInputValue('message'):'';
      return i.editReply(await withTrackChoice(i.guildId,i.user.id,i.fields.getTextInputValue('query'),q=>makeRequest(s,i.user,i.member,q,recipient,msg,b==='1')));
    }catch(e){return i.editReply(textResult('❌ '+friendly(e)));}
  }
}
async function diagnostic(member){
  if(!admin(member))throw new Error('Apenas a administração pode consultar o diagnóstico.');
  const result=await checkFmRuntime();
  return ' **Diagnóstico da Nicotine FM**\nExtrator: '+(result.extractor?'✅ '+result.extractor:'❌ indisponível')+'\nFFmpeg: '+(result.ffmpeg?'✅ '+result.ffmpeg:'❌ indisponível')+'\nCatálogo de links Spotify: '+(process.env.MUSICFETCH_TOKEN?.trim()?'configurado':'faixas, álbuns e playlists públicas')+'\n-# O acesso ao áudio depende da faixa e da plataforma.';
}
const data=new SlashCommandBuilder().setName('fm').setDescription('Nicotine FM — rádio comunitária e dedicatórias')
  .addSubcommand(sub=>sub.setName('iniciar').setDescription('Admin: configura e liga a rádio oficial')
    .addStringOption(o=>o.setName('musica').setDescription('Música inicial, link ou lista pública').setMaxLength(2048))
    .addChannelOption(o=>o.setName('voz').setDescription('Call da rádio (padrão: sua call atual)').addChannelTypes(ChannelType.GuildVoice))
    .addChannelOption(o=>o.setName('painel').setDescription('Canal do painel (vazio: não publica)').addChannelTypes(ChannelType.GuildText))
    .addStringOption(o=>o.setName('estacao').setDescription('Programação quando a fila estiver vazia').addChoices(...stationChoices))
    .addRoleOption(o=>o.setName('dj').setDescription('Cargo autorizado a controlar a programação')))
  .addSubcommand(sub=>sub.setName('pedir').setDescription('Adiciona uma música à fila da rádio')
    .addStringOption(o=>o.setName('musica').setDescription('Nome e artista, faixa, álbum ou playlist do Spotify, YouTube ou SoundCloud').setMaxLength(2048).setRequired(true)))
  .addSubcommand(sub=>sub.setName('dedicar').setDescription('Dedica uma música a outro membro com recado público')
    .addUserOption(o=>o.setName('membro').setDescription('Quem recebe a dedicatória').setRequired(true))
    .addStringOption(o=>o.setName('musica').setDescription('Nome e artista, faixa, álbum ou playlist do Spotify, YouTube ou SoundCloud').setRequired(true).setMaxLength(2048))
    .addStringOption(o=>o.setName('mensagem').setDescription('Recado público que poderá ser lido pelo locutor').setMaxLength(240))
    .addBooleanOption(o=>o.setName('anonimo').setDescription('Esconder seu nome do público')))
  .addSubcommand(sub=>sub.setName('fila').setDescription('Mostra a fila e permite votar'))
  .addSubcommand(sub=>sub.setName('painel').setDescription('Publica o painel da rádio neste canal de texto'))
  .addSubcommand(sub=>sub.setName('pular').setDescription('DJ: pula a faixa atual'))
  .addSubcommand(sub=>sub.setName('pausar').setDescription('DJ: alterna entre pausa e reprodução'))
  .addSubcommand(sub=>sub.setName('estacao').setDescription('DJ: altera a programação automática')
    .addStringOption(o=>o.setName('modo').setDescription('Estação').setRequired(true).addChoices(...stationChoices)))
  .addSubcommand(sub=>sub.setName('diagnostico').setDescription('Admin: verifica o reprodutor de músicas no servidor'))
  .addSubcommand(sub=>sub.setName('parar').setDescription('Admin: encerra a rádio oficial'));
export async function parseFmStartPrefix(guild,args,memberVoiceId){
  let voice=null,panel=null,station='auto';
  const words=[...args];
  // Compatibilidade com s fm iniciar #call #chat estação, seguida opcionalmente de música.
  while(words.length){
    const match=words[0].match(/^<#(\d{17,20})>$/)||words[0].match(/^(\d{17,20})$/);
    if(!match)break;
    const channel=await guild.channels.fetch(match[1]);
    if(channel?.type===ChannelType.GuildVoice&&!voice)voice=channel.id;
    else if(channel?.type===ChannelType.GuildText&&!panel)panel=channel.id;
    else throw new Error('Informe no máximo uma call e um canal de texto.');
    words.shift();
  }
  if(words[0]&&Object.hasOwn(STATIONS,words[0])&&(voice||panel||words.length===1))station=words.shift();
  return {voiceChannelId:resolveStartVoice(voice,memberVoiceId),usesCurrentVoice:!voice,textChannelId:panel,station,query:words.join(' ').trim()};
}
export default {
  data,name:'fm',aliases:['substancyfm'],
  async execute(i){
    if(!i.guildId)return i.reply({...textResult('Use este comando no servidor.'),flags:PRIVATE});
    const sub=i.options.getSubcommand();
    await i.deferReply({flags:PRIVATE});
    try{
      if(sub==='diagnostico')return i.editReply(textResult(await diagnostic(i.member)));
      if(sub==='iniciar'){
        if(!admin(i.member))throw new Error('Apenas a administração pode iniciar a rádio.');
        const role=i.options.getRole('dj');
        if(role?.id===i.guildId)throw new Error('Escolha um cargo de DJ diferente de @everyone.');
        const explicitVoiceId=i.options.getChannel('voz')?.id;
        const voiceChannelId=resolveStartVoice(explicitVoiceId,i.guild.voiceStates.cache.get(i.user.id)?.channelId??i.member?.voice?.channelId);
        const options={voiceChannelId,implicitVoiceUserId:explicitVoiceId?null:i.user.id,textChannelId:i.options.getChannel('painel')?.id??null,station:i.options.getString('estacao')||'auto',djRoleId:role?.id??null};
        return i.editReply(await withTrackChoice(i.guildId,i.user.id,i.options.getString('musica'),async q=>{
          if(!admin(await i.guild.members.fetch(i.user.id)))throw new Error('Apenas a administração pode iniciar a rádio.');
          return startNotice(await startFm(i.guild,{...options,initialRequest:initialRequest(i.user,i.member,q)}));
        }));
      }
      if(sub==='parar'){
        if(!admin(i.member))throw new Error('Apenas a administração pode parar a rádio.');
        await stopFm(i.guildId);return i.editReply('Rádio encerrada.');
      }
      const s=fmSessions.get(i.guildId);
      if(!s||s.stopped)throw new Error(needsRadio);
      if(sub==='painel'){if(!i.memberPermissions?.has(PermissionFlagsBits.SendMessages))throw new Error('Você precisa ter permissão para enviar mensagens neste canal.');await s.publishPanel(i.channel);return i.editReply(textResult('✅ '+panelNotice(s)));}
      if(sub==='fila')return i.editReply(buildQueuePayload(s,i.member));
      if(sub==='pedir'||sub==='dedicar'){
        const recipient=sub==='dedicar'?await memberById(i.guild,i.options.getUser('membro',true).id):null;
        if(sub==='dedicar'&&!recipient)throw new Error('Membro não encontrado.');
        return i.editReply(await withTrackChoice(i.guildId,i.user.id,i.options.getString('musica',true),q=>makeRequest(s,i.user,i.member,q,recipient,i.options.getString('mensagem')||'',Boolean(i.options.getBoolean('anonimo')))));
      }
      return i.editReply(textResult(await djAction(s,i.member,{pular:'skip',pausar:'toggle',estacao:'station'}[sub],i.options.getString('modo'))));
    }catch(e){return i.editReply(textResult('❌ '+friendly(e)));}
  },
  async executePrefix(message,args){
    if(!message.guildId)return;
    const sub=(args.shift()||'painel').toLowerCase();
    const respond=t=>message.reply(textResult(t));
    try{
      if(sub==='diagnostico')return respond(await diagnostic(message.member));
      if(sub==='iniciar'){
        if(!admin(message.member))throw new Error('Apenas a administração pode iniciar a rádio.');
        const options=await parseFmStartPrefix(message.guild,args,message.member?.voice?.channelId);
        return message.reply(await withTrackChoice(message.guildId,message.author.id,options.query,async q=>{
          if(!admin(await message.guild.members.fetch(message.author.id)))throw new Error('Apenas a administração pode iniciar a rádio.');
          return startNotice(await startFm(message.guild,{...options,implicitVoiceUserId:options.usesCurrentVoice?message.author.id:null,initialRequest:initialRequest(message.author,message.member,q)}));
        }));
      }
      if(sub==='parar'){
        if(!admin(message.member))throw new Error('Apenas a administração pode parar a rádio.');
        await stopFm(message.guildId);return respond('Rádio encerrada.');
      }
      const s=fmSessions.get(message.guildId);
      if(!s||s.stopped)return respond(usage);
      if(sub==='painel'){if(!message.channel.permissionsFor(message.member)?.has(PermissionFlagsBits.SendMessages))throw new Error('Você precisa ter permissão para enviar mensagens neste canal.');await s.publishPanel(message.channel);return respond('✅ '+panelNotice(s));}
      if(sub==='entrar')return respond(panelNotice(s));
      if(sub==='fila')return message.reply(buildQueuePayload(s,message.member));
      if(sub==='pedir')return message.reply(await withTrackChoice(message.guildId,message.author.id,args.join(' '),q=>makeRequest(s,message.author,message.member,q,null,'',false)));
      if(sub==='anonima')return respond('Use o botão Anônima no painel ou /fm dedicar com anonimo: sim. Evite publicar um pedido anônimo no chat.');
      if(sub==='dedicar'){
        const parts=args.join(' ').split('|').map(x=>x.trim());
        const id=parts[0]?.match(/^<@!?(\d{17,20})>$/)?.[1]??parts[0];
        const recipient=await memberById(message.guild,id);
        if(!recipient||!parts[1])return respond('Use `s fm dedicar @membro | música | recado` ou `/fm dedicar`.');
        return message.reply(await withTrackChoice(message.guildId,message.author.id,parts[1],q=>makeRequest(s,message.author,message.member,q,recipient,parts.slice(2).join(' | '),false)));
      }
      if(['pular','pausar','estacao'].includes(sub))return respond(await djAction(s,message.member,{pular:'skip',pausar:'toggle',estacao:'station'}[sub],args[0]));
      return respond(usage);
    }catch(e){return respond('❌ '+friendly(e));}
  },
};

