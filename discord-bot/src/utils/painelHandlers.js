import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  RoleSelectMenuBuilder,
  UserSelectMenuBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  ContainerBuilder,
  TextDisplayBuilder,
  SeparatorBuilder,
  SectionBuilder,
  ThumbnailBuilder,
  MessageFlags,
} from 'discord.js';
import prisma from '../database/client.js';
import { getEmoji } from './emojiManager.js';
import { buildWelcomeConfigPayload } from './configPanels.js';
import { buildTicketConfigPayload } from './configPanels.js';
import { buildTellonymConfigPayload } from './configPanels.js';
import { buildPartnerConfigPayload } from './partnershipPanels.js';
import { buildLojaAdminPayload } from './shopHandlers.js';
import { buildVipConfigPayload } from '../commands/loja/vip.js';
import { buildTriggerConfigPayload } from './messageTriggers.js';
import { invalidateChatLevelConfig } from './chatLevel.js';
import {
  canManageBoostRoles,
  syncBoostRoles,
} from './boostRoles.js';

// ─── Helpers ──────────────────────────────────────────────────────────────────

async function getCfg(guildId) {
  return prisma.guildConfig.upsert({ where: { guildId }, create: { guildId }, update: {} });
}

async function getCfgWithPlans(guildId) {
  return prisma.guildConfig.upsert({
    where:   { guildId },
    create:  { guildId },
    update:  {},
    include: { vipPlans: { orderBy: { position: 'asc' } } },
  });
}

const D = (ok) => (ok ? '🟢' : '🔴');

/** Botão "Configurar" padrão dentro do container */
function cfgBtn(customId) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(customId)
      .setLabel('Configurar')
      .setStyle(ButtonStyle.Secondary),
  );
}

/** Linha de voltar — fica fora do container, abaixo */
function voltarRow() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('painel_voltar')
      .setLabel('← Voltar ao Painel')
      .setStyle(ButtonStyle.Secondary),
  );
}

// ─── Tela Inicial (Screen 1) ──────────────────────────────────────────────────
//
// ┌──────────────────────────────────────┐
// │ 🤖 Painel                  [thumb]   │
// │ Painel › Inicial                     │
// │ **Servidor** · Nome#0000             │
// │ ⚙️ **Funções** · boas-vindas, …     │
// │ Tudo o que dá pra configurar aqui.   │
// │                                      │
// │ [Abrir Funções]  [Meu Premium]       │
// └──────────────────────────────────────┘
// [⟳ Atualizar]
// ─────────────────────────────────────────

export function buildPainelMain(guild, cfg) {
  const iconUrl = guild.iconURL({ size: 128 }) ?? null;

  const headerText = [
    `${getEmoji('rx_bran')} **Painel**`,
    'Painel › Inicial',
    `**Servidor** · ${guild.name}`,
    `${getEmoji('s7aaranha')} **Funções** · streaming, engajamento, registros e segurança`,
    'Tudo o que dá pra configurar nesse servidor.',
  ].join('\n');

  const container = new ContainerBuilder();

  if (iconUrl) {
    container.addSectionComponents(
      new SectionBuilder()
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(headerText))
        .setThumbnailAccessory(new ThumbnailBuilder().setURL(iconUrl)),
    );
  } else {
    container.addTextDisplayComponents(new TextDisplayBuilder().setContent(headerText));
  }

  container.addActionRowComponents(
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('painel_funcoes')
        .setLabel('Abrir Funções')
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId('painel_premium')
        .setLabel('Meu Premium')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(true),
    ),
  );

  const refreshRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('painel_refresh')
      .setLabel('Atualizar')
      .setEmoji(getEmoji('rx_bran'))
      .setStyle(ButtonStyle.Secondary),
  );

  return { components: [container, refreshRow], flags: MessageFlags.IsComponentsV2 };
}

// ─── Lista de Funções (Screens 2–5) ───────────────────────────────────────────
//
// Cada módulo:
//   🟢 **Nome**
//   Descrição curta do módulo
//   [Configurar]
//
// Separadores entre categorias.
// Botão "← Voltar" fora do container.
// ──────────────────────────────────────────

