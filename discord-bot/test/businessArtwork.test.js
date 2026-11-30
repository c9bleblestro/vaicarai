import test from 'node:test';
import assert from 'node:assert/strict';
import {businessArtworkTile,businessThumbnail} from '../src/utils/businessArtwork.js';
import {BUSINESS_DEFS} from '../src/utils/businessData.js';
test('all eight businesses and both hub views have distinct, compact artwork',async()=>{
 const keys=['home','store',...BUSINESS_DEFS.map(d=>d.key)];
 const images=await Promise.all(keys.map(businessThumbnail));
 assert.ok(images.every(b=>b.readUInt32BE(16)===240&&b.readUInt32BE(20)===240&&b.subarray(1,4).toString()==='PNG'&&b.length<200000));
 assert.equal(new Set(keys.map(k=>JSON.stringify(businessArtworkTile(k)))).size,keys.length);
 assert.equal(new Set(images.map(b=>b.toString('base64'))).size,keys.length);
 assert.deepEqual(await businessThumbnail('unknown'),images[0]);
 assert.deepEqual(businessArtworkTile('cafeteria'),{key:'cafeteria',x:240,y:0});
 assert.deepEqual(businessArtworkTile('porto'),{key:'porto',x:720,y:240});
 assert.equal(await businessThumbnail('cafeteria'),images[keys.indexOf('cafeteria')]);
});
