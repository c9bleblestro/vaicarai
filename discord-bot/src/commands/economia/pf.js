import {outfit} from '../../utils/atelierCatalog.js';
import {
  SlashCommandBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  ButtonBuilder,
  ButtonStyle,
  AttachmentBuilder,
  PermissionFlagsBits,
  ContainerBuilder, MediaGalleryBuilder, MediaGalleryItemBuilder, MessageFlags,
} from 'discord.js';
import prisma from '../../database/client.js';
import { drawWalletView, walletSummary } from '../../utils/walletView.js';
import { PROFILE_THEMES, normalizeAppearance } from '../../utils/profileStudioArt.js';
import { rewardStatus, activeStreak } from '../../utils/economyProgress.js';
import { getEmoji } from '../../utils/emojiManager.js';

const REFRESH = () => getEmoji('refresh_button');

// ─── VIP helpers ─────────────────────────────────────────────────────────────

function parseDuration(str) {
  const match = str?.match(/^(\d+)(d|h|m)$/i);
  if (!match) return null;
  const val  = parseInt(match[1]);
  const unit = match[2].toLowerCase();
  if (unit === 'd') return val * 24 * 60 * 60 * 1000;
  if (unit === 'h') return val * 60 * 60 * 1000;
  if (unit === 'm') return val * 60 * 1000;
  return null;
}

function humanDuration(ms) {
  const d = Math.floor(ms / 86_400_000);
  const h = Math.floor((ms % 86_400_000) / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  if (d > 0) return `${d} dia${d > 1 ? 's' : ''}${h > 0 ? ` e ${h}h` : ''}`;
  if (h > 0) return `${h}h${m > 0 ? ` e ${m}m` : ''}`;
  return `${m} minuto${m !== 1 ? 's' : ''}`;
}

// ─── Build card ───────────────────────────────────────────────────────────────

export async function buildWalletCard(userId, guildId, guild, target) {
  const [eco, profile, member] = await Promise.all([
    prisma.economy.findFirst({ where: { userId, guildId } }),
    prisma.userProfile.findUnique({ where: { userId } }),
    guild.members.fetch(userId).catch(() => null),
  ]);
  const username = member?.displayName ?? target.username;
  const avatarUrl = target.displayAvatarURL({ extension: 'png', size: 256 });

  const theme=PROFILE_THEMES[normalizeAppearance({theme:profile?.profileTheme}).theme];
  const summary=walletSummary(eco?.balance,eco?.bank);
  const buf = await drawWalletView({
    atelier:outfit(profile),
    accent:theme.accent,
    username,
    avatarUrl,
    balance:          eco?.balance          ?? 0,
    bank:             eco?.bank             ?? 0,
    cardBg1:          profile?.cardBg1      ?? null,
    cardBg2:          profile?.cardBg2      ?? null,
    cardPanelColor:   profile?.cardPanelColor ?? null,
    walletRing:       profile?.walletRing       ?? null,
    walletRingBorder: profile?.walletRingBorder ?? null,
    walletBg:         profile?.walletBg     ?? null,
    dashboard: {status:rewardStatus(eco),streak:activeStreak(eco),workXp:eco?.workXp??0},
  });
  return new AttachmentBuilder(buf, { name: 'carteira.png' })
    .setDescription('Carteira de '+username+'. Total de '+summary.total+' coins. Carteira '+summary.cash+'. Banco '+summary.saved+'.');
}

// ─── Menu de personalização ────────────────────────────────────────────────────

function editMenu() {
  return [
    new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId('wallet_menu')
        .setPlaceholder('Personalizar carteira')
        .addOptions([
          { label: 'Fundos', value: 'wallet_fundo_preset_btn', emoji: '🖼️' },
          { label: 'Fundo por link', value: 'wallet_fundo_btn', emoji: '🔗' },
          { label: 'Argola', value: 'wallet_ring_btn', emoji: '💠' },
          { label: 'Molduras VIP', value: 'wallet_ring_vip', emoji: '👑' },
          { label: 'Cor do fundo', description: 'Cor compartilhada com o perfil', value: 'profile_bg_btn', emoji: '🎨' },
          { label: 'Painel', description: 'Cor compartilhada com o perfil', value: 'profile_panel_btn', emoji: '🟦' },
          { label: 'Limpar fundo', value: 'wallet_fundo_reset', emoji: '↩️' },
        ]),
    ),
  ];
}