export function buildPainelFuncoes(guild, cfg) {
  const boasVindasOk = !!(cfg.welcomeChannel);
  const ticketOk     = !!(cfg.ticketChannel || cfg.ticketCategory);
  const instaOk      = !!(cfg.instaChannel);
  const tellonymOk   = !!(cfg.tellonymChannel);
  const parceiraOk   = !!(cfg.partnerEnabled && cfg.partnerChannel);
  const antiLinkOk   = !!cfg.antiLinkEnabled;
  const boostOk      = !!cfg.boostRoles;
  const bumpOk       = !!(cfg.bumpEnabled && cfg.bumpChannel);
  const mentionReactionOk = !!(
    cfg.mentionReactionEnabled
    && cfg.mentionReactionTargetUserId
    && cfg.mentionReactionEmojiId
  );

  const c = new ContainerBuilder();

  const moduleBtn = (customId, label) => new ButtonBuilder()
    .setCustomId(customId)
    .setLabel(label)
    .setStyle(ButtonStyle.Secondary);

  // A tela é agrupada em poucas linhas para respeitar o limite de componentes
  // de um Container V2 no Discord. Cada linha ainda mantém o módulo original.
  c.addTextDisplayComponents(new TextDisplayBuilder().setContent([
    '**Entrada & Suporte**',
    `${D(boasVindasOk)} Boas-Vindas · ${D(ticketOk)} Ticket`,
    'Configure mensagens de entrada e atendimento privado.',
  ].join('\n')));
  c.addActionRowComponents(new ActionRowBuilder().addComponents(
    moduleBtn('painel_cfg_boasvindas', 'Boas-Vindas'),
    moduleBtn('painel_cfg_ticket', 'Ticket'),
  ));

  c.addTextDisplayComponents(new TextDisplayBuilder().setContent([
    '**Engajamento**',
    `${D(instaOk)} Instagram · ${D(tellonymOk)} Tellonym · ${D(parceiraOk)} Parceria`,
    'Feed, mensagens anônimas e divulgação de parceiros.',
  ].join('\n')));
  c.addActionRowComponents(new ActionRowBuilder().addComponents(
    moduleBtn('painel_cfg_instagram', 'Instagram'),
    moduleBtn('painel_cfg_tellonym', 'Tellonym'),
    moduleBtn('painel_cfg_parceria', 'Parceria'),
  ));

  c.addTextDisplayComponents(new TextDisplayBuilder().setContent([
    '**Loja & Boost**',
    `${D(boostOk)} Cargos de Boost`,
    'Gerencie a loja, os planos VIP e os cargos concedidos por impulsos.',
  ].join('\n')));
  c.addActionRowComponents(new ActionRowBuilder().addComponents(
    moduleBtn('painel_cfg_loja', 'Loja'),
    moduleBtn('painel_cfg_vip', 'VIP'),
    moduleBtn('painel_cfg_boost', 'Cargos de Boost'),
  ));

  c.addTextDisplayComponents(new TextDisplayBuilder().setContent([
    '**Ferramentas & Segurança**',
    `${D(antiLinkOk)} Anti-Link · ${D(bumpOk)} Bump · ${D(mentionReactionOk)} Reação por marcação · ⚪ Gatilhos`,
    'Status do bot, proteção contra links e respostas automáticas.',
  ].join('\n')));
  c.addActionRowComponents(new ActionRowBuilder().addComponents(
    moduleBtn('painel_cfg_status', 'Status'),
    moduleBtn('painel_cfg_antilink', 'Anti-Link'),
    moduleBtn('painel_cfg_bump', 'Bump Reminder'),
  ));
  c.addActionRowComponents(new ActionRowBuilder().addComponents(
    moduleBtn('painel_cfg_gatilhos', 'Gatilhos'),
    moduleBtn('painel_cfg_reacao_marcacao', 'Reação por marcação'),
  ));

  // Níveis aparecem dentro do /painel atual, sem novos menus externos.
  c.addTextDisplayComponents(new TextDisplayBuilder().setContent([
    '**Comunidade & Níveis**',
    D(cfg.chatLevelEnabled)+' **Níveis por conversa** · '+(cfg.chatLevelEnabled?'Ativado':'Desativado'),
    'Membros ganham XP conversando e recebem a arte rosa ao subir de nível.',
  ].join('\n')));
  c.addActionRowComponents(new ActionRowBuilder().addComponents(
    moduleBtn('painel_cfg_niveis','Níveis por chat'),
  ));

  return { components: [c, voltarRow()], flags: MessageFlags.IsComponentsV2 };
}

