import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle as S,
  ContainerBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
  ModalBuilder,
  StringSelectMenuBuilder,
  TextDisplayBuilder,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import db from '../database/client.js';
import { totalCoins } from '../utils/economyFunds.js';
import {
  BUSINESS_DEFS as defs,
  BUSINESS_MAX_LEVEL as max,
  businessIncomePerHour as rate,
  businessUpgradeCost as cost,
  businessRefund,
  calculateBusinessIncome as income,
  getBusiness as def,
  businessStorageHours,
} from '../utils/businessData.js';
import { dayKey, CONTRACTS } from '../utils/economyExpansionCore.js';
import {
  colors,
  title,
  rep,
  stage,
  tracks,
  check,
  num,
  projectCost,
  offer,
  task,
  assignment,
  event,
  quote,
  kinds,
  career,
  supply,
} from './rules.js';
import { invest, post, take, cancel, customize, releaseExpired, report, city } from './service.js';
import { cover, chart } from './art.js';

const clock = (t) => '<t:' + Math.floor(+t / 1000) + ':R>';
const cash = (n) => num(n) + ' moedas';
const receipt = {
  reserva: 'Reserva de vaga',
  pedido: 'Fatura paga',
  fornecimento: 'Fornecimento',
  coleta: 'Coleta',
  expansao: 'Expansão',
  nivel: 'Nível',
  compra: 'Aquisição',
  venda: 'Venda',
  contratoCusto: 'Preparo',
  contrato: 'Contrato',
  estorno: 'Estorno',
};
function identity(b, userId) {
  const m = new ModalBuilder()
    .setTitle('Identidade da empresa')
    .setCustomId('biz:' + userId + ':save:' + b.id);
  for (const [field, label, n] of [
    ['brand', 'Nome da marca', 28],
    ['motto', 'Slogan', 64],
    ['palette', 'Cor • iris, jade, solar, rosa ou azul', 5],
  ]) {
    const control = new TextInputBuilder()
      .setCustomId(field)
      .setStyle(TextInputStyle.Short)
      .setLabel(label)
      .setMaxLength(n)
      .setRequired(field === 'palette');
    if (b[field]) control.setValue(b[field]);
    m.addComponents(new ActionRowBuilder().addComponents(control));
  }
  return m;
}
function tools(userId) {
  const c = new ContainerBuilder().setAccentColor(0xbea6ff),
    files = [];
  const id = (a) => 'biz:' + userId + ':' + a;
  const say = (t) => c.addTextDisplayComponents(new TextDisplayBuilder().setContent(t));
  const row = (...parts) => c.addActionRowComponents(new ActionRowBuilder().addComponents(...parts));
  const btn = (action, label, style = S.Secondary, disabled = false) =>
    new ButtonBuilder().setLabel(label).setStyle(style).setDisabled(disabled).setCustomId(id(action));
  const select = (action, label, options) => {
    if (options.length)
      row(
        new StringSelectMenuBuilder().setCustomId(id(action)).setPlaceholder(label).addOptions(options),
      );
  };
  async function banner(fn, desc) {
    try {
      const bytes = await fn();
      files.push(new AttachmentBuilder(bytes, { name: 'distrito.png' }));
      c.addMediaGalleryComponents(
        new MediaGalleryBuilder().addItems(
          new MediaGalleryItemBuilder().setURL('attachment://distrito.png').setDescription(desc),
        ),
      );
    } catch (e) {
      console.warn('[EMPRESA] Arte indisponível', e.name);
    }
  }
  const finish = () => ({
    components: [c],
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: { parse: [] },
    attachments: [],
    files,
  });
  return { c, say, row, btn, select, banner, finish };
}

