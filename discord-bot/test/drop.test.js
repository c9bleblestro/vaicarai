import test from 'node:test';
import assert from 'node:assert/strict';
import { PermissionFlagsBits, PermissionsBitField, MessageFlags } from 'discord.js';
import prisma from '../src/database/client.js';
import dropCommand from '../src/commands/admin/drop.js';
import { canConfigureDropRoles, canLaunchDropFor } from '../src/utils/economyPermissions.js';
import { getDrop, removeDrop, setPending, popPending } from '../src/utils/dropSessions.js';
import { handleDropItemSelect, handleDropClaim, isDropRewardRole, validDropImage, publishDrop } from '../src/utils/dropHandlers.js';

const guildId = '900000000000000001', channelId = '900000000000000002', roleId = '900000000000000003', userId = '900000000000000004';
const permissions = (...bits) => new PermissionsBitField(bits);
const admin = permissions(PermissionFlagsBits.Administrator);
const ordinary = permissions();
const manager = permissions(PermissionFlagsBits.ManageGuild);
const mockDb = value => ({ guildConfig: { findUnique: async () => value } });

function fakeInteraction(overrides = {}) {
  const sent = [], replies = [];
  const channel = { send: async p => { p.components?.forEach(c => c.toJSON()); sent.push(p); } };
  const i = {
    guildId, channelId, user: { id: userId, username: 'Admin', displayName: 'Admin' }, memberPermissions: admin,
    member: { roles: { cache: new Map() } },
    channel, sent, replies,
    options: {
      getSubcommand: () => 'lancar',
      getString: key => key === 'tipo' ? 'coins' : null,
      getInteger: () => 50,
      getBoolean: () => false,
      getRole: () => null,
    },
    deferReply: async () => { i.deferred = true; },
    deferUpdate: async () => { i.deferred = true; },
    editReply: async payload => { payload.components?.forEach(c => c.toJSON()); replies.push(payload); return payload; },
    reply: async payload => { i.replied = true; replies.push(payload); return payload; },
    ...overrides,
  };
  return i;
}
function sentDropId(payload) {
  const json = payload.components[0].toJSON();
  const button = json.components.flatMap(c => c.components ?? []).find(c => c.custom_id?.startsWith('drop_claim_'));
  assert.ok(button);
  return button.custom_id.slice('drop_claim_'.length);
}

test('administrators can configure and launch even with another configured role; non-admins cannot configure', async () => {
  const base = { guildId, member: { roles: { cache: new Map() } } };
  const cfg = mockDb({ dropAllowedRoles: roleId });
  assert.equal(canConfigureDropRoles({ ...base, memberPermissions: admin }), true);
  assert.equal(await canLaunchDropFor({ ...base, memberPermissions: admin }, { guildConfig: { findUnique: () => { throw Error('admin should bypass query'); } } }), true);
  assert.equal(canConfigureDropRoles({ ...base, memberPermissions: manager }), false);
  assert.equal(await canLaunchDropFor({ ...base, memberPermissions: manager }, cfg), false);
  assert.equal(await canLaunchDropFor({ ...base, memberPermissions: ordinary }, cfg), false);
  assert.equal(await canLaunchDropFor({ ...base, memberPermissions: ordinary, member: { roles: { cache: new Map([[roleId, {}]]) } } }, cfg), true);
  assert.equal(await canLaunchDropFor({ ...base, memberPermissions: ordinary, member: { roles: [roleId] } }, cfg), true);
  assert.equal(await canLaunchDropFor({ ...base, guildId: null, memberPermissions: admin }, cfg), false);
  assert.equal(await canLaunchDropFor({ ...base, memberPermissions: manager }, mockDb(null)), true);
});

test('admin launches coins, random and custom drops and receives success only after a serialized message is sent', async () => {
  for (const tipo of ['coins','aleatorio','personalizado']) {
    const i = fakeInteraction();
    i.options.getString = key => ({ tipo, descricao: 'Prêmio de teste' }[key] ?? null);
    await dropCommand.execute(i);
    assert.equal(i.sent.length, 1);
    assert.equal(i.sent[0].flags, MessageFlags.IsComponentsV2);
    assert.equal(i.replies.at(-1), '✅ Drop lançado!');
    const id = sentDropId(i.sent[0]);
    assert.equal(getDrop(id).tipo, tipo);
    removeDrop(id);
  }
  const i = fakeInteraction();
  i.options.getString = key => ({ tipo:'coins', imagem:'invalid-image' }[key] ?? null);
  await dropCommand.execute(i);
  assert.equal(i.sent.length, 0);
  assert.match(i.replies.at(-1), /URL de imagem válida/);
});

