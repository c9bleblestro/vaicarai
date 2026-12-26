import { MessageFlags, PermissionFlagsBits as P, SlashCommandBuilder } from 'discord.js';
import {
  colorsPanel,
  rulesPanel,
  rulesText,
  text,
  tones,
  decorateRules,
  defaultFooter,
  PanelError,
  ensure,
  readPanel,
} from '../../utils/templatePanels.js';
import { editor, preview, change, attachArt } from '../../utils/templateEditor.js';

const drafts = new Map(),
  busy = new Set();
const privateFlags = { flags: MessageFlags.Ephemeral };
const notice = (i, content) => i.reply({ ...privateFlags, content, allowedMentions: { parse: [] } });
const finished = (message) => ({
  components: [text(message)],
  flags: MessageFlags.IsComponentsV2,
  attachments: [],
  allowedMentions: { parse: [] },
});
const permitted = (i, colors) =>
  i.memberPermissions?.has(P.ManageMessages) && (!colors || i.memberPermissions.has(P.ManageRoles));
function checkAccess(i, colors, editing) {
  ensure(permitted(i, colors), 'Você precisa de Gerenciar Mensagens e, para cores, Gerenciar Cargos.');
  ensure(
    i.channel?.isSendable() &&
      i.appPermissions?.has([
        P.AttachFiles,
        P.ViewChannel,
        i.channel.isThread() ? P.SendMessagesInThreads : P.SendMessages,
      ]),
    'O bot precisa poder ver o canal, enviar mensagens e anexar arquivos.',
  );
  ensure(
    !editing || i.appPermissions.has(P.ReadMessageHistory),
    'O bot precisa de Ler histórico de mensagens.',
  );
  ensure(!colors || i.guild.members.me?.permissions.has(P.ManageRoles), 'O bot precisa de Gerenciar Cargos.');
}
export function cosmetic(guild, role, slot) {
  return Boolean(
    role &&
      (slot === undefined || tones[slot]?.name === role.name) &&
      role.editable &&
      !role.managed &&
      role.id !== guild.id &&
      role.permissions.bitfield === 0n &&
      !guild.channels.cache.some((c) => c.permissionOverwrites?.cache.has(role.id)),
  );
}
function checkRole(i, role) {
  ensure(
    cosmetic(i.guild, role) &&
      (i.guild.ownerId === i.user.id || i.member.roles.highest.comparePositionTo(role) > 0),
    'Escolha um cargo de cor abaixo de você e do bot, sem permissões ou regras de canal.',
  );
  return { id: role.id, name: role.name };
}
async function initialPalette(i) {
  const roles = await i.guild.roles.fetch();
  return tones.map(({ name, color }) => {
    const matches = roles.filter((r) => r.name === name);
    const r = matches.first();
    if (!r) return { name, color };
    return { name, id: r.id, conflict: matches.size !== 1 };
  });
}

async function findMessage(i) {
  const input = i.options.getString('mensagem')?.trim();
  let target, panel;
  if (input) {
    const link =
      /^https:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/channels\/(\d+)\/(\d+)\/(\d+)\/?(?:\?[^ ]*)?$/.exec(
        input,
      );
    if (link)
      ensure(
        link[1] === i.guildId && link[2] === i.channelId,
        'Abra /templates editar no mesmo canal do painel.',
      );
    const id = link?.[3] ?? input;
    ensure(/^\d{15,22}$/.test(id), 'Cole o link da mensagem ou o ID do painel.');
    target = await i.channel.messages.fetch({ message: id, force: true }).catch(() => null);
    panel = readPanel(target, i.client.user.id);
  } else {
    const messages = await i.channel.messages.fetch({ limit: 100 });
    for (const m of messages.values()) {
      panel = readPanel(m, i.client.user.id);
      if (panel) {
        target = m;
        break;
      }
    }
  }
  ensure(
    panel,
    'Não achei um painel de /templates neste canal. Use /templates editar com o link da mensagem original do bot.',
  );
  checkAccess(i, panel.colors, true);
  return { ...panel, target: target.id, version: target.editedTimestamp ?? null };
}
async function currentMessage(i, d) {
  if (!d.target) return null;
  const msg = await i.channel.messages.fetch({ message: d.target, force: true }).catch(() => null);
  ensure(
    msg &&
      readPanel(msg, i.client.user.id)?.colors === d.colors &&
      (msg.editedTimestamp ?? null) === d.version,
    'A mensagem mudou ou foi removida. Abra /templates editar novamente para usar a última versão.',
  );
  return msg;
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
      s.setName('cores').setDescription('Painel de cargos de cor com botões personalizáveis'),
    )
    .addSubcommand((s) =>
      s
        .setName('editar')
        .setDescription('Editar um painel já publicado neste canal')
        .addStringOption((o) =>
          o
            .setName('mensagem')
            .setDescription('Link ou ID da mensagem. Em branco, usa o painel mais recente do canal.')
            .setRequired(false),
        ),
    ),
  async execute(i) {
    if (!i.inCachedGuild()) return notice(i, 'Abra o painel no servidor.');
    const mode = i.options.getSubcommand();
    await i.deferReply(privateFlags);
    try {
      checkAccess(i, mode === 'cores', mode === 'editar');
      const d = {
        id: i.id,
        userId: i.user.id,
        guildId: i.guildId,
        channelId: i.channelId,
        colors: mode === 'cores',
        slots: [],
      };
      if (mode === 'editar') Object.assign(d, await findMessage(i));
      else if (d.colors)
        Object.assign(d, {
          slots: await initialPalette(i),
          border: 0x28282c,
          bottom: null,
          heading: '',
          footer: '',
        });
      else
        Object.assign(
          d,
          decorateRules({
            owner: 'Owner',
            rules: rulesText,
            date: i.guild.createdAt
              .toLocaleDateString('en-US', {
                timeZone: 'UTC',
                month: '2-digit',
                day: '2-digit',
                year: '2-digit',
              })
              .replaceAll('/', '.'),
          }),
          { footer: defaultFooter },
        );
      drafts.set(d.id, d);
      setTimeout(() => drafts.delete(d.id), 12 * 60 * 1000).unref();
      await i.editReply(preview(d, i.guild));
    } catch (e) {
      drafts.delete(i.id);
      if (!(e instanceof PanelError)) console.error('[templates] prévia', e.code ?? e.name);
      return i.editReply({
        content:
          e instanceof PanelError
            ? e.message
            : 'Não consegui abrir a prévia. Confira as permissões e as imagens.',
      });
    }
  },
};

