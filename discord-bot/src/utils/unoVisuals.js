import { createCanvas, loadImage } from '@napi-rs/canvas';
import {scene,box,txt,ellipse,avatar,cardBack,png} from './gameArt.js';
const CARD_WIDTH = 320;
const CARD_HEIGHT = 512;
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
  if (card.kind === 'reverse') {
    ctx.save();ctx.translate(x,y);ctx.rotate(rotation);
    for(const angle of [0,Math.PI]){
      ctx.save();ctx.rotate(angle);ctx.fillStyle='#fff';ctx.beginPath();
      ctx.moveTo(-size*.43,-size*.24);ctx.lineTo(size*.15,-size*.24);ctx.lineTo(size*.15,-size*.43);
      ctx.lineTo(size*.48,-size*.08);ctx.lineTo(size*.15,size*.24);ctx.lineTo(size*.15,size*.06);
      ctx.lineTo(-size*.43,size*.06);ctx.closePath();ctx.fill();ctx.restore();
    }ctx.restore();return;
  }
  if (card.color === 'wild') return drawWildGlyph(ctx, card, x, y, size, rotation);
  drawTextGlyph(ctx, cardSymbol(card), x, y, size, rotation);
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
