import {SlashCommandBuilder,PermissionFlagsBits,MessageFlags} from 'discord.js';
import {automationHome,automationLauncher} from '../../utils/automationPanel.js';
export default {name:'automacoes',data:new SlashCommandBuilder().setName('automacoes').setDescription('Central de regras automáticas do servidor').setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild).setDMPermission(false),
 async execute(i){if(!i.guildId||!i.memberPermissions?.has(PermissionFlagsBits.ManageGuild))return i.reply({content:'Sem permissão.',flags:MessageFlags.Ephemeral});await i.deferReply({flags:MessageFlags.Ephemeral});return i.editReply({components:[await automationHome(i.guildId)],flags:MessageFlags.IsComponentsV2,allowedMentions:{parse:[]}});},
 async executePrefix(m){if(!m.guildId||!m.member?.permissions.has(PermissionFlagsBits.ManageGuild))return;return m.reply(automationLauncher());}
};