export function createPanel(api) {
  async function businessPanel(u, g, page = 'home', key = '', notice = '', arg = '', invite = '') {
    const ui = tools(u),
      { c, say, row, btn, select, banner, finish } = ui;
    const now = Date.now(),
      today = dayKey(now),
      where = { guildId: g, userId: u };
    const refund = await releaseExpired(u, g);
    const [owned, eco] = await Promise.all([
      db.business.findMany({ where, orderBy: { createdAt: 'asc' } }),
      db.economy.findUnique({ where: { userId_guildId: where } }),
    ]);
    const businesses = owned.filter((x) => def(x.businessKey)),
      b = businesses.find((x) => x.businessKey === key || x.id === key);
    const home = btn('home', 'Início'),
      back = () => row(btn('view:' + b.businessKey, 'Voltar'), home);
    const balance = cash(totalCoins(eco));
    if (notice) say('**' + notice + '**');
    if (refund) say('Vagas vencidas · ' + cash(refund) + ' devolvidas à carteira.');
    if (page === 'home') {
      const amounts = businesses.map((x) => income(x, now)),
        pending = amounts.reduce((s, v) => s + v.amount, 0);
      const ready = businesses.filter((x) => x.contractKey && +x.contractEndsAt <= now);
      const [name, ...sectors] = event(now);
      const [invites, project] = await Promise.all([
        db.bizOrder.count({
          where: { guildId: g, invited: u, closedAt: null, endsAt: { gt: new Date(now) } },
        }),
        city(g),
      ]);
      await banner(() => cover(null, true), 'Nicotine • Distrito comercial');
      say(
        '## ' +
          cash(pending) +
          ' disponíveis\n' +
          cash(amounts.reduce((s, x) => s + x.incomePerHour, 0)) +
          '/h  ·  ' +
          businesses.length +
          '/8 negócios  ·  Saldo ' +
          balance,
      );
      if (ready.length) say('**Contratos prontos** · ' + ready.map(title).join(', '));

      if (project.won)
        say(
          '🏆 **' +
            project.name +
            '** · ' +
            project.leaders.map((v) => '<@' + v.worker + '>').join(' · '),
        );
      if (invites) say('✉️ Você recebeu ' + invites + ' convite(s). Veja a central de trabalho.');
      say(
        '**Hoje · ' +
          name +
          '**\n+10% na receita de novos contratos de ' +
          sectors.map((x) => def(x).name).join(' e ') +
          '.',
      );
      if (!businesses.length)
        say('Comece com uma barraca de 5.000 moedas ou faça um turno sem investimento.');
      select(
        'manage',
        'Gerenciar minha empresa',
        businesses.map((x, i) => ({
          label: title(x),
          value: x.businessKey,
          emoji: def(x.businessKey).emoji,
          description: def(x.businessKey).name + ' · Nv. ' + x.level + ' · ' + cash(amounts[i].amount),
        })),
      );
      row(
        btn('collect', 'Coletar tudo', S.Success, !pending),
        btn('store', 'Mercado'),
        btn('rank', 'Ranking'),
      );
      row(
        btn('jobs:0', 'Trabalho', S.Primary),
        btn('city', 'Projeto semanal'),
        btn('home', 'Atualizar'),
      );
    } else if (page === 'store') {
      const available = defs
        .filter((d) => !businesses.some((x) => x.businessKey === d.key))
        .sort((a, b) => a.price - b.price);
      say(
        '## Mercado empresarial\nSaldo disponível · ' +
          balance +
          '\n-# Cada ramo pode fornecer serviços a outras empresas.',
      );
      say(
        available
          .map(
            (d) =>
              d.emoji +
              ' **' +
              d.name +
              '** · ' +
              num(d.price) +
              '  /  ' +
              num(d.incomePerHour) +
              ' por hora',
          )
          .join('\n') || 'Você já tem todas as empresas.',
      );
      select(
        'inspect',
        'Conhecer um negócio',
        available.map((d) => ({
          label: d.name,
          emoji: d.emoji,
          value: d.key,
          description: cash(d.price),
        })),
      );
      row(home);
    } else if (page === 'rank') {
      const [top, brands] = await Promise.all([
        db.business.groupBy({
          by: ['userId'],
          where: { guildId: g },
          _sum: { totalEarned: true },
          orderBy: { _sum: { totalEarned: 'desc' } },
          take: 8,
        }),
        db.business.findMany({
          where: { guildId: g, deliveries: { gt: 0 } },
          orderBy: { deliveries: 'desc' },
          take: 5,
        }),
      ]);
      say(
        '## Destaques do distrito\n**Parcerias concluídas**\n' +
          (brands
            .map((x, i) => i + 1 + '. ' + title(x) + ' · <@' + x.userId + '> · ' + x.deliveries)
            .join('\n') || 'Aguardando a primeira parceria.'),
      );
      say(
        '**Receita das empresas atuais**\n' +
          (top.map((x, i) => i + 1 + '. <@' + x.userId + '> · ' + cash(x._sum.totalEarned)).join('\n') ||
            'Ainda não há empresas.'),
      );
      row(home, btn('city', 'Projeto semanal'));
    } else if (page === 'city') {
      const p = await city(g);
      say(
        '## ' +
          p.name +
          '\nCada turno, entrega de peixe ou fornecimento concluído vale um ponto para o servidor.\n\n**' +
          p.count +
          '/15 serviços   •   ' +
          p.members +
          '/4 participantes**\n' +
          (p.won
            ? '🏆 Meta atingida! A vitrine da semana foi inaugurada.'
            : 'Ao bater as duas metas, a vitrine dos destaques aparece no painel inicial.') +
          '\n-# Próximo projeto ' +
          clock(p.end),
      );
      say(
        '**Equipe da semana**\n' +
          (p.leaders
            .map((v, i) => i + 1 + '. <@' + v.worker + '> · ' + v._count.id + ' serviço(s)')
            .join('\n') || 'Seja o primeiro a concluir um serviço.'),
      );
      row(btn('jobs:0', 'Ver oportunidades', S.Primary), home);
    } else if (page === 'jobs') {
      const offset = Number(key) || 0;
      const [open, done, all] = await Promise.all([
        db.bizOrder.findMany({
          where: {
            guildId: g,
            owner: { not: u },
            closedAt: null,
            endsAt: { gt: new Date(now) },
            OR: [{ invited: u }, { invited: null }],
          },
          orderBy: [{ invited: { sort: 'asc', nulls: 'last' } }, { endsAt: 'asc' }, { id: 'asc' }],
          skip: offset,
          take: 11,
        }),
        db.bizOrder.count({ where: { guildId: g, worker: u, paidDay: today } }),
        db.bizOrder.aggregate({
          where: { guildId: g, worker: u },
          _count: { id: true },
          _sum: { wage: true },
        }),
      ]);
      say(
        '## Central de trabalho\n**' +
          done +
          '/3** serviços hoje  ·  ' +
          num(all._count.id) +
          ' na carreira\n' +
          career(all._count.id) +
          '\nRecebido até hoje · ' +
          cash(all._sum.wage || 0) +
          '\n-# Convites vêm primeiro. Abra a ficha para ver os requisitos. O primeiro a concluir recebe.',
      );
      if (!open.length) say('Sem vagas nesta página. Donos podem publicar pela aba Equipe.');
      select(
        'job',
        'Ver ficha do serviço',
        open.slice(0, 10).map((o) => ({
          label: (o.invited ? '✉ ' : '') + o.brand + ' · ' + cash(o.wage),
          description: task(o, o.kind).join(' · '),
          value: o.id,
        })),
      );
      row(
        btn('jobs:' + Math.max(0, offset - 10) + ':previous', 'Anterior', S.Secondary, !offset),
        btn('jobs:' + offset, 'Atualizar'),
        btn('jobs:' + (offset + 10) + ':next', 'Próxima', S.Secondary, open.length <= 10),
        home,
      );
    } else if (page === 'detail') {
      const o = await db.bizOrder.findFirst({
        where: {
          id: key,
          guildId: g,
          owner: { not: u },
          closedAt: null,
          endsAt: { gt: new Date(now) },
          OR: [{ invited: u }, { invited: null }],
        },
      });
      check(o, 'Essa vaga saiu do mural.');
      const [job, needs] = task(o, o.kind),
        lot = assignment(o);
      const required = o.kind === 'rede' ? supply[o.businessKey][0] : null;
      const enough = !required || businesses.some((x) => x.businessKey === required);
      const fish =
        o.kind === 'peixe'
          ? await db.fishingCatch.findFirst({ where: { ...where, fishKey: 'peixe_comum' } })
          : null;
      const missing = o.kind === 'peixe' ? Math.max(0, 3 - (fish?.quantity || 0)) : 0;
      say(
        '## ' +
          o.brand +
          '  /  ' +
          job +
          '\n<@' +
          o.owner +
          '> · até ' +
          clock(o.endsAt) +
          '\n**Pagamento reservado · ' +
          cash(o.wage) +
          '**\n' +
          needs,
      );
      if (missing || !enough)
        say(
          missing
            ? 'Faltam ' + missing + ' peixes comuns no seu balde. Use /pescar para completar a entrega.'
            : 'Adquira a empresa fornecedora no mercado para entregar este pedido.',
        );
      else {
        say(
          lot.prompt +
            (o.kind === 'peixe' ? ' A confirmação consome 3 peixes comuns.' : '') +
            ' A resposta correta encerra o serviço e libera o pagamento.',
        );
        row(...lot.labels.map((v, i) => btn('take:' + o.id + ':' + i, v, S.Primary)));
      }
      row(btn('jobs:0', 'Voltar'));
    } else if (!b) {
      const d = def(key);
      if (!d || page !== 'view') {
        row(home);
        say('Empresa indisponível.');
        return finish();
      }
      await banner(() => cover({ businessKey: key, level: 1, contractsDone: 0, deliveries: 0 }), d.name);
      say(
        '## ' +
          d.name +
          '\n' +
          d.description +
          '\n**' +
          cash(d.price) +
          '** · ' +
          cash(d.incomePerHour) +
          '/h · 24 h de capacidade\n-# O pagamento usa a carteira e, se necessário, o banco.',
      );
      row(btn('buy:' + key, 'Comprar', S.Success, totalCoins(eco) < d.price), btn('store', 'Voltar'));
    } else {
      const d = def(b.businessKey),
        v = income(b, now),
        stamp = b.id + '.' + b.level;
      c.setAccentColor(parseInt((colors[b.palette] || colors.iris).slice(1), 16));
      key = b.businessKey;
      if (page === 'view') {
        await banner(() => cover(b), title(b) + ' · ' + stage(b) + ' · nível ' + b.level);
        const hours = businessStorageHours(b),
          pct = Math.min(100, Math.floor((v.amount * 100) / (hours * v.incomePerHour)));
        say(
          '## ' +
            d.emoji +
            ' ' +
            title(b) +
            (b.motto ? '\n*' + b.motto + '*' : '') +
            '\n' +
            d.name +
            ' · ' +
            cash(v.incomePerHour) +
            '/h · ' +
            rep(b) +
            ' de reputação',
        );
        say(
          '**' +
            cash(v.amount) +
            ' para coletar**  ·  ' +
            pct +
            '% de ' +
            hours +
            ' h\n-# ' +
            b.contractsDone +
            ' contratos · ' +
            b.deliveries +
            ' parcerias · nível ' +
            b.level +
            '/' +
            max,
        );
        if (b.contractKey)
          say(
            '**Contrato em andamento** · ' +
              cash(b.contractReward) +
              ' · entrega ' +
              clock(b.contractEndsAt),
          );
        row(
          btn('single:' + key, 'Coletar', S.Success, !v.amount),
          b.contractKey
            ? btn('claim:' + key, 'Receber contrato', S.Primary, +b.contractEndsAt > now)
            : btn('contracts:' + key, 'Contratos'),
          btn('team:' + key, 'Equipe', S.Primary),
        );
        row(
          btn('grow:' + key, 'Melhorias'),
          btn('finance:' + key, 'Caixa'),
          btn('edit:' + b.id, 'Marca'),
          btn('sell_confirm:' + key, 'Vender'),
          home,
        );
      } else if (page === 'grow') {
        say(
          '## Expansão · ' +
            title(b) +
            '\nSaldo · ' +
            balance +
            '\n**Nível ' +
            b.level +
            '/' +
            max +
            '** · ' +
            cash(v.incomePerHour) +
            '/h',
        );
        if (b.level < max)
          row(btn('upgrade_confirm:' + key, 'Próximo nível · ' + cash(cost(d, b.level)), S.Primary));
        const options = [];
        for (const [track, [label, benefit]] of Object.entries(tracks)) {
          say('**' + label + ' · ' + b[track] + '/3**\n' + benefit + ' por etapa.');
          if (b[track] < 3)
            options.push({ label, description: cash(projectCost(b, track)), value: track });
        }
        select('plan:' + key, 'Escolher especialização', options);
        back();
      } else if (page === 'plan') {
        const price = projectCost(b, arg);
        say(
          '## ' +
            tracks[arg][0] +
            ' · etapa ' +
            (b[arg] + 1) +
            '\n' +
            tracks[arg][1] +
            '\n**Custo · ' +
            cash(price) +
            '**\n-# Especializações não são reembolsadas na venda.',
        );
        row(
          btn('invest:' + b.id + ':' + arg + ':' + b[arg], 'Confirmar', S.Success),
          btn('grow:' + key, 'Cancelar'),
        );
      } else if (page === 'upgrade_confirm') {
        check(b.level < max);
        say(
          '## Ampliar ' +
            title(b) +
            '\nNível ' +
            b.level +
            ' → ' +
            (b.level + 1) +
            '\n**' +
            cash(cost(d, b.level)) +
            '** · nova receita ' +
            cash(rate(d, b.level + 1)) +
            '/h',
        );
        row(
          btn('upgrade:' + key + ':' + stamp, 'Confirmar melhoria', S.Success),
          btn('grow:' + key, 'Cancelar'),
        );
      } else if (page === 'sell_confirm') {
        const open = await db.bizOrder.count({ where: { businessId: b.id, closedAt: null } });
        say(
          '## Vender ' +
            title(b) +
            '\n**Reembolso · ' +
            cash(businessRefund(d, b.level)) +
            '**\nMais ' +
            cash(v.amount) +
            ' de produção. A marca, reputação e especializações desta unidade serão perdidas.' +
            (open || b.contractKey ? '\nEncerre vagas e contratos primeiro.' : ''),
        );
        row(
          btn('sell:' + key + ':' + stamp, 'Confirmar venda', S.Danger, !!(open || b.contractKey)),
          btn('view:' + key, 'Cancelar'),
        );
      } else if (page === 'contracts') {
        const daily = await db.businessContractDay.findFirst({
          where: { ...where, businessKey: key, day: today },
        });
        say(
          '## Contratos · ' +
            title(b) +
            '\n' +
            (b.contractKey
              ? 'Há uma entrega em andamento.'
              : daily
                ? 'Limite diário atingido.'
                : 'Um por dia. A produção continua durante o contrato.'),
        );
        if (!daily && !b.contractKey)
          select(
            'contract_select:' + key,
            'Conferir proposta',
            CONTRACTS.filter((x) => x.level <= b.level).map((x) => {
              const q = quote(b, x, now);
              return {
                label: x.name,
                value: x.key,
                description:
                  q.minutes + ' min · lucro ' + cash(q.profit) + ' · bônus de ' + q.bonus + '%',
              };
            }),
          );
        back();
      } else if (page === 'proposal') {
        const job = CONTRACTS.find((x) => x.key === arg);
        check(job);
        const q = quote(b, job, now);
        say(
          '## ' +
            job.name +
            ' · ' +
            q.minutes +
            ' min\nPreparo · ' +
            cash(q.cost) +
            '\nReceita · ' +
            cash(q.reward) +
            ' (+' +
            q.bonus +
            '%)\n**Lucro · ' +
            cash(q.profit) +
            '**',
        );
        row(
          btn(
            'contract:' + key + ':' + arg + ':' + [b.id, q.cost, q.reward, q.minutes].join('.'),
            'Iniciar',
            S.Success,
            !q.available,
          ),
          btn('contracts:' + key, 'Voltar'),
        );
      } else if (page === 'finance') {
        const r = await report(b);
        say('## Caixa · ' + title(b) + '\nÚltimos 7 dias · movimentos registrados desde a atualização');
        await banner(() => chart(b, r), 'Entradas e saídas dos últimos sete dias');
        say(
          'Entradas **' +
            num(r.revenue) +
            '** · Saídas **' +
            num(r.cost) +
            '**\nVariação líquida **' +
            cash(r.revenue - r.cost) +
            '**',
        );
        say(
          '**Últimos lançamentos**\n' +
            (r.latest
              .map(
                (x) =>
                  clock(x.createdAt) +
                  ' · ' +
                  receipt[x.kind] +
                  ' · ' +
                  (x.amount > 0 ? '+' : '') +
                  num(x.amount),
              )
              .join('\n') || 'Ainda sem movimentação.') +
            '\n-# Inclui compras, melhorias, reservas e estornos. Valores pagos pela carteira e pelo banco.',
        );
        back();
      } else await team(ui, b, page, arg, invite, now);
    }
    return finish();
  }

  async function handleBusinessInteraction(i) {
    const [, owner, action, key, arg, extra, invite, level, day] = i.customId.split(':'),
      u = i.user.id,
      g = i.guildId;
    if (g && owner !== u && ['jobs', 'city', 'store', 'rank', 'home'].includes(action)) {
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      return i.editReply(await businessPanel(u, g, action, action === 'jobs' ? '0' : ''));
    }
    if (!g || owner !== u)
      return i.reply({
        content: 'Use /empresa para abrir seu próprio painel.',
        flags: MessageFlags.Ephemeral,
      });
    if (action === 'edit') {
      const b = await db.business.findFirst({ where: { id: key, userId: u, guildId: g } });
      if (!b) return i.reply({ content: 'Empresa indisponível.', flags: MessageFlags.Ephemeral });
      return i.showModal(identity(b, u));
    }
    const privateView =
      (action === 'finance' || action === 'job') && !i.message?.flags?.has(MessageFlags.Ephemeral);
    if (privateView) await i.deferReply({ flags: MessageFlags.Ephemeral });
    else await i.deferUpdate();
    const selected = i.values?.[0];
    let page = 'home',
      target = key,
      notice = '',
      param = '',
      to = '';
    try {
      switch (action) {
        case 'home':
        case 'store':
        case 'rank':
        case 'view':
        case 'sell_confirm':
        case 'contracts':
        case 'upgrade_confirm':
        case 'finance':
        case 'team':
        case 'grow':
        case 'city':
        case 'jobs':
          page = action;
          break;
        case 'manage':
        case 'inspect':
          page = 'view';
          target = selected;
          break;
        case 'job':
          page = 'detail';
          target = selected;
          break;
        case 'plan':
          page = 'plan';
          param = selected;
          break;
        case 'save': {
          const read = (f) => i.fields.getTextInputValue(f);
          await customize(u, g, key, read('brand'), read('motto'), read('palette').trim().toLowerCase());
          page = 'view';
          notice = 'Marca atualizada.';
          break;
        }
        case 'invest':
          await invest(u, g, key, arg, Number(extra), api.collectBusiness);
          page = 'grow';
          notice = 'Melhoria instalada.';
          break;
        case 'type':
          page = 'offer';
          param = selected;
          break;
        case 'invite':
          page = 'offer';
          param = arg;
          to = selected === 'public' ? '' : selected;
          break;
        case 'post': {
          const o = await post(
            u,
            g,
            key,
            arg,
            extra === '1',
            invite === 'all' ? '' : invite,
            Number(level),
            day,
          );
          notice = 'Vaga publicada. ' + cash(o.wage) + ' reservadas.';
          page = 'team';
          break;
        }
        case 'stop':
          page = 'stop';
          param = selected;
          break;
        case 'cancel': {
          const o = await cancel(u, g, arg);
          notice = 'Reserva devolvida · ' + cash(o.wage) + '.';
          target = o.businessId;
          page = 'team';
          break;
        }
        case 'take': {
          const o = await take(u, g, key, Number(arg));
          notice = 'Entrega concluída · +' + cash(o.wage) + ' na carteira.';
          target = '0';
          page = 'jobs';
          break;
        }
        case 'collect':
        case 'single': {
          const r = await api.collectBusinesses(u, g, action === 'single' ? key : null);
          notice = 'Lucro recebido · ' + cash(r.total);
          if (action === 'single') page = 'view';
          break;
        }
        case 'buy':
          await api.buyBusiness(u, g, key);
          page = 'view';
          notice = 'Empresa adquirida.';
          break;
        case 'upgrade':
          check(arg);
          await api.upgradeBusiness(u, g, key, arg);
          page = 'view';
          notice = 'Nível ampliado.';
          break;
        case 'sell': {
          check(arg);
          const r = await api.sellBusiness(u, g, key, arg);
          notice = 'Venda e lucro pendente · +' + cash(r.refund + r.collected);
          break;
        }
        case 'claim':
          page = 'view';
          notice = await api.claimContract(u, g, key);
          break;
        case 'contract_select':
          page = 'proposal';
          param = selected;
          break;
        case 'contract':
          check(extra);
          page = 'view';
          notice = await api.startContract(u, g, key, arg, extra);
          break;
        default:
          check(false);
      }
    } catch (e) {
      notice = api.errorMessage(e);
      page = 'home';
    }
    try {
      return await i.editReply(await businessPanel(u, g, page, target, notice, param, to));
    } catch (e) {
      return i.editReply(
        await businessPanel(u, g, 'home', '', [notice, api.errorMessage(e)].filter(Boolean).join(' ')),
      );
    }
  }
  return { businessPanel, handleBusinessInteraction };
}

