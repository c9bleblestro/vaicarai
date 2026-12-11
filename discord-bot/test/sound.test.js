import test from 'node:test';
import assert from 'node:assert/strict';
import {similarity,rankArtist,crowns,streak,image,api} from '../src/utils/soundCore.js';
import {renderSound,animateSound} from '../src/utils/soundArt.js';
import command from '../src/commands/general/sound.js';
const artist=(name,plays)=>({name,plays});
test('similaridade normaliza nomes e não inventa sobreposição',()=>{
 const a=[artist('Música',100)],b=[artist(' música ',50)];
 assert.equal(similarity(a,b).score,100);
 assert.equal(similarity(a,[artist('Outro',80)]).score,0);
 assert.equal(similarity([],[]).score,0);
});
test('coroas não premiam empates',()=>{
 const members=[{userId:'a',artists:[artist('X',100),artist('Y',30)]},{userId:'b',artists:[artist('x',100),artist('Y',50)]}];
 assert.equal(crowns(members).get('x').tied,true);
 assert.equal(crowns(members).get('y').userId,'b');
 assert.deepEqual(rankArtist(members,'Y').map(x=>x.plays),[50,30]);
});
test('foguinho conta dias distintos no fuso de Brasília',()=>{
 const ts=x=>Date.parse(x)/1000;
 assert.equal(streak([ts('2026-12-10T21:00:00Z'),ts('2026-12-09T21:00:00Z'),ts('2026-12-09T23:00:00Z')],new Date('2026-12-11T12:00:00Z')),2);
});
test('imagens de origem desconhecida são rejeitadas',()=>{
 assert.equal(image({image:[{'#text':'https://evil.example/a.png'}]}),null);
 assert.equal(image({image:[{'#text':'https://lastfm.freetls.fastly.net/i/u/300x300/a.png'}]}),'https://lastfm.freetls.fastly.net/i/u/300x300/a.png');
});
test('23 subcomandos próprios são válidos para registro Discord',()=>{
 const json=command.data.toJSON();assert.equal(json.name,'sound');assert.ok(json.options.length<=25);
 assert.ok(json.options.some(x=>x.name==='conectar'));assert.ok(json.options.some(x=>x.name==='soulmate'));
 assert.ok(!command.aliases.includes('fm'));assert.ok(!command.aliases.includes('wk'));
});
test('renderiza PNGs dinâmicos e GIF com dados reais do modelo, sem rede',async()=>{
 const model={title:'Tocando agora',subtitle:'Teste',kind:'now',rows:[{name:'Música A',artist:'Artista A',extra:'42 reproduções'}]};
 const a=await renderSound(model),b=await renderSound({...model,rows:[{name:'Música B',artist:'Artista A'}]});
 assert.equal(a.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.ok(!a.equals(b));
 const gif=await animateSound(model,'heart');assert.ok(gif.subarray(0,3).toString()==='GIF');
 for(const kind of ['mosaic','iceberg','receipt','list'])assert.equal((await renderSound({...model,kind,rows:Array.from({length:9},(_,i)=>artist('Artista '+i,100-i))})).subarray(0,8).toString('hex'),'89504e470d0a1a0a');
});
