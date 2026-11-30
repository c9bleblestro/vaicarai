import test from 'node:test';import assert from 'node:assert/strict';import prisma from '../src/database/client.js';import {ensureSuperLogsSchema} from '../src/utils/superLogsSchema.js';
test('PostgreSQL: audit rows are transactional, opt-in, scoped and omit ticket answers',async()=>{
 const guildId='superlogs-test-'+Date.now(),userId='test-user',channelId='test-channel-'+Date.now();
 try{
  await ensureSuperLogsSchema();await ensureSuperLogsSchema();
  await prisma.superLogConfig.create({data:{guildId,settings:{enabled:true,categories:{},exceptions:{channels:[]}}}});
  await prisma.economy.create({data:{guildId,userId,balance:10}});
  await prisma.economy.update({where:{userId_guildId:{guildId,userId}},data:{messageCount:{increment:1}}});
  await prisma.economy.update({where:{userId_guildId:{guildId,userId}},data:{balance:{increment:20}}});
  await prisma.ticket.create({data:{guildId,userId,channelId,answer1:'PRIVATE_ANSWER_TEST'}});
  await prisma.ticket.update({where:{channelId},data:{status:'closed'}});
  await assert.rejects(prisma.$transaction(async tx=>{await tx.economy.update({where:{userId_guildId:{guildId,userId}},data:{balance:999}});throw Error('rollback');}));
  const rows=await prisma.superLogEntry.findMany({where:{guildId}});
  assert.equal(rows.filter(r=>r.category==='economy').length,2);assert.equal(rows.filter(r=>r.category==='tickets').length,2);
  assert.ok(!JSON.stringify(rows).includes('PRIVATE_ANSWER_TEST'));assert.ok(!JSON.stringify(rows).includes('999 →'));assert.ok(rows.every(r=>r.delivery==='history'));
  await prisma.superLogConfig.update({where:{guildId},data:{settings:{enabled:false}}});
  await prisma.economy.update({where:{userId_guildId:{guildId,userId}},data:{balance:50}});
  assert.equal(await prisma.superLogEntry.count({where:{guildId}}),rows.length);
 }finally{await prisma.superLogConfig.deleteMany({where:{guildId}});await prisma.ticket.deleteMany({where:{guildId}});await prisma.economy.deleteMany({where:{guildId}});await prisma.superLogEntry.deleteMany({where:{guildId}});await prisma.$disconnect();}
});
