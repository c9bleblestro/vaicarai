import {SlashCommandBuilder,PermissionFlagsBits,MessageFlags} from 'discord.js';
import {logsHome,logsLauncher} from '../../utils/superLogsPanel.js';
export default {name:'logs',aliases:['superlogs'],data:new SlashCommandBuilder().setName('logs').setDescription('SUPER LOGS: central de registros do servidor').setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild).setDMPermission(false),
 async execute(i){if(!i.guildId||!i.memberPermissions?.has(PermissionFlagsBits.ManageGuild))return i.reply({content:'Sem permissão.',flags:MessageFlags.Ephemeral});await i.deferReply({flags:MessageFlags.Ephemeral});return i.editReply({components:[await logsHome(i.guildId)],flags:MessageFlags.IsComponentsV2,allowedMentions:{parse:[]}});},
 async executePrefix(m){if(m.guildId&&m.member?.permissions.has(PermissionFlagsBits.ManageGuild))return m.reply(logsLauncher());}
};
