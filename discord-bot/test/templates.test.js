import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Collection,
  MessageFlags,
  PermissionsBitField,
  PermissionFlagsBits as P,
  ComponentType as T,
} from 'discord.js';
import command, { handleTemplate, cosmetic } from '../src/commands/admin/templates.js';
import { tones } from '../src/utils/templatePanels.js';

const json = (data) => JSON.parse(JSON.stringify(data.components));
let sequence = 0;
function fixture(sub) {
  const roles = new Collection();
  const owned = new Collection([['staff', {}]]);
  const posts = [];
  const permissions = new PermissionsBitField([
    P.ManageMessages,
    P.ReadMessageHistory,
    P.ManageRoles,
    P.ViewChannel,
    P.SendMessages,
    P.AttachFiles,
  ]);
  const member = {
    roles: {
      cache: owned,
      add: async (id) => owned.set(id, roles.get(id)),
      remove: async (id) => owned.delete(id),
    },
  };
  const i = {
    id: String(++sequence),
    guildId: '11',
    channelId: '22',
    user: { id: '33' },
    client: { user: { id: '44' } },
    options: { getSubcommand: () => sub },
    inCachedGuild: () => true,
    isButton: () => true,
    memberPermissions: permissions,
    appPermissions: permissions,
    guild: {
      createdAt: new Date('2025-07-26T23:00:00Z'),
      ownerId: '33',
      id: '11',
      members: { me: { permissions }, fetch: async () => member },
      channels: { cache: new Collection() },
      roles: {
        fetch: async () => roles,
        create: async (options) => {
          assert.deepEqual(options.permissions, []);
          const r = {
            id: String(100 + roles.size),
            name: options.name,
            editable: true,
            permissions: { bitfield: 0n },
          };
          roles.set(r.id, r);
          return r;
        },
      },
    },
    channel: {
      isSendable: () => true,
      isThread: () => false,
      send: async (data) => {
        posts.push(data);
        return { url: 'https://discord.com/channels/11/22/55' };
      },
    },
    async deferReply(opts) {
      assert.equal(opts.flags, MessageFlags.Ephemeral);
      this.deferred = true;
    },
    async deferUpdate() {
      this.deferred = true;
    },
    async followUp(data) {
      this.last = data;
    },
    async reply(data) {
      this.last = data;
    },
    async editReply(data) {
      this.last = data;
    },
    async update(data) {
      this.last = data;
    },
    async showModal(modal) {
      this.modal = modal.toJSON();
    },
  };
  async function click(action, extra = {}) {
    const event = { ...i, deferred: false, customId: 'tpl444:' + action + ':' + i.id, ...extra };
    await handleTemplate(event);
    return event;
  }
  return { i, roles, owned, posts, click };
}