test('failed send does not leave an active drop or report success', async () => {
  let id;
  await assert.rejects(publishDrop({ send: async p => { id = sentDropId(p); throw Error('send failed'); } }, { guildId, channelId, tipo:'coins', quantidade:50 }), /send failed/);
  assert.equal(getDrop(id), null);
});

test('native role picker can select a role beyond 25 and rejects privileged choices without closing', async () => {
  const botMember = { roles: { highest: { position:100 } } };
  const roles = Array.from({length:60},(_,i)=>({id:String(900000000000000100n+BigInt(i)),name:'Prêmio '+i,position:i+1,managed:false,editable:true,permissions:ordinary}));
  const dangerous = { ...roles[0], id:'900000000000000999', permissions:admin };
  const all = new Map([...roles,dangerous].map(role=>[role.id,role]));
  const i = fakeInteraction();
  i.guild = { id:guildId, roles:{ fetch:async id => id ? all.get(id) : all }, members:{ fetchMe:async () => botMember }, channels:{ cache:new Map([[channelId,i.channel]]) } };
  assert.equal(isDropRewardRole(dangerous,i.guild,botMember), false);
  i.options.getString = key => key === 'tipo' ? 'cargo' : null;
  await dropCommand.execute(i);
  const response = i.replies.at(-1);
  assert.match(response.content,/60 cargos elegíveis/);
  const menu = response.components[0].toJSON().components[0];
  assert.equal(menu.type,6);
  assert.equal(menu.max_values,1);
  assert.match(menu.custom_id,/^drop_role_sel:/);
  i.customId = menu.custom_id;
  i.values = [dangerous.id];
  await handleDropItemSelect(i);
  assert.equal(i.sent.length,0);
  assert.match(i.replies.at(-1).content,/Escolha outro cargo/);
  i.values = [roles[0].id]; // bottom of the old position-sorted list
  await handleDropItemSelect(i);
  assert.equal(i.sent.length,1);
  const id = sentDropId(i.sent[0]);
  assert.equal(getDrop(id).roleId,roles[0].id);
  await handleDropItemSelect(i);
  assert.equal(i.sent.length,1);
  removeDrop(id);
});

test('stale menu cannot consume a newer selection and invalid images are rejected', () => {
  setPending(guildId,userId,{ token:'old' });
  setPending(guildId,userId,{ token:'new' });
  assert.equal(popPending(guildId,userId,'old'),null);
  assert.equal(popPending(guildId,userId,'new').token,'new');
  assert.equal(validDropImage('https://example.com/image.png'),true);
  assert.equal(validDropImage('javascript:alert(1)'),false);
});

test('administrator configures roles and authorized member launches; ordinary member denied', async () => {
  try {
    const i = fakeInteraction();
    i.options.getSubcommand = () => 'cargos';
    i.options.getRole = key => key === 'cargo1' ? { id:roleId, managed:false } : null;
    await dropCommand.execute(i);
    const config = await prisma.guildConfig.findUnique({ where:{guildId} });
    assert.equal(config.dropAllowedRoles,roleId);
    const member = fakeInteraction({ memberPermissions:ordinary, member:{roles:{cache:new Map([[roleId,{}]])}} });
    await dropCommand.execute(member);
    assert.equal(member.sent.length,1);
    removeDrop(sentDropId(member.sent[0]));
    const denied = fakeInteraction({ memberPermissions:ordinary });
    await dropCommand.execute(denied);
    assert.equal(denied.sent.length,0);
    assert.match(denied.replies.at(-1),/autorizados/);
    denied.options.getSubcommand = () => 'cargos';
    await dropCommand.execute(denied);
    assert.match(denied.replies.at(-1).content,/Administrador/);
    assert.equal((await prisma.guildConfig.findUnique({where:{guildId}})).dropAllowedRoles,roleId);
  } finally { await prisma.guildConfig.deleteMany({where:{guildId}}); }
});

test('coin claim credits only one winner and marks the drop claimed', async () => {
  const i = fakeInteraction();
  const id = await publishDrop(i.channel,{guildId,channelId,tipo:'coins',quantidade:50});
  try {
    i.customId = 'drop_claim_' + id;
    i.message = { edit: async p => p.components[0].toJSON() };
    await handleDropClaim(i);
    await handleDropClaim(i);
    const row = await prisma.economy.findUnique({where:{userId_guildId:{userId,guildId}}});
    assert.equal(row.balance,50);
    assert.equal(getDrop(id).claimed,true);
    assert.match(i.replies.at(-1),/já foi resgatado/);
  } finally {
    removeDrop(id);
    await prisma.economy.deleteMany({where:{guildId,userId}});
    await prisma.$disconnect();
  }
});
