import {
  ChannelType,
  OverwriteType,
  PermissionFlagsBits as P,
  EmbedBuilder,
  MessageFlags,
  escapeMarkdown,
} from 'discord.js';

export const MOD_CHANNEL_ID = '1502947280968482859';
export const TELL_NOTICE =
  'Seu nome pode ficar oculto na publicação. Mesmo assim, ao confirmar, você autoriza que a equipe com acesso ao canal privado de moderação (' +
  MOD_CHANNEL_ID +
  ') veja seu nome de usuário, ID, mensagem e marcações.';

const staffPermissions = [
  P.ManageMessages,
  P.ModerateMembers,
  P.KickMembers,
  P.BanMembers,
  P.ManageGuild,
];

function requireAccess(ok, code) {
  if (!ok) throw Object.assign(new Error('Tellonym channel unavailable'), { code });
}

// Check each explicit ViewChannel allow, including uncached members. A private
// channel may still grant access to a general member role. Never redirect to DM.
async function moderationChannel(interaction) {
  const { guild, guildId } = interaction;
  const channel = await guild.channels.fetch(MOD_CHANNEL_ID, { force: true });
  requireAccess(
    channel?.id === MOD_CHANNEL_ID &&
      channel.guildId === guildId &&
      channel.type === ChannelType.GuildText,
    'CHANNEL_INVALID',
  );
  const everyone = guild.roles.everyone;
  requireAccess(
    !channel.permissionsFor(everyone)?.has(P.ViewChannel) &&
      channel.permissionOverwrites.cache.get(guildId)?.deny.has(P.ViewChannel, false),
    'CHANNEL_PUBLIC',
  );
  const me = guild.members.me;
  requireAccess(
    me && channel.permissionsFor(me)?.has([P.ViewChannel, P.SendMessages, P.EmbedLinks]),
    'BOT_PERMISSIONS',
  );
  for (const overwrite of channel.permissionOverwrites.cache.values()) {
    if (!overwrite.allow.has(P.ViewChannel, false) || overwrite.id === me.id) continue;
    const grantee =
      overwrite.type === OverwriteType.Role
        ? guild.roles.cache.get(overwrite.id)
        : await guild.members.fetch({ user: overwrite.id, force: true });
    requireAccess(
      grantee && (grantee.id === guild.ownerId || grantee.permissions.any(staffPermissions)),
      'NON_STAFF_ACCESS',
    );
  }
  return channel;
}

const pending = new Map();
const lifetime = 5 * 60_000;

// Keep the preview immutable and scoped to this particular modal submission.
export function prepareTell(interaction, message, targets, anonymousOnly = false) {
  const token = interaction.id;
  const draft = Object.freeze({
    token,
    user: interaction.user.id,
    guild: interaction.guildId,
    channel: interaction.channelId,
    message,
    targets,
    anonymousOnly,
    expires: Date.now() + lifetime,
  });
  pending.set(token, draft);
  setTimeout(() => pending.delete(token), lifetime).unref();
  return draft;
}

export function consumeTell(interaction, token, mode) {
  const draft = pending.get(token);
  if (
    !draft ||
    !['anon', 'public', 'cancel'].includes(mode) ||
    draft.expires <= Date.now() ||
    draft.user !== interaction.user.id ||
    draft.channel !== interaction.channelId ||
    draft.guild !== interaction.guildId ||
    (draft.anonymousOnly && mode === 'public')
  )
    return null;
  pending.delete(token);
  return draft;
}

const quiet = { parse: [], repliedUser: false };
const safe = (value) => escapeMarkdown(String(value)).replaceAll('@', '@\u200b');

function receipt(interaction, draft, anonymous) {
  const { user, guild } = interaction;
  return new EmbedBuilder()
    .setColor(0x9e8df3)
    .setTitle('Tellonym · Registro de moderação')
    .setAuthor({
      name: '@' + user.username,
      iconURL: user.displayAvatarURL({ extension: 'png', size: 64 }),
    })
    .setDescription('**Mensagem**\n' + safe(draft.message))
    .addFields(
      { name: 'Remetente', value: '<@' + user.id + '> · `' + user.id + '`' },
      { name: 'Visibilidade no canal', value: anonymous ? 'Anônimo' : 'Identificado', inline: true },
      { name: 'Servidor', value: safe(guild.name), inline: true },
      { name: 'Para', value: draft.targets || 'Comunidade' },
    )
    .setTimestamp()
    .setFooter({ text: 'Cópia privada · publicação pendente' });
}

