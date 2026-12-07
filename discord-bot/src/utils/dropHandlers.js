import {
  ContainerBuilder,
  TextDisplayBuilder,
  SeparatorBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  PermissionFlagsBits,
} from 'discord.js';
import prisma from '../database/client.js';
import { createDrop, getDrop, claimDrop, getPending, popPending, removeDrop, releaseDrop } from './dropSessions.js';
import { canLaunchDropFor } from './economyPermissions.js';

// ─── Monta o payload V2 do drop (sem barra lateral de cor) ───────────────────

export function buildDropEmbed({ tipo, quantidade, roleId, roleName, descricao, titulo, imagem, dropId }) {
  let premioLinha;
  if (tipo === 'coins')         premioLinha = `🪙 **Prêmio:** 💰 ${Number(quantidade).toLocaleString('pt-BR')} moedas`;
  else if (tipo === 'aleatorio') premioLinha = `🎲 **Prêmio:** ??? *(resgate para descobrir!)*`;
  else if (tipo === 'cargo')    premioLinha = `🪙 **Prêmio:** 👤 ${roleId ? `<@&${roleId}>` : roleName}`;
  else if (tipo === 'banner')   premioLinha = `🪙 **Prêmio:** 🖼️ ${roleName}`; // roleName reutilizado como bannerName
  else                          premioLinha = `🎀 **Prêmio:** ${descricao}`;

  const tituloFinal = titulo ? `## 🎁 ${titulo}` : '## 🎁 DROP!';

  const lines = [tituloFinal, '', premioLinha];
  if (descricao && tipo !== 'personalizado') lines.push('', `> ${descricao}`);
  lines.push('', '-# Seja o primeiro a clicar no botão para resgatar!');

  const container = new ContainerBuilder();

  if (imagem) {
    container.addMediaGalleryComponents(
      new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(imagem)),
    );
  }

  container
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(lines.join('\n')))
    .addSeparatorComponents(new SeparatorBuilder())
    .addActionRowComponents(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`drop_claim_${dropId}`)
          .setLabel('Resgatar')
          .setStyle(ButtonStyle.Success)
          .setEmoji('🎁'),
      ),
    );

  return { components: [container], flags: MessageFlags.IsComponentsV2 };
}

// Only grant ordinary reward roles the bot can actually assign.
const sensitivePermissions = [
  PermissionFlagsBits.Administrator, PermissionFlagsBits.ManageGuild,
  PermissionFlagsBits.ManageRoles, PermissionFlagsBits.ManageChannels,
  PermissionFlagsBits.ManageWebhooks, PermissionFlagsBits.KickMembers,
  PermissionFlagsBits.BanMembers, PermissionFlagsBits.ModerateMembers,
  PermissionFlagsBits.ManageMessages,
];
export function isDropRewardRole(role, guild, botMember) {
  return Boolean(role && botMember && role.id !== guild.id && !role.managed
    && role.position < botMember.roles.highest.position && role.editable !== false
    && !sensitivePermissions.some(permission => role.permissions?.has(permission)));
}

export function validDropImage(value) {
  if (!value) return true;
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && !!url.hostname && !url.username && !url.password;
  } catch { return false; }
}

export async function publishDrop(channel, data) {
  if (!channel?.send) throw new Error('Canal indisponível para publicar o drop');
  const dropId = createDrop(data);
  try {
    const payload = buildDropEmbed({ ...data, dropId });
    await channel.send({ ...payload, allowedMentions: { parse: [] } });
    return dropId;
  } catch (error) {
    removeDrop(dropId);
    throw error;
  }
}

// ─── Gavetinha: membro autorizado escolheu o item ─────────────────────────
export async function handleDropItemSelect(interaction) {
  await interaction.deferUpdate();
  try {
    const nativeRole = /^drop_role_sel:([a-z0-9-]+)$/i.exec(interaction.customId ?? '');
    const match = /^([a-z0-9-]+):(\d+)$/i.exec(interaction.values?.[0] ?? '');
    const token = nativeRole?.[1] ?? match?.[1];
    const pending = token && getPending(interaction.guildId, interaction.user.id, token);
    const item = nativeRole
      ? (pending?.tipo === 'cargo' && /^\d{17,20}$/.test(interaction.values?.[0] ?? '') ? { id: interaction.values[0] } : null)
      : pending?.choices?.[Number(match?.[2])];
    if (!item) return interaction.editReply({ content: '❌ Sessão expirada ou seleção inválida. Use `/drop lancar` novamente.', components: [] });
    if (!await canLaunchDropFor(interaction)) return interaction.editReply({ content: '❌ Você não tem mais permissão para lançar drops.', components: [] });
    const { tipo, titulo, descricao, imagem, channelId } = pending;
    const channel = interaction.guild.channels.cache.get(channelId)
      ?? await interaction.guild.channels.fetch(channelId).catch(() => null);
    const data = { guildId: interaction.guildId, channelId, tipo, titulo, descricao, imagem };
    if (tipo === 'cargo') {
      const role = await interaction.guild.roles.fetch(item.id).catch(() => null);
      const botMember = await interaction.guild.members.fetchMe().catch(() => null);
      if (!isDropRewardRole(role, interaction.guild, botMember)) {
        if (nativeRole) return interaction.editReply({ content: '❌ Esse cargo não pode ser usado como prêmio: verifique as permissões e a hierarquia. Escolha outro cargo na lista abaixo.' });
        return interaction.editReply({ content: '❌ Esse cargo não está mais disponível como prêmio.', components: [] });
      }
      Object.assign(data, { roleId: role.id, roleName: role.name });
    } else if (tipo === 'banner') {
      Object.assign(data, { bannerKey: item.key, roleName: item.name });
    } else return interaction.editReply({ content: '❌ Tipo de drop inválido.', components: [] });
    // Atomically consume only after validation; repeated clicks cannot publish twice.
    if (!popPending(interaction.guildId, interaction.user.id, token)) return interaction.editReply({ content: '❌ Esta seleção já foi utilizada ou expirou.', components: [] });
    await publishDrop(channel, data);
    return interaction.editReply({ content: '✅ Drop lançado!', components: [] });
  } catch (error) {
    console.error('[DROP SELECT]', error);
    return interaction.editReply({ content: '❌ Não consegui lançar o drop. Verifique as permissões do bot e tente novamente.', components: [] }).catch(() => {});
  }
}

