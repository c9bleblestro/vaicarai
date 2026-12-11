import test from 'node:test';
import assert from 'node:assert/strict';
import {loadImage} from '@napi-rs/canvas';
import {instaWeekStart,pickInstaWinner,parseAwardPost,validateInstaAwardRole,buildInstaAwardPayload} from '../src/utils/instaAwards.js';
import {makeInstaVerifiedEmoji} from '../src/utils/instaAwardArt.js';
import {buildInstaPost} from '../src/utils/instaFeed.js';
test('São Paulo weekly boundary and chronological tiebreak',()=>{
 assert.equal(new Date(instaWeekStart(Date.parse('2026-12-14T02:59:59Z'))).toISOString(),'2026-12-07T03:00:00.000Z');
 assert.equal(new Date(instaWeekStart(Date.parse('2026-12-14T03:00:00Z'))).toISOString(),'2026-12-14T03:00:00.000Z');
 const a={votes:3,createdAt:1,messageId:'1'},b={votes:3,createdAt:2,messageId:'2'};
 assert.equal(pickInstaWinner([b,a]),a);assert.equal(pickInstaWinner([{votes:0}]),null);
});
test('verified badge leaves the existing feed layout and vote controls intact',async()=>{
 const opts={postId:'123_456',authorId:'123456789012345678',imageUrl:'attachment://post.png'};
 const a=buildInstaPost(opts).components[0].toJSON(),b=buildInstaPost({...opts,verified:true}).components[0].toJSON();
 assert.notEqual(a.components[0].content,b.components[0].content);assert.deepEqual(a.components.slice(1),b.components.slice(1));
 assert.deepEqual(parseAwardPost({author:{id:'bot'},components:[b],id:'msg',createdTimestamp:12},'bot'),{postId:'123_456',authorId:opts.authorId,messageId:'msg',createdAt:12});
 const img=await loadImage(makeInstaVerifiedEmoji());assert.equal(img.width,128);assert.equal(img.height,128);
});

test('Award role must be assignable, dedicated and non-administrative',()=>{
 const guild={id:'guild'},role={id:'role',guild,editable:true,managed:false,permissions:{any:()=>false}};
 assert.equal(validateInstaAwardRole(guild,role),role);
 assert.throws(()=>validateInstaAwardRole(guild,{...role,id:'guild'}));
 assert.throws(()=>validateInstaAwardRole(guild,{...role,editable:false}));
 assert.throws(()=>validateInstaAwardRole(guild,{...role,managed:true}));
 assert.throws(()=>validateInstaAwardRole(guild,{...role,permissions:{any:()=>true}}));
});

test('Simulation renders actual award without sending messages or assigning roles',async()=>{
 const payload=await buildInstaAwardPayload({id:'123456789012345678',username:'teste'},{votes:42,wins:3,simulation:true});
 const embed=payload.embeds[0].toJSON();
 assert.match(embed.title,/SIMULAÇÃO/);assert.equal(embed.footer.text,'Simulação • nenhuma recompensa real');assert.match(embed.description,/42 curtidas/);assert.match(embed.description,/Verificado conquistado/);
 assert.equal(payload.files.length,1);assert.equal(payload.allowedMentions.parse.length,0);
});
