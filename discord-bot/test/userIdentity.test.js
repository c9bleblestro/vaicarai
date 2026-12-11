import test from 'node:test';
import assert from 'node:assert/strict';
import {buildIdentityPanel,buildHistoryText,IDENTITY_TABS} from '../src/utils/userIdentity.js';
import {identityChanges,getIdentityHistory} from '../src/utils/userIdentityHistory.js';
const id='123456789012345678',avatar='https://cdn.discordapp.com/embed/avatars/0.png';
const user={id,username:'teste',globalName:'Teste',createdTimestamp:1420070400000,displayAvatarURL:()=>avatar,bannerURL:()=>null};
const member={id,displayName:'Teste',guild:{id:'guild'},roles:{cache:new Map()},displayAvatarURL:()=>avatar,joinedTimestamp:Date.now()};
test('All public tabs use native component layouts and stable button identifiers',()=>{
 for(const tab of ['identity','activity','roles','badges']){
  const json=buildIdentityPanel({user,member,ownerId:id,tab,data:{level:{level:1,percent:.5,current:25,required:50},messages:72,minutes:120,reps:3,instaWins:3}}).components[0].toJSON();
  assert.equal(json.components[1].components.length,IDENTITY_TABS.length);
  assert.equal(json.components[1].components.filter(b=>b.disabled).length,1);
  assert.ok(json.components[1].components.every(b=>b.custom_id.length<=100));
 }
});
test('History records only actual changes and blocks non-owner queries before DB access',async()=>{
 assert.deepEqual(identityChanges({name:'a'},{name:'a'},[['username',u=>u.name]]),[]);
 assert.deepEqual(identityChanges({name:'a'},{name:'b'},[['username',u=>u.name]]),[{kind:'username',before:'a',after:'b'}]);
 await assert.rejects(getIdentityHistory('guild',id,'other'),/titular/);
 assert.match(buildHistoryText([]),/Nenhuma alteração/);
 assert.match(buildHistoryText([{kind:'username',before:'a',after:'b',observedAt:new Date()}]),/a → b/);
});
