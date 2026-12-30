import { Prisma } from '@prisma/client';
import { SlashCommandBuilder, MessageFlags } from 'discord.js';
import { entry, releaseExpired } from '../../business/service.js';
import { check, Refusal, quote } from '../../business/rules.js';
import { createPanel } from '../../business/panel.js';
import { CONTRACTS, dayKey } from '../../utils/economyExpansionCore.js';
import prisma from '../../database/client.js';
import { spendCoins } from '../../utils/economyFunds.js';
import {
  BUSINESS_DEFS,
  BUSINESS_MAX_LEVEL,
  businessIncomePerHour,
  businessRefund,
  businessUpgradeCost,
  calculateBusinessIncome,
  getBusiness,
} from '../../utils/businessData.js';
import { buildUtilityV2 } from '../../utils/utilityV2.js';

class BusinessError extends Error {
  constructor(code, data = {}) {
    super(code);
    this.code = code;
    Object.assign(this, data);
  }
}

function formatCoins(value) {
  return Number(value).toLocaleString('pt-BR');
}

function businessChoice(option) {
  return option.addChoices(
    ...BUSINESS_DEFS.map((definition) => ({
      name: `${definition.emoji} ${definition.name}`.slice(0, 100),
      value: definition.key,
    })),
  );
}

function replyText(text, reply) {
  return reply(buildUtilityV2({ text }));
}

async function withTransaction(callback) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await prisma.$transaction(callback, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (error) {
      if (error?.code === 'P2034' && attempt < 2) continue;
      throw error;
    }
  }
  throw new Error('transaction-retries-exhausted');
}

async function collectBusiness(tx, business, now = Date.now()) {
  const income = calculateBusinessIncome(business, now);
  if (income.amount <= 0) {
    return { ...income, business, collected: false };
  }

  const updated = await tx.business.update({
    where: { id: business.id },
    data: {
      lastCollectedAt: income.nextCollectedAt,
      totalEarned: { increment: income.amount },
    },
  });
  await entry(tx, business, 'coleta', income.amount);
  return { ...income, business: updated, collected: true };
}

async function buyBusiness(userId, guildId, businessKey) {
  const definition = getBusiness(businessKey);
  if (!definition) throw new BusinessError('invalid-business');

  return withTransaction(async (tx) => {
    const existing = await tx.business.findUnique({
      where: { userId_guildId_businessKey: { userId, guildId, businessKey } },
    });
    if (existing) throw new BusinessError('already-owned', { definition });

    const spent = await spendCoins(tx, {
      userId,
      guildId,
      amount: definition.price,
    });
    if (!spent.ok) throw new BusinessError('funds', { available: spent.available, definition });

    const business = await tx.business.create({
      data: { userId, guildId, businessKey },
    });
    await entry(tx, business, 'compra', -definition.price);
    return { business, definition };
  });
}

async function collectBusinesses(userId, guildId, businessKey = null) {
  return withTransaction(async (tx) => {
    const businesses = await tx.business.findMany({
      where: {
        userId,
        guildId,
        ...(businessKey ? { businessKey } : {}),
      },
      orderBy: { createdAt: 'asc' },
    });
    if (!businesses.length) throw new BusinessError('not-owned');

    const now = Date.now();
    const collected = [];
    let total = 0;
    for (const business of businesses) {
      const result = await collectBusiness(tx, business, now);
      if (result.collected) {
        collected.push({ business, amount: result.amount });
        total += result.amount;
      }
    }
    if (total > 0) {
      await tx.economy.upsert({
        where: { userId_guildId: { userId, guildId } },
        create: { userId, guildId, balance: total },
        update: { balance: { increment: total } },
      });
    }
    return { businesses, collected, total };
  });
}

