import { businessIncomePerHour, getBusiness } from '../utils/businessData.js';
import { contractQuote, dayKey } from '../utils/economyExpansionCore.js';

export const colors = {
  iris: '#bea6ff',
  jade: '#6de5c8',
  solar: '#ffbc73',
  rosa: '#ff9cb4',
  azul: '#8dcfff',
};
export const tracks = {
  storageTier: ['Depósito', '+4 h de armazenamento'],
  speedTier: ['Automação', '−10% no tempo dos próximos contratos'],
  marketingTier: ['Marketing', '+5% na receita dos próximos contratos'],
};
export const supply = {
  barraca: ['cafeteria', 'Café para viagem', 'Montar kits'],
  cafeteria: ['barraca', 'Lanches artesanais', 'Separar cafés'],
  oficina: ['startup', 'Diagnóstico digital', 'Conferir peças'],
  agencia: ['oficina', 'Revisão da frota', 'Revisar anúncios'],
  restaurante: ['porto', 'Frete refrigerado', 'Organizar mesas'],
  startup: ['agencia', 'Campanha de lançamento', 'Testar versões'],
  resort: ['restaurante', 'Jantar executivo', 'Conferir reservas'],
  porto: ['resort', 'Hospedagem da tripulação', 'Despachar cargas'],
};
export function title(b) {
  return b.brand || getBusiness(b.businessKey).name;
}
export function rep(b) {
  return b.deliveries * 3 + b.contractsDone;
}
export function stage(b) {
  const n = b.level + Math.min(6, Math.floor(rep(b) / 5));
  return n >= 13 ? 'Ícone da cidade' : n >= 8 ? 'Referência' : n >= 4 ? 'Em expansão' : 'Comércio local';
}
export const num = (n) => n.toLocaleString('pt-BR');
export function week(now = Date.now()) {
  const d = Date.parse(dayKey(now)),
    monday = d - ((new Date(d).getUTCDay() + 6) % 7) * 86400000;
  const projects = ['Festival da orla', 'Feira de inovação', 'Circuito gastronômico', 'Mostra de verão'];
  return {
    start: new Date(monday).toISOString().slice(0, 10),
    end: monday + 7 * 86400000 + 10800000,
    name: projects[Math.floor(monday / 604800000) % 4],
  };
}
export function event(now = Date.now()) {
  const days = [
    ['Feira de rua', 'barraca', 'cafeteria'],
    ['Expo digital', 'agencia', 'startup'],
    ['Circuito costeiro', 'porto', 'oficina'],
    ['Noite na orla', 'restaurante', 'resort'],
  ];
  return days[Math.floor(Date.parse(dayKey(now)) / 86400000) % days.length];
}
export function quote(b, contract, now = Date.now()) {
  const q = contractQuote(contract, b.level, businessIncomePerHour(getBusiness(b.businessKey), b.level));
  const bonus = (b.marketingTier || 0) * 5 + (event(now).includes(b.businessKey) ? 10 : 0);
  const reward = Math.floor((q.reward * (100 + bonus)) / 100);
  return {
    ...q,
    reward,
    bonus,
    profit: reward - q.cost,
    minutes: Math.ceil((q.minutes * (10 - (b.speedTier || 0))) / 10),
  };
}
export class Refusal extends Error {}
export function check(condition, message = 'Esta opção mudou. Abra o painel novamente.') {
  if (!condition) throw new Refusal(message);
}
export function projectCost(b, track) {
  check(Object.hasOwn(tracks, track) && b[track] < 3);
  return Math.ceil(getBusiness(b.businessKey).upgradeBase * (b[track] + 1) * 0.45);
}
export function kinds(b) {
  return [
    'turno',
    'rede',
    ...(['restaurante', 'resort', 'porto'].includes(b.businessKey) ? ['peixe'] : []),
  ];
}
export function task(b, kind) {
  const [supplier, service, job] = supply[b.businessKey];
  if (kind === 'peixe') return ['Entrega de pescado', '3 peixes comuns do balde'];
  if (kind === 'rede') return [service, 'Exige ' + getBusiness(supplier).name];
  return [job, 'Aberto a qualquer membro'];
}
export function offer(b, kind, plus = false) {
  check(kinds(b).includes(kind));
  // The customer pays a fixed invoice. Employers split its margin with the team.
  const rate = businessIncomePerHour(getBusiness(b.businessKey), b.level);
  const wage =
    kind === 'peixe'
      ? 210
      : Math.min(1400, Math.max(60, Math.round(Math.sqrt(rate) * (kind === 'turno' ? 5 : 8))));
  const margin = Math.min(2800, Math.ceil(rate * (kind === 'turno' ? 0.35 : 0.55)));
  return { wage: wage + (plus ? Math.floor(margin / 3) : 0), revenue: wage + margin };
}
export function brandText(raw, max) {
  const text = raw.normalize('NFC').trim().replace(/ +/g, ' ');
  check(
    text.length <= max && /^[\p{L}\p{M}\p{N} .,&'’!+\-]*$/u.test(text),
    'Use letras, números e pontuação simples, sem links ou menções.',
  );
  check(!/\w\.\w|www|https?/iu.test(text), 'Remova o link da marca.');
  return text;
}
export function ticket(order) {
  // Three pick lists, only one matches both the batch number and the destination.
  const h = [...order.id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 0);
  const n = (h % 88) + 10,
    route = ['Norte', 'Sul', 'Leste', 'Oeste'],
    i = (h >>> 8) % 4,
    correct = h % 3;
  const options = [n + ' · ' + route[i], n + 1 + ' · ' + route[i], n + ' · ' + route[(i + 1) % 4]];
  return { correct, code: options[0], labels: options.map((_, j) => options[(j + 3 - correct) % 3]) };
}

const shifts = {
  barraca: ['Monte os combos', 'tacos', 'combos'],
  cafeteria: ['Separe as bandejas', 'cafés', 'bandejas'],
  oficina: ['Prepare as trocas', 'pneus', 'veículos'],
  agencia: ['Revise os anúncios', 'anúncios', 'campanhas'],
  restaurante: ['Organize o salão', 'lugares', 'mesas'],
  startup: ['Distribua o suporte', 'chamados', 'equipes'],
  resort: ['Prepare a recepção', 'chaves', 'andares'],
  porto: ['Distribua a carga', 'caixas', 'contêineres'],
};
export function assignment(o) {
  const lot = ticket(o);
  if (o.kind !== 'turno')
    return { ...lot, prompt: 'Selecione o lote e destino da ficha **' + lot.code + '**.' };
  const [title, items, groups] = shifts[o.businessKey];
  const seed = o.id.split('').reduce((s, c) => s + c.charCodeAt(0), 0);
  const size = o.businessKey === 'oficina' ? 4 : 2 + (seed % 4);
  const count = 2 + (seed % 6),
    quantity = count * size;
  const labels = lot.labels.map(
    (_, idx) => quantity + [0, size, -size][(idx + 3 - lot.correct) % 3] + ' ' + items,
  );
  return {
    labels,
    correct: lot.correct,
    prompt:
      '**' +
      title +
      '**\nSão ' +
      count +
      ' ' +
      groups +
      ' com ' +
      size +
      ' ' +
      items +
      ' em cada. Qual é o total de ' +
      items +
      '?',
  };
}
export function career(n) {
  const milestones = [
    [30, 'Especialista'],
    [12, 'Profissional'],
    [3, 'Assistente'],
    [0, 'Aprendiz'],
  ];
  const i = milestones.findIndex(([limit]) => n >= limit);
  return (
    milestones[i][1] +
    (i ? ' · ' + (milestones[i - 1][0] - n) + ' para ' + milestones[i - 1][1] : ' · nível máximo')
  );
}
