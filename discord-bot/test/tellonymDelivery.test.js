import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MessageFlags,
  PermissionsBitField,
  PermissionFlagsBits as P,
  ChannelType,
  OverwriteType,
} from 'discord.js';
import {
  prepareTell,
  checkTellonymChannel,
  confirmTell,
  MOD_CHANNEL_ID,
  publicIdentity,
} from '../src/utils/tellonymDelivery.js';
import {
  buildTellonymPanelV2,
  buildTellonymIdentityPanelV2,
  buildTellonymComposerPanelV2,
} from '../src/utils/configPanels.js';

let seq = 0;
function fixture({ blocked = false, absent = false, failedPost = false } = {}) {
  const log = [],
    responses = [],
    receipts = [];
  const sender = {
    username: 'pessoa',
    id: '111111111111111111',
    displayAvatarURL: () => 'https://cdn.discordapp.com/embed/avatars/1.png',
  };
  const flags = (...values) => new PermissionsBitField(values);
  const overwrites = new Map([['guild', { id: 'guild', allow: flags(), deny: flags(P.ViewChannel) }]]);
  const moderator = {
    id: '1502947280968482859',
    guildId: 'guild',
    type: ChannelType.GuildText,
    permissionOverwrites: { cache: overwrites },
    permissionsFor: (subject) =>
      subject.id === 'bot' ? flags(P.ViewChannel, P.SendMessages, P.EmbedLinks) : flags(),
    async send(payload) {
      log.push('log');
      if (blocked) throw Object.assign(new Error('Envio bloqueado'), { code: 50013 });
      receipts.push(payload.embeds[0].toJSON());
      assert.deepEqual(payload.allowedMentions.parse, []);
      return { edit: async (p) => receipts.push(p.embeds[0].toJSON()) };
    },
  };
  const interaction = {
    id: String(++seq),
    user: sender,
    guildId: 'guild',
    channelId: 'chan',
    guild: {
      name: 'Servidor',
      ownerId: 'owner',
      roles: {
        everyone: { id: 'guild' },
      },
      members: {
        me: { id: 'bot' },
      },
      channels: {
        fetch: async (id, options) => {
          assert.equal(id, '1502947280968482859');
          assert.ok(options.force);
          if (absent) throw new Error('Missing channel');
          return moderator;
        },
      },
    },
    deferUpdate: async () => {},
    reply: async (p) => responses.push(p.content),
    editReply: async (p) => responses.push(p.components[0].content),
  };
  const publish = async (payload) => {
    log.push('public');
    if (failedPost) throw new Error('channel');
    return { url: 'https://discord.com/channels/1/2/3' };
  };
  return {
    interaction,
    channel: moderator,
    overwrites,
    grant: (id, type) => overwrites.set(id, { id, type, allow: flags(P.ViewChannel), deny: flags() }),
    log,
    receipts,
    responses,
    send: (mode, patch = {}, fn = publish) =>
      confirmTell(
        { ...interaction, customId: 'tellonym_confirm:' + mode + ':' + interaction.id, ...patch },
        fn,
      ),
  };
}

for (const [mode, targets, legacy] of [
  ['anon', '<@123456789012345678>', false],
  ['public', '<@123456789012345678>', false],
  ['anon', null, true],
  ['anon', '@contato', true],
]) {
  test('confirmação e recibo • ' + mode + ' • ' + targets, async () => {
    const f = fixture(),
      msg = 'a'.repeat(1000);
    const draft = prepareTell(f.interaction, msg, targets, legacy);
    const preview = buildTellonymIdentityPanelV2(draft);
    assert.ok(preview.flags & MessageFlags.Ephemeral);
    const data = JSON.stringify(preview.components);
    assert.ok(data.includes(MOD_CHANNEL_ID) && data.includes(msg) && data.includes('Cancelar'));
    assert.match(data, /todos com acesso ao canal privado de registros/);
    assert.match(data, /inclusive membros sem cargo de moderação/);
    assert.match(data, /nome de usuário, ID, mensagem e marcações/);
    assert.equal(data.includes('public:'), !legacy);
    assert.deepEqual(f.log, []);
    await f.send(mode, {}, async (payload) => {
      assert.deepEqual(payload, { message: msg, targets, anonymous: mode === 'anon' });
      f.log.push('public');
      return { url: 'https://discord.com/channels/1/2/3' };
    });
    assert.deepEqual(f.log, ['log', 'public']);
    assert.equal(f.receipts.length, 2);
    assert.ok(f.receipts[0].description.includes(msg));
    assert.ok(JSON.stringify(f.receipts[0]).includes(f.interaction.user.id));
    assert.equal(f.receipts[0].author.name, '@pessoa');
    assert.ok(f.receipts[1].url);
  });
}
test('aviso obrigatório mesmo com texto personalizado', () => {
  for (const panel of [buildTellonymPanelV2({ tellonymText: '' }), buildTellonymComposerPanelV2()])
    assert.ok(JSON.stringify(panel).includes(MOD_CHANNEL_ID));
});
test('consentimento isolado por autor, servidor, canal e envio; clique duplicado', async () => {
  const f = fixture();
  prepareTell(f.interaction, 'texto', null, true);
  await f.send('anon', { guildId: 'outro' });
  await f.send('anon', { user: { id: 'outro' } });
  await f.send('anon', { channelId: 'outro' });
  await f.send('public');
  assert.deepEqual(f.log, []);
  await Promise.all([f.send('anon'), f.send('anon')]);
  assert.deepEqual(f.log, ['log', 'public']);
});
test('cancelamento e botões antigos não entregam nada', async () => {
  const f = fixture();
  prepareTell(f.interaction, 'teste', null);
  await f.send('cancel');
  await f.send('public');
  await f.send('anon', { customId: 'tellonym_identity_anon' });
  assert.deepEqual(f.log, []);
});
for (const reason of ['blocked', 'absent', 'failedPost']) {
  test('tratamento de falha • ' + reason, async () => {
    const f = fixture({ [reason]: true });
    prepareTell(f.interaction, 'texto', null);
    await f.send('anon');
    assert.deepEqual(
      f.log,
      reason === 'absent' ? [] : reason === 'blocked' ? ['log'] : ['log', 'public'],
    );
    assert.match(f.responses[0], reason === 'failedPost' ? /não foi confirmada/ : /Não publiquei/);
    if (reason === 'failedPost') assert.match(f.receipts[1].footer.text, /não confirmada/);
  });
}
test('a identidade pública não acessa dados do autor anônimo', () => {
  const sender = {
    user: { username: 'autor-privado', displayAvatarURL: () => 'avatar-privado' },
    member: { displayName: 'apelido-privado' },
  };
  assert.deepEqual(publicIdentity(sender, true), publicIdentity({}, true));
  assert.doesNotMatch(JSON.stringify(publicIdentity(sender, true)), /privado/);
  assert.equal(publicIdentity(sender, false).authorSub, '@autor-privado');
});
test('duas composições abertas preservam textos e destinatários independentes', async () => {
  const f = fixture();
  prepareTell(f.interaction, 'primeiro texto', '@destino1');
  prepareTell({ ...f.interaction, id: String(++seq) }, 'outro texto', '@destino2');
  await f.send('anon');
  assert.match(JSON.stringify(f.receipts[0]), /primeiro texto/);
  assert.doesNotMatch(JSON.stringify(f.receipts[0]), /destino2|outro texto/);
});

