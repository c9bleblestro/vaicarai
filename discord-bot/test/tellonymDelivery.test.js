import test from 'node:test';
import assert from 'node:assert/strict';
import { MessageFlags } from 'discord.js';
import { prepareTell, confirmTell, SECURITY_ID, publicIdentity } from '../src/utils/tellonymDelivery.js';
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
  const moderator = {
    bot: false,
    async send(payload) {
      log.push('dm');
      if (blocked) throw Object.assign(new Error('DM bloqueada'), { code: 50007 });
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
      members: {
        fetch: async ({ user }) => {
          assert.equal(user, '1543135631587151906');
          if (absent) throw new Error('Member missing');
          return { id: user, user: moderator };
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
    assert.ok(data.includes(SECURITY_ID) && data.includes(msg) && data.includes('Cancelar'));
    assert.equal(data.includes('public:'), !legacy);
    assert.deepEqual(f.log, []);
    await f.send(mode, {}, async (payload) => {
      assert.deepEqual(payload, { message: msg, targets, anonymous: mode === 'anon' });
      f.log.push('public');
      return { url: 'https://discord.com/channels/1/2/3' };
    });
    assert.deepEqual(f.log, ['dm', 'public']);
    assert.equal(f.receipts.length, 2);
    assert.ok(f.receipts[0].description.includes(msg));
    assert.ok(JSON.stringify(f.receipts[0]).includes(f.interaction.user.id));
    assert.equal(f.receipts[0].author.name, '@pessoa');
    assert.ok(f.receipts[1].url);
  });
}
test('aviso obrigatório mesmo com texto personalizado', () => {
  for (const panel of [buildTellonymPanelV2({ tellonymText: '' }), buildTellonymComposerPanelV2()])
    assert.ok(JSON.stringify(panel).includes(SECURITY_ID));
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
  assert.deepEqual(f.log, ['dm', 'public']);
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
    assert.deepEqual(f.log, reason === 'absent' ? [] : reason === 'blocked' ? ['dm'] : ['dm', 'public']);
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