/** Painel separado para configuração, na mesma mensagem da interface /painel. */
export function buildChatLevelConfigPayload(cfg){
  const enabled=cfg.chatLevelEnabled===true;
  const c=new ContainerBuilder()
    .addTextDisplayComponents(new TextDisplayBuilder().setContent([
      '## 💗 Sistema de níveis',
      'Status: **'+(enabled?'🟢 ATIVADO':'🔴 DESATIVADO')+'**',
      'Cada mensagem válida rende **12 a 20 XP** com intervalo de **45 segundos**.',
      'Mensagens repetidas, bots e comandos não geram XP.',
      'Ao subir de nível, o bot publica a arte rosa no canal da conversa.',
      'O XP e os níveis são guardados na economia do servidor.',
    ].join('\n')))
    .addActionRowComponents(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('chatlevel_toggle')
        .setLabel(enabled?'Desativar níveis':'Ativar níveis')
        .setStyle(enabled?ButtonStyle.Danger:ButtonStyle.Success),
    ));
  return {components:[c,voltarRow()],flags:MessageFlags.IsComponentsV2};
}
export async function handleChatLevelToggle(interaction){
  if(!interaction.guildId||!interaction.memberPermissions?.has(0x20n)){
    return interaction.reply({content:'❌ Somente quem tem Gerenciar Servidor pode alterar os níveis.',ephemeral:true});
  }
  const current=await getCfg(interaction.guildId);
  const updated=await prisma.guildConfig.update({
    where:{guildId:interaction.guildId},
    data:{chatLevelEnabled:!current.chatLevelEnabled},
  });
  invalidateChatLevelConfig(interaction.guildId);
  return interaction.update(buildChatLevelConfigPayload(updated));
}

const MENTION_REACTION_EMOJIS_PER_PAGE = 25;

export function buildMentionReactionConfigPayload(guild, cfg, page = 0) {
  const emojis = Array.from(guild?.emojis?.cache?.values?.() ?? [])
    .filter(emoji => emoji.id && emoji.name && emoji.available !== false)
    .sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '', 'pt-BR'));
  const pageCount = Math.max(1, Math.ceil(emojis.length / MENTION_REACTION_EMOJIS_PER_PAGE));
  const pageIndex = Math.min(pageCount - 1, Math.max(0, Number.isInteger(page) ? page : 0));
  const pageEmojis = emojis.slice(
    pageIndex * MENTION_REACTION_EMOJIS_PER_PAGE,
    (pageIndex + 1) * MENTION_REACTION_EMOJIS_PER_PAGE,
  );
  const selectedEmoji = cfg.mentionReactionEmojiId
    ? guild?.emojis?.cache?.get(cfg.mentionReactionEmojiId) ?? null
    : null;
  const ready = Boolean(cfg.mentionReactionTargetUserId && selectedEmoji);
  const enabled = Boolean(cfg.mentionReactionEnabled && ready);

  const container = new ContainerBuilder();
  container.addTextDisplayComponents(new TextDisplayBuilder().setContent([
    `## 🏷️ Reação por marcação — ${enabled ? '🟢 Ativa' : '🔴 Desativada'}`,
    '',
    `**Pessoa monitorada:** ${cfg.mentionReactionTargetUserId ? `<@${cfg.mentionReactionTargetUserId}>` : 'não selecionada'}`,
    `**Emoji personalizado:** ${selectedEmoji?.toString() ?? (cfg.mentionReactionEmojiId ? 'indisponível — escolha outro' : 'não selecionado')}`,
    '',
    'O bot reage à mensagem original sempre que alguém mencionar essa pessoa.',
    !emojis.length ? 'Este servidor ainda não tem emojis personalizados disponíveis.' : '',
    'O bot precisa da permissão **Adicionar Reações** no canal.',
  ].filter(Boolean).join('\n')));

  container.addActionRowComponents(new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('mention_reaction_toggle')
      .setLabel(enabled ? 'Desativar' : 'Ativar')
      .setStyle(enabled ? ButtonStyle.Danger : ButtonStyle.Success)
      .setDisabled(!enabled && !ready),
    new ButtonBuilder()
      .setCustomId('mention_reaction_clear')
      .setLabel('Limpar configuração')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(!cfg.mentionReactionTargetUserId && !cfg.mentionReactionEmojiId && !cfg.mentionReactionEnabled),
  ));

  const components = [container];
  const userSelect = new UserSelectMenuBuilder()
    .setCustomId('mention_reaction_user_select')
    .setPlaceholder('Escolha quem será monitorado')
    .setMinValues(1)
    .setMaxValues(1);
  components.push(new ActionRowBuilder().addComponents(userSelect));

  if (pageEmojis.length) {
    const emojiSelect = new StringSelectMenuBuilder()
      .setCustomId(`mention_reaction_emoji_select:${pageIndex}`)
      .setPlaceholder(`Escolha um emoji personalizado (${pageIndex + 1}/${pageCount})`)
      .addOptions(pageEmojis.map(emoji => {
        const option = new StringSelectMenuOptionBuilder()
          .setLabel((emoji.name ?? 'emoji').slice(0, 100))
          .setValue(emoji.id)
          .setEmoji({ id: emoji.id, name: emoji.name ?? 'emoji', animated: Boolean(emoji.animated) });
        if (emoji.id === cfg.mentionReactionEmojiId) option.setDefault(true);
        return option;
      }));
    components.push(new ActionRowBuilder().addComponents(emojiSelect));
  }

  if (pageCount > 1) {
    components.push(new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`mention_reaction_page:${pageIndex - 1}`)
        .setLabel('Emojis anteriores')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(pageIndex === 0),
      new ButtonBuilder()
        .setCustomId(`mention_reaction_page:${pageIndex + 1}`)
        .setLabel('Mais emojis')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(pageIndex >= pageCount - 1),
    ));
  }

  components.push(voltarRow());
  return { components, flags: MessageFlags.IsComponentsV2 };
}

