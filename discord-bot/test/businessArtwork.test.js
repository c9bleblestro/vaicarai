import test from 'node:test';
import assert from 'node:assert/strict';
import {businessSvg,businessThumbnail} from '../src/utils/businessArtwork.js';
import {BUSINESS_DEFS} from '../src/utils/businessData.js';
test('distinct compact company thumbnails, valid PNG and safe fallback',async()=>{
 const keys=['home','store',...BUSINESS_DEFS.map(d=>d.key)];
 const images=await Promise.all(keys.map(businessThumbnail));
 assert.ok(images.every(b=>b.readUInt32BE(16)===240&&b.readUInt32BE(20)===240&&b.subarray(1,4).toString()==='PNG'&&b.length<200000));
 assert.equal(new Set(BUSINESS_DEFS.map(d=>businessSvg(d.key))).size,BUSINESS_DEFS.length);
 assert.equal(new Set(images.slice(2).map(b=>b.toString('base64'))).size,BUSINESS_DEFS.length);
 assert.deepEqual(await businessThumbnail('unknown'),images[0]);
});
