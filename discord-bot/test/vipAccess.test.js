import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getVipPanelAccess, revokeVipPanelAccess } from '../src/utils/vipAccess.js';

const now = new Date('2026-12-23T12:00:00Z');
const future = new Date('2027-01-01T12:00:00Z');
const past = new Date('2026-12-01T12:00:00Z');

function fixture(grants = [], requests = []) {
  const calls = [];
  const db = {
    vipGrant: {
      findMany: async ({ where }) => grants.filter(g =>
        g.guildId === where.guildId && g.userId === where.userId && g.expiresAt > where.expiresAt.gt),
      updateMany: ({ where, data }) => async () => {
        const matched = grants.filter(g =>
          g.guildId === where.guildId && g.userId === where.userId && g.expiresAt > where.expiresAt.gt);
        matched.forEach(g => Object.assign(g, data));
        return { count: matched.length };
      },
    },
    vipRoleGrantRequest: {
      updateMany: ({ where, data }) => async () => {
        const matched = requests.filter(r => r.guildId === where.guildId &&
          r.giverId === where.giverId && r.status === where.status);
        matched.forEach(r => Object.assign(r, data));
        return { count: matched.length };
      },
    },
    $transaction: async ops => {
      calls.push('transaction');
      return Promise.all(ops.map(op => op()));
    },
  };
  return { db, grants, requests, calls };
}

test('a booster without staff authorization has no access; an expired grant also denies', async () => {
  const { db } = fixture([{ guildId: 'g', userId: 'u', expiresAt: past }]);
  assert.equal((await getVipPanelAccess(db, 'g', 'u', now)).hasAccess, false);
  assert.equal((await getVipPanelAccess(db, 'g', 'other', now)).hasAccess, false);
});

test('a live manual grant allows access; revocation blocks immediately, including on old panels', async () => {
  const { db, grants, requests, calls } = fixture([
    { guildId: 'g', userId: 'u', expiresAt: future, roleId: '' },
    { guildId: 'g', userId: 'u', expiresAt: future, roleId: 'vip' },
    { guildId: 'other', userId: 'u', expiresAt: future, roleId: '' },
    { guildId: 'g', userId: 'other', expiresAt: future, roleId: '' },
  ], [
    { guildId: 'g', giverId: 'u', status: 'PENDING' },
    { guildId: 'g', giverId: 'other', status: 'PENDING' },
    { guildId: 'g', giverId: 'u', status: 'ACCEPTED' },
  ]);
  assert.equal((await getVipPanelAccess(db, 'g', 'u', now)).hasAccess, true);
  assert.deepEqual(await revokeVipPanelAccess(db, 'g', 'u', now), { revoked: 2, cancelled: 1 });
  assert.equal((await getVipPanelAccess(db, 'g', 'u', now)).hasAccess, false);
  assert.equal((await getVipPanelAccess(db, 'other', 'u', now)).hasAccess, true);
  assert.equal((await getVipPanelAccess(db, 'g', 'other', now)).hasAccess, true);
  assert.deepEqual(grants.slice(0, 2).map(g => g.expiresAt), [now, now]);
  assert.deepEqual(requests.map(r => r.status), ['CANCELLED', 'PENDING', 'ACCEPTED']);
  assert.deepEqual(calls, ['transaction']);
  assert.deepEqual(await revokeVipPanelAccess(db, 'g', 'u', now), { revoked: 0, cancelled: 0 });
});

test('an administrator can grant access again after revocation', async () => {
  const { db, grants } = fixture([{ guildId: 'g', userId: 'u', expiresAt: future }]);
  await revokeVipPanelAccess(db, 'g', 'u', now);
  grants[0].expiresAt = future;
  assert.equal((await getVipPanelAccess(db, 'g', 'u', now)).hasAccess, true);
});

test('the command and config panel share the centralized access and admin revoke checks', () => {
  const source = readFileSync(new URL('../src/commands/loja/vip.js', import.meta.url), 'utf8');
  const router = readFileSync(new URL('../src/events/interactionCreate.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /premiumSince/);
  assert.match(source, /return getVipPanelAccess\(prisma, guildId, userId\)/);
  assert.match(source, /value: 'remover'/);
  assert.match(source, /setLabel\('Remover acesso'\)/);
  assert.match(source, /revokeVipPanelAccess\(prisma, interaction.guildId, userId\)/);
  assert.match(source, /function canRevokeVip\(interaction\)\s*\{\s*return interaction.memberPermissions\?\.has\(PermissionFlagsBits.Administrator\)/);
  assert.match(router, /return handleVipRevokeSelect\(interaction\)/);
  for (const handler of ['handleVipRoleButton', 'handleVipRoleModal', 'handleVipRoleSelect', 'handleVipCallButton', 'handleVipCallModal']) {
    const start = source.indexOf('function ' + handler + '(');
    assert.ok(start >= 0, handler);
    assert.match(source.slice(start, start + 2000), /if \(!access.hasAccess\) return vipAccessReply/, handler);
  }
});