export async function handleMentionReactionInteraction(interaction) {
  if (!interaction.memberPermissions?.has(0x20n)) {
    return interaction.reply({ content: '❌ Sem permissão.', flags: 64 });
  }

  const { customId } = interaction;
  const cfg = await getCfg(interaction.guildId);
  let page = 0;

  if (interaction.isUserSelectMenu() && customId === 'mention_reaction_user_select') {
    await prisma.guildConfig.update({
      where: { guildId: interaction.guildId },
      data: { mentionReactionTargetUserId: interaction.values[0] },
    });
  } else if (interaction.isStringSelectMenu() && customId.startsWith('mention_reaction_emoji_select:')) {
    page = Number(customId.split(':')[1]) || 0;
    const emojiId = interaction.values[0];
    if (!interaction.guild?.emojis.cache.has(emojiId)) {
      return interaction.reply({ content: '❌ Esse emoji não está mais disponível neste servidor.', flags: 64 });
    }
    await prisma.guildConfig.update({
      where: { guildId: interaction.guildId },
      data: { mentionReactionEmojiId: emojiId },
    });
  } else if (interaction.isButton() && customId === 'mention_reaction_toggle') {
    const enabling = !cfg.mentionReactionEnabled;
    const selectedEmoji = cfg.mentionReactionEmojiId
      ? interaction.guild?.emojis.cache.get(cfg.mentionReactionEmojiId)
      : null;
    if (enabling && (!cfg.mentionReactionTargetUserId || !selectedEmoji)) {
      return interaction.reply({
        content: 'Escolha a pessoa e um emoji personalizado antes de ativar.',
        flags: 64,
      });
    }
    await prisma.guildConfig.update({
      where: { guildId: interaction.guildId },
      data: { mentionReactionEnabled: enabling },
    });
  } else if (interaction.isButton() && customId === 'mention_reaction_clear') {
    await prisma.guildConfig.update({
      where: { guildId: interaction.guildId },
      data: {
        mentionReactionEnabled: false,
        mentionReactionTargetUserId: null,
        mentionReactionEmojiId: null,
      },
    });
  } else if (interaction.isButton() && customId.startsWith('mention_reaction_page:')) {
    page = Number(customId.split(':')[1]) || 0;
    return interaction.update(buildMentionReactionConfigPayload(interaction.guild, cfg, page));
  } else {
    return interaction.reply({ content: '❌ Ação de reação por marcação não reconhecida.', flags: 64 });
  }

  return interaction.update(
    buildMentionReactionConfigPayload(interaction.guild, await getCfg(interaction.guildId), page),
  );
}


export function buildBumpConfigPayload(cfg) {
  const c = new ContainerBuilder()
    .addTextDisplayComponents(new TextDisplayBuilder().setContent([
      `${D(cfg.bumpEnabled && cfg.bumpChannel)} **Bump Reminder** — ${cfg.bumpEnabled ? 'ATIVO' : 'DESATIVADO'}`,
      '',
      'O bot reconhece a confirmação do DISBOARD e avisa quando o próximo bump estiver liberado.',
      `**Canal:** ${cfg.bumpChannel ? `<#${cfg.bumpChannel}>` : 'não configurado'}`,
      `**Cargo marcado:** ${cfg.bumpRole ? `<@&${cfg.bumpRole}>` : 'nenhum'}`,
      `**Próximo bump:** ${cfg.bumpNextAt ? `<t:${Math.floor(new Date(cfg.bumpNextAt).getTime() / 1000)}:R>` : 'aguardando um bump'}`,
    ].join('\n')))
    .addActionRowComponents(new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('bump_toggle')
        .setLabel(cfg.bumpEnabled ? 'Desativar lembrete' : 'Ativar lembrete')
        .setStyle(cfg.bumpEnabled ? ButtonStyle.Danger : ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId('bump_channel_clear')
        .setLabel('Limpar canal')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(!cfg.bumpChannel),
      new ButtonBuilder()
        .setCustomId('bump_role_clear')
        .setLabel('Limpar cargo')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(!cfg.bumpRole),
    ))
    .addActionRowComponents(new ActionRowBuilder().addComponents(
      new ChannelSelectMenuBuilder()
        .setCustomId('bump_channel_select')
        .setPlaceholder('Escolha o canal dos lembretes')
        .setChannelTypes(0),
    ));
  c.addActionRowComponents(new ActionRowBuilder().addComponents(
    new RoleSelectMenuBuilder()
      .setCustomId('bump_role_select')
      .setPlaceholder('Escolha o cargo que será marcado'),
  ));
  return { components: [c, voltarRow()], flags: MessageFlags.IsComponentsV2 };
}

