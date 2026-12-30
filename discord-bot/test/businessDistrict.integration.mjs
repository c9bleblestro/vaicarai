// Run on a disposable local database after prisma db push. Never touch a Discord server.
import test from 'node:test';
import assert from 'node:assert/strict';
import db from '../src/database/client.js';
import { ensureEconomyExpansionSchema } from '../src/utils/economyExpansion.js';
import cmd, {
  businessPanel as panel,
  handleBusinessInteraction as handle,
  startContract,
  claimContract,
} from '../src/commands/economia/empresa.js';
import { post, take, cancel, customize, report, releaseExpired, city } from '../src/business/service.js';
import { ticket, week, offer, event, quote, brandText, kinds } from '../src/business/rules.js';
import { dayKey, CONTRACTS } from '../src/utils/economyExpansionCore.js';
import { calculateBusinessIncome, BUSINESS_DEFS } from '../src/utils/businessData.js';
import { randomUUID } from 'node:crypto';
import { MessageFlags } from 'discord.js';

const g = 'test-' + randomUUID(),
  u = '10000000000000000001',
  worker = '20000000000000000002',
  other = '30000000000000000003';
const opt = (id = u, guildId = g) => ({ userId: id, guildId });
const wallet = async (id = u) => (await db.economy.findFirst({ where: opt(id) }))?.balance || 0;
const fetchB = (businessKey, userId = u) =>
  db.business.findFirst({ where: { ...opt(userId), businessKey } });
