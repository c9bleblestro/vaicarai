import prisma from '../database/client.js';
import { Prisma } from '@prisma/client';
export async function economyTransaction(callback){
 for(let attempt=0;attempt<4;attempt++){
  try{return await prisma.$transaction(callback,{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});}
  catch(e){if(e?.code==='P2034'&&attempt<3)continue;throw e;}
 }
}
export async function ensureEconomyExpansionSchema(){
 await prisma.$executeRawUnsafe('CREATE TABLE IF NOT EXISTS "BusinessContractDay" ("guildId" TEXT NOT NULL,"userId" TEXT NOT NULL,"businessKey" TEXT NOT NULL,"day" TEXT NOT NULL,PRIMARY KEY ("guildId","userId","businessKey","day"))');
 await prisma.$executeRawUnsafe('ALTER TABLE "Business" ADD COLUMN IF NOT EXISTS "contractKey" TEXT, ADD COLUMN IF NOT EXISTS "contractEndsAt" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "contractReward" INTEGER NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS "contractDay" TEXT, ADD COLUMN IF NOT EXISTS "contractsDone" INTEGER NOT NULL DEFAULT 0');
 await prisma.$executeRawUnsafe('ALTER TABLE "FishingProfile" ADD COLUMN IF NOT EXISTS "boatKey" TEXT NOT NULL DEFAULT \'margem\', ADD COLUMN IF NOT EXISTS "techniqueKey" TEXT NOT NULL DEFAULT \'equilibrada\', ADD COLUMN IF NOT EXISTS "lastTechniqueKey" TEXT NOT NULL DEFAULT \'equilibrada\', ADD COLUMN IF NOT EXISTS "orderDay" TEXT, ADD COLUMN IF NOT EXISTS "ordersDone" INTEGER NOT NULL DEFAULT 0');
}