export async function handleBumpCfgChannelSelect(interaction) {
  if (!interaction.memberPermissions?.has(0x20n)) {
    return interaction.reply({ content: '❌ Sem permissão.', flags: 64 });
  }
  await prisma.guildConfig.upsert({
    where: { guildId: interaction.guildId },
    create: { guildId: interaction.guildId, bumpChannel: interaction.values[0] },
    update: { bumpChannel: interaction.values[0] },
  });
  return interaction.update(buildBumpConfigPayload(await getCfg(interaction.guildId)));
}

export async function handleBumpCfgRoleSelect(interaction) {
  if (!interaction.memberPermissions?.has(0x20n)) {
    return interaction.reply({ content: '❌ Sem permissão.', flags: 64 });
  }
  await prisma.guildConfig.upsert({
    where: { guildId: interaction.guildId },
    create: { guildId: interaction.guildId, bumpRole: interaction.values[0] },
    update: { bumpRole: interaction.values[0] },
  });
  return interaction.update(buildBumpConfigPayload(await getCfg(interaction.guildId)));
}

export async function handleBumpCfgBtn(interaction) {
  if (!interaction.memberPermissions?.has(0x20n)) {
    return interaction.reply({ content: '❌ Sem permissão.', flags: 64 });
  }
  const cfg = await getCfg(interaction.guildId);
  if (interaction.customId === 'bump_toggle') {
    await prisma.guildConfig.update({
      where: { guildId: interaction.guildId },
      data: { bumpEnabled: !cfg.bumpEnabled },
    });
  } else if (interaction.customId === 'bump_channel_clear') {
    await prisma.guildConfig.update({
      where: { guildId: interaction.guildId },
      data: { bumpChannel: null, bumpNextAt: null },
    });
  } else if (interaction.customId === 'bump_role_clear') {
    await prisma.guildConfig.update({
      where: { guildId: interaction.guildId },
      data: { bumpRole: null },
    });
  }
  return interaction.update(buildBumpConfigPayload(await getCfg(interaction.guildId)));
}

// ─── Mini-config do Instagram (abre pelo painel) ──────────────────────────────

import {buildAntiLinkConfigPayload} from './antiLinkPanel.js';
export {buildAntiLinkConfigPayload,handleAntiLinkCfgBtn,handleAntiLinkCfgModal,handleAntiLinkCfgSelect} from './antiLinkPanel.js';

export function buildInstaConfigPayload(cfg) {
  const ativo  = !!(cfg.instaChannel);
  const cor    = cfg.instaColor ? `#${cfg.instaColor}` : 'Sem cor';
  const emoji  = cfg.instaEmoji ?? '💜';
  const handle = cfg.instaHandle ? `@${cfg.instaHandle}` : 'Não definido';

  const c = new ContainerBuilder();

  c.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(
      [
        `${D(ativo)} **Instagram** — ${ativo ? 'Feed ATIVO' : 'Feed DESATIVADO'}`,
        '',
        `📣 **Canal:** ${cfg.instaChannel ? `<#${cfg.instaChannel}>` : '*(não configurado)*'}`,
        `🎨 **Cor:** ${cor}   ❤️ **Emoji:** ${emoji}   🔗 **Handle:** ${handle}`,
      ].join('\n'),
    ),
  );

  c.addActionRowComponents(
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('insta_cfg_canal')
        .setLabel(ativo ? 'Alterar Canal' : 'Ativar (definir canal)')
        .setStyle(ativo ? ButtonStyle.Secondary : ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId('insta_cfg_desativar')
        .setLabel('Desativar')
        .setStyle(ButtonStyle.Danger)
        .setDisabled(!ativo),
    ),
  );

  c.addActionRowComponents(
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('insta_cfg_cor')
        .setLabel('Cor')
        .setEmoji('🎨')
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId('insta_cfg_sem_cor')
        .setLabel('Sem Lateral')
        .setEmoji('◻️')
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId('insta_cfg_emoji')
        .setLabel('Emoji Like')
        .setEmoji('❤️')
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId('insta_cfg_handle')
        .setLabel('@ Instagram')
        .setEmoji('🔗')
        .setStyle(ButtonStyle.Secondary),
    ),
  );

  return { components: [c, voltarRow()], flags: MessageFlags.IsComponentsV2 };
}

// ─── Mini-config do Status (abre pelo painel) ─────────────────────────────────