async function upgradeBusiness(userId, guildId, businessKey, expected) {
  const definition = getBusiness(businessKey);
  if (!definition) throw new BusinessError('invalid-business');

  return withTransaction(async (tx) => {
    const business = await tx.business.findUnique({
      where: { userId_guildId_businessKey: { userId, guildId, businessKey } },
    });
    if (!business) throw new BusinessError('not-owned', { definition });
    if (expected) check(expected === business.id + '.' + business.level);
    if (business.level >= BUSINESS_MAX_LEVEL)
      throw new BusinessError('max-level', { business, definition });

    const collected = await collectBusiness(tx, business);
    const cost = businessUpgradeCost(definition, business.level);
    const spent = await spendCoins(tx, { userId, guildId, amount: cost });
    if (!spent.ok) throw new BusinessError('funds', { available: spent.available, definition, cost });

    const upgraded = await tx.business.update({
      where: { id: business.id },
      data: { level: { increment: 1 } },
    });
    if (collected.collected) {
      await tx.economy.update({
        where: { userId_guildId: { userId, guildId } },
        data: { balance: { increment: collected.amount } },
      });
    }
    await entry(tx, business, 'nivel', -cost);
    return { business: upgraded, definition, cost, collected: collected.amount };
  });
}

async function sellBusiness(userId, guildId, businessKey, expected) {
  const definition = getBusiness(businessKey);
  if (!definition) throw new BusinessError('invalid-business');

  return withTransaction(async (tx) => {
    const business = await tx.business.findUnique({
      where: { userId_guildId_businessKey: { userId, guildId, businessKey } },
    });
    if (!business) throw new BusinessError('not-owned', { definition });

    const collected = await collectBusiness(tx, business);
    if (business.contractKey) throw new BusinessError('active-contract');
    check(expected === business.id + '.' + business.level);
    check(
      !(await tx.bizOrder.findFirst({ where: { guildId, businessId: business.id, closedAt: null } })),
      'Encerre as vagas abertas antes de vender.',
    );
    const refund = businessRefund(definition, business.level);
    await entry(tx, business, 'venda', refund);
    await tx.business.delete({ where: { id: business.id } });
    await tx.economy.upsert({
      where: { userId_guildId: { userId, guildId } },
      create: { userId, guildId, balance: refund + collected.amount },
      update: { balance: { increment: refund + collected.amount } },
    });
    return { business, definition, refund, collected: collected.amount };
  });
}

function errorMessage(error) {
  if (error instanceof Refusal) return error.message;
  if (error?.code === 'P2002' || error?.code === 'P2034')
    return 'Outra operação mudou o painel. Atualize e confira o saldo.';
  if (error instanceof BusinessError) {
    if (error.code === 'invalid-business')
      return 'Essa empresa não existe. Use `/empresa (Mercado)` para ver as opções.';
    if (error.code === 'already-owned') return `Você já possui a empresa **${error.definition.name}**.`;
    if (error.code === 'active-contract')
      return 'Conclua e receba o contrato antes de vender a empresa.';
    if (error.code === 'not-owned') return 'Você não possui essa empresa.';
    if (error.code === 'max-level') return `**${error.definition.name}** já está no nível máximo.`;
    if (error.code === 'funds') {
      return `Saldo insuficiente. Você possui **${formatCoins(error.available)} coins**, mas precisa de **${formatCoins(error.cost ?? error.definition.price)} coins**.`;
    }
  }
  console.error('[EMPRESA]', error);
  return 'Não foi possível concluir a operação da empresa agora.';
}

