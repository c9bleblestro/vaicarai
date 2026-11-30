import test from 'node:test';
import assert from 'node:assert/strict';
import prisma from '../src/database/client.js';
import {ensureEconomyExpansionSchema} from '../src/utils/economyExpansion.js';
import {startContract,claimContract} from '../src/commands/economia/empresa.js';
test('daily company contracts survive restart and cannot pay twice',async()=>{
 const guildId='business-test-'+Date.now(),userId='tester',businessKey='barraca';
 const where={userId_guildId_businessKey:{userId,guildId,businessKey}};
 try{
  await ensureEconomyExpansionSchema();
  await prisma.business.create({data:{guildId,userId,businessKey}});
  await prisma.economy.create({data:{guildId,userId,balance:1000}});
  await startContract(userId,guildId,businessKey,'local');
  const pending=await prisma.business.findUnique({where});assert.ok(pending.contractReward>0);
  assert.match(await claimContract(userId,guildId,businessKey),/andamento/);
  await prisma.business.update({where,data:{contractEndsAt:new Date(0)}});
  await Promise.all([claimContract(userId,guildId,businessKey),claimContract(userId,guildId,businessKey)]);
  assert.equal((await prisma.economy.findUnique({where:{userId_guildId:{userId,guildId}}})).balance,1000+pending.contractReward);
  assert.equal((await prisma.business.findUnique({where})).contractsDone,1);
  assert.match(await startContract(userId,guildId,businessKey,'local'),/hoje/);
 }finally{await prisma.businessContractDay.deleteMany({where:{guildId}});await prisma.business.deleteMany({where:{guildId}});await prisma.economy.deleteMany({where:{guildId}});await prisma.$disconnect();}
});