export function buildStatusConfigPayload() {
  const c = new ContainerBuilder();

  c.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(
      [
        '**Status** — Status de streaming do bot',
        '',
        'Configure o status de **Transmitindo** exibido no perfil do bot.',
        '',
        '`/status definir` — abre editor de emoji + texto',
        '`/status automatico [textos]` — rotação automática separada por `|`',
        '`/status parar` — para a rotação e restaura o padrão',
      ].join('\n'),
    ),
  );

  return { components: [c, voltarRow()], flags: MessageFlags.IsComponentsV2 };
}

// ─── Mini-config dos cargos de boost ─────────────────────────────────────────

export function buildBoostConfigPayload(guild, cfg) {
  const roleIds = (cfg.boostRoles ?? '').split(',').map(id => id.trim()).filter(Boolean);
  const roles = roleIds
    .map(id => guild.roles.cache.get(id))
    .filter(Boolean);

  const roleText = roles.length
    ? roles.map(role => `<@&${role.id}>`).join(', ')
    : '*(nenhum cargo configurado)*';

  const c = new ContainerBuilder();
  c.addTextDisplayComponents(new TextDisplayBuilder().setContent([
    `${D(roles.length > 0)} **Cargos de Boost**`,
    '',
    'Os cargos abaixo serão entregues automaticamente quando um membro impulsionar o servidor.',
    'Quando o impulso for removido, os cargos concedidos por este módulo também serão retirados.',
    '',
    `**Cargos configurados:** ${roleText}`,
  ].join('\n')));

  c.addActionRowComponents(new ActionRowBuilder().addComponents(
    new RoleSelectMenuBuilder()
      .setCustomId('boost_roles_select')
      .setPlaceholder('Selecione os cargos de boost...')
      .setMinValues(0)
      .setMaxValues(5),
  ));

  c.addActionRowComponents(new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('boost_roles_clear')
      .setLabel('Limpar cargos')
      .setStyle(ButtonStyle.Danger)
      .setDisabled(roleIds.length === 0),
  ));

  return { components: [c, voltarRow()], flags: MessageFlags.IsComponentsV2 };
}

export async function handleBoostCfgRoleSelect(interaction) {
  if (!interaction.memberPermissions?.has(0x20n)) {
    return interaction.reply({ content: '❌ Sem permissão.', flags: 64 });
  }

  const me = interaction.guild.members.me
    ?? await interaction.guild.members.fetchMe().catch(() => null);
  if (!me || !canManageBoostRoles(interaction.guild)) {
    return interaction.reply({
      content: '❌ Eu preciso da permissão **Gerenciar Cargos** para entregar os cargos de boost.',
      ephemeral: true,
    });
  }
  const selected = [...new Set(interaction.values)]
    .map(id => interaction.guild.roles.cache.get(id))
    .filter(role => role && !role.managed && role.id !== interaction.guild.id);

  const unavailable = selected.filter(role => me && role.position >= me.roles.highest.position);
  if (unavailable.length) {
    return interaction.reply({
      content: `❌ Não consigo gerenciar ${unavailable.map(role => `<@&${role.id}>`).join(', ')}. Escolha cargos abaixo do meu cargo mais alto.`,
      ephemeral: true,
    });
  }

  const boostRoles = selected.map(role => role.id).join(',') || null;
  await prisma.guildConfig.upsert({
    where: { guildId: interaction.guildId },
    create: { guildId: interaction.guildId, boostRoles },
    update: { boostRoles },
  });

  await interaction.update(buildBoostConfigPayload(interaction.guild, await getCfg(interaction.guildId)));
  syncBoostRoles(interaction.guild, selected.map(role => role.id)).catch(error => {
    console.error('[BOOST] Erro ao sincronizar boosters existentes:', error.message);
  });
}

export async function handleBoostCfgBtn(interaction) {
  if (!interaction.memberPermissions?.has(0x20n)) {
    return interaction.reply({ content: '❌ Sem permissão.', flags: 64 });
  }

  if (interaction.customId === 'boost_roles_clear') {
    await prisma.guildConfig.update({
      where: { guildId: interaction.guildId },
      data: { boostRoles: null },
    });
  }

  return interaction.update(buildBoostConfigPayload(interaction.guild, await getCfg(interaction.guildId)));
}

// ─── Handler: clique em "Configurar" de qualquer módulo ─────────────────────

