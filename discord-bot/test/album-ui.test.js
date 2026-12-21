import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MessageFlags, MessagePayload, ComponentType } from 'discord.js';
import commands from '../src/commands/general/album.js';
import { store } from '../src/album/activity.js';
import { fresh } from '../src/album/book.js';

function checkPanel(output, name) {
  const { body } = new MessagePayload({ client: { options: {} } }, output).resolveBody();
  assert.equal(body.flags, MessageFlags.IsComponentsV2);
  assert.equal(body.content, undefined);
  assert.equal(body.embeds, undefined);
  assert.equal(body.attachments.length, 1);
  assert.equal(output.files[0].name, name);
  const [panel] = body.components;
  assert.equal(panel.type, ComponentType.Container);
  assert.equal(panel.components[0].items[0].media.url, 'attachment://' + name);
  const buttons = panel.components.at(-1);
  assert.equal(buttons.type, ComponentType.ActionRow);
  assert.ok(buttons.components.every((b) => b.custom_id.startsWith('av:123:')));
}
test('Álbum e retrospectiva públicos em V2, por texto e barra', async (t) => {
  const book = fresh();
  book.points = 180;
  t.mock.method(store, 'read', async (g, u) => {
    assert.equal(g, 'g');
    assert.equal(u, '123');
    return book;
  });
  const author = { id: '123', username: 'Teste', displayAvatarURL: () => '' };
  const member = { displayName: 'Teste', permissions: { has: () => false } };
  let result;
  const reply = async (p) => {
    result = p;
  };
  const message = { guildId: 'g', author, member, reply };
  const [album, recap, admin] = commands;
  await album.executePrefix(message, []);
  checkPanel(result, 'album-1.png');
  await recap.executePrefix(message, ['2026']);
  checkPanel(result, 'substancy-2026.png');
  const i = {
    guildId: 'g',
    member,
    user: author,
    options: { getString: () => '2026' },
    reply,
    deferReply: async (o) => assert.equal(o?.flags, undefined),
    editReply: reply,
    deferUpdate: async () => {},
  };
  await album.execute({ ...i, commandName: 'album' });
  checkPanel(result, 'album-1.png');
  await recap.execute({ ...i, commandName: 'retrospectiva' });
  checkPanel(result, 'substancy-2026.png');
  await album.execute({ ...i, customId: 'av:123:0:page', values: ['3'] });
  checkPanel(result, 'album-4.png');
  await album.execute({ ...i, customId: 'av:123:0:cover', values: ['t1'] });
  checkPanel(result, 'album-1.png');
  assert.equal(book.points, 180);
  await album.execute({ ...i, customId: 'av:456:0:buy1' });
  assert.equal(result.flags, MessageFlags.Ephemeral);
  await admin.executePrefix(message, ['<@123456789123456789>', 'quiz']);
  assert.match(result.content, /Gerenciar Servidor/);
});
