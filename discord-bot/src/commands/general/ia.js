import {SlashCommandBuilder,PermissionFlagsBits,MessageFlags,ContainerBuilder,TextDisplayBuilder,ChannelType} from 'discord.js';
import {answer,settings,configure,clearMemory,provider,probe,friendly,noMentions} from '../../utils/substancyAssistant.js';
const payload=(title,body)=>({components:[new ContainerBuilder().addTextDisplayComponents(new TextDisplayBuilder().setContent('## '+title+'\n'+String(body).slice(0,3600)))],flags:MessageFlags.IsComponentsV2,allowedMentions:noMentions});
export default {
 data:new SlashCommandBuilder().setName('ia').setDescription('Assistente inteligente do Substancy').setDMPermission(false)
 .addSubcommand(s=>s.setName('perguntar').setDescription('Converse ou consulte seus dados em privado').addStringOption(o=>o.setName('pergunta').setDescription('Sua pergunta').setRequired(true).setMaxLength(1500)))
 .addSubcommand(s=>s.setName('limpar').setDescription('Limpa a sua memória de conversa neste servidor'))
 .addSubcommand(s=>s.setName('status').setDescription('Estado do assistente'))
 .addSubcommand(s=>s.setName('testar').setDescription('Administração: testa a conexão real com a API'))
 .addSubcommand(s=>s.setName('configurar').setDescription('Administração: configura a IA').addBooleanOption(o=>o.setName('ativo').setDescription('Ativa o assistente')).addBooleanOption(o=>o.setName('mencoes').setDescription('Responde quando mencionado')).addChannelOption(o=>o.setName('canal').setDescription('Limita menções a um canal').addChannelTypes(ChannelType.GuildText,ChannelType.GuildAnnouncement)).addBooleanOption(o=>o.setName('todos_canais').setDescription('Remove a limitação de canal')))
 .addSubcommand(s=>s.setName('regras').setDescription('Administração: cadastra regras públicas').addStringOption(o=>o.setName('texto').setDescription('Regras públicas ou limpar').setRequired(true).setMaxLength(3500))),
 name:'ia',
 async execute(i){
  if(!i.guildId)return i.reply({content:'Use em um servidor.',flags:MessageFlags.Ephemeral});
  const sub=i.options.getSubcommand();
  if(['testar','configurar','regras'].includes(sub)&&!i.memberPermissions?.has(PermissionFlagsBits.ManageGuild))return i.reply({content:'É necessária a permissão Gerenciar Servidor.',flags:MessageFlags.Ephemeral});
  await i.deferReply({flags:MessageFlags.Ephemeral});
  try{
   if(sub==='perguntar')return i.editReply(payload('Substancy · Assistente',await answer(i,i.options.getString('pergunta',true),{scope:'private'})));
   if(sub==='limpar'){clearMemory(i.guildId,i.user.id);return i.editReply(payload('Memória','Sua memória neste servidor foi apagada.'));}
   if(sub==='testar'){await probe();return i.editReply(payload('Teste de conexão','A API respondeu com sucesso.'));}
   if(sub==='regras'){const text=i.options.getString('texto',true);await configure(i.guildId,{rules:text.trim().toLowerCase()==='limpar'?'':text.trim()});return i.editReply(payload('Regras','Base de conhecimento atualizada. Cadastre somente informações públicas.'));}
   if(sub==='configurar'){const patch={};const active=i.options.getBoolean('ativo'),mentions=i.options.getBoolean('mencoes'),channel=i.options.getChannel('canal');if(active!==null)patch.enabled=active;if(mentions!==null)patch.mentions=mentions;if(i.options.getBoolean('todos_canais'))patch.channelId=null;else if(channel)patch.channelId=channel.id;await configure(i.guildId,patch);}
   const c=await settings(i.guildId),p=provider();return i.editReply(payload('Substancy · Assistente',['Sistema: '+(c.enabled?'Ativo':'Desativado'),'API: '+(p.key?'Chave presente (use /ia testar)':'Chave ausente'),'Menções: '+(c.mentions?'Ativas':'Desativadas'),'Canal: '+(c.channelId?'<#'+c.channelId+'>':'Todos os canais'),'Regras cadastradas: '+(c.rules?'Sim':'Não'),'Use /ia perguntar ou me marque no chat.','Perguntas gerais são processadas por um provedor externo. Não envie dados sensíveis.'].join('\n')));
  }catch(e){console.warn('[SUBSTANCY IA]',e?.code??e?.name);return i.editReply(payload('Assistente',friendly(e)));}
 },
 async executePrefix(m,args=[]){if(!args.length)return m.reply({content:'Use /ia perguntar para consultas privadas ou me marque no chat.',allowedMentions:noMentions});try{return m.reply({content:await answer(m,args.join(' ')),allowedMentions:noMentions});}catch(e){return m.reply({content:friendly(e),allowedMentions:noMentions});}}
};
