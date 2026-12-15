import { createCanvas, loadImage } from '@napi-rs/canvas';
import {scene,table,box,txt,ellipse,avatar,cardBack,png} from './gameArt.js';
import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SOURCE_PATH = join(__dirname, '../assets/uno/template-green-10.jpg');
const SOURCE_WIDTH = 640;
const SOURCE_HEIGHT = 1024;
const CARD_WIDTH = 320;
const CARD_HEIGHT = 512;
const CARD_BOUNDS = { left: 28, top: 40, right: 612, bottom: 988 };

const cache = new Map();

const COLORS = Object.freeze({
  red: '#ed1c24',
  yellow: '#f4c20d',
  green: '#18a957',
  blue: '#1684d8',
  wild: '#242529',
});

const COLOR_VALUES = Object.freeze({
  red: 0xed1c24,
  yellow: 0xf4c20d,
  green: 0x18a957,
  blue: 0x1684d8,
  wild: 0x242529,
});

const NUMBER_MASKS = [
  { left: 36, top: 58, right: 208, bottom: 208 },
  { left: 76, top: 300, right: 570, bottom: 730 },
  { left: 430, top: 790, right: 620, bottom: 970 },
];

function isWhite(r, g, b) {
  return r > 178 && g > 178 && b > 178;
}

function isGreen(r, g, b) {
  return g > r * 1.15 && g > b * 1.08 && g > 55;
}

function insideMask(x, y) {
  return NUMBER_MASKS.some(mask =>
    x >= mask.left && x <= mask.right && y >= mask.top && y <= mask.bottom);
}

function connectedWhitePixels(data) {
  const total = SOURCE_WIDTH * SOURCE_HEIGHT;
  const connected = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const enqueue = (index) => {
    if (connected[index]) return;
    const offset = index * 4;
    if (!isWhite(data[offset], data[offset + 1], data[offset + 2])) return;
    connected[index] = 1;
    queue[tail++] = index;
  };

  for (let x = 0; x < SOURCE_WIDTH; x += 1) {
    enqueue(x);
    enqueue((SOURCE_HEIGHT - 1) * SOURCE_WIDTH + x);
  }
  for (let y = 0; y < SOURCE_HEIGHT; y += 1) {
    enqueue(y * SOURCE_WIDTH);
    enqueue(y * SOURCE_WIDTH + SOURCE_WIDTH - 1);
  }

  while (head < tail) {
    const index = queue[head++];
    const x = index % SOURCE_WIDTH;
    const y = Math.floor(index / SOURCE_WIDTH);
    if (x > 0) enqueue(index - 1);
    if (x + 1 < SOURCE_WIDTH) enqueue(index + 1);
    if (y > 0) enqueue(index - SOURCE_WIDTH);
    if (y + 1 < SOURCE_HEIGHT) enqueue(index + SOURCE_WIDTH);
  }
  return connected;
}

function estimateCardGreen(data) {
  let red = 0;
  let green = 0;
  let blue = 0;
  let count = 0;

  for (let y = 0; y < SOURCE_HEIGHT; y += 4) {
    for (let x = 0; x < SOURCE_WIDTH; x += 4) {
      if (insideMask(x, y)) continue;
      const offset = (y * SOURCE_WIDTH + x) * 4;
      if (!isGreen(data[offset], data[offset + 1], data[offset + 2])) continue;
      red += data[offset];
      green += data[offset + 1];
      blue += data[offset + 2];
      count += 1;
    }
  }

  return count
    ? [Math.round(red / count), Math.round(green / count), Math.round(blue / count)]
    : [31, 165, 79];
}

async function buildTemplateLayers() {
  const image = await loadImage(readFileSync(SOURCE_PATH));
  const canvas = createCanvas(SOURCE_WIDTH, SOURCE_HEIGHT);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(image, 0, 0, SOURCE_WIDTH, SOURCE_HEIGHT);

  const imageData = ctx.getImageData(0, 0, SOURCE_WIDTH, SOURCE_HEIGHT);
  const data = imageData.data;
  const connectedWhite = connectedWhitePixels(data);
  const cardGreen = estimateCardGreen(data);

  for (let y = 0; y < SOURCE_HEIGHT; y += 1) {
    for (let x = 0; x < SOURCE_WIDTH; x += 1) {
      if (!insideMask(x, y)) continue;
      const pixel = y * SOURCE_WIDTH + x;
      const offset = pixel * 4;
      const r = data[offset];
      const g = data[offset + 1];
      const b = data[offset + 2];
      if (isGreen(r, g, b) || connectedWhite[pixel]) continue;
      data[offset] = cardGreen[0];
      data[offset + 1] = cardGreen[1];
      data[offset + 2] = cardGreen[2];
    }
  }

  ctx.putImageData(imageData, 0, 0);
  const scaled = createCanvas(CARD_WIDTH, CARD_HEIGHT);
  scaled.getContext('2d').drawImage(canvas, 0, 0, CARD_WIDTH, CARD_HEIGHT);

  const arcCanvas = createCanvas(SOURCE_WIDTH, SOURCE_HEIGHT);
  const arcCtx = arcCanvas.getContext('2d');
  const arcData = arcCtx.createImageData(SOURCE_WIDTH, SOURCE_HEIGHT);
  for (let y = CARD_BOUNDS.top; y <= CARD_BOUNDS.bottom; y += 1) {
    for (let x = CARD_BOUNDS.left; x <= CARD_BOUNDS.right; x += 1) {
      const pixel = y * SOURCE_WIDTH + x;
      if (!connectedWhite[pixel]) continue;
      const sourceOffset = pixel * 4;
      const targetOffset = sourceOffset;
      arcData.data[targetOffset] = data[sourceOffset];
      arcData.data[targetOffset + 1] = data[sourceOffset + 1];
      arcData.data[targetOffset + 2] = data[sourceOffset + 2];
      arcData.data[targetOffset + 3] = 255;
    }
  }
  arcCtx.putImageData(arcData, 0, 0);
  const scaledArc = createCanvas(CARD_WIDTH, CARD_HEIGHT);
  scaledArc.getContext('2d').drawImage(arcCanvas, 0, 0, CARD_WIDTH, CARD_HEIGHT);

  return { base: scaled, arc: scaledArc };
}

