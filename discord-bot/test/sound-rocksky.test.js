import test from 'node:test';
import assert from 'node:assert/strict';
import {actorInput,parseRocksky,rockskyHistory,blueskyProfile} from '../src/utils/soundRockskyCore.js';
const did='did:plc:abcdefghijklmnopqrstuvwx';
const date='2025-12-01T12:00:00Z';
test('Rocksky: documented fields, correct account and safe cover URL',()=>{
 const d={scrobbles:[{did,title:'Music',artist:'Artist',album:'Album',createdAt:date,albumArt:'https://i.scdn.co/image/'+'b'.repeat(40)},{did:'other',title:'Wrong',artist:'Other',createdAt:date}]};
 const rows=parseRocksky(d,did,Date.parse('2025-12-02T00:00:00Z'));assert.equal(rows.length,1);assert.equal(rows[0].name,'Music');assert.equal(rows[0].image,'https://i.scdn.co/image/'+'b'.repeat(40));assert.equal(rows[0].source,'rocksky');assert.throws(()=>parseRocksky({},did));
});
test('Rocksky: public XRPC request validates identity, no credentials',async()=>{
 assert.equal(actorInput('@Example.bsky.social'),'example.bsky.social');assert.throws(()=>actorInput('https://example.com'));
 const f=async(u,o)=>{assert.equal(o.headers.Authorization,undefined);assert.equal(u.searchParams.get('actor'),'example.bsky.social');return new Response(JSON.stringify({did,handle:'example.bsky.social'}));};assert.equal((await blueskyProfile('example.bsky.social',f)).did,did);
 const r=await rockskyHistory(did,0,async(u)=>{assert.equal(u.pathname,'/xrpc/app.rocksky.actor.getActorScrobbles');assert.equal(u.searchParams.get('did'),did);return new Response(JSON.stringify({scrobbles:[]}));});assert.equal(r.tracks.length,0);
});
test('Rocksky: failed API response is not treated as a successful connection',async()=>{
 await assert.rejects(()=>rockskyHistory(did,0,async()=>new Response('unavailable',{status:503})),/503/);
});