test('três subcomandos serializam', () => {
  assert.deepEqual(
    command.data.toJSON().options.map((o) => o.name),
    ['regras', 'cores', 'editar'],
  );
});
test('prévia privada, cancelar e recusar confirmação antiga', async () => {
  const { i, posts, roles, click } = fixture('cores');
  await command.execute(i);
  assert.equal(roles.size, 0);
  assert.equal(posts.length, 0);
  const components = json(i.last);
  const buttons = components
    .filter((c) => c.type === T.ActionRow)
    .filter((c) => c.components[0].custom_id.startsWith('tpl444:demo:'))
    .flatMap((r) => r.components);
  assert.equal(buttons.length, 9);
  assert.ok(buttons.every((b) => b.disabled));
  await click('cancel');
  await click('publish');
  assert.equal(roles.size, 0);
  assert.equal(posts.length, 0);
});
test('painel de regras editável, com links, sem pings e sem botões da prévia', async () => {
  const { i, posts, click } = fixture('regras');
  await command.execute(i);
  assert.match(json(i.last)[1].content, /07.26.25/);
  assert.equal((await click('edit')).modal.components.length, 5);
  const values = {
    subtitle: 'sfw',
    footer: '[GL](https://discord.com/guidelines)',
    owner: 'Owner',
    date: '07.26.25',
    rules: '@everyone\nsem spam',
  };
  await click('save', { isModalSubmit: () => true, fields: { getTextInputValue: (k) => values[k] } });
  await click('publish');
  await click('publish');
  assert.equal(posts.length, 1);
  const p = posts[0];
  const comps = json(p);
  assert.deepEqual(
    comps.map((c) => c.type),
    [17, 10, 17, 12],
  );
  assert.equal(p.flags, MessageFlags.IsComponentsV2);
  assert.deepEqual(p.allowedMentions, { parse: [] });
  assert.match(comps[2].components[0].content, /sem spam/);
  assert.match(comps[2].components[1].content, /discord.com\/guidelines/);
  for (const f of p.files) {
    assert.ok(f.attachment.length > 1000);
    assert.ok(JSON.stringify(comps).includes('attachment://' + f.name));
  }
});
test('publicação 3×3, troca e remoção sem alterar outros cargos', async () => {
  const { i, posts, roles, owned, click } = fixture('cores');
  await command.execute(i);
  await click('publish');
  assert.equal(roles.size, 9);
  const components = json(posts[0]);
  const rows = components.filter((c) => c.type === T.ActionRow);
  assert.deepEqual(
    rows.map((r) => r.components.length),
    [3, 3, 3],
  );
  const buttons = rows.flatMap((r) => r.components);
  assert.ok(buttons.every((b) => !b.disabled && b.label === '✦'));
  const message = {
    author: { id: '44' },
    components: rows.map((r) => ({ components: r.components.map((b) => ({ customId: b.custom_id })) })),
  };
  const choose = (n) => click('', { message, customId: buttons[n].custom_id });
  await choose(0);
  assert.ok(owned.has('100'));
  await choose(7);
  assert.deepEqual([...owned.keys()], ['staff', '107']);
  await choose(7);
  assert.deepEqual([...owned.keys()], ['staff']);
  roles.get('101').permissions.bitfield = 8n;
  await choose(1);
  assert.equal(owned.size, 1);
  roles.get('101').permissions.bitfield = 0n;
  i.id = String(++sequence);
  await command.execute(i);
  await click('publish');
  assert.equal(roles.size, 9);
  assert.equal(posts.length, 2);
});
test('cargos gerenciados, com permissão, fora de hierarquia ou com acesso a canal são bloqueados', () => {
  const { i } = fixture('cores');
  const r = { id: '88', name: tones[0].name, permissions: { bitfield: 0n }, editable: true };
  assert.ok(cosmetic(i.guild, r, 0));
  for (const change of [
    { managed: true },
    { editable: false },
    { permissions: { bitfield: 8n } },
    { name: 'mod' },
  ])
    assert.ok(!cosmetic(i.guild, { ...r, ...change }, 0));
  i.guild.channels.cache.set('99', { permissionOverwrites: { cache: new Map([['88', {}]]) } });
  assert.ok(!cosmetic(i.guild, r, 0));
});
test('permissões revalidadas e prévia restrita ao autor', async () => {
  const { i, posts, click } = fixture('cores');
  await command.execute(i);
  await click('publish', { user: { id: 'outro' } });
  await click('publish', { memberPermissions: new PermissionsBitField([P.ManageMessages]) });
  assert.equal(posts.length, 0);
});

