import prisma from '../database/client.js';
import { economyTransaction as atomic } from '../utils/economyExpansion.js';
import { spendCoins } from '../utils/economyFunds.js';
import { dayKey } from '../utils/economyExpansionCore.js';
import { check, colors, brandText, offer, supply, ticket, projectCost, title, week } from './rules.js';

export async function entry(tx, b, kind, amount, userId = b.userId) {
  if (amount)
    await tx.bizEntry.create({
      data: { guildId: b.guildId, businessId: b.id, userId, kind, amount, day: dayKey() },
    });
}
async function credit(tx, guildId, userId, amount) {
  await tx.economy.upsert({
    where: { userId_guildId: { userId, guildId } },
    create: { userId, guildId, balance: amount },
    update: { balance: { increment: amount } },
  });
}
async function charge(tx, b, amount, kind) {
  const { userId, guildId } = b;
  check(
    (await spendCoins(tx, { userId, guildId, amount })).ok,
    'Saldo insuficiente na carteira e no banco.',
  );
  await entry(tx, b, kind, -amount);
}
async function mine(tx, userId, guildId, id) {
  const b = await tx.business.findFirst({ where: { userId, guildId, id } });
  check(b, 'Empresa indisponível ou de outro membro.');
  return b;
}
export function customize(u, g, id, name, motto, palette) {
  return atomic(async (tx) => {
    const b = await mine(tx, u, g, id);
    check(Object.hasOwn(colors, palette), 'Cores disponíveis: iris, jade, solar, rosa e azul.');
    return tx.business.update({
      where: { id: b.id },
      data: { brand: brandText(name, 28) || null, motto: brandText(motto, 64) || null, palette },
    });
  });
}
export function invest(u, g, id, track, tier, collect) {
  return atomic(async (tx) => {
    const b = await mine(tx, u, g, id);
    const cost = projectCost(b, track);
    check(b[track] === tier);
    if (track === 'storageTier') {
      const { amount } = await collect(tx, b);
      if (amount) await credit(tx, g, u, amount);
    }
    await charge(tx, b, cost, 'expansao');
    return tx.business.update({ where: { id }, data: { [track]: { increment: 1 } } });
  });
}
export function post(userId, guildId, id, kind, plus, invited, expectedLevel, expectedDay) {
  return atomic(async (tx) => {
    const b = await mine(tx, userId, guildId, id),
      day = dayKey(),
      businessKey = b.businessKey;
    check(expectedLevel === b.level && expectedDay === day);
    const data = offer(b, kind, plus);
    if (invited)
      check(
        invited !== userId &&
          !!(await tx.bizOrder.findFirst({ where: { guildId, businessId: id, worker: invited } })),
      );
    const slot = { guildId, owner: userId, businessKey, day, kind };
    check(
      !(await tx.bizOrder.findFirst({ where: slot })),
      'Você já usou esta modalidade hoje. Novas vagas à meia-noite de Brasília.',
    );
    await charge(tx, b, data.wage, 'reserva');
    return tx.bizOrder.create({
      data: {
        ...slot,
        ...data,
        businessId: id,
        brand: title(b),
        invited: invited || null,
        endsAt: new Date(Date.now() + 86400000),
      },
    });
  });
}
async function close(tx, o, worker = null) {
  const closedAt = new Date();
  const result = await tx.bizOrder.updateMany({
    where: { id: o.id, closedAt: null },
    data: { closedAt, worker, paidDay: worker ? dayKey(+closedAt) : null },
  });
  check(result.count === 1, 'Esta vaga já foi encerrada.');
  if (!worker) {
    await credit(tx, o.guildId, o.owner, o.wage);
    await entry(tx, { id: o.businessId, guildId: o.guildId, userId: o.owner }, 'estorno', o.wage);
  }
}
export function cancel(userId, guildId, id) {
  return atomic(async (tx) => {
    const o = await tx.bizOrder.findFirst({ where: { id, guildId, owner: userId, closedAt: null } });
    check(o, 'A vaga já foi encerrada ou pertence a outro membro.');
    await close(tx, o);
    return o;
  });
}
// Refund on next access, no background job or timers.
export async function releaseExpired(owner, guildId) {
  const where = { guildId, owner, closedAt: null, endsAt: { lte: new Date() } };
  if (!(await prisma.bizOrder.findFirst({ where, select: { id: true } }))) return 0;
  return atomic(async (tx) => {
    const list = await tx.bizOrder.findMany({ where, orderBy: { id: 'asc' } });
    for (const o of list) await close(tx, o);
    return list.reduce((s, o) => s + o.wage, 0);
  });
}
export function take(userId, guildId, id, choice) {
  return atomic(async (tx) => {
    const o = await tx.bizOrder.findFirst({ where: { guildId, id, closedAt: null } });
    check(o && +o.endsAt > Date.now(), 'Esta oportunidade foi preenchida ou expirou.');
    check(o.owner !== userId, 'Você não pode assumir sua própria vaga.');
    check(!o.invited || o.invited === userId, 'Convite reservado a outro membro.');
    const paidDay = dayKey();
    check(
      (await tx.bizOrder.count({ where: { guildId, worker: userId, paidDay } })) < 3,
      'Você já concluiu três serviços hoje. Volte amanhã.',
    );
    check(
      ticket(o).correct === choice,
      'A resposta não confere. Nenhum item foi retirado. Confira a ficha e tente novamente.',
    );
    const client = await mine(tx, o.owner, guildId, o.businessId);
    let provider;
    if (o.kind === 'rede') {
      provider = await tx.business.findFirst({
        where: { guildId, userId, businessKey: supply[o.businessKey][0] },
      });
      check(provider, 'Você precisa da empresa fornecedora indicada.');
    }
    if (o.kind === 'peixe') {
      const fish = await tx.fishingCatch.findFirst({
        where: { guildId, userId, fishKey: 'peixe_comum' },
      });
      check(fish?.quantity >= 3, 'Faltam peixes comuns no seu balde.');
      const quality = Math.floor((fish.qualityTotal * 3) / fish.quantity);
      await tx.fishingCatch.update({
        where: { id: fish.id },
        data: { quantity: { decrement: 3 }, qualityTotal: { decrement: quality } },
      });
    }
    await close(tx, o, userId);
    await credit(tx, guildId, userId, o.wage);
    await credit(tx, guildId, o.owner, o.revenue);
    await tx.business.update({
      where: { id: client.id },
      data: { totalEarned: { increment: o.revenue }, deliveries: { increment: 1 } },
    });
    await entry(tx, client, 'pedido', o.revenue);
    if (provider) {
      await tx.business.update({
        where: { id: provider.id },
        data: { totalEarned: { increment: o.wage }, deliveries: { increment: 1 } },
      });
      await entry(tx, provider, 'fornecimento', o.wage);
    }
    return o;
  });
}
export async function report(b, now = Date.now()) {
  const days = Array.from({ length: 7 }, (_, i) => dayKey(now - (6 - i) * 86400000));
  const where = { businessId: b.id, day: { gte: days[0] } };
  const [groups, latest] = await Promise.all([
    prisma.bizEntry.groupBy({ by: ['day', 'kind'], where, _sum: { amount: true } }),
    prisma.bizEntry.findMany({ where, orderBy: { createdAt: 'desc' }, take: 5 }),
  ]);
  const series = days.map((day) => {
    const values = groups.filter((x) => x.day === day).map((x) => x._sum.amount);
    return {
      day,
      income: values.reduce((s, v) => s + Math.max(v, 0), 0),
      expense: values.reduce((s, v) => s + Math.max(-v, 0), 0),
    };
  });
  return {
    series,
    latest,
    revenue: series.reduce((s, v) => s + v.income, 0),
    cost: series.reduce((s, v) => s + v.expense, 0),
  };
}
export async function city(guildId) {
  const project = week(),
    where = { guildId, paidDay: { gte: project.start } };
  // Aggregate once per district, even if a member completed several jobs.
  const people = await prisma.bizOrder.groupBy({
    by: ['worker'],
    where,
    _count: { id: true },
    orderBy: [{ _count: { id: 'desc' } }, { worker: 'asc' }],
  });
  const count = people.reduce((sum, row) => sum + row._count.id, 0);
  return {
    ...project,
    count,
    leaders: people.slice(0, 5),
    members: people.length,
    won: count >= 15 && people.length >= 4,
  };
}