export async function handlePainelCfgBtn(interaction) {
  if (!interaction.memberPermissions?.has(0x20n)) {
    return interaction.reply({ content: '❌ Sem permissão.', flags: 64 });
  }

  const { customId } = interaction;
  const cfg = await getCfg(interaction.guildId);

  const modulo = customId.replace('painel_cfg_', '');

  let payload;

  switch (modulo) {
    case 'niveis': {
      payload = buildChatLevelConfigPayload(cfg);
      break;
    }
    case 'boasvindas': {
      const base = buildWelcomeConfigPayload(cfg);
      payload = { ...base, components: [...(base.components ?? []), voltarRow()] };
      break;
    }
    case 'ticket': {
      const base = buildTicketConfigPayload(cfg);
      payload = { ...base, components: [...(base.components ?? []), voltarRow()] };
      break;
    }
    case 'tellonym': {
      const base = buildTellonymConfigPayload(cfg);
      payload = { ...base, components: [...(base.components ?? []), voltarRow()] };
      break;
    }
    case 'parceria': {
      const base = buildPartnerConfigPayload(cfg);
      payload = { ...base, components: [...(base.components ?? []), voltarRow()] };
      break;
    }
    case 'loja': {
      const base = buildLojaAdminPayload(cfg);
      payload = { ...base, components: [...(base.components ?? []), voltarRow()] };
      break;
    }
    case 'vip': {
      const cfgVip = await getCfgWithPlans(interaction.guildId);
      const base = buildVipConfigPayload(cfgVip, cfgVip.vipPlans);
      payload = { ...base, components: [...(base.components ?? []), voltarRow()] };
      break;
    }
    case 'instagram':
      payload = buildInstaConfigPayload(cfg);
      break;
    case 'status':
      payload = buildStatusConfigPayload();
      break;
    case 'presenced':
      return interaction.update(buildPainelFuncoes(interaction.guild, cfg));
    case 'reacao_marcacao':
      payload = buildMentionReactionConfigPayload(interaction.guild, cfg);
      break;
    case 'boost':
      payload = buildBoostConfigPayload(interaction.guild, cfg);
      break;
    case 'antilink':
      payload = buildAntiLinkConfigPayload(cfg);
      break;
    case 'bump':
      payload = buildBumpConfigPayload(cfg);
      break;
    case 'gatilhos':
      payload = await buildTriggerConfigPayload(interaction.guildId);
      break;
    default:
      return interaction.reply({ content: '❌ Módulo desconhecido.', flags: 64 });
  }

  return interaction.update(payload);
}

// ─── Handler: botões pm_* (planos VIP etc.) ───────────────────────────────────

export async function handlePainelModuleBtn(interaction) {
  if (!interaction.memberPermissions?.has(0x20n)) {
    return interaction.reply({ content: '❌ Sem permissão.', flags: 64 });
  }

  const { customId } = interaction;
  const guildId = interaction.guildId;

  // ── VIP: remover plano ───────────────────────────────────────────────────
  if (customId.startsWith('pm_vip_plano_del:')) {
    const planId = customId.slice('pm_vip_plano_del:'.length);
    await prisma.vipPlan.delete({ where: { id: planId } }).catch(() => {});
    // Redireciona para handlePainelCfgBtn que reconstrói com voltarRow
    interaction.customId = 'painel_cfg_vip';
    return handlePainelCfgBtn(interaction);
  }

  // ── VIP: adicionar plano (modal) ─────────────────────────────────────────
  if (customId === 'pm_vip_plano_add') {
    const { ModalBuilder, TextInputBuilder, TextInputStyle } = await import('discord.js');
    const modal = new ModalBuilder()
      .setCustomId('pm_modal_vip_plano_add')
      .setTitle('Adicionar Plano VIP');
    modal.addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('name').setLabel('Nome do Plano').setStyle(TextInputStyle.Short)
          .setRequired(true).setMaxLength(50).setPlaceholder('Ex: VIP Gold'),
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('price').setLabel('Preço').setStyle(TextInputStyle.Short)
          .setRequired(true).setMaxLength(50).setPlaceholder('Ex: R$ 20/mês'),
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('emoji').setLabel('Emoji (opcional)').setStyle(TextInputStyle.Short)
          .setRequired(false).setMaxLength(100).setPlaceholder('Ex: ⭐ ou <:vip:123>'),
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('roleId').setLabel('ID do Cargo VIP (opcional)').setStyle(TextInputStyle.Short)
          .setRequired(false).setMaxLength(25).setPlaceholder('Ex: 123456789012345678'),
      ),
    );
    return interaction.showModal(modal);
  }
}

// ─── Handler: modais pm_modal_* ───────────────────────────────────────────────

export async function handlePainelModuleModal(interaction) {
  await interaction.deferUpdate();

  const { customId } = interaction;
  const guildId = interaction.guildId;

  // ── VIP: salvar novo plano ───────────────────────────────────────────────
  if (customId === 'pm_modal_vip_plano_add') {
    const name   = interaction.fields.getTextInputValue('name').trim();
    const price  = interaction.fields.getTextInputValue('price').trim();
    const emoji  = interaction.fields.getTextInputValue('emoji').trim() || null;
    const roleId = interaction.fields.getTextInputValue('roleId').trim().replace(/[<@&>]/g, '') || null;

    const count = await prisma.vipPlan.count({ where: { guildId } });
    await prisma.vipPlan.create({
      data: { guildId, name, price, emoji, roleId: roleId || null, position: count },
    });

    const cfg  = await getCfgWithPlans(guildId);
    const base = buildVipConfigPayload(cfg, cfg.vipPlans);
    await interaction.message.edit({
      ...base,
      components: [...base.components, voltarRow()],
    });
  }
}