import { readPanel, decorateRules, defaultFooter, rulesText, pattern } from '../src/utils/templatePanels.js';
function existing(f, components) {
  const edits = [];
  const msg = {
    id: '123456789012345678',
    author: { id: '44' },
    components,
    editedTimestamp: null,
    async edit(opts) {
      edits.push(opts);
      this.components = json(opts);
      this.editedTimestamp = 1;
      return this;
    },
  };
  const { i } = f;
  i.id = String(++sequence);
  i.options = { getSubcommand: () => 'editar', getString: () => null };
  i.channel.messages = { fetch: async (opts) => (opts.limit ? [msg] : msg) };
  return { msg, edits };
}
function form(values, selected = [], images = {}) {
  return {
    isModalSubmit: () => true,
    isButton: () => false,
    fields: {
      getTextInputValue: (k) => values[k] ?? '',
      getStringSelectValues: (k) => [values[k]],
      getSelectedRoles: () => new Collection(selected.map((r) => [r.id, r])),
      getUploadedFiles: (k) => (images[k] ? new Collection([['file', images[k]]]) : null),
    },
  };
}
function legacy() {
  const data = decorateRules({ owner: 'Original', date: '07.26.25', rules: rulesText });
  return [
    { type: 17, components: [{ type: 12 }] },
    { type: 10, content: data.heading },
    { type: 17, components: [{ type: 10, content: data.body + '\n' + defaultFooter }] },
    { type: 12 },
  ];
}
test('reabre regras da primeira versão pelo link e altera só a mensagem escolhida', async () => {
  const f = fixture('editar'),
    { i, click, posts } = f;
  const { msg, edits } = existing(f, legacy());
  i.options.getString = () => 'https://discord.com/channels/11/22/' + msg.id;
  await command.execute(i);
  assert.match(JSON.stringify(json(i.last)), /Original/);
  assert.equal((await click('media')).modal.components.length, 4);
  await click(
    'save',
    form({ owner: 'Editado', date: 'hoje', subtitle: 'texto novo', rules: 'sem spam', footer: 'meu link' }),
  );
  await click('images', form({ topMode: 'hide', bottomMode: 'hide' }));
  assert.equal(edits.length, 0);
  await click('publish');
  assert.equal(edits.length, 1);
  assert.equal(posts.length, 0);
  assert.equal(edits[0].files.length, 0);
  const parsed = readPanel(msg, '44');
  assert.match(parsed.heading, /Editado/);
  assert.match(parsed.heading, /texto novo/);
  assert.equal(parsed.footer, 'meu link');
  assert.equal(parsed.top, null);
  assert.equal(parsed.bottom, null);
  assert.match(parsed.body, /sem spam/);
});
test('seletor, símbolos, cores, reordenação, troca e remoção sem alterar os cargos originais', async () => {
  const f = fixture('cores'),
    { i, roles, posts, click, owned } = f;
  await command.execute(i);
  await click('publish');
  const { msg, edits } = existing(f, json(posts[0]));
  const custom = { ...roles.first(), id: '500', name: 'aqua' };
  roles.set('500', custom);
  await command.execute(i);
  assert.match((await click('pick', { values: ['0'] })).modal.custom_id, /slot:.*:0$/);
  const submit = (n, move, selection) =>
    click('slot', {
      ...form({ pattern: '✧ {cargo}', label: '♥', style: '1', move }, selection),
      customId: 'tpl444:slot:' + i.id + ':' + n,
    });
  await submit(0, 'down', [custom]);
  await submit(8, 'remove');
  await click('design', form({ heading: 'Escolha uma cor', footer: 'rodapé', border: '#16F8C3' }));
  await click('publish');
  assert.equal(edits.length, 1);
  assert.equal(roles.size, 10);
  assert.equal(posts.length, 1);
  assert.equal(roles.get('100').name, 'red 001');
  const parsed = readPanel(msg, '44');
  assert.equal(parsed.slots.length, 8);
  assert.equal(parsed.slots[1].id, '500');
  assert.equal(parsed.slots[1].label, '♥');
  assert.equal(parsed.slots[1].pattern, '✧ {cargo}');
  assert.equal(parsed.slots[1].style, 1);
  assert.equal(parsed.border, 0x16f8c3);
  assert.equal(parsed.footer, 'rodapé');
  assert.equal(parsed.heading, 'Escolha uma cor');
  const message = {
    author: msg.author,
    components: msg.components
      .filter((c) => c.type === 1)
      .map((r) => ({ components: r.components.map((b) => ({ customId: b.custom_id })) })),
  };
  await click('', { message, customId: message.components[0].components[1].customId });
  assert.ok(owned.has('500'));
});
test('conflito de duas edições não substitui a versão mais recente', async () => {
  const f = fixture('editar'),
    { i, click } = f;
  const { msg, edits } = existing(f, legacy());
  await command.execute(i);
  msg.editedTimestamp = 56;
  const reply = await click('publish');
  assert.match(reply.last.content, /mudou/);
  assert.equal(edits.length, 0);
});
test('troca em lote e adição de cargo por seletor sem criar cargos', async () => {
  const f = fixture('cores'),
    { i, click, roles, posts } = f;
  for (let n = 0; n < 3; n++)
    roles.set(String(90 + n), {
      id: String(90 + n),
      name: 'c' + n,
      editable: true,
      permissions: { bitfield: 0n },
    });
  await command.execute(i);
  assert.match((await click('pick', { values: ['batch'] })).modal.title, /lista/);
  const data = { pattern, label: '★', style: '2', move: 'keep' };
  await click('batch', form(data, [roles.get('90'), roles.get('91')]));
  const modal = (await click('pick', { values: ['add'] })).modal;
  await click('slot', { ...form(data, [roles.get('92')]), customId: modal.custom_id });
  await click('publish');
  assert.equal(roles.size, 3);
  assert.deepEqual(
    readPanel({ author: { id: '44' }, components: json(posts[0]) }, '44').slots.map((s) => s.id),
    ['90', '91', '92'],
  );
});
test('edição livre, privacidade, cancelar e restrição ao canal do bot', async () => {
  const f = fixture('editar'),
    { i, click } = f;
  const { msg, edits } = existing(f, legacy());
  assert.equal(readPanel(msg, '99'), null);
  i.options.getString = () => 'https://discord.com/channels/11/77/' + msg.id;
  await command.execute(i);
  assert.match(i.last.content, /mesmo canal/);
  i.options.getString = () => null;
  await command.execute(i);
  const e = await click('design', form({ body: '✦ texto', heading: 'Título livre', border: '16F8C3' }));
  assert.match(JSON.stringify(json(e.last)), /Título livre/);
  await click('cancel');
  await click('publish');
  assert.equal(edits.length, 0);
});
test('upload rejeita URL externa e respeita original no cancelamento', async () => {
  const f = fixture('editar'),
    { i, click } = f;
  const { edits } = existing(f, legacy());
  await command.execute(i);
  const r = await click(
    'images',
    form({}, [], { top: { url: 'https://example.org/arte.png', size: 20, contentType: 'image/png' } }),
  );
  assert.match(r.last.content, /Discord/);
  assert.equal(edits.length, 0);
});
test('reabre as três fileiras da versão anterior e preserva as nove associações', async () => {
  const f = fixture('cores'),
    { i, click, posts } = f;
  await command.execute(i);
  await click('publish');
  const previous = json(posts[0]);
  const { msg, edits } = existing(f, previous);
  await command.execute(i);
  await click('publish');
  assert.equal(edits.length, 1);
  assert.deepEqual(msg.components, previous);
});
test('upload aceito vira anexo próprio e sobrevive à próxima edição', async (t) => {
  const f = fixture('editar'),
    { i, click } = f;
  const { edits, msg } = existing(f, legacy());
  const image = {
    url: 'https://cdn.discordapp.com/attachments/11/22/test.png',
    contentType: 'image/png',
    size: 3,
  };
  t.mock.method(globalThis, 'fetch', async (url) => {
    assert.equal(url, image.url);
    return new Response(Buffer.from('abc'));
  });
  await command.execute(i);
  await click('images', form({ bottomMode: 'keep' }, [], { top: image }));
  await click('publish');
  assert.equal(edits.length, 1);
  assert.equal(edits[0].files[0].name, 'tpl-top.png');
  assert.equal(edits[0].files[0].attachment.toString(), 'abc');
  msg.attachments = new Collection([['22', { ...image, name: 'tpl-top.png' }]]);
  assert.equal(readPanel(msg, '44').top.url, image.url);
});
test('tentativa de selecionar cargo com permissões mantém a prévia anterior', async () => {
  const f = fixture('cores'),
    { i, click } = f;
  await command.execute(i);
  const bad = { id: '77', name: 'Staff', editable: true, permissions: { bitfield: 8n } };
  const reply = await click('batch', form({ pattern, label: '!', style: '1' }, [bad]));
  assert.match(reply.last.content, /sem permissões/);
  const result = await click('design', form({ border: '112233' }));
  assert.ok(!JSON.stringify(json(result.last)).includes('<@&77>'));
});
