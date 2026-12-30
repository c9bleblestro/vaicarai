import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas';
import { createRequire } from 'node:module';
import { businessThumbnail } from '../utils/businessArtwork.js';
import { colors, title, stage, rep, num } from './rules.js';

const require = createRequire(import.meta.url);
try {
  GlobalFonts.registerFromPath(
    require.resolve('@fontsource/nunito/files/nunito-latin-800-normal.woff'),
    'District',
  );
} catch {}
function canvasBase(height, theme) {
  const canvas = createCanvas(960, height),
    ctx = canvas.getContext('2d');
  const bg = ctx.createLinearGradient(0, 0, 900, height);
  bg.addColorStop(0, '#101425');
  bg.addColorStop(1, theme + '38');
  ctx.fillStyle = '#0d1122';
  ctx.fillRect(0, 0, 960, height);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 960, height);
  const write = (str, x, y, size, color = '#f8f7ff', width = 900) => {
    ctx.fillStyle = color;
    do {
      ctx.font = '800 ' + size-- + 'px District, sans-serif';
    } while (ctx.measureText(str).width > width && size > 20);
    ctx.fillText(str, x, y, width);
  };
  return { canvas, ctx, write };
}
let hub;
export async function cover(b, home = false) {
  if (home && hub) return hub;
  const color = colors[b?.palette] || colors.iris;
  const { canvas, ctx, write } = canvasBase(288, color);
  const img = await loadImage(await businessThumbnail(home ? 'home' : b.businessKey));
  ctx.drawImage(img, 575, -34, 385, 385);
  const shade = ctx.createLinearGradient(575, 0, 790, 0);
  shade.addColorStop(0, '#181d32');
  shade.addColorStop(1, '#181d3200');
  ctx.fillStyle = shade;
  ctx.fillRect(575, 0, 215, 288);
  const fade = ctx.createLinearGradient(0, 0, 575, 0);
  fade.addColorStop(0, '#101425');
  fade.addColorStop(1, '#181d32');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, 575, 288);
  for (let i = 0; i < 28; i++) {
    const h = 22 + Math.floor(Math.abs(Math.sin(i * 71.1)) * 66);
    ctx.fillStyle = color + '0c';
    ctx.fillRect(300 + i * 14, 288 - h, 12, h);
  }
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(39, 57);
  ctx.lineTo(39, 42);
  ctx.lineTo(48, 42);
  ctx.lineTo(48, 57);
  ctx.fill();
  ctx.fillRect(52, 34, 9, 23);
  ctx.fillRect(65, 26, 9, 31);
  write('N I C O T I N E     /     E M P R E S A S', 92, 54, 20, color);
  write(home ? 'Distrito comercial' : title(b), 36, 138, 62, '#ffffff', 552);
  write(
    home ? 'Mercado, trabalho e negócios' : stage(b) + '   /   Nível ' + b.level,
    40,
    184,
    30,
    '#c3c9df',
    520,
  );
  if (home) write('PAINEL  DO  MEMBRO', 40, 251, 21, color);
  else {
    for (let i = 0; i < 10; i++) {
      ctx.fillStyle = i < b.level ? color : '#383d54';
      ctx.beginPath();
      ctx.roundRect(40 + 25 * i, 230, 20, 12, 5);
      ctx.fill();
    }
    write(num(rep(b)) + ' de reputação', 317, 245, 23, color, 270);
  }
  const png = await canvas.encode('png');
  if (home) hub = png;
  return png;
}
export function chart(b, report) {
  const { canvas, ctx, write } = canvasBase(346, colors[b.palette] || colors.iris);
  const max = Math.max(1, ...report.series.flatMap((v) => [v.income, v.expense]));
  write('Fluxo de caixa', 40, 55, 34);
  write('Entradas', 588, 53, 25, '#6de5c8');
  write('Saídas', 788, 53, 25, '#ff9cb4');
  for (const y of [101, 181, 261]) {
    ctx.fillStyle = '#ffffff1c';
    ctx.fillRect(40, y, 872, 2);
  }
  report.series.forEach(({ day, income, expense }, i) => {
    const x = 64 + i * 125;
    for (const [value, dx, color] of [
      [income, 0, '#6de5c8'],
      [expense, 37, '#ff9cb4'],
    ]) {
      if (!value) continue;
      const h = Math.max(4, (160 * value) / max);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.roundRect(x + dx, 261 - h, 31, h, [6, 6, 0, 0]);
      ctx.fill();
    }
    write(day.slice(8) + '/' + day.slice(5, 7), x, 308, 24, '#c3c9df');
  });
  return canvas.toBuffer('image/png');
}