// A private receipt is required before any public send. Do not retry an ambiguous
// channel send with a second payload or expose the receipt in a public fallback.
export async function deliverTell(interaction, draft, mode, publish) {
  const anonymous = mode === 'anon';
  if (
    !['anon', 'public'].includes(mode) ||
    (draft.anonymousOnly && !anonymous) ||
    draft.user !== interaction.user.id ||
    draft.guild !== interaction.guildId ||
    draft.channel !== interaction.channelId
  )
    throw new Error('Invalid Tellonym confirmation');
  let record, embed;
  try {
    const channel = await moderationChannel(interaction);
    embed = receipt(interaction, draft, anonymous);
    record = await channel.send({ embeds: [embed], allowedMentions: quiet });
  } catch (err) {
    console.warn('[TELLONYM] Cópia indisponível', err?.code ?? err?.name);
    const reason =
      {
        CHANNEL_PUBLIC: 'O canal de moderação está visível para todos.',
        NON_STAFF_ACCESS: 'Há acesso sem permissão de moderação.',
        BOT_PERMISSIONS: 'O bot precisa ver o canal, enviar mensagens e inserir links.',
      }[err?.code] ?? 'Não consegui confirmar a entrega ao canal privado de moderação.';
    return 'Não publiquei a mensagem. ' + reason + ' Avise a equipe do servidor.';
  }

  let sent;
  try {
    sent = await publish({ message: draft.message, targets: draft.targets, anonymous });
  } catch (err) {
    console.warn('[TELLONYM] Publicação não confirmada', err?.code ?? err?.name);
  }
  try {
    const final = EmbedBuilder.from(embed).setFooter({
      text: sent ? 'Cópia privada · publicada' : 'Cópia privada · publicação não confirmada',
    });
    if (sent?.url) final.setURL(sent.url);
    await record.edit({ embeds: [final], allowedMentions: quiet });
  } catch (err) {
    console.warn('[TELLONYM] Falha ao atualizar recibo', err?.code ?? err?.name);
  }
  return sent
    ? '✅ Mensagem publicada. A cópia foi entregue à moderação.'
    : 'A moderação recebeu sua mensagem, mas a publicação não foi confirmada. Confira o canal antes de reenviar.';
}

export async function confirmTell(interaction, publish) {
  const [, mode, token] = interaction.customId.split(':');
  const draft = consumeTell(interaction, token, mode);
  if (!draft)
    return interaction.reply({
      content: 'Esta prévia expirou ou já foi utilizada. Abra o formulário novamente.',
      flags: MessageFlags.Ephemeral,
    });
  await interaction.deferUpdate();
  const text =
    mode === 'cancel'
      ? 'Envio cancelado. Nenhuma mensagem foi enviada.'
      : await deliverTell(interaction, draft, mode, publish);
  return interaction.editReply({
    components: [{ type: 10, content: text }],
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: quiet,
  });
}
// Neither the image nor the fallback embed should see the private receipt.
export function publicIdentity(interaction, anonymous) {
  if (anonymous)
    return {
      isAnon: true,
      authorName: 'Anônimo',
      authorSub: '🕵️ anônimo',
      avatarUrl: 'https://cdn.discordapp.com/embed/avatars/1.png',
    };
  return {
    isAnon: false,
    authorName: interaction.member?.displayName ?? interaction.user.username,
    authorSub: '@' + interaction.user.username,
    avatarUrl: interaction.user.displayAvatarURL({ extension: 'png', size: 64 }),
  };
}

// Read-only startup diagnostic. A failure here must not prevent the bot starting.
export async function checkTellonymChannel(client) {
  try {
    const guild = client.channels.cache.get(MOD_CHANNEL_ID)?.guild;
    requireAccess(guild, 'CHANNEL_NOT_VISIBLE');
    await moderationChannel({ guild, guildId: guild.id });
    console.info('[TELLONYM] Canal de moderação verificado');
    return true;
  } catch (err) {
    console.warn('[TELLONYM] Verifique as permissões do canal de moderação', err?.code ?? err?.name);
    return false;
  }
}