function validate(payload) {
  assert.ok(payload.flags & MessageFlags.IsComponentsV2);
  const json = JSON.stringify(payload.components),
    ids = [...json.matchAll(/"custom_id":"([^"]+)"/g)].map((x) => x[1]);
  assert.equal(ids.length, new Set(ids).size);
  assert.ok(
    ids.every((x) => x.length <= 100),
    ids.join(','),
  );
  assert.ok((json.match(/"type":/g) || []).length <= 40);
  assert.equal(payload.files.length, (json.match(/attachment:\/\//g) || []).length);
  return json;
}
async function click(action, selected, fields) {
  let payload;
  const i = {
    user: { id: u },
    guildId: g,
    customId: 'biz:' + u + ':' + action,
    values: [selected],
    fields: { getTextInputValue: (k) => fields[k] },
    deferUpdate: async () => {},
    deferReply: async () => {},
    editReply: (v) => {
      payload = v;
    },
    message: { flags: { has: () => false } },
  };
  await handle(i);
  return validate(payload);
}
test('Brasília, progression, quotes and sanitization', () => {
  const t = Date.parse('2026-12-28T03:00:00Z');
  assert.equal(week(t - 1).start, '2026-12-21');
  assert.equal(week(t).start, '2026-12-28');
  assert.throws(() => brandText('<@123>', 28));
  assert.throws(() => brandText('http://x.com', 28));
  for (const d of BUSINESS_DEFS) {
    const b = {
      businessKey: d.key,
      level: 1,
      storageTier: 3,
      speedTier: 3,
      marketingTier: 3,
      lastCollectedAt: new Date(t - 48 * 3600000),
    };
    assert.equal(calculateBusinessIncome(b, t).amount, d.incomePerHour * 36);
    for (const k of kinds(b)) assert.ok(offer(b, k, true).wage < offer(b, k).revenue);
    const q = quote(b, CONTRACTS[0], t);
    assert.equal(q.minutes, 7);
    assert.equal(q.bonus, event(t).includes(d.key) ? 25 : 15);
  }
});
test('local PostgreSQL • cooperative economy', async (t) => {
  const url = new URL(process.env.DATABASE_URL);
  assert.ok(
    ['localhost', '127.0.0.1'].includes(url.hostname) && process.env.NICOTINE_TEST_DB === 'yes',
    'Requires isolated local test DB',
  );
  t.after(async () => {
    for (const table of [
      'bizOrder',
      'bizEntry',
      'businessContractDay',
      'business',
      'fishingCatch',
      'economy',
    ])
      await db[table].deleteMany({ where: { guildId: g } });
    await db.$disconnect();
  });
  await ensureEconomyExpansionSchema();
  await ensureEconomyExpansionSchema();
  await db.economy.create({ data: { ...opt(), balance: 8000000 } });
  await db.business.create({ data: { ...opt(worker), businessKey: 'porto' } });
  await t.test('prefix, slash, layouts and purchase', async () => {
    await cmd.executePrefix({ author: { id: u }, guildId: g, reply: (p) => validate(p) }, []);
    await cmd.execute({
      user: { id: u },
      guildId: g,
      options: { getString: () => null },
      deferReply: async () => {},
      editReply: (p) => validate(p),
    });
    assert.match(await click('inspect', 'restaurante'), /Comprar/);
    assert.match(await click('buy:restaurante'), /adquirida/);
    assert.equal(await wallet(), 7860000);
    assert.match(await click('buy:restaurante'), /já possui/);
    assert.equal(await wallet(), 7860000);
  });
  const b = await fetchB('restaurante'),
    place = (kind, invited) => post(u, g, b.id, kind, true, invited, 1, dayKey());
  await t.test('panel routes and customization', async () => {
    await click('save:' + b.id, '', {
      brand: 'Maré Alta',
      motto: 'Do mar para a mesa',
      palette: 'jade',
    });
    for (const page of [
      'home',
      'store',
      'rank',
      'city',
      'jobs',
      'view',
      'grow',
      'sell_confirm',
      'upgrade_confirm',
      'team',
      'contracts',
      'finance',
    ])
      validate(await panel(u, g, page, page === 'jobs' ? '0' : 'restaurante'));
    assert.equal((await fetchB('restaurante')).brand, 'Maré Alta');
    await assert.rejects(customize(worker, g, b.id, 'X', '', 'iris'));
    await assert.rejects(customize(u, g + 'x', b.id, 'X', '', 'iris'));
    assert.match(await click('contract_select:restaurante', 'local'), /Iniciar/);
    assert.match(await click('type:restaurante', 'turno'), /Publicar padrão/);
  });
  await t.test('escrow, owner checks, duplicate submissions and atomic payout', async () => {
    const before = await wallet();
    const res = await Promise.allSettled([place('turno'), place('turno')]);
    assert.equal(res.filter((x) => x.status === 'fulfilled').length, 1);
    const o = res.find((x) => x.status === 'fulfilled').value;
    assert.equal(await wallet(), before - o.wage);
    const correct = ticket(o).correct;
    await assert.rejects(take(u, g, o.id, correct));
    await assert.rejects(take(worker, g + 'x', o.id, correct));
    await assert.rejects(take(worker, g, o.id, (correct + 1) % 3));
    assert.match(await click('sell:restaurante:' + b.id + '.1'), /vagas abertas/);
    validate(await panel(worker, g, 'jobs', '0'));
    validate(await panel(worker, g, 'detail', o.id));
    const done = await Promise.allSettled([worker, other].map((w) => take(w, g, o.id, correct)));
    assert.equal(done.filter((x) => x.status === 'fulfilled').length, 1);
    assert.equal((await wallet(worker)) + (await wallet(other)), o.wage);
    assert.equal(await wallet(), before + o.revenue - o.wage);
    await assert.rejects(cancel(u, g, o.id));
    const person = done.find((x) => x.status === 'fulfilled').value;
    const hire = done[0].status === 'fulfilled' ? worker : other;
    assert.equal(person.id, o.id);
    validate(await panel(u, g, 'offer', 'restaurante', '', 'peixe', hire));
    const fish = await place('peixe', hire);
    const answer = ticket(fish).correct;
    await assert.rejects(take(hire === worker ? other : worker, g, fish.id, answer));
    await assert.rejects(take(hire, g, fish.id, answer));
    await db.fishingCatch.create({
      data: { ...opt(hire), fishKey: 'peixe_comum', quantity: 5, qualityTotal: 17 },
    });
    await take(hire, g, fish.id, answer);
    const bucket = await db.fishingCatch.findFirst({ where: opt(hire) });
    assert.deepEqual([bucket.quantity, bucket.qualityTotal], [2, 7]);
  });
  await t.test('B2B, career and finance', async () => {
    const o = await place('rede');
    await assert.rejects(take(other, g, o.id, ticket(o).correct));
    await take(worker, g, o.id, ticket(o).correct);
    assert.equal((await fetchB('porto', worker)).totalEarned, o.wage);
    assert.equal((await city(g)).count, 3);
    const r = await report(b);
    assert.equal(r.revenue - r.cost, (await wallet()) - 8000000);
    assert.match(await click('finance:restaurante'), /Variação líquida/);
  });
  await t.test('contracts, upgrade and stale clicks', async () => {
    await startContract(u, g, b.businessKey, 'local');
    assert.match(await claimContract(u, g, b.businessKey), /andamento/);
    await db.business.update({
      where: { id: b.id },
      data: { contractEndsAt: new Date(0), lastCollectedAt: new Date(0) },
    });
    const res = await Promise.all([
      claimContract(u, g, b.businessKey),
      claimContract(u, g, b.businessKey),
    ]);
    assert.equal(res.filter((x) => x.includes('entregue')).length, 1);
    assert.match(await startContract(u, g, b.businessKey, 'local'), /hoje/);
    const before = await wallet();
    await Promise.all([click('single:restaurante'), click('single:restaurante')]);
    assert.equal((await wallet()) - before, 980 * 24);
    assert.match(await click('plan:restaurante', 'storageTier'), /Confirmar/);
    await click('invest:' + b.id + ':storageTier:0');
    await click('invest:' + b.id + ':storageTier:0');
    assert.equal((await fetchB('restaurante')).storageTier, 1);
    await click('upgrade:restaurante:' + b.id + '.1');
    await click('upgrade:restaurante:' + b.id + '.1');
    assert.equal((await fetchB('restaurante')).level, 2);
    assert.match(await click('sell:restaurante:' + b.id + '.1'), /mudou/);
  });
  await t.test('refund and expiry once; no re-post after resale', async () => {
    await click('buy:barraca');
    const unit = await fetchB('barraca');
    const start = await wallet();
    const place2 = (kind) => post(u, g, unit.id, kind, false, null, 1, dayKey());
    const first = await place2('turno');
    validate(await panel(u, g, 'stop', 'barraca', '', first.id));
    await assert.rejects(cancel(worker, g, first.id));
    await cancel(u, g, first.id);
    assert.equal(await wallet(), start);
    const second = await place2('rede');
    await db.bizOrder.update({ where: { id: second.id }, data: { endsAt: new Date(0) } });
    await assert.rejects(take(worker, g, second.id, ticket(second).correct));
    assert.equal(await releaseExpired(u, g), second.wage);
    assert.equal(await releaseExpired(u, g), 0);
    assert.equal(await wallet(), start);
    await click('sell:barraca:' + unit.id + '.1');
    assert.equal(await fetchB('barraca'), null);
    await click('buy:barraca');
    const next = await fetchB('barraca');
    await assert.rejects(post(u, g, next.id, 'turno', false, null, 1, dayKey()));
  });
  await t.test('insufficient funds, team limit and access control', async () => {
    const poor = await db.business.create({ data: { ...opt('new'), businessKey: 'barraca' } });
    await assert.rejects(
      post('new', g, poor.id, 'turno', false, null, 1, dayKey()),
      /Saldo insuficiente/,
    );
    assert.equal(await db.bizOrder.count({ where: { businessId: poor.id } }), 0);
    let response;
    await handle({
      customId: 'biz:' + u + ':sell:restaurante',
      user: { id: other },
      guildId: g,
      reply: (p) => (response = p),
    });
    assert.equal(response.flags, MessageFlags.Ephemeral);
    await handle({
      customId: 'biz:' + u + ':jobs:0',
      user: { id: worker },
      guildId: g,
      deferReply: (p) => assert.equal(p.flags, MessageFlags.Ephemeral),
      editReply: (p) => (response = p),
    });
    assert.match(validate(response), new RegExp('biz:' + worker + ':'));
    const keys = ['startup', 'oficina', 'cafeteria', 'porto'];
    const gigs = [];
    for (const businessKey of keys) {
      const unit = await db.business.create({ data: { ...opt(), businessKey } });
      const o = await post(u, g, unit.id, 'turno', false, null, 1, dayKey());
      gigs.push(o);
    }
    const completed = await Promise.allSettled(gigs.map((o) => take('new', g, o.id, ticket(o).correct)));
    assert.equal(completed.filter((x) => x.status === 'fulfilled').length, 3);
    assert.equal(await db.bizOrder.count({ where: { worker: 'new', guildId: g } }), 3);
    const final = gigs.find((o, i) => completed[i].status === 'rejected');
    await assert.rejects(take('new', g, final.id, ticket(final).correct), /três serviços/);
  });
  await t.test('project needs four contributors and fifteen jobs in the same week', async () => {
    const records = Array.from({ length: 15 }, (_, i) => ({
      guildId: g,
      owner: 'company' + i,
      brand: 'Cliente',
      businessId: b.id,
      businessKey: 'restaurante',
      kind: 'turno',
      day: dayKey(),
      paidDay: dayKey(),
      wage: 100,
      revenue: 120,
      worker: 'guest' + (i % 4),
      endsAt: new Date(),
      closedAt: new Date(),
    }));
    await db.bizOrder.createMany({ data: records });
    assert.ok((await city(g)).won);
    assert.match(validate(await panel(u, g)), /🏆/);
  });
});
