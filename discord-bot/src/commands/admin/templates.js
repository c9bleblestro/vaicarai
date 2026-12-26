import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits as P,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import { colorsPanel, rulesPanel, rulesText, text, tones } from '../../utils/templatePanels.js';

const drafts = new Map();
const busy = new Set();
const privateFlags = { flags: MessageFlags.Ephemeral };
const notice = (i, content) => i.reply({ ...privateFlags, content, allowedMentions: { parse: [] } });
const button = (id, label, style) =>
  new ButtonBuilder()
    .setCustomId('tpl444:' + id)
    .setLabel(label)
    .setStyle(style);
const finished = (message) => ({
  components: [text(message)],
  flags: MessageFlags.IsComponentsV2,
  attachments: [],
  allowedMentions: { parse: [] },
});
const permitted = (i, colors) =>
  i.memberPermissions?.has(P.ManageMessages) && (!colors || i.memberPermissions.has(P.ManageRoles));
const cannotSend = (i, colors) => {
  if (
    !i.channel?.isSendable() ||
    !i.appPermissions?.has([
      P.AttachFiles,
      P.ViewChannel,
      i.channel.isThread() ? P.SendMessagesInThreads : P.SendMessages,
    ])
  )
    return 'O bot precisa poder ver o canal, enviar mensagens e anexar arquivos.';
  if (colors && !i.guild.members.me?.permissions.has(P.ManageRoles))
    return 'O bot precisa da permissão Gerenciar Cargos.';
  return null;
};

export function cosmetic(guild, role, slot) {
  return Boolean(
    role &&
      tones[slot] &&
      role.name === tones[slot].name &&
      role.editable &&
      !role.managed &&
      role.id !== guild.id &&
      role.permissions.bitfield === 0n &&
      !guild.channels.cache.some((c) => c.permissionOverwrites?.cache.has(role.id)),
  );
}

class PanelError extends Error {}
async function findPalette(i) {
  const roles = await i.guild.roles.fetch();
  return tones.map(({ name }, slot) => {
    const matches = roles.filter((r) => r.name === name);
    if (!matches.size) return null;
    const role = matches.first();
    if (
      matches.size !== 1 ||
      !cosmetic(i.guild, role, slot) ||
      (i.guild.ownerId !== i.user.id && i.member.roles.highest.comparePositionTo(role) <= 0)
    ) {
      throw new PanelError(
        'Confira o cargo **' +
          name +
          '**. Use um único cargo por nome, sem permissões ou regras de canal, abaixo de você e do bot.',
      );
    }
    return role;
  });
}

function preview(d) {
  const panel = d.colors ? colorsPanel(d.roles, true) : rulesPanel(d);
  const count = d.roles.filter((r) => !r).length;
  const controls = new ActionRowBuilder();
  if (!d.colors) controls.addComponents(button('edit:' + d.id, 'Editar textos', ButtonStyle.Secondary));
  controls.addComponents(
    button('publish:' + d.id, count ? 'Criar ' + count + ' e publicar' : 'Publicar', ButtonStyle.Success),
    button('cancel:' + d.id, 'Cancelar', ButtonStyle.Secondary),
  );
  const note = d.colors
    ? 'As estrelas seguem a ordem dos tons. Cargos existentes: ' +
      (9 - count) +
      '. Novos cargos sem permissões: ' +
      count +
      '.'
    : 'Confira o nome, a data e as regras antes de publicar.';
  panel.components.push(text('-# Prévia privada • <#' + d.channelId + '> • 12 min\n-# ' + note), controls);
  return { ...panel, attachments: [] };
}

function editor(d) {
  const modal = new ModalBuilder().setTitle('Editar regras').setCustomId('tpl444:save:' + d.id);
  for (const [key, label, max] of [
    ['owner', 'Título ou nome do dono', 32],
    ['date', 'Data', 18],
    ['rules', 'Regras • uma por linha', 1200],
  ]) {
    modal.addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId(key)
          .setLabel(label)
          .setRequired(true)
          .setStyle(key === 'rules' ? TextInputStyle.Paragraph : TextInputStyle.Short)
          .setMaxLength(max)
          .setValue(d[key]),
      ),
    );
  }
  return modal;
}

export default {
  name: 'templates',
  data: new SlashCommandBuilder()
    .setName('templates')
    .setDescription('Painéis de regras e cores com prévia privada')
    .setDefaultMemberPermissions(P.ManageMessages)
    .setDMPermission(false)
    .addSubcommand((s) =>
      s.setName('regras').setDescription('Regras com banner, divisória e textos editáveis'),
    )
    .addSubcommand((s) =>
      s.setName('cores').setDescription('Nove cores com botões ✦ • requer Gerenciar Cargos'),
    ),
  async execute(i) {
    const colors = i.options.getSubcommand() === 'cores';
    if (!i.inCachedGuild() || !permitted(i, colors))
      return notice(i, 'Você precisa de Gerenciar Mensagens e, para cores, Gerenciar Cargos.');
    const issue = cannotSend(i, colors);
    if (issue) return notice(i, issue);
    await i.deferReply(privateFlags);
    try {
      const d = {
        id: i.id,
        userId: i.user.id,
        guildId: i.guildId,
        channelId: i.channelId,
        colors,
        roles: colors ? await findPalette(i) : [],
        owner: 'Owner',
        rules: rulesText,
        date: i.guild.createdAt
          .toLocaleDateString('en-US', { timeZone: 'UTC', month: '2-digit', day: '2-digit', year: '2-digit' })
          .replaceAll('/', '.'),
      };
      drafts.set(d.id, d);
      setTimeout(() => drafts.delete(d.id), 12 * 60 * 1000).unref();
      await i.editReply(preview(d));
    } catch (e) {
      drafts.delete(i.id);
      if (!(e instanceof PanelError)) console.error('[templates] prévia', e.code ?? e.name);
      return i.editReply({
        content:
          e instanceof PanelError
            ? e.message
            : 'Não foi possível preparar a prévia. Confira as permissões do bot.',
      });
    }
  },
};

