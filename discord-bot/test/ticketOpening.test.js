import test from 'node:test';
import assert from 'node:assert/strict';
import {ChannelType,OverwriteType,PermissionFlagsBits as P} from 'discord.js';
import {resolveTicketOpening} from '../src/utils/ticketOpening.js';
const guildId='150000000000000001',owner='150000000000000002',bot='150000000000000003',staff='150000000000000004',deleted='150000000000000005',category='150000000000000006';
const makeGuild=()=>({id:guildId,roles:{fetch:async()=>new Map([[guildId,{}],[staff,{}]])},channels:{cache:new Map(),fetch:async id=>({id,guildId,type:ChannelType.GuildCategory})}});
test('ticket opens with valid roles despite old or malformed IDs, and remains private',async()=>{
 const r=await resolveTicketOpening(makeGuild(),owner,bot,category,deleted+','+staff+',invalid,'+guildId,staff);
 assert.deepEqual(r.roleIds,[staff]);
 assert.equal(r.category,category);
 assert.deepEqual(r.permissionOverwrites.map(o=>[o.id,o.type]),[[guildId,OverwriteType.Role],[owner,OverwriteType.Member],[bot,OverwriteType.Member],[staff,OverwriteType.Role]]);
 assert.deepEqual(r.permissionOverwrites[0].deny,[P.ViewChannel]);
 assert.ok(r.permissionOverwrites[1].allow.includes(P.AttachFiles));
});
test('stale roles alone never grant public access or prevent owner access',async()=>{
 const r=await resolveTicketOpening(makeGuild(),owner,bot,category,deleted);
 assert.equal(r.permissionOverwrites.length,3);
 assert.deepEqual(r.roleIds,[]);
});
test('invalid category fails rather than creating a ticket outside it',async()=>{
 const g=makeGuild();g.channels.fetch=async()=>({id:category,guildId,type:ChannelType.GuildText});
 await assert.rejects(resolveTicketOpening(g,owner,bot,category,staff),/Categoria/);
});
test('failed role lookup is not treated as an empty server',async()=>{
 const g=makeGuild();g.roles.fetch=async()=>{throw Error('network');};
 await assert.rejects(resolveTicketOpening(g,owner,bot,category,staff),/network/);
});