async function materializeRoles(i, d) {
  const roles = await i.guild.roles.fetch();
  const missing = [];
  for (const slot of d.slots) {
    if (slot.id) {
      ensure(!slot.conflict, 'Há cargos com nomes repetidos. Escolha o cargo correto pelo menu.');
      checkRole(i, roles.get(slot.id));
    } else {
      ensure(
        !d.target && tones.some((t) => t.name === slot.name && t.color === slot.color),
        'Selecione um cargo existente.',
      );
      ensure(
        !roles.some((r) => r.name === slot.name),
        'Já existe um cargo com o nome ' + slot.name + '. Selecione-o no menu.',
      );
      missing.push(slot);
    }
  }
  for (const slot of missing) {
    const r = await i.guild.roles.create({
      name: slot.name,
      colors: { primaryColor: slot.color },
      permissions: [],
      mentionable: false,
      hoist: false,
      reason: 'Painel de cores autorizado por ' + i.user.id,
    });
    slot.id = r.id;
  }
}

async function publish(i, d) {
  const key = 'publish:' + d.guildId + ':' + d.colors;
  if (busy.has(key)) return notice(i, 'Aguarde a alteração em andamento.');
  busy.add(key);
  let posted;
  try {
    await i.deferUpdate();
    checkAccess(i, d.colors, !!d.target);
    const data = await attachArt(d);
    if (d.colors) await materializeRoles(i, d);
    const panel = d.colors ? colorsPanel(data, false) : rulesPanel(data);
    const target = await currentMessage(i, d);
    posted = target
      ? await target.edit({ ...panel, attachments: [] })
      : await i.channel.send({ ...panel, nonce: d.id, enforceNonce: true });
    drafts.delete(d.id);
    await i.editReply(
      finished('✦ [Painel ' + (target ? 'atualizado' : 'publicado') + '](' + posted.url + ')'),
    );
  } catch (e) {
    if (!(e instanceof PanelError)) console.error('[templates] salvar', e.code ?? e.name);
    if (posted) return;
    const message =
      e instanceof PanelError
        ? e.message
        : 'Não consegui salvar. Confira o canal, as imagens e as permissões antes de tentar de novo.';
    if (!i.deferred) return notice(i, message);
    await i.followUp({ ...privateFlags, content: message, allowedMentions: { parse: [] } });
  } finally {
    busy.delete(key);
  }
}
async function toggle(i, id) {
  const key = i.guildId + ':' + i.user.id;
  if (busy.has(key)) return notice(i, 'Aguarde a troca anterior.');
  busy.add(key);
  try {
    await i.deferReply(privateFlags);
    const roles = await i.guild.roles.fetch();
    const selected = roles.get(id);
    if (
      !i.message.components.some((row) => row.components?.some((b) => b.customId === i.customId)) ||
      !cosmetic(i.guild, selected)
    )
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
            cosmetic(i.guild, roles.get(match[2]))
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
  const [, action, id, extra] = i.customId.split(':');
  if (action === 'tone' && i.isButton() && i.message.author.id === i.client.user.id && /^[0-8]$/.test(id))
    return toggle(i, extra);
  const d = drafts.get(id);
  if (!d || d.userId !== i.user.id || d.guildId !== i.guildId || d.channelId !== i.channelId)
    return notice(i, 'Prévia expirada. Abra /templates novamente.');
  const lock = 'draft:' + id;
  if (busy.has(lock)) return notice(i, 'Aguarde a atualização da prévia.');
  busy.add(lock);
  try {
    if (action === 'cancel') {
      drafts.delete(id);
      return await i.update(finished('Prévia cancelada. Nenhuma mensagem foi alterada.'));
    }
    checkAccess(i, d.colors, !!d.target);
    if (action === 'publish' && i.isButton()) return await publish(i, d);
    if (['edit', 'layout', 'media', 'pick'].includes(action))
      return await i.showModal(editor(d, action, i.values?.[0], i.guild));
    if (i.isModalSubmit()) {
      const updated = change(d, action, extra, i.fields, (role) => checkRole(i, role));
      await i.update(preview(updated, i.guild));
      drafts.set(id, updated);
      return;
    }
    return notice(i, 'Abra uma nova prévia com /templates.');
  } catch (e) {
    if (!(e instanceof PanelError)) console.error('[templates] editor', e.code ?? e.name);
    if (!i.deferred && !i.replied)
      return notice(
        i,
        e instanceof PanelError
          ? e.message
          : 'Confira os campos e tente de novo. O painel original não foi alterado.',
      );
  } finally {
    busy.delete(lock);
  }
}