async function executeBusiness({ userId, guildId, action, businessKey, reply }) {
  if (!guildId) return replyText('❌ Este comando só pode ser usado dentro de um servidor.', reply);

  try {
    await releaseExpired(userId, guildId);
    if (action === 'comprar') {
      const result = await buyBusiness(userId, guildId, businessKey);
      return replyText(
        `## ✅ Empresa adquirida\n\n` +
          `${result.definition.emoji} Você comprou a **${result.definition.name}** por **${formatCoins(result.definition.price)} coins**.\n` +
          `Ela começa a gerar **${formatCoins(result.definition.incomePerHour)} coins por hora**.\n\n` +
          `Use \`/empresa\` para acompanhar seu negócio.`,
        reply,
      );
    }

    if (action === 'coletar') {
      const result = await collectBusinesses(userId, guildId, businessKey);
      if (!result.total) {
        return replyText(
          '## ⏳ Ainda não há lucro disponível\n\nSuas empresas ainda estão trabalhando. Volte depois para coletar.',
          reply,
        );
      }
      const lines = result.collected.map(
        (item) =>
          `${getBusiness(item.business.businessKey)?.emoji ?? '🏢'} **${getBusiness(item.business.businessKey)?.name ?? item.business.businessKey}**: +${formatCoins(item.amount)} coins`,
      );
      return replyText(
        `## 💰 Lucro coletado\n\n${lines.join('\n')}\n\n` +
          `Total recebido na carteira: **+${formatCoins(result.total)} coins**.`,
        reply,
      );
    }

    if (action === 'melhorar') {
      const result = await upgradeBusiness(userId, guildId, businessKey);
      return replyText(
        `## 📈 Empresa melhorada\n\n` +
          `${result.definition.emoji} **${result.definition.name}** agora está no nível **${result.business.level}/${BUSINESS_MAX_LEVEL}**.\n` +
          `Investimento: **${formatCoins(result.cost)} coins**\n` +
          `Nova renda: **${formatCoins(businessIncomePerHour(result.definition, result.business.level))} coins/h**` +
          (result.collected
            ? `\nLucro coletado antes do upgrade: **+${formatCoins(result.collected)} coins**`
            : ''),
        reply,
      );
    }

    if (action === 'vender') {
      if (businessKey) return reply(await businessPanel(userId, guildId, 'sell_confirm', businessKey));
      return replyText('Escolha a empresa que deseja vender no painel.', reply);
    }
    return replyText('Abra /empresa para gerenciar seus negócios.', reply);
  } catch (error) {
    return replyText(`❌ ${errorMessage(error)}`, reply);
  }
}

const money = (n) => formatCoins(n) + ' moedas';
export async function startContract(userId, guildId, key, contractKey, expected) {
  return withTransaction(async (tx) => {
    const def = getBusiness(key),
      contract = CONTRACTS.find((x) => x.key === contractKey);
    const b = await tx.business.findUnique({
      where: { userId_guildId_businessKey: { userId, guildId, businessKey: key } },
    });
    if (!def || !contract || !b) throw new BusinessError('not-owned');
    if (b.contractKey) throw new BusinessError('active-contract');
    const now = Date.now(),
      day = dayKey(now);
    // A per-user day claim survives selling/rebuying a business. Scoped to the guild and business.
    const claim = await tx.businessContractDay.findUnique({
      where: { guildId_userId_businessKey_day: { guildId, userId, businessKey: key, day } },
    });
    if (claim) return 'Esta empresa já iniciou um contrato hoje.';
    const q = quote(b, contract, now);
    if (expected) check(expected === b.id + '.' + q.cost + '.' + q.reward + '.' + q.minutes);
    if (!q.available) return 'Este contrato exige nível ' + contract.level + '.';
    if (q.cost) {
      const spent = await spendCoins(tx, { userId, guildId, amount: q.cost });
      if (!spent.ok) return 'Saldo insuficiente: precisa de ' + money(q.cost) + '.';
    }
    await entry(tx, b, 'contratoCusto', -q.cost);
    await tx.businessContractDay.create({ data: { guildId, userId, businessKey: key, day } });
    await tx.business.update({
      where: { id: b.id },
      data: {
        contractKey: contract.key,
        contractEndsAt: new Date(now + contract.minutes * 60000),
        contractReward: q.reward,
        contractDay: day,
      },
    });
    return 'Contrato iniciado! Receita garantida de ' + money(q.reward) + ' quando concluir.';
  });
}
export async function claimContract(userId, guildId, key) {
  return withTransaction(async (tx) => {
    const b = await tx.business.findUnique({
      where: { userId_guildId_businessKey: { userId, guildId, businessKey: key } },
    });
    if (!b?.contractKey) return 'Não há contrato pendente.';
    if (!b.contractEndsAt || b.contractEndsAt.getTime() > Date.now())
      return 'O contrato ainda está em andamento.';
    const reward = b.contractReward;
    await entry(tx, b, 'contrato', reward);
    await tx.business.update({
      where: { id: b.id },
      data: {
        contractKey: null,
        contractEndsAt: null,
        contractReward: 0,
        contractsDone: { increment: 1 },
        totalEarned: { increment: reward },
      },
    });
    await tx.economy.upsert({
      where: { userId_guildId: { userId, guildId } },
      create: { userId, guildId, balance: reward },
      update: { balance: { increment: reward } },
    });
    return 'Contrato entregue! +' + money(reward) + ' na carteira.';
  });
}
const { businessPanel, handleBusinessInteraction } = createPanel({
  collectBusiness,
  collectBusinesses,
  buyBusiness,
  sellBusiness,
  upgradeBusiness,
  startContract,
  claimContract,
  errorMessage,
});
export { businessPanel, handleBusinessInteraction };

