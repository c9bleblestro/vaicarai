import { createCanvas, Path2D } from '@napi-rs/canvas';
import { readFileSync } from 'node:fs';

// Transparent ornaments for Discord's native MediaGallery components.
function divider() {
  const canvas = createCanvas(1200, 108);
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createLinearGradient(0, 0, 1200, 0);
  ['#de74f7', '#9d72ee', '#68c8ff', '#9d72ee', '#de74f7'].forEach((c, i) => gradient.addColorStop(i / 4, c));
  ctx.strokeStyle = gradient;
  ctx.lineWidth = 4.6;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const x of [28, 1172]) {
    ctx.beginPath();
    ctx.arc(x, 54, 12, 0, 2 * Math.PI);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(40, 54);
  for (let i = -3; i <= 3; i++) {
    const x = 600 + 138 * i;
    ctx.lineTo(x - 37, 54);
    ctx.quadraticCurveTo(x - 11, 43, x, 17);
    ctx.quadraticCurveTo(x + 11, 43, x + 37, 54);
    ctx.quadraticCurveTo(x + 11, 65, x, 91);
    ctx.quadraticCurveTo(x - 11, 65, x - 37, 54);
    ctx.moveTo(x + 37, 54);
  }
  ctx.lineTo(1160, 54);
  ctx.stroke();
  return canvas.toBuffer('image/png');
}

function heading() {
  const canvas = createCanvas(1200, 178);
  const ctx = canvas.getContext('2d');
  ctx.strokeStyle = ctx.fillStyle = '#eceaf0';
  ctx.lineCap = ctx.lineJoin = 'round';
  function line(path, width = 3) {
    ctx.lineWidth = width;
    ctx.stroke(new Path2D(path));
  }
  function bow(x, y, scale) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.fill(
      new Path2D(
        'M-3 0 Q-35 -30 -39 -6 Q-45 15 -4 6 L-28 26 L-13 23 L-9 30 L0 7 L12 29 L15 22 L30 24 L5 5 Q43 15 39 -6 Q35 -29 3 0 Z',
      ),
    );
    ctx.fillStyle = '#746f80';
    ctx.fill(new Path2D('M-6 4 Q-34 -13 -32 1 Q-24 9 -6 4 M6 4 Q34 -13 32 1 Q24 9 6 4'));
    ctx.restore();
  }
  bow(227, 78, 1);
  bow(412, 49, 0.55);
  for (let i = 0; i < 10; i++) {
    const angle = (i * Math.PI) / 5;
    ctx.beginPath();
    ctx.arc(412 + Math.cos(angle) * 11, 85 + Math.sin(angle) * 13, 1.8, 0, 2 * Math.PI);
    ctx.fill();
  }
  // Hand-lettering keeps the title independent of fonts installed on the host.
  ctx.save();
  ctx.translate(503, 56);
  ctx.transform(1, 0, -0.32, 1, 0, 0);
  line('M36 20 C55 -4 19 -6 9 22 C-1 55 25 55 43 32', 3);
  line('M26 4 C9 10 -2 50 21 47', 5);
  line('M60 25 C53 14 34 43 45 47 C56 51 68 25 57 25 Q62 37 74 26', 3);
  line('M53 24 Q39 34 45 46', 4);
  line('M68 35 C114 -12 95 -14 78 10 C55 54 70 55 90 32', 3);
  line('M81 10 Q64 36 69 45', 4);
  line('M108 25 C101 14 82 43 93 47 C104 51 116 25 105 25 Q116 35 129 21', 3);
  line('M101 24 Q87 34 93 46', 4);
  line(
    'M129 21 Q120 40 117 47 M125 34 C135 20 146 18 141 26 Q136 40 158 22 C151 38 163 43 145 48 Q148 55 180 33',
    3.4,
  );
  line('M157 26 Q161 42 151 46', 4);
  ctx.restore();
  line(
    'M869 91 Q878 106 890 104 M908 113 Q923 123 939 111 Q925 140 942 136 Q957 134 939 111 Q949 124 966 111 Q979 130 991 110 M1001 75 C1003 51 1025 28 1032 41 Q1038 51 1017 57',
    4,
  );
  for (const [x, y] of [
    [981, 83],
    [990, 78],
    [997, 88],
    [990, 97],
    [981, 94],
  ]) {
    ctx.beginPath();
    ctx.arc(x, y, 2.4, 0, Math.PI * 2);
    ctx.fill();
  }
  return canvas.toBuffer('image/png');
}

let assets;
export function templateArt() {
  return (assets ??= {
    banner: readFileSync(new URL('../../assets/templates/galaxy.webp', import.meta.url)),
    divider: divider(),
    title: heading(),
  });
}
