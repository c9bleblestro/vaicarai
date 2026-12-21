export const pages = ['Conversa', 'Na call', 'Eventos', 'Comunidade'];
export const ranks = ['Bloqueada', 'Comum', 'Incomum', 'Rara', 'Épica', 'Lendária'];
export const palette = ['#bdb4ce', '#e0dcf5', '#84edcc', '#81d6ff', '#c097ff', '#ffcf6d'];
export const covers = [
  ['Amora', 0, '#241842', '#955ce9', '#ff9ecf'],
  ['Morango', 150, '#421935', '#d84e8e', '#ffbc97'],
  ['Menta', 250, '#102f3a', '#1c947d', '#a2eee0'],
  ['Mirtilo', 350, '#19234c', '#516fe1', '#97dbff'],
];
export const cards = [
  ['Papo doce', 'msg', 'mensagens válidas', [100, 300, 750, 1500, 3000]],
  ['Diário', 'chatDays', 'dias de conversa', [1, 4, 10, 20, 40]],
  ['Correio', 'replies', 'respostas a outras pessoas', [3, 12, 30, 80, 160]],
  ['Na escuta', 'voice', 'minutos em call', [120, 480, 1200, 3000, 6000]],
  ['Em coro', 'group', 'minutos com 3 ou mais', [10, 60, 180, 600, 1500]],
  ['Nas nuvens', 'voiceDays', 'dias com 5 min de call', [1, 4, 10, 20, 40]],
  ['Confete', 'events', 'eventos com presença confirmada', [1, 3, 6, 12, 24]],
  ['Sabe-tudo', 'quiz', 'quizzes confirmados', [1, 2, 5, 10, 20]],
  ['Pódio', 'eventDays', 'dias de evento', [1, 3, 6, 12, 20]],
  ['Coração', 'help', 'ajudas reconhecidas', [1, 3, 6, 12, 24]],
  ['Brotinho', 'days', 'dias de participação', [1, 5, 15, 30, 60]],
  ['Estrelinha', 'mix', 'dias de conversa e call (5 min)', [1, 3, 7, 15, 30]],
].map(([name, key, label, goals], id) => ({ id, name, key, label, goals, page: Math.floor(id / 3) }));
const clock = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
export const dateKey = (ms = Date.now()) => clock.format(ms);
export const number = (n) => Number(n).toLocaleString('pt-BR');
export function fresh() {
  return {
    stats: {},
    months: {},
    paid: {},
    points: 0,
    owned: [0],
    cover: 0,
    favs: [],
    recent: [],
    day: '',
    today: {},
  };
}
export function collection(book) {
  return cards.map((c) => {
    const value = book.stats[c.key] || 0,
      rank = c.goals.filter((n) => value >= n).length;
    return { ...c, rank, value, goal: c.goals[rank] ?? c.goals[4], secret: c.id === 11 && !rank };
  });
}
export function summary(book, period) {
  const stats = {};
  for (const [key, row] of Object.entries(book.months)) {
    if (key.startsWith(period)) for (const [k, n] of Object.entries(row)) stats[k] = (stats[k] || 0) + n;
  }
  const earned = Object.entries(book.paid).filter(([, date]) => date.startsWith(period));
  const pieces = earned
    .filter(([id]) => id.startsWith('c'))
    .map(([id]) => id.split('-').map((x) => Number(x.replace('c', ''))));
  const top = pieces.sort((a, b) => b[1] - a[1])[0];
  const unlocked = pieces.filter(([, rank]) => rank === 1).length;
  return {
    stats,
    top,
    unlocked,
    upgrades: pieces.length - unlocked,
    pages: earned.filter(([k]) => k.startsWith('p')).length,
  };
}
function awards(book, month) {
  const list = collection(book);
  const pay = (id, amount) => {
    if (book.paid[id]) return;
    book.paid[id] = book.day;
    book.points += amount;
    month.points = (month.points || 0) + amount;
  };
  for (const card of list) {
    for (let i = 0; i < card.rank; i++) pay('c' + card.id + '-' + (i + 1), [25, 40, 75, 120, 200][i]);
  }
  for (const page of pages.keys()) {
    const min = Math.min(...list.filter((c) => c.page === page).map((c) => c.rank));
    if (min >= 1) pay('p' + page, 250);
    if (min >= 3) pay('r' + page, 300);
  }
}
export function record(book, event) {
  const { time, kind } = event;
  const day = dateKey(time);
  if (day < book.day) return false;
  if (book.day !== day) {
    book.day = day;
    book.today = {};
  }
  const today = book.today;
  const month = (book.months[day.slice(0, 7)] ??= {});
  function add(k) {
    for (const obj of [today, month, book.stats]) obj[k] = (obj[k] || 0) + 1;
  }
  if (kind === 'msg') {
    if (today.msg >= 120 || time - (book.lastMsg ?? 0) < 30000 || book.recent.includes(event.hash))
      return false;
    book.lastMsg = time;
    book.recent = [event.hash, ...book.recent.slice(0, 4)];
    add('msg');
    if (event.reply) add('replies');
    if (!today.chatDays) add('chatDays');
  } else if (kind === 'voice') {
    if (today.voice >= 180 || time - (book.lastVoice ?? 0) < 50000) return false;
    book.lastVoice = time;
    add('voice');
    if (event.group) add('group');
    if (today.voice >= 5 && !today.voiceDays) add('voiceDays');
  } else if (['events', 'quiz', 'help'].includes(kind)) {
    // Uma confirmação de cada tipo por dia. O quiz já é um evento.
    if (today[kind] && kind !== 'events') return false;
    if (kind === 'events' && today.regular) return false;
    if (kind === 'help') add('help');
    else {
      if (kind === 'quiz') add('quiz');
      else today.regular = 1;
      add('events');
      if (!today.eventDays) add('eventDays');
    }
  } else return false;
  if (!today.days) add('days');
  if (today.chatDays && today.voiceDays && !today.mix) add('mix');
  awards(book, month);
  return true;
}
export function customize(book, choice) {
  if (choice === 'clear') {
    book.favs = [];
    return 'Vitrine removida do perfil.';
  }
  const id = Number(choice.slice(1));
  if (choice.startsWith('f') && collection(book)[id]?.rank) {
    if (book.favs.includes(id)) book.favs = book.favs.filter((i) => i !== id);
    else {
      if (book.favs.length >= 3) return 'Remova uma favorita antes de escolher outra.';
      book.favs.push(id);
    }
    return 'Vitrine atualizada no /perfil.';
  }
  if (choice.startsWith('t') && covers[id]) {
    if (!book.owned.includes(id)) {
      if (book.points < covers[id][1]) return 'Saldo insuficiente para esta capa.';
      book.points -= covers[id][1];
      book.owned.push(id);
    }
    book.cover = id;
    return 'Capa ' + covers[id][0] + ' equipada.';
  }
  return 'Essa figurinha ainda não foi liberada.';
}