async function publish(i, d) {
  const issue = cannotSend(i, d.colors);
  if (issue) return notice(i, issue);
  const key = 'publish:' + d.guildId + ':' + d.colors;
  if (busy.has(key)) return notice(i, 'Aguarde a publicação em andamento.');
  busy.add(key);
  drafts.delete(d.id);
  let posted,
    created = 0;
  try {
    await i.deferUpdate();
    let panel;
    if (d.colors) {
      const roles = await findPalette(i);
      if (roles.some((r, k) => r?.id !== d.roles[k]?.id))
        throw new PanelError('Os cargos mudaram. Confira uma nova prévia com /templates cores.');
      for (const [slot, tone] of tones.entries()) {
        if (roles[slot]) continue;
        roles[slot] = await i.guild.roles.create({
          name: tone.name,
          colors: { primaryColor: tone.color },
          permissions: [],
          mentionable: false,
          hoist: false,
          reason: 'Painel de cores autorizado por ' + i.user.id,
        });
        created++;
      }
      panel = colorsPanel(roles, false);
    } else panel = rulesPanel(d);
    posted = await i.channel.send({ ...panel, nonce: d.id, enforceNonce: true });
    await i.editReply(finished('✦ [Painel publicado](' + posted.url + ')'));
  } catch (e) {
    if (!(e instanceof PanelError)) console.error('[templates] publicar', e.code ?? e.name);
    if (posted) return;
    const message =
      e instanceof PanelError
        ? e.message
        : 'Confira o canal e as permissões antes de repetir /templates. Cargos criados nesta tentativa: ' +
          created +
          '.';
    if (!i.deferred) return notice(i, message);
    await i.editReply(finished(message));
  } finally {
    busy.delete(key);
  }
}

async function toggle(i, slot, id) {
  const key = i.guildId + ':' + i.user.id;
  if (busy.has(key)) return notice(i, 'Aguarde a troca anterior.');
  busy.add(key);
  try {
    await i.deferReply(privateFlags);
    const roles = await i.guild.roles.fetch();
    const selected = roles.get(id);
    if (!cosmetic(i.guild, selected, slot))
      return await i.editReply('Cor indisponível. Peça à equipe para conferir o cargo e a hierarquia.');
    const member = await i.guild.members.fetch({ user: i.user.id, force: true });
    const remove = member.roles.cache.has(id);
    if (remove) {
      await member.roles.remove(id);
    } else {
      // Restrict swaps to the exact cosmetic IDs displayed on this message.
      const old = [];
      for (const row of i.message.components)
        for (const btn of row.components ?? []) {
          const match = /^tpl444:tone:([0-8]):(\d+)$/.exec(btn.customId ?? '');
          if (
            match &&
            match[2] !== id &&
            member.roles.cache.has(match[2]) &&
            cosmetic(i.guild, roles.get(match[2]), Number(match[1]))
          )
            old.push(match[2]);
        }
      await member.roles.add(id);
      for (const oldId of old) await member.roles.remove(oldId);
    }
    await i.editReply('✦ **' + selected.name + '** ' + (remove ? 'removida.' : 'aplicada.'));
  } catch (e) {
    console.error('[templates] cor', e.code ?? e.name);
    if (i.deferred)
      await i.editReply('Não consegui concluir a troca. Confira seus cargos e tente novamente.');
  } finally {
    busy.delete(key);
  }
}

export async function handleTemplate(i) {
  if (!i.inCachedGuild()) return notice(i, 'Abra o painel no servidor.');
  const [, action, id, roleId] = i.customId.split(':');
  if (action === 'tone' && i.isButton() && i.message.author.id === i.client.user.id)
    return toggle(i, Number(id), roleId);
  const d = drafts.get(id);
  if (!d || d.userId !== i.user.id || d.guildId !== i.guildId || d.channelId !== i.channelId)
    return notice(i, 'Prévia expirada. Abra /templates novamente.');
  if (action === 'cancel') {
    drafts.delete(id);
    return i.update(finished('Prévia cancelada. Nada foi publicado.'));
  }
  if (!permitted(i, d.colors)) return notice(i, 'Você não tem permissão para publicar este painel.');
  if (action === 'publish' && i.isButton()) return publish(i, d);
  if (action === 'edit' && !d.colors) return i.showModal(editor(d));
  if (action === 'save' && !d.colors && i.isModalSubmit()) {
    const values = ['owner', 'date', 'rules'].map((k) => i.fields.getTextInputValue(k).trim());
    if (values.some((v) => !v) || values[2].split('\n').length > 15)
      return notice(i, 'Preencha todos os campos e use até 15 linhas de regras.');
    [d.owner, d.date, d.rules] = values;
    return i.update(preview(d));
  }
  return notice(i, 'Abra uma nova prévia com /templates.');
}
