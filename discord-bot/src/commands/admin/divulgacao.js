import { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } from 'discord.js';
import { openPromotionAdmin } from '../../utils/promotionPanel.js';

export default {
  name:'divulgacao',
  data:new SlashCommandBuilder().setName('divulgacao').setDescription('Personalize o painel fixo de TAG e status').setDefaultMemberPermissions(PermissionFlagsBits.Administrator).setDMPermission(false),
  async execute(i){return openPromotionAdmin(i);},
  async executePrefix(m){if(m.guildId&&m.member?.permissions.has(PermissionFlagsBits.Administrator))return m.reply('Use **/divulgacao** para abrir o editor privado do painel.');},
};