for (const [name, change] of [
  ['canal público', (f) => f.overwrites.clear()],
  ['outro servidor', (f) => (f.channel.guildId = 'outra')],
  ['canal diferente', (f) => (f.channel.id = '999')],
  ['fórum', (f) => (f.channel.type = ChannelType.GuildForum)],
  ['sem permissão de envio', (f) => (f.channel.permissionsFor = () => new PermissionsBitField())],
  ['permissões de leitura indeterminadas', (f) => (f.channel.permissionsFor = () => null)],
  [
    'acesso geral efetivo',
    (f) => (f.channel.permissionsFor = () => new PermissionsBitField(P.ViewChannel)),
  ],
]) {
  test('proteção contra cópia indevida • ' + name, async () => {
    const f = fixture();
    change(f);
    prepareTell(f.interaction, 'texto privado', null);
    await f.send('anon');
    assert.deepEqual(f.log, []);
    assert.match(f.responses[0], /Não publiquei/);
    assert.doesNotMatch(f.responses[0], /texto privado/);
  });
}
for (const [name, type] of [
  ['cargo autorizado', OverwriteType.Role],
  ['pessoa autorizada', OverwriteType.Member],
]) {
  test('acesso manual por ' + name + ' sem poderes de moderação', async () => {
    const f = fixture();
    f.grant('viewer', type);
    const guild = { ...f.interaction.guild, id: 'guild' };
    assert.equal(
      await checkTellonymChannel({ channels: { cache: new Map([[MOD_CHANNEL_ID, { guild }]]) } }),
      true,
    );
    prepareTell(f.interaction, 'teste de acesso manual', null);
    await f.send('anon');
    assert.deepEqual(f.log, ['log', 'public']);
  });
}
test('uma mudança para canal público depois da prévia impede a entrega', async () => {
  const f = fixture();
  f.grant('viewer', OverwriteType.Member);
  prepareTell(f.interaction, 'teste de troca de acesso', null);
  f.overwrites.delete('guild');
  await f.send('anon');
  assert.deepEqual(f.log, []);
  assert.match(f.responses[0], /Não publiquei/);
});
test('permite apenas o canal restrito e sem ping, inclusive com moderação individual', async () => {
  const f = fixture();
  f.grant('staff', OverwriteType.Role);
  f.grant('mod', OverwriteType.Member);
  f.grant('bot', OverwriteType.Member);
  prepareTell(f.interaction, 'texto de teste sem DM', null);
  await f.send('anon');
  assert.deepEqual(f.log, ['log', 'public']);
});
test('diagnóstico na inicialização é somente leitura e não bloqueia o login', async () => {
  const f = fixture();
  const guild = { ...f.interaction.guild, id: 'guild' };
  const client = { channels: { cache: new Map([[MOD_CHANNEL_ID, { guild }]]) } };
  assert.equal(await checkTellonymChannel(client), true);
  f.overwrites.clear();
  assert.equal(await checkTellonymChannel(client), false);
  client.channels.cache.clear();
  assert.equal(await checkTellonymChannel(client), false);
  assert.deepEqual(f.log, []);
});