// ─── Botão: usuário clicou em Resgatar ─────────────────────────────────────
export async function handleDropClaim(interaction) {
  const dropId = interaction.customId.slice('drop_claim_'.length);
  const drop = getDrop(dropId);
  if (!drop || drop.guildId !== interaction.guildId || (drop.channelId && drop.channelId !== interaction.channelId)) {
    return interaction.reply({ content: '❌ Este drop não existe ou já expirou.', flags: MessageFlags.Ephemeral });
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  if (!claimDrop(dropId, interaction.user.id)) {
    return interaction.editReply('😢 Alguém foi mais rápido! Este drop já foi resgatado.');
  }
  let premioTexto;
  const giveCoins = async quantity => {
    await prisma.economy.upsert({
      where: { userId_guildId: { userId: interaction.user.id, guildId: interaction.guildId } },
      create: { userId: interaction.user.id, guildId: interaction.guildId, balance: quantity },
      update: { balance: { increment: quantity } },
    });
    return `💰 **${Number(quantity).toLocaleString('pt-BR')} moedas**`;
  };
  try {
    if (drop.tipo === 'coins') {
      premioTexto = await giveCoins(drop.quantidade);
    } else if (drop.tipo === 'cargo') {
      const role = await interaction.guild.roles.fetch(drop.roleId);
      const botMember = await interaction.guild.members.fetchMe();
      if (!isDropRewardRole(role, interaction.guild, botMember)) throw new Error('Cargo de prêmio indisponível');
      const member = await interaction.guild.members.fetch(interaction.user.id);
      await member.roles.add(role.id);
      premioTexto = `👤 **${role.name}**`;
    } else if (drop.tipo === 'aleatorio') {
      const botMember = await interaction.guild.members.fetchMe().catch(() => null);
      const roles = await interaction.guild.roles.fetch().catch(() => null);
      const eligible = roles ? [...roles.values()].filter(role => isDropRewardRole(role, interaction.guild, botMember)) : [];
      if (eligible.length && Math.random() < 0.5) {
        const role = eligible[Math.floor(Math.random() * eligible.length)];
        const member = await interaction.guild.members.fetch(interaction.user.id);
        await member.roles.add(role.id);
        premioTexto = `👤 **${role.name}** (cargo aleatório)`;
      } else {
        const max = drop.quantidadeMax ?? 1000;
        const min = Math.max(1, Math.floor(max * 0.1));
        premioTexto = (await giveCoins(Math.floor(Math.random() * (max - min + 1)) + min)) + ' (sorteado)';
      }
    } else if (drop.tipo === 'banner') {
      await prisma.userPurchase.upsert({
        where: { userId_itemType_itemRef: { userId: interaction.user.id, itemType: 'banner', itemRef: drop.bannerKey } },
        create: { userId: interaction.user.id, guildId: interaction.guildId, itemType: 'banner', itemRef: drop.bannerKey },
        update: {},
      });
      premioTexto = `🖼️ **${drop.roleName}**`;
    } else {
      premioTexto = `🎀 ${drop.descricao}`;
    }
  } catch (error) {
    console.error('[DROP CLAIM] Falha ao entregar prêmio:', error);
    releaseDrop(dropId, interaction.user.id);
    return interaction.editReply('❌ Não foi possível entregar o prêmio. O drop continua disponível; tente novamente.');
  }
  const hora = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
  const updatedContainer = new ContainerBuilder()
    .addTextDisplayComponents(new TextDisplayBuilder().setContent([
      '## ✅ Drop Resgatado!', '', `🏆 **${interaction.user.displayName ?? interaction.user.username}** foi o mais rápido e ganhou ${premioTexto}`, '', `-# Resgatado às ${hora}`,
    ].join('\n')))
    .addSeparatorComponents(new SeparatorBuilder())
    .addActionRowComponents(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`drop_done_${dropId}`).setLabel('Resgatado!').setStyle(ButtonStyle.Secondary).setDisabled(true),
    ));
  await interaction.message.edit({ components: [updatedContainer], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } }).catch(error => console.warn('[DROP CLAIM] Falha ao atualizar painel:', error?.code ?? error?.name));
  await interaction.editReply(`✅ Você resgatou o drop: ${premioTexto}!`).catch(() => {});
  await interaction.channel.send({ content: `🎉 ${interaction.user} foi o primeiro a resgatar o drop e ganhou ${premioTexto}!`, allowedMentions: { users: [interaction.user.id] } }).catch(() => {});
}