// ─── Handler: botão "Abrir Funções" / "Atualizar" ────────────────────────────

export async function handlePainelFuncoes(interaction) {
  if (!interaction.memberPermissions?.has(0x20n)) {
    return interaction.reply({ content: '❌ Sem permissão.', flags: 64 });
  }
  const cfg = await getCfg(interaction.guildId);
  return interaction.update(buildPainelFuncoes(interaction.guild, cfg));
}

// ─── Handler: botão "← Voltar ao Painel" ─────────────────────────────────────

export async function handlePainelVoltar(interaction) {
  const cfg = await getCfg(interaction.guildId);
  return interaction.update(buildPainelMain(interaction.guild, cfg));
}

// ─── Handler: select de módulo (mantido por compatibilidade) ─────────────────

export async function handlePainelModuloSel(interaction) {
  // Redireciona para o handler de botão simulando o customId
  interaction.customId = `painel_cfg_${interaction.values[0]}`;
  return handlePainelCfgBtn(interaction);
}

// ─── Handlers: mini-config Instagram ─────────────────────────────────────────

export async function handleInstaCfgBtn(interaction) {
  const { customId } = interaction;

  if (customId === 'insta_cfg_desativar') {
    await prisma.guildConfig.upsert({
      where:  { guildId: interaction.guildId },
      create: { guildId: interaction.guildId },
      update: { instaChannel: null },
    });
    return interaction.update(buildInstaConfigPayload(await getCfg(interaction.guildId)));
  }

  if (customId === 'insta_cfg_sem_cor') {
    await prisma.guildConfig.upsert({
      where:  { guildId: interaction.guildId },
      create: { guildId: interaction.guildId },
      update: { instaColor: null },
    });
    return interaction.update(buildInstaConfigPayload(await getCfg(interaction.guildId)));
  }

  const MODAL_MAP = {
    insta_cfg_canal:  { customId: 'insta_cfg_modal_canal',  title: 'Canal do Feed',         label: 'ID do canal',     max: 30, ph: '123456789012345678' },
    insta_cfg_cor:    { customId: 'insta_cfg_modal_cor',    title: 'Cor da barra lateral',  label: 'Hex sem #',       max: 6,  ph: 'E1306C' },
    insta_cfg_emoji:  { customId: 'insta_cfg_modal_emoji',  title: 'Emoji de curtir',       label: 'Emoji',           max: 32, ph: '💜' },
    insta_cfg_handle: { customId: 'insta_cfg_modal_handle', title: '@ do Instagram',        label: '@ do Instagram',  max: 50, ph: 'savage.angels' },
  };

  const def = MODAL_MAP[customId];
  if (!def) return;

  const { ModalBuilder, TextInputBuilder, TextInputStyle } = await import('discord.js');
  const modal = new ModalBuilder().setCustomId(def.customId).setTitle(def.title);
  modal.addComponents(
    new ActionRowBuilder().addComponents(
      new TextInputBuilder()
        .setCustomId('value')
        .setLabel(def.label)
        .setStyle(TextInputStyle.Short)
        .setRequired(false)
        .setMaxLength(def.max)
        .setPlaceholder(def.ph),
    ),
  );
  return interaction.showModal(modal);
}

export async function handleInstaCfgModal(interaction) {
  await interaction.deferUpdate();

  const { customId } = interaction;
  const raw   = interaction.fields.getTextInputValue('value').trim();
  const value = raw || null;
  let   update = {};

  if      (customId === 'insta_cfg_modal_canal')  update = { instaChannel: value ? value.replace(/[<#>]/g, '') : null };
  else if (customId === 'insta_cfg_modal_cor')    update = { instaColor: value ? value.replace(/^#/, '').toUpperCase().slice(0, 6) : null };
  else if (customId === 'insta_cfg_modal_emoji')  update = { instaEmoji: value ?? '💜' };
  else if (customId === 'insta_cfg_modal_handle') update = { instaHandle: value ? value.replace(/^@/, '') : null };

  await prisma.guildConfig.upsert({
    where:  { guildId: interaction.guildId },
    create: { guildId: interaction.guildId, ...update },
    update,
  });

  const cfg = await getCfg(interaction.guildId);
  await interaction.message.edit(buildInstaConfigPayload(cfg));
}