async function team({ say, select, row, btn }, b, page, arg, invite, now) {
  const key = b.businessKey,
    day = dayKey(now),
    back = btn('team:' + key, 'Voltar');
  const where = { businessId: b.id, guildId: b.guildId };
  const [current, crew] = await Promise.all([
    db.bizOrder.findMany({
      where: { ...where, OR: [{ closedAt: null }, { day }] },
      orderBy: { createdAt: 'desc' },
    }),
    db.bizOrder.groupBy({
      by: ['worker'],
      where: { ...where, worker: { not: null } },
      _count: { id: true },
      _sum: { wage: true },
      orderBy: { _count: { id: 'desc' } },
      take: 8,
    }),
  ]);
  const open = current.filter((x) => !x.closedAt);
  if (page === 'team') {
    say(
      '## Equipe · ' +
        title(b) +
        '\n**' +
        open.length +
        ' vaga(s)** · ' +
        cash(open.reduce((s, x) => s + x.wage, 0)) +
        ' em reserva\n-# Um anúncio por modalidade por dia. Cancelar devolve o pagamento, sem reabrir a cota.',
    );
    if (open.length)
      say(
        open
          .map(
            (o) =>
              '• ' +
              task(b, o.kind)[0] +
              ' · ' +
              cash(o.wage) +
              ' · ' +
              clock(o.endsAt) +
              (o.invited ? ' · <@' + o.invited + '>' : ''),
          )
          .join('\n'),
      );
    say(
      '**Colaboradores mais ativos**\n' +
        (crew
          .map((x) => '<@' + x.worker + '> · ' + x._count.id + ' entrega(s) · ' + cash(x._sum.wage))
          .join('\n') || 'Ao concluir um serviço, o membro pode ser convidado novamente.'),
    );
    const options = kinds(b)
      .filter((k) => !current.some((o) => o.day === day && o.kind === k))
      .map((k) => ({ value: k, label: task(b, k)[0], description: task(b, k)[1] }));
    if (!options.length) say('Cotas utilizadas. Renovação à meia-noite de Brasília.');
    select('type:' + key, 'Abrir vaga ou fazer encomenda', options);
    select(
      'stop:' + key,
      'Encerrar uma vaga',
      open.map((o) => ({
        label: task(b, o.kind)[0] + ' · ' + cash(o.wage),
        description: 'Publicada em ' + o.day,
        value: o.id,
      })),
    );
    row(btn('view:' + key, 'Voltar'), btn('jobs:0', 'Ver mural'));
  } else if (page === 'stop') {
    const o = open.find((x) => x.id === arg);
    check(o);
    say(
      '## Cancelar ' +
        task(b, o.kind)[0] +
        '?\n' +
        cash(o.wage) +
        ' voltarão à carteira. Sua cota de hoje não é reposta.',
    );
    row(btn('cancel:' + key + ':' + o.id, 'Cancelar vaga', S.Danger), back);
  } else if (page === 'offer') {
    const [label, needs] = task(b, arg),
      regular = offer(b, arg),
      premium = offer(b, arg, true);
    say(
      '## ' +
        label +
        '\n' +
        needs +
        ' · ' +
        (invite ? 'Convite para <@' + invite + '>' : 'Vaga pública') +
        '\n**Cliente paga ' +
        cash(regular.revenue) +
        ' ao concluir.**\nO pagamento sai da carteira ou banco agora e fica reservado por 24 h. Se expirar, ele volta na próxima abertura do painel.',
    );
    say(
      '**Padrão** · paga ' +
        num(regular.wage) +
        ' · sobra ' +
        cash(regular.revenue - regular.wage) +
        '\n**Com bônus** · paga ' +
        num(premium.wage) +
        ' · sobra ' +
        cash(premium.revenue - premium.wage),
    );
    if (crew.length)
      say('**Convites exclusivos**\n' + crew.map((x, i) => i + 1 + '. <@' + x.worker + '>').join(' · '));
    if (crew.length)
      select('invite:' + key + ':' + arg, 'Mural ou convite exclusivo', [
        { label: 'Mural público', value: 'public' },
        ...crew.map((x, i) => ({
          label: 'Colaborador ' + (i + 1),
          value: x.worker,
          description: x._count.id + ' entrega(s) concluídas',
        })),
      ]);
    const publish = (option) => ['post', b.id, arg, option, invite || 'all', b.level, day].join(':');
    row(btn(publish(0), 'Publicar padrão', S.Primary), btn(publish(1), 'Com bônus', S.Success), back);
  } else check(false);
}
