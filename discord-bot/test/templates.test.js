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
    const event = { ...i, customId: 'tpl444:' + action + ':' + i.id, ...extra };
    await handleTemplate(event);
    return event;
  }
  return { i, roles, owned, posts, click };
}

test('ambos os subcomandos serializam', () => {
  assert.deepEqual(
    command.data.toJSON().options.map((o) => o.name),
    ['regras', 'cores'],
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
    .slice(0, -1)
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
  assert.equal((await click('edit')).modal.components.length, 3);
  const values = { owner: 'Owner', date: '07.26.25', rules: '@everyone\nsem spam' };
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
  assert.match(comps[2].components[0].content, /discord.com\/guidelines/);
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