const cmdEmpresa = {
  data: new SlashCommandBuilder()
    .setName('empresa')
    .setDescription('Abra seu painel de empresas e contratos')
    .addStringOption((o) =>
      o
        .setName('acao')
        .setDescription('Atalho opcional')
        .addChoices(
          ...['loja', 'minhas', 'comprar', 'coletar', 'melhorar', 'vender'].map((value) => ({
            name: value,
            value,
          })),
        ),
    )
    .addStringOption((o) =>
      businessChoice(o.setName('negocio').setDescription('Empresa para a ação selecionada')),
    ),
  name: 'empresa',
  aliases: ['empresas', 'negocio', 'negocios'],

  async execute(interaction) {
    if (!interaction.guildId)
      return interaction.reply({ content: 'Use em um servidor.', flags: MessageFlags.Ephemeral });
    const action = interaction.options.getString('acao');
    if (!action || action === 'minhas' || action === 'loja') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      return interaction.editReply(
        await businessPanel(
          interaction.user.id,
          interaction.guildId,
          action === 'loja' ? 'store' : 'home',
        ),
      );
    }
    await interaction.deferReply();
    return executeBusiness({
      userId: interaction.user.id,
      guildId: interaction.guildId,
      action,
      businessKey: interaction.options.getString('negocio'),
      reply: (payload) => interaction.editReply(payload),
    });
  },

  async executePrefix(message, args) {
    const aliases = {
      loja: 'loja',
      catalogo: 'loja',
      catálogo: 'loja',
      minhas: 'minhas',
      meus: 'minhas',
      status: 'minhas',
      comprar: 'comprar',
      compra: 'comprar',
      coletar: 'coletar',
      receber: 'coletar',
      melhorar: 'melhorar',
      upgrade: 'melhorar',
      vender: 'vender',
      venda: 'vender',
    };
    const action = aliases[args[0]?.toLowerCase()];
    if (message.guildId && args[0]?.toLowerCase() === 'vagas')
      return message.reply(await businessPanel(message.author.id, message.guildId, 'jobs'));
    if (message.guildId && (!action || action === 'minhas' || action === 'loja'))
      return message.reply(
        await businessPanel(message.author.id, message.guildId, action === 'loja' ? 'store' : 'home'),
      );
    return executeBusiness({
      userId: message.author.id,
      guildId: message.guildId,
      action,
      businessKey: args[1]?.toLowerCase() ?? null,
      reply: (payload) => message.reply(payload),
    });
  },
};

export default cmdEmpresa;