export function walletRefreshRow(userId,showDetails=true) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`wallet_refresh:${userId}`)
      .setLabel('Atualizar')
      .setEmoji(REFRESH())
      .setStyle(ButtonStyle.Secondary),
    ...(showDetails?[new ButtonBuilder().setCustomId('profile_studio:walletInfo:'+userId).setLabel('Detalhes').setStyle(ButtonStyle.Secondary)]:[]),
    new ButtonBuilder().setCustomId('profile_studio:myProfile').setLabel('Meu perfil').setStyle(ButtonStyle.Primary),
  );
}

export function walletPayload(file,userId,includeCustomization=false){
  const card=new ContainerBuilder().addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL('attachment://carteira.png').setDescription(file.description||'Resumo da carteira')));
  return {files:[file],components:[card,...(includeCustomization?editMenu():[]),walletRefreshRow(userId,includeCustomization)],flags:MessageFlags.IsComponentsV2,allowedMentions:{parse:[],repliedUser:false}};
}

// ─── Export ───────────────────────────────────────────────────────────────────

export default {
  name: 'pf',
  aliases: ['carteira'],

  data: new SlashCommandBuilder()
    .setName('carteira')
    .setDescription('Consulte seus coins e personalize sua carteira')
    .addBooleanOption(o=>o.setName('privado').setDescription('Mostrar minha carteira só para mim')),

  async execute(interaction) {
    if(!interaction.guild)return interaction.reply({content:'Use a carteira no servidor.',flags:MessageFlags.Ephemeral});
    const hidden=interaction.options?.getBoolean?.('privado')??false;
    await interaction.deferReply(hidden?{flags:MessageFlags.Ephemeral}:{});
    try{
      const file=await buildWalletCard(interaction.user.id,interaction.guildId,interaction.guild,interaction.user);
      return await interaction.editReply(walletPayload(file,interaction.user.id,true));
    }catch(error){
      console.warn('[carteira]',error?.code??error?.name);
      return interaction.editReply({content:'Não consegui abrir sua carteira. Tente novamente em instantes.'});
    }
  },

  async executePrefix(message, args) {
    const sub = args[0]?.toLowerCase();

    // savage pf vip @user 30d @cargo
    if (sub === 'vip') {
      if (!message.member.permissions.has(PermissionFlagsBits.ManageGuild))
        return message.reply('❌ Você precisa da permissão **Gerenciar Servidor**.');

      const target     = message.mentions.users.first();
      const roleTarget = message.mentions.roles.first();
      const tempoStr   = args.find(a => /^\d+[dhm]$/i.test(a));

      if (!target || !roleTarget)
        return message.reply('❌ Use: `savage pf vip @user 30d @cargo`');

      const ms = parseDuration(tempoStr ?? '');
      if (!ms) return message.reply('❌ Formato inválido. Use: 30d, 12h, 60m');

      const member = await message.guild.members.fetch(target.id).catch(() => null);
      if (!member) return message.reply('❌ Membro não encontrado.');

      const expiresAt = new Date(Date.now() + ms);
      await member.roles.add(roleTarget.id).catch(() => {});
      await prisma.vipGrant.upsert({
        where:  { guildId_userId_roleId: { guildId: message.guildId, userId: target.id, roleId: roleTarget.id } },
        create: { guildId: message.guildId, userId: target.id, roleId: roleTarget.id, expiresAt },
        update: { expiresAt },
      });

      const ts = Math.floor(expiresAt.getTime() / 1000);
      return message.reply(
        `✅ **${member.displayName}** recebeu o cargo **${roleTarget.name}** por **${humanDuration(ms)}**!\nExpira: <t:${ts}:F> (<t:${ts}:R>)`,
      );
    }

    // savage pf [@user] → view carteira (com botão de atualização)
    const target = message.mentions.users.first() ?? message.author;
    const file   = await buildWalletCard(target.id, message.guildId, message.guild, target);
    return message.reply(walletPayload(file,target.id,target.id===message.author.id));
  },
};
