import {SlashCommandBuilder} from 'discord.js';
import {resolveIdentity} from '../../utils/userIdentity.js';
export default {
 data:new SlashCommandBuilder().setName('userinfo').setDescription('Central de identidade e atividade de um membro').setDMPermission(false).addUserOption(o=>o.setName('usuario').setDescription('Membro para consultar (padrão: você)')),
 name:'userinfo',aliases:['user-info','perfil-usuario','perfil-info'],
 async execute(interaction){
  if(!interaction.guild)return interaction.reply({content:'Use este comando em um servidor.',ephemeral:true});
  await interaction.deferReply();
  try{await interaction.editReply(await resolveIdentity(interaction.guild,interaction.options.getUser('usuario')??interaction.user,interaction.user.id));}catch(e){console.warn('[USERINFO]',e.code??e.name);await interaction.editReply('Não foi possível consultar o usuário agora.');}
 },
 async executePrefix(message,args=[]){
  if(!message.guild)return message.reply('Use este comando em um servidor.');
  let user=message.mentions.users.first()??message.author;
  if(!message.mentions.users.size&&/^\d{15,22}$/.test(args[0]??'')){user=await message.client.users.fetch(args[0]).catch(()=>null);if(!user)return message.reply('Usuário não encontrado.');}
  try{return await message.reply(await resolveIdentity(message.guild,user,message.author.id));}catch(e){console.warn('[USERINFO]',e.code??e.name);return message.reply('Não foi possível consultar o usuário agora.');}
 }
};
