import test from 'node:test';
import assert from 'node:assert/strict';
import {loadImage} from '@napi-rs/canvas';
import {makeShipEmoji,renderShip,SHIP_COLOR} from '../src/utils/shipArt.js';
import cmd,{shipName,shipPhrase,buildShip} from '../src/commands/interacoes/ship.js';
test('Ship registers both prefix aliases and valid slash command',()=>{
 assert.equal(cmd.data.toJSON().name,'ship');assert.ok(cmd.aliases.includes('crush'));
 assert.equal(shipName('Yasmin','Pedro'),'Yasmedro');assert.equal(shipPhrase(95),'Até o universo torce por vocês! ♡');assert.equal(shipPhrase(100),'Duas almas, um só coração.');
});
test('Original heart and sparkles are 128px transparent PNGs',async()=>{
 for(const kind of ['heart','sparkles']){const png=makeShipEmoji(kind),img=await loadImage(png);assert.equal(img.width,128);assert.equal(img.height,128);assert.ok(png.length<256*1024);}
});
test('Ship banner and Discord payload match the approved layout',async()=>{
 const a={id:'1',displayName:'Apelido A',user:{username:'yasmin'}},b={id:'2',displayName:'Apelido B',user:{username:'pedro'}};
 const img=await loadImage(await renderShip(a,b,95));assert.equal(img.width,760);assert.equal(img.height,264);
 const p=await buildShip(a,b,95);assert.match(p.content,/Yasmedro/);assert.match(p.content,/95%/);assert.equal(p.embeds[0].toJSON().color,SHIP_COLOR);assert.equal(p.embeds[0].toJSON().image.url,'attachment://ship.png');assert.equal(p.files.length,1);
 assert.match((await buildShip(a,a,0)).content,/diferentes/);
});

test('Ship uses usernames and not display names, with consistent readable combinations',()=>{
 assert.equal(shipName({displayName:'Outro',user:{username:'yasmin'}},{displayName:'Qualquer',username:'pedro'}),'Yasmedro');
 assert.equal(shipName('pedro','yasmin'),'Yasmedro');
 assert.equal(shipName('ph.yas','momozi_99'),shipName('phyas','momozi'));
 assert.equal(shipName('luna','kai'),'Kailuna');
 assert.equal(shipName('mariana','gabriel'),'Gabriana');
 assert.equal(shipName('a','b'),'Ba');
});
