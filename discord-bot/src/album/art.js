import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { pages, ranks, palette, covers, collection, number, summary, cards, dateKey } from './book.js';

const require = createRequire(import.meta.url);
for (const [face, weight, alias] of [
  ['lilita-one', 400, 'BookTitle'],
  ['nunito', 800, 'BookText'],
]) {
  try {
    GlobalFonts.registerFromPath(
      require.resolve('@fontsource/' + face + '/files/' + face + '-latin-' + weight + '-normal.woff'),
      alias,
    );
  } catch {
    console.warn('[ALBUM] Fonte indisponível', face);
  }
}
let sprites;
const cream = '#fff8e9',
  ink = '#382342',
  muted = '#796783',
  pink = '#ffa6c9',
  yellow = '#ffdc77';
const months = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];
export function periodName(period) {
  const [year, month] = period.split('-');
  return month ? months[Number(month) - 1] + ' ' + year : year;
}
async function studio(h, book, person, rarity = 0) {
  sprites ??= loadImage(fileURLToPath(new URL('bunnies.webp', import.meta.url)));
  const sheet = await sprites,
    canvas = createCanvas(1080, h),
    c = canvas.getContext('2d');
  const [, , night, base, light] = covers[book.cover];
  const mid = [base, '#736b94', '#177b70', '#3e74c8', '#9258dd', '#af642c'][rarity];
  c.lineJoin = 'round';
  c.lineCap = 'round';
  function grad(x, y, w, d, ...colors) {
    const g = c.createLinearGradient(x, y, x + w, y + d);
    colors.forEach((v, i) => g.addColorStop(i / (colors.length - 1), v));
    return g;
  }
  function fill(color, edge, width = 2) {
    if (color) {
      c.fillStyle = color;
      c.fill();
    }
    if (edge) {
      c.lineWidth = width;
      c.strokeStyle = edge;
      c.stroke();
    }
  }
  function box(x, y, w, d, r, color, edge, width) {
    c.beginPath();
    c.roundRect(x, y, w, d, r);
    fill(color, edge, width);
  }
  function dot(x, y, r, color, edge, width) {
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    fill(color, edge, width);
  }
  function line(x, y, a, b, color, width = 2) {
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(a, b);
    fill(null, color, width);
  }
  function type(value, x, y, size, color = cream, max = 980, align = 'left', body = false) {
    let s = String(value).replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/gu, '');
    c.textAlign = align;
    c.textBaseline = 'middle';
    const font = () => {
      c.font = size + 'px ' + (body ? 'BookText' : 'BookTitle') + ', sans-serif';
    };
    font();
    while (size > 22 && c.measureText(s).width > max) {
      size -= 2;
      font();
    }
    if (c.measureText(s).width > max) {
      let chars = Array.from(s);
      while (chars.length && c.measureText(chars.join('') + '…').width > max) chars.pop();
      s = chars.join('') + '…';
    }
    c.fillStyle = color;
    c.fillText(s, x, y);
  }
  function star(x, y, r, color = yellow, n = 4) {
    c.beginPath();
    for (let i = 0; i < 2 * n; i++) {
      const a = (i * Math.PI) / n - Math.PI / 2,
        d = i % 2 ? r * (n === 4 ? 0.32 : 0.56) : r;
      c.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
    }
    c.closePath();
    fill(color, color, r * 0.13);
  }
  function art(id, x, y, size, angle = 0) {
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    c.drawImage(sheet, (id % 4) * 362, Math.floor(id / 4) * 362, 362, 362, -size / 2, -size / 2, size, size);
    c.restore();
  }
  function tape(x, y, angle, color) {
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    c.globalAlpha = 0.91;
    box(-82, -21, 164, 42, 3, color);
    for (let i = -68; i <= 68; i += 22) line(i - 7, 18, i + 7, -18, '#ffffff55', 8);
    c.restore();
  }
  function tag(label, x, y, w, bg, fg = ink) {
    box(x, y, w, 50, 25, bg);
    type(label, x + w / 2, y + 26, 27, fg, w - 20, 'center', true);
  }
  function paper(y, d) {
    box(52, y + 12, 976, d, 48, '#130b224f');
    box(52, y, 976, d, 48, cream);
    c.setLineDash([7, 10]);
    box(67, y + 15, 946, d - 30, 36, null, '#d8bed7', 2);
    c.setLineDash([]);
  }
  const avatar = person.avatar ? await loadImage(person.avatar).catch(() => null) : null;
  function profile(x, y, width) {
    dot(x, y, 58, cream);
    if (avatar) {
      c.save();
      c.beginPath();
      c.arc(x, y, 53, 0, Math.PI * 2);
      c.clip();
      c.drawImage(avatar, x - 53, y - 53, 106, 106);
      c.restore();
    } else art(9, x, y, 99);
    type(person.name, x + 80, y - 15, 50, cream, width - 80);
    const joined = person.joined ? periodName(dateKey(person.joined).slice(0, 7)).toLowerCase() : '';
    type(
      joined ? 'No servidor desde ' + joined.replace(' ', ' de ') : 'Comunidade Substancy',
      x + 80,
      y + 31,
      26,
      '#f1defc',
      width - 80,
      'left',
      true,
    );
  }
  box(0, 0, 1080, h, 0, grad(0, 0, 370, h, mid, night, night, '#170f2d'));
  for (let x = 0; x < 1080; x += 52) line(x, 0, x, h, '#ffffff0b', 1.8);
  for (let y = 0; y < h; y += 52) line(0, y, 1080, y, '#ffffff0b', 1.8);
  for (let i = 0; i < 55; i++) {
    const x = (i * 437 + 26) % 1078,
      y = (i * 173 + 91) % h;
    if (x < 52 || x > 1028 || y < 360) dot(x, y, 2 + (i % 4), '#fff3fc55');
  }
  star(78, 73, 21, light, 5);
  type('substancy', 115, 73, 48);
  line(310, h - 62, 372, h - 62, '#ffffff54', 2);
  line(708, h - 62, 770, h - 62, '#ffffff54', 2);
  type('discord.gg/substancy', 540, h - 62, 28, '#f6e7ff', 310, 'center', true);
  star(283, h - 62, 10, light);
  star(797, h - 62, 10, light);
  return {
    c,
    night,
    mid,
    light,
    grad,
    box,
    line,
    dot,
    type,
    tag,
    star,
    art,
    tape,
    paper,
    profile,
    png: () => canvas.encode('png'),
  };
}
export async function albumImage(book, person, page = 0) {
  const { c, mid, light, grad, box, line, dot, type, tag, star, art, tape, paper, profile, png } =
    await studio(1460, book, person);
  const all = collection(book),
    items = all.filter((i) => i.page === page);
  const count = all.filter((i) => i.rank).length;
  tag(number(book.points) + ' moedas', 776, 48, 240, yellow);
  type('Álbum Vivo', 60, 192, 119, cream, 696);
  star(690, 144, 24, light);
  star(730, 194, 13, yellow);
  profile(122, 338, 640);
  art(1, 881, 268, 270, 0.09);
  paper(444, 898);
  tape(199, 445, -0.085, light);
  type(pages[page], 106, 527, 62, ink, 543);
  type('PÁGINA ' + (page + 1) + ' / 4', 970, 525, 28, muted, 300, 'right', true);
  for (const [i, item] of items.entries()) {
    const y = 602 + i * 224,
      accent = palette[item.rank];
    if (i) line(103, y - 16, 973, y - 16, '#e5d6dc', 2);
    box(105, y, 192, 192, 42, grad(105, y, 188, 192, '#fff', accent), item.rank ? accent : '#dacfd8', 4);
    if (item.secret) type('?', 201, y + 96, 107, muted, 150, 'center');
    else {
      c.save();
      c.globalAlpha = item.rank ? 1 : 0.48;
      art(item.id, 201, y + 94, 173, i === 1 ? 0.035 : -0.04);
      c.restore();
    }
    if (book.favs.includes(item.id)) {
      dot(282, y + 9, 23, ink);
      star(282, y + 9, 15, yellow, 5);
    }
    type(item.secret ? 'Surpresa' : item.name, 330, y + 27, 49, ink, 370);
    tag(ranks[item.rank], 738, y + 1, 229, item.rank ? accent : '#e9e1e8');
    type(
      item.secret ? 'Missão secreta • combine chat e voz' : item.label,
      330,
      y + 83,
      30,
      muted,
      632,
      'left',
      true,
    );
    box(330, y + 120, 635, 15, 8, '#e4d9e1');
    const w = Math.round(Math.min(1, item.value / item.goal) * 635);
    if (w) box(330, y + 120, Math.max(15, w), 15, 8, grad(330, y, 635, 0, mid, light));
    type(
      item.secret
        ? 'Converse e fique 5 min em call'
        : item.rank === 5
          ? 'Nível máximo'
          : number(item.value) + ' / ' + number(item.goal),
      330,
      y + 166,
      28,
      ink,
      435,
      'left',
      true,
    );
    for (let j = 0; j < 5; j++) star(808 + j * 35, y + 164, 13, j < item.rank ? mid : '#d8cbd9', 5);
  }
  type(count + ' de ' + all.length + ' figurinhas', 105, 1290, 31, ink, 380, 'left', true);
  const done = items.every((i) => i.rank);
  type(done ? 'Página completa!' : 'Complete a página • +250', 972, 1290, 29, muted, 500, 'right', true);
  return png();
}
export async function recapImage(book, person, period) {
  const { stats: s, top, unlocked, upgrades, pages: completed } = summary(book, period);
  const rank = top?.[1] || 0;
  const { c, night, mid, light, grad, box, line, dot, type, tag, star, art, tape, paper, profile, png } =
    await studio(1920, book, person, rank);
  const accent = rank ? palette[rank] : light;
  const titles = [
    'Alma do chat',
    'Presença fiel',
    'Correio do bem',
    'Voz da turma',
    'Em sintonia',
    'Clube da lua',
    'Alma da festa',
    'Mente curiosa',
    'Sempre em cena',
    'Coração de ouro',
    'Raízes fortes',
    'Estrela da casa',
  ];
  const key = period.length === 4 ? 'ano' : 'mês';
  tag(periodName(period).toUpperCase(), 667, 48, 347, cream);
  type('Meu ' + key, 66, 205, 131, cream, 620);
  type('na Substancy', 70, 320, 97, rank === 5 ? accent : light, 642);
  star(665, 158, 21, yellow);
  star(1001, 358, 20, cream);
  star(637, 203, 12, cream);
  art(key === 'ano' ? 11 : 6, 857, 263, 302, 0.08);
  box(55, 439, 970, 152, 48, '#25133294', '#ffffff48', 2);
  profile(136, 515, 608);
  tag(rank ? ranks[rank].toUpperCase() : 'INICIANTE', 758, 490, 229, accent);
  paper(656, 765);
  tape(220, 653, -0.09, light);
  tape(870, 653, 0.08, yellow);
  type('Meu ritmo', 104, 743, 59, ink);
  const rows = [
    [0, 'Mensagens'],
    [3, 'Em call'],
    [6, 'Eventos'],
    [7, 'Quizzes'],
    [9, 'Ajudas'],
    [10, 'Dias ativos'],
  ];
  const values = rows.map(([id]) => s[cards[id].key] || 0);
  // Mesmo denominador nos raios e nas barras: cada eixo vai até a meta lendária.
  const scores = rows.map(([id], i) => {
    const goals = [0, ...cards[id].goals],
      v = values[i];
    const k = goals.findIndex((g) => g > v);
    return k < 0 ? 1 : (k - 1 + (v - goals[k - 1]) / (goals[k] - goals[k - 1])) / 5;
  });
  const point = (i, f) => [
    262 + 154 * f * Math.sin((i * Math.PI) / 3),
    983 - 154 * f * Math.cos((i * Math.PI) / 3),
  ];
  function polygon(levels, fill, stroke, width) {
    c.beginPath();
    levels.forEach((v, i) => c.lineTo(...point(i, v)));
    c.closePath();
    c.fillStyle = fill;
    c.fill();
    c.lineWidth = width;
    c.strokeStyle = stroke;
    c.stroke();
  }
  for (let j = 5; j >= 1; j--) polygon(Array(6).fill(j / 5), j === 5 ? '#efe3f3' : '#0000', '#cbbcd7', 2);
  for (let i = 0; i < 6; i++) line(262, 983, ...point(i, 1), '#cbbcd7', 2);
  polygon(scores, mid + '66', mid, 5);
  scores.forEach((v, i) => {
    dot(...point(i, v), 7, cream, mid, 4);
    type(String(i + 1), ...point(i, 1.16), 24, ink, 35, 'center', true);
    const y = 797 + i * 70,
      n = values[i];
    const value =
      i === 1
        ? n >= 60
          ? Math.floor(n / 60) + 'h ' + String(n % 60).padStart(2, '0') + 'min'
          : n + ' min'
        : number(n);
    type(String(i + 1), 477, y, 24, muted, 26, 'left', true);
    type(rows[i][1], 513, y, 31, ink, 215, 'left', true);
    type(value, 971, y, 37, ink, 222, 'right');
    box(513, y + 24, 458, 11, 6, '#eadfe6');
    if (v) box(513, y + 24, Math.max(11, 458 * v), 11, 6, grad(513, y, 458, 0, mid, light));
  });
  type('Cada anel representa uma meta de raridade do período.', 540, 1210, 26, muted, 876, 'center', true);
  line(104, 1250, 976, 1250, '#e1d1db', 2);
  for (const [i, [count, name]] of [
    [unlocked, 'Novas'],
    [upgrades, 'Evoluções'],
    [completed, 'Páginas'],
    [s.points || 0, 'Moedas'],
  ].entries()) {
    const x = 211 + i * 220;
    type(number(count), x, 1313, 58, ink, 191, 'center');
    type(name, x, 1366, 28, muted, 191, 'center', true);
    if (i) line(x - 110, 1289, x - 110, 1372, '#e1d1db', 2);
  }
  box(53, 1484, 974, 304, 49, grad(53, 1484, 974, 304, mid + 'b0', night), accent, 4);
  c.setLineDash([6, 10]);
  box(69, 1500, 942, 272, 37, null, '#ffffff59', 2);
  c.setLineDash([]);
  art(top?.[0] ?? 10, 223, 1621, 274, -0.09);
  star(102, 1525, 18, yellow);
  star(338, 1732, 15, pink);
  type(top ? 'MEU TÍTULO' : 'MINHA COLEÇÃO', 405, 1549, 27, accent, 545, 'left', true);
  type(top ? titles[top[0]] : 'Começando', 402, 1631, 73, cream, 555);
  type(
    top ? cards[top[0]].name + '  •  ' + ranks[rank] : 'Veja suas metas em /album',
    405,
    1715,
    31,
    cream,
    553,
    'left',
    true,
  );
  return png();
}