function hexRgb(hex) {
  const value = hex.slice(1);
  return {
    r: parseInt(value.slice(0, 2), 16),
    g: parseInt(value.slice(2, 4), 16),
    b: parseInt(value.slice(4, 6), 16),
  };
}

function colorize(ctx, color) {
  const image = ctx.getImageData(0, 0, CARD_WIDTH, CARD_HEIGHT);
  const data = image.data;
  const target = hexRgb(color);

  for (let index = 0; index < data.length; index += 4) {
    const r = data[index];
    const g = data[index + 1];
    const b = data[index + 2];
    if (!isGreen(r, g, b)) continue;
    const brightness = 0.72 + (g / 255) * 0.28;
    data[index] = Math.min(255, Math.round(target.r * brightness));
    data[index + 1] = Math.min(255, Math.round(target.g * brightness));
    data[index + 2] = Math.min(255, Math.round(target.b * brightness));
  }
  ctx.putImageData(image, 0, 0);
}

function cardSymbol(card) {
  if (card.kind === 'number') return String(card.value);
  if (card.kind === 'draw2') return '+2';
  if (card.kind === 'wild4') return '+4';
  return '';
}

function drawTextGlyph(ctx, text, x, y, size, rotation = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.font = `900 ${size}px Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(4, size * 0.08);
  ctx.strokeStyle = '#050505';
  ctx.fillStyle = '#ffffff';
  ctx.strokeText(text, 0, 0);
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

function drawSkip(ctx, x, y, size) {
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = '#050505';
  ctx.fillStyle = '#ffffff';
  ctx.lineWidth = Math.max(5, size * 0.08);
  ctx.beginPath();
  ctx.arc(0, 0, size * 0.38, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-size * 0.28, size * 0.28);
  ctx.lineTo(size * 0.28, -size * 0.28);
  ctx.stroke();
  ctx.restore();
}

function drawWildMark(ctx, x, y, size) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-0.18);
  ctx.lineWidth = Math.max(3, size * 0.05);
  const colors = [COLORS.red, COLORS.yellow, COLORS.green, COLORS.blue];
  colors.forEach((color, index) => {
    ctx.fillStyle = color;
    ctx.strokeStyle = '#050505';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, size, index * Math.PI / 2, (index + 1) * Math.PI / 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  });
  ctx.restore();
}

function drawWildGlyph(ctx, card, x, y, size, rotation = 0) {
  if (card.kind !== 'wild4' || size < 60) {
    if (card.kind === 'wild4') return drawTextGlyph(ctx, '+4', x, y, size * 0.82, rotation);
    return drawWildMark(ctx, x, y, size * 0.55);
  }

  drawWildMark(ctx, x, y - size * 0.36, size * 0.52);
  drawTextGlyph(ctx, '+4', x, y + size * 0.48, size * 0.7, rotation);
}

function drawGlyph(ctx, card, x, y, size, rotation = 0) {
  if (card.kind === 'skip') return drawSkip(ctx, x, y, size);
  if (card.kind === 'reverse') return drawTextGlyph(ctx, '↻', x, y, size * 0.94, rotation);
  if (card.color === 'wild') return drawWildGlyph(ctx, card, x, y, size, rotation);
  drawTextGlyph(ctx, cardSymbol(card), x, y, size, rotation);
}

function repairCenterContour(ctx) {
  ctx.save();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 9;
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(67, 190);
  ctx.bezierCurveTo(63, 198, 59, 207, 54, 216);
  ctx.bezierCurveTo(50, 224, 47, 232, 44, 238);
  ctx.stroke();
  ctx.restore();
}

export async function generateUnoCard(card) {
  const key = `${card.color}:${card.kind}:${card.value ?? ''}`;
  if (cache.has(key)) return cache.get(key);
  const canvas = createCanvas(CARD_WIDTH, CARD_HEIGHT);
  const ctx = canvas.getContext('2d');
  const color = COLORS[card.color] ?? COLORS.wild;
  box(ctx,2,2,316,508,27,'#f8f6ef');
  box(ctx,12,12,296,488,21,'#111318');
  const gradient=ctx.createLinearGradient(0,0,320,512);
  gradient.addColorStop(0,color);gradient.addColorStop(1,card.color==='wild'?'#101218':color);
  box(ctx,19,19,282,474,16,gradient);
  ctx.save();ctx.translate(160,256);ctx.rotate(.48);
  ctx.fillStyle='#101318';ctx.beginPath();ctx.ellipse(0,0,101,177,0,0,Math.PI*2);ctx.fill();
  ctx.strokeStyle='#ffffffb0';ctx.lineWidth=4;ctx.stroke();ctx.restore();
  drawGlyph(ctx,card,160,250,card.kind==='number'?125:94);
  drawGlyph(ctx,card,54,61,42);
  drawGlyph(ctx,card,266,451,42,Math.PI);
  const labels={skip:'PULAR',reverse:'INVERTER',draw2:'COMPRAR 2',wild:'CORINGA',wild4:'COMPRAR 4'};
  if(labels[card.kind])txt(ctx,labels[card.kind],160,355,17,'#fff',true,'center');
  const buffer=canvas.toBuffer('image/png');cache.set(key,buffer);return buffer;
}

export function unoColorValue(color) {
  return COLOR_VALUES[color] ?? COLOR_VALUES.wild;
}

// Public table never receives private hands.
export async function generateUnoTable(top,{color,players,direction}){
 const [c,ctx]=scene();
 ctx.fillStyle='#101318';ctx.fillRect(0,0,1200,675);
 box(ctx,24,20,1152,635,30,'#181d24','#343b45');
 box(ctx,270,112,660,450,100,'#203c34','#507467',3);
 box(ctx,288,130,624,414,88,'#19362e','#ffffff18');
 txt(ctx,'UNO',52,53,42,'#fff',true);txt(ctx,'SUBSTANCY',54,86,15,'#a6b1bd',true);
 const active=players.find(p=>p.active);
 txt(ctx,'VEZ DE '+(active?.name??'—'),1145,48,24,'#fff',true,'right',550);
 txt(ctx,players.length+' jogadores  ·  '+(direction===1?'Horário':'Anti-horário'),1145,80,17,'#a6b1bd',false,'right');
 const im=await loadImage(await generateUnoCard(top));
 for(let i=3;i>=0;i--)cardBack(ctx,472+i*2,245+i*3,94,150,'#d7dce2',true);
 ctx.drawImage(im,625,235,108,173);
 txt(ctx,'COMPRAR',520,423,15,'#c3d5ce',true,'center');
 txt(ctx,'DESCARTE',679,423,15,'#c3d5ce',true,'center');
 const name={red:'Vermelho',yellow:'Amarelo',green:'Verde',blue:'Azul',wild:'Preta'}[color]??'—';
 box(ctx,490,462,220,42,21,'#111c19','#ffffff30');
 ellipse(ctx,515,483,10,10,COLORS[color]??'#888');txt(ctx,'Cor: '+name,537,483,18,'#fff');
 await Promise.all(players.map(async(p,i)=>{
  const left=i<Math.ceil(players.length/2), j=left?i:i-Math.ceil(players.length/2);
  const x=left?42:944,y=120+j*102,accent=p.active?'#f4c76a':'#3a424d';
  box(ctx,x,y,214,82,15,p.active?'#303027':'#222831',accent,p.active?2:1);
  await avatar(ctx,p.avatar,x+35,y+40,23,p.name,accent);
  txt(ctx,p.name,x+67,y+27,17,'#fff',true,'left',134);
  txt(ctx,p.count+' cartas',x+67,y+53,15,p.active?'#f4c76a':'#a6b1bd');
 }));
 return png(c);
}
export async function generateUnoHand(cards,eligible=new Set()){
 const [c,ctx]=scene();ctx.fillStyle='#101318';ctx.fillRect(0,0,1200,675);
 txt(ctx,'MINHA MÃO',38,44,31,'#fff',true);txt(ctx,cards.length+' cartas',1160,44,24,'#a6b1bd',false,'right');
 const shown=cards.slice(0,24),cols=Math.min(12,Math.max(1,shown.length)),w=Math.min(118,Math.floor(1100/cols)-9),h=w*1.6;
 const images=await Promise.all(shown.map(card=>generateUnoCard(card).then(loadImage)));
 images.forEach((im,i)=>{const x=50+(i%cols)*(w+9),y=100+Math.floor(i/cols)*(h+42);if(eligible.has(shown[i].id))box(ctx,x-3,y-3,w+6,h+6,8,'#8ee3ae');ctx.drawImage(im,x,y,w,h);if(eligible.has(shown[i].id))txt(ctx,'JOGÁVEL',x+w/2,y+h+17,12,'#8ee3ae',true,'center');});
 if(cards.length>shown.length)txt(ctx,'+'+(cards.length-shown.length)+' cartas na lista',38,620,22,'#a6b1bd',false);
 return png(c);
}
