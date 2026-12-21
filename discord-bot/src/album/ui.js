import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  SeparatorBuilder,
  TextDisplayBuilder,
  MessageFlags,
  StringSelectMenuBuilder,
  PermissionFlagsBits,
} from 'discord.js';
import { store } from './activity.js';
import { collection, dateKey, pages, ranks, covers } from './book.js';
import { albumImage, recapImage, periodName } from './art.js';

const privateReply = { flags: MessageFlags.Ephemeral };
const panelFlags = MessageFlags.IsComponentsV2;
const textBlock = (content) => new TextDisplayBuilder().setContent(content);
const row = (...items) => new ActionRowBuilder().addComponents(...items);
const button = (id, label, primary = false) =>
  new ButtonBuilder()
    .setCustomId(id)
    .setLabel(label)
    .setStyle(primary ? ButtonStyle.Primary : ButtonStyle.Secondary);
const menu = (id, title, items) =>
  row(new StringSelectMenuBuilder().setCustomId(id).setPlaceholder(title).addOptions(items));
const allowedMentions = { parse: [], repliedUser: false };
const busy = new Set();
export function albumRows(book, owner, page) {
  const list = collection(book);
  const id = 'av:' + owner + ':' + page + ':';
  const rows = [
    menu(
      id + 'page',
      'Virar a página',
      pages.map((label, n) => ({
        label,
        value: String(n),
        default: page === n,
        description: list.filter((c) => c.page === n && c.rank).length + ' de 3 figurinhas',
      })),
    ),
  ];
  const unlocked = list
    .filter((c) => c.rank)
    .map((c) => ({
      label: (book.favs.includes(c.id) ? 'Remover • ' : 'Exibir • ') + c.name,
      description: pages[c.page] + ' · ' + ranks[c.rank],
      value: 'f' + c.id,
    }));
  if (book.favs.length) unlocked.push({ label: 'Limpar vitrine', value: 'clear' });
  if (unlocked.length)
    rows.push(menu(id + 'fav', 'Favoritas no perfil (' + book.favs.length + '/3)', unlocked));
  rows.push(
    menu(
      id + 'cover',
      'Capas • ' + book.points + ' moedas do álbum',
      covers.map(([name, cost], i) => ({
        label: name,
        value: 't' + i,
        description:
          i === book.cover
            ? 'Em uso'
            : book.owned.includes(i)
              ? 'Equipar capa'
              : 'Ver compra • ' + cost + ' moedas',
      })),
    ),
  );
  rows.push(
    row(
      button(id + 'month', 'Meu mês', true),
      button(id + 'year', 'Meu ano'),
      button(id + 'info', 'Como funciona'),
    ),
  );
  return rows;
}
export function validPeriod(value, now = dateKey()) {
  return (
    /^\d{4}(-(?:0[1-9]|1[0-2]))?$/.test(value) &&
    (value.length === 4 ? value >= '2026' : value >= '2026-12') &&
    value <= now.slice(0, value.length)
  );
}
export function rangeRows(owner, period) {
  const current = dateKey().slice(0, 7);
  const [y, m] = current.split('-').map(Number);
  const opts = [];
  for (let i = 0; i < 12; i++) {
    const key = new Date(Date.UTC(y, m - 1 - i, 1)).toISOString().slice(0, 7);
    if (key >= '2026-12') opts.push({ label: periodName(key), value: key, default: key === period });
  }
  for (let year = y; year >= Math.max(y - 4, 2026); year--)
    opts.push({ label: 'Ano de ' + year, value: String(year), default: String(year) === period });
  return [
    menu('av:' + owner + ':0:period', 'Escolher outro período', opts),
    row(button('av:' + owner + ':0:back', 'Abrir álbum')),
  ];
}
async function identity(user, member) {
  const url =
    member?.displayAvatarURL?.({ extension: 'png', size: 256 }) ??
    user.displayAvatarURL({ extension: 'png', size: 256 });
  let avatar;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(3500) });
    if (res.ok) avatar = Buffer.from(await res.arrayBuffer());
  } catch {}
  return { name: member?.displayName || user.globalName || user.username, avatar, joined: member?.joinedAt };
}
async function payload(user, member, book, page, period, notice, controls) {
  const person = await identity(user, member);
  const png = period ? await recapImage(book, person, period) : await albumImage(book, person, page);
  const content =
    notice ||
    (period && !Object.keys(book.months).some((k) => k.startsWith(period))
      ? 'Sem atividades registradas neste período. A contagem começou com o lançamento do álbum.'
      : null);
  const name = period ? 'substancy-' + period + '.png' : 'album-' + (page + 1) + '.png';
  const description = period ? 'Retrospectiva de ' + periodName(period) : 'Álbum Vivo • ' + pages[page];
  const gallery = new MediaGalleryBuilder().addItems(
    new MediaGalleryItemBuilder().setURL('attachment://' + name).setDescription(description),
  );
  const panel = new ContainerBuilder()
    .setAccentColor(parseInt(covers[book.cover][3].slice(1), 16))
    .addMediaGalleryComponents(gallery);
  if (content) panel.addTextDisplayComponents(textBlock(content));
  const rows = controls ?? (period ? rangeRows(user.id, period) : albumRows(book, user.id, page));
  panel.addSeparatorComponents(new SeparatorBuilder().setDivider(true));
  panel.addActionRowComponents(...rows);
  return {
    flags: panelFlags,
    allowedMentions,
    attachments: [],
    files: [{ attachment: png, name }],
    components: [panel],
  };
}
const info = [
  '**Álbum Vivo** • Seu progresso é permanente. O resumo mensal e anual usa o horário de Brasília e começa com a estreia do álbum.',
  'Converse nos canais de texto públicos. Mensagens repetidas, comandos e mensagens muito curtas não contam. Intervalo de 30 s, até 120 por dia.',
  'Em call, fique com outra pessoa fora do AFK e com o áudio de saída ligado. Até 180 minutos por dia. Um dia de voz pede 5 minutos.',
  'A equipe confirma eventos, quizzes e ajudas com `/album-registro`. Cada tipo conta uma vez ao dia. Um quiz também vale como evento.',
  'Cada peça rende 25 moedas e cada evolução rende 40, 75, 120 ou 200. A página completa rende 250 e todas as peças raras ou melhores rendem mais 300.',
  'As moedas só compram capas aqui. As estrelas marcam a raridade. As barras mostram a próxima meta. Na retrospectiva, o gráfico usa os totais do período e o selo mostra a maior conquista dele.',
  'Escolha até 3 favoritas para mostrar no /perfil. O álbum e a retrospectiva ficam visíveis no canal.',
].join('\n\n');
async function confirmActivity(guildId, userId, member, kind) {
  if (!member?.user || member.user.bot || member.id === userId)
    return 'Escolha outro membro do servidor que não seja um bot.';
  const { result } = await store.update(guildId, member.id, { time: Date.now(), kind });
  return result
    ? 'Registro confirmado para <@' + member.id + '>.'
    : 'Este tipo já foi confirmado hoje para o membro.';
}
const periodHint = 'Use um ano ou mês desde dezembro de 2026 até hoje, por exemplo 2026 ou 2026-12.';
const permissionHint = 'É preciso ter a permissão Gerenciar Servidor.';
export async function handleAlbumPrefix(message, args, command) {
  const reply = (content) => message.reply({ content, allowedMentions });
  if (!message.guildId) return reply('Abra o álbum dentro do servidor.');
  const { guildId, member, author } = message;
  const key = guildId + ':' + author.id;
  if (busy.has(key)) return reply('Seu cartão está sendo preparado.');
  busy.add(key);
  try {
    if (command === 'album-registro') {
      if (!member?.permissions.has(PermissionFlagsBits.ManageGuild)) return await reply(permissionHint);
      const target = /^<@!?(\d{17,20})>$/.exec(args[0] ?? '')?.[1];
      const kinds = new Map([
        ['evento', 'events'],
        ['quiz', 'quiz'],
        ['ajuda', 'help'],
      ]);
      const kind = kinds.get(args[1]?.toLowerCase());
      if (!target || !kind || args.length !== 2)
        return await reply('Use `S album-registro @membro evento`, com evento, quiz ou ajuda.');
      const other = await message.guild.members.fetch(target).catch(() => null);
      return await reply(await confirmActivity(guildId, author.id, other, kind));
    }
    const period = command === 'retrospectiva' ? args.join(' ') || dateKey().slice(0, 7) : null;
    if (period && !validPeriod(period)) return await reply(periodHint);
    const book = await store.read(guildId, author.id);
    return await message.reply(await payload(author, member, book, 0, period));
  } finally {
    busy.delete(key);
  }
}
export async function handleAlbum(i) {
  if (!i.guildId) return i.reply({ ...privateReply, content: 'Abra o álbum dentro do servidor.' });
  const [prefix, owner, n, action] = i.customId?.split(':') ?? [];
  if (prefix && i.user.id !== owner)
    return i.reply({ ...privateReply, content: 'Use /album para abrir a sua coleção.' });
  const page = Number(action === 'page' ? i.values[0] : (n ?? 0));
  const key = i.guildId + ':' + i.user.id;
  if (action === 'info')
    return i.reply({
      flags: panelFlags | MessageFlags.Ephemeral,
      components: [new ContainerBuilder().setAccentColor(0x955ce9).addTextDisplayComponents(textBlock(info))],
      allowedMentions,
    });
  if (busy.has(key)) return i.reply({ ...privateReply, content: 'Seu cartão está sendo preparado.' });
  busy.add(key);
  try {
    const preview = action === 'cover' || action === 'fav';
    if (action) await i.deferUpdate();
    else if (i.commandName === 'album-registro') {
      await i.deferReply(privateReply);
      if (!i.memberPermissions?.has(PermissionFlagsBits.ManageGuild))
        return await i.editReply(permissionHint);
      const result = await confirmActivity(
        i.guildId,
        i.user.id,
        i.options.getMember('membro'),
        i.options.getString('tipo', true),
      );
      return await i.editReply({ content: result, allowedMentions });
    } else await i.deferReply();
    const now = dateKey();
    let period =
      action === 'period'
        ? i.values[0]
        : action === 'month'
          ? now.slice(0, 7)
          : action === 'year'
            ? now.slice(0, 4)
            : null;
    if (i.commandName === 'retrospectiva') period = i.options.getString('periodo')?.trim() || now.slice(0, 7);
    if (period && !validPeriod(period)) return await i.editReply(periodHint);
    let book = await store.read(i.guildId, i.user.id),
      notice = null;
    if (preview) {
      const choice = i.values[0];
      const idx = Number(choice.slice(1));
      if (action === 'cover' && !book.owned.includes(idx)) {
        const [name, cost] = covers[idx];
        if (book.points < cost)
          return await i.followUp({
            ...privateReply,
            content: 'A capa ' + name + ' custa ' + cost + ' moedas. Você tem ' + book.points + '.',
          });
        const p = await payload(
          i.user,
          i.member,
          { ...book, cover: idx },
          page,
          null,
          'Comprar a capa **' + name + '** por **' + cost + ' moedas do álbum**?',
          [
            row(
              button('av:' + owner + ':' + page + ':buy' + idx, 'Comprar e equipar', true),
              button('av:' + owner + ':' + page + ':back', 'Cancelar'),
            ),
          ],
        );
        return await i.editReply(p);
      }
      const change = await store.update(i.guildId, i.user.id, { choice });
      book = change.book;
      notice = change.result;
    } else if (action?.startsWith('buy')) {
      const change = await store.update(i.guildId, i.user.id, { choice: 't' + action.slice(3) });
      book = change.book;
      notice = change.result;
    }
    await i.editReply(await payload(i.user, i.member, book, page, period, notice));
  } catch (e) {
    console.warn('[ALBUM] interface', e.code ?? e.name);
    const content = 'Não consegui abrir o álbum agora. Tente novamente em instantes.';
    if (i.deferred && !action && !i.replied) await i.editReply({ content }).catch(() => {});
    else if (i.deferred || i.replied) await i.followUp({ ...privateReply, content }).catch(() => {});
    else await i.reply({ ...privateReply, content }).catch(() => {});
  } finally {
    busy.delete(key);
  }
}
