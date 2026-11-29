import {SlashCommandBuilder,PermissionFlagsBits,MessageFlags} from 'discord.js';
import {configure,noMentions} from '../../utils/substancyAssistant.js';
const permission=PermissionFlagsBits.Administrator;
async function change(guildId,enabled){await configure(guildId,{enabled,mentions:true,channelId:null});return enabled?'IA reativada neste servidor.':'IA desativada neste servidor.';}
export default {
 data:new SlashCommandBuilder().setName('ia').setDescription('Controle administrativo da IA').setDMPermission(false).setDefaultMemberPermissions(permission)
 .addSubcommand(s=>s.setName('desativar').setDescription('Desativa a IA deste servidor').addBooleanOption(o=>o.setName('reativar').setDescription('Opcional: true para voltar a ativar a IA'))),
 name:'ia',
 async execute(i){
  if(!i.guildId||!i.memberPermissions?.has(permission))return i.reply({content:'Apenas administradores podem alterar a IA.',flags:MessageFlags.Ephemeral,allowedMentions:noMentions});
  await i.deferReply({flags:MessageFlags.Ephemeral});
  try{return i.editReply({content:await change(i.guildId,i.options.getBoolean('reativar')===true),allowedMentions:noMentions});}
  catch(e){console.warn('[SUBSTANCY IA CONFIG]',e?.code??e?.name);return i.editReply({content:'Não foi possível alterar a IA agora.',allowedMentions:noMentions});}
 },
 async executePrefix(m,args=[]){
  if(!m.guildId||!m.member?.permissions?.has(permission))return;
  if(args[0]?.toLowerCase()!=='desativar')return;
  try{return m.reply({content:await change(m.guildId,args[1]?.toLowerCase()==='reativar'),allowedMentions:noMentions});}catch(e){return m.reply({content:'Não foi possível alterar a IA agora.',allowedMentions:noMentions});}
 }
};
