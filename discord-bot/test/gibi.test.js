import test from 'node:test';
import assert from 'node:assert/strict';
import {loadImage} from '@napi-rs/canvas';
import {STORIES,pickStory} from '../src/utils/gibiStories.js';
import {renderGibi,makeGibiEmoji,GIBI_COLOR} from '../src/utils/gibiArt.js';
import cmd,{buildGibi} from '../src/commands/interacoes/gibi.js';
const a={id:'1',username:'pedro'},b={id:'2',username:'momozi'};
test('Gibi command, aliases, stories and anti-repeat',()=>{
 assert.equal(cmd.data.toJSON().name,'gibi');assert.ok(cmd.aliases.includes('tirinha'));
 assert.equal(new Set(STORIES.map(s=>s.id)).size,STORIES.length);assert.ok(STORIES.length>=18);
 for(const s of STORIES){assert.equal(s.lines.length,4);assert.notEqual(pickStory(s.id).id,s.id);}
});
test('Render all four-panel comics and application emoji',async()=>{
 const em=await loadImage(makeGibiEmoji());assert.equal(em.width,128);assert.equal(em.height,128);
 for(const s of STORIES){const img=await loadImage(await renderGibi(a,b,s));assert.equal(img.width,1000);assert.equal(img.height,756);}
});
test('Message attaches a comic with a lilac side bar',async()=>{
 const p=await buildGibi(a,b,STORIES[0]);assert.equal(p.embeds[0].toJSON().color,GIBI_COLOR);assert.equal(p.embeds[0].toJSON().image.url,'attachment://gibi.png');assert.equal(p.files.length,1);
 assert.match((await buildGibi(a,a)).content,/diferentes/);
});
