import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getVipPanelAccess, revokeVipPanelAccess, restoreVipPanelAccess } from '../src/utils/vipAccess.js';

const now = new Date('2026-12-23T12:00:00Z');
const future = new Date('2027-01-01T12:00:00Z');
const past = new Date('2026-12-01T12:00:00Z');

function fixture(grants = [], requests = []) {
  const blocks = new Map();
  const key = ({ guildId, userId }) => guildId + ':' + userId;
  const db = {
    vipGrant: {
      findMany: async ({ where }) => grants.filter(g =>
        g.guildId === where.guildId && g.userId === where.userId && g.expiresAt > where.expiresAt.gt),
    },
    vipPanelRevocation: {
      findUnique: async ({ where }) => blocks.get(key(where.guildId_userId)) ?? null,
      upsert: ({ where, create }) => async () => {
        const id = key(where.guildId_userId);
        if (!blocks.has(id)) blocks.set(id, create);
        return blocks.get(id);
      },
      deleteMany: async ({ where }) => ({ count: Number(blocks.delete(key(where))) }),
    },
    vipRoleGrantRequest: {
      updateMany: ({ where, data }) => async () => {
        const matched = requests.filter(r => r.guildId === where.guildId &&
          r.giverId === where.giverId && r.status === where.status);
        matched.forEach(r => Object.assign(r, data));
        return { count: matched.length };
      },
    },
    $transaction: async ops => Promise.all(ops.map(op => op())),
  };
  return { db, grants, requests, blocks };
}

test('unblocked boosters receive access automatically without any manual grant', async () => {
  const { db } = fixture();
  assert.equal((await getVipPanelAccess(db, 'g', 'u', true, now)).hasAccess, true);
  assert.equal((await getVipPanelAccess(db, 'g', 'u', false, now)).hasAccess, false);
});

test('active VIP grants still confer access; expired grants do not', async () => {
  const { db } = fixture([
    { guildId: 'g', userId: 'u', expiresAt: future },
    { guildId: 'g', userId: 'x', expiresAt: past },
  ]);
  assert.equal((await getVipPanelAccess(db, 'g', 'u', false, now)).hasAccess, true);
  assert.equal((await getVipPanelAccess(db, 'g', 'x', false, now)).hasAccess, false);
});

test('manual revocation overrides active boosts and VIPs, without changing existing grants', async () => {
  const { db, grants, requests, blocks } = fixture([
    { guildId: 'g', userId: 'u', expiresAt: future },
  ], [
    { guildId: 'g', giverId: 'u', status: 'PENDING' },
    { guildId: 'g', giverId: 'other', status: 'PENDING' },
    { guildId: 'other', giverId: 'u', status: 'PENDING' },
  ]);
  assert.deepEqual(await revokeVipPanelAccess(db, 'g', 'u'), { blocked: true, cancelled: 1 });
  assert.equal((await getVipPanelAccess(db, 'g', 'u', true, now)).hasAccess, false);
  assert.equal((await getVipPanelAccess(db, 'g', 'u', false, now)).hasAccess, false);
  assert.equal((await getVipPanelAccess(db, 'g', 'other', true, now)).hasAccess, true);
  assert.equal((await getVipPanelAccess(db, 'other', 'u', true, now)).hasAccess, true);
  assert.equal(grants[0].expiresAt, future);
  assert.deepEqual(requests.map(r => r.status), ['CANCELLED', 'PENDING', 'PENDING']);
  assert.deepEqual(await revokeVipPanelAccess(db, 'g', 'u'), { blocked: true, cancelled: 0 });
  assert.equal(blocks.size, 1);
});

test('a booster who never had a grant can be revoked and manually restored', async () => {
  const { db } = fixture();
  await revokeVipPanelAccess(db, 'g', 'u');
  assert.equal((await getVipPanelAccess(db, 'g', 'u', true, now)).hasAccess, false);
  assert.equal((await getVipPanelAccess(db, 'g', 'u', false, now)).hasAccess, false);
  assert.equal((await getVipPanelAccess(db, 'g', 'u', true, now)).hasAccess, false);
  assert.equal((await restoreVipPanelAccess(db, 'g', 'u')).count, 1);
  assert.equal((await getVipPanelAccess(db, 'g', 'u', true, now)).hasAccess, true);
  assert.equal((await getVipPanelAccess(db, 'g', 'u', false, now)).hasAccess, false);
});

test('command and admin config use the common persistent access gate', () => {
  const source = readFileSync(new URL('../src/commands/loja/vip.js', import.meta.url), 'utf8');
  const router = readFileSync(new URL('../src/events/interactionCreate.js', import.meta.url), 'utf8');
  const index = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  const schema = readFileSync(new URL('../prisma/schema.prisma', import.meta.url), 'utf8');
  assert.match(source, /return getVipPanelAccess\(prisma, guildId, userId, Boolean\(member\?\.premiumSince\)\)/);
  assert.match(source, /value: 'remover'/);
  assert.match(source, /value: 'restaurar'/);
  assert.match(source, /setLabel\('Remover acesso'\)/);
  assert.match(source, /revokeVipPanelAccess\(prisma, interaction.guildId, userId\)/);
  assert.match(source, /function canRevokeVip\(interaction\)\s*\{\s*return interaction.memberPermissions\?\.has\(PermissionFlagsBits.Administrator\)/);
  assert.match(router, /return handleVipRevokeSelect\(interaction\)/);
  assert.match(index, /await ensureVipPanelRevocationSchema\(prisma\)/);
  assert.match(schema, /model VipPanelRevocation\s*\{[\s\S]*?@@id\(\[guildId, userId\]\)/);
  for (const handler of ['handleVipRoleButton', 'handleVipRoleModal', 'handleVipRoleSelect', 'handleVipCallButton', 'handleVipCallModal']) {
    const start = source.indexOf('function ' + handler + '(');
    assert.ok(start >= 0, handler);
    assert.match(source.slice(start, start + 2000), /if \(!access.hasAccess\) return vipAccessReply/, handler);
  }
});
