import { EmbedBuilder, MessageFlags, escapeMarkdown } from 'discord.js';

export const SECURITY_ID = '1543135631587151906';
export const TELL_NOTICE =
  'O anonimato vale apenas no canal. Ao confirmar, você autoriza o envio do seu nome de usuário, ID, texto e marcações por DM a <@' +
  SECURITY_ID +
  '> (' +
  SECURITY_ID +
  ').';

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
  let dm, embed;
  try {
    const member = await interaction.guild.members.fetch({ user: SECURITY_ID, force: true });
    if (member?.id !== SECURITY_ID || member.user.bot) throw new Error('Recipient unavailable');
    embed = receipt(interaction, draft, anonymous);
    dm = await member.user.send({ embeds: [embed], allowedMentions: quiet });
  } catch (err) {
    console.warn('[TELLONYM] Cópia indisponível', err?.code ?? err?.name);
    return 'Não publiquei a mensagem. Não consegui confirmar a entrega da DM de moderação. Avise a equipe para verificar as DMs.';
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
    await dm.edit({ embeds: [final], allowedMentions: quiet });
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
