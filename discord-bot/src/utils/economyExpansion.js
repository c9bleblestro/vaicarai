import prisma from '../database/client.js';
import { Prisma } from '@prisma/client';
export async function economyTransaction(callback) {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      return await prisma.$transaction(callback, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (e) {
      if (e?.code === 'P2034' && attempt < 3) continue;
      throw e;
    }
  }
}
export async function ensureEconomyExpansionSchema() {
  await ensureBusinesses();
  await prisma.$executeRawUnsafe(
    'CREATE TABLE IF NOT EXISTS "BusinessContractDay" ("guildId" TEXT NOT NULL,"userId" TEXT NOT NULL,"businessKey" TEXT NOT NULL,"day" TEXT NOT NULL,PRIMARY KEY ("guildId","userId","businessKey","day"))',
  );
  await prisma.$executeRawUnsafe(
    'ALTER TABLE "Business" ADD COLUMN IF NOT EXISTS "contractKey" TEXT, ADD COLUMN IF NOT EXISTS "contractEndsAt" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "contractReward" INTEGER NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS "contractDay" TEXT, ADD COLUMN IF NOT EXISTS "contractsDone" INTEGER NOT NULL DEFAULT 0',
  );
  await prisma.$executeRawUnsafe(
    'ALTER TABLE "FishingProfile" ADD COLUMN IF NOT EXISTS "boatKey" TEXT NOT NULL DEFAULT \'margem\', ADD COLUMN IF NOT EXISTS "techniqueKey" TEXT NOT NULL DEFAULT \'equilibrada\', ADD COLUMN IF NOT EXISTS "lastTechniqueKey" TEXT NOT NULL DEFAULT \'equilibrada\', ADD COLUMN IF NOT EXISTS "orderDay" TEXT, ADD COLUMN IF NOT EXISTS "ordersDone" INTEGER NOT NULL DEFAULT 0',
  );
}

export async function ensureBusinesses() {
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`ALTER TABLE "Business"
      ADD COLUMN IF NOT EXISTS "brand" TEXT,
      ADD COLUMN IF NOT EXISTS "motto" TEXT,
      ADD COLUMN IF NOT EXISTS "palette" TEXT NOT NULL DEFAULT 'iris',
      ADD COLUMN IF NOT EXISTS "storageTier" INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS "marketingTier" INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS "speedTier" INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS "deliveries" INTEGER NOT NULL DEFAULT 0`;
    await tx.$executeRaw`CREATE TABLE IF NOT EXISTS "BizOrder" (
      id TEXT PRIMARY KEY, "guildId" TEXT NOT NULL, "businessId" TEXT NOT NULL,
      "businessKey" TEXT NOT NULL, owner TEXT NOT NULL, brand TEXT NOT NULL,
      kind TEXT NOT NULL, day TEXT NOT NULL, wage INTEGER NOT NULL, revenue INTEGER NOT NULL,
      invited TEXT, worker TEXT, "paidDay" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "endsAt" TIMESTAMP(3) NOT NULL, "closedAt" TIMESTAMP(3)
    )`;
    await tx.$executeRaw`CREATE UNIQUE INDEX IF NOT EXISTS "BizOrder_guildId_owner_businessKey_day_kind_key" ON "BizOrder" ("guildId",owner,"businessKey",day,kind)`;
    await tx.$executeRaw`CREATE INDEX IF NOT EXISTS "BizOrder_guildId_closedAt_endsAt_idx" ON "BizOrder" ("guildId","closedAt","endsAt")`;
    await tx.$executeRaw`CREATE INDEX IF NOT EXISTS "BizOrder_guildId_worker_paidDay_idx" ON "BizOrder" ("guildId",worker,"paidDay")`;
    await tx.$executeRaw`CREATE INDEX IF NOT EXISTS "BizOrder_businessId_createdAt_idx" ON "BizOrder" ("businessId","createdAt")`;
    await tx.$executeRaw`CREATE TABLE IF NOT EXISTS "BizEntry" (
      id TEXT PRIMARY KEY, "guildId" TEXT NOT NULL, "userId" TEXT NOT NULL,
      "businessId" TEXT NOT NULL, kind TEXT NOT NULL, amount INTEGER NOT NULL,
      day TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`;
    await tx.$executeRaw`CREATE INDEX IF NOT EXISTS "BizEntry_businessId_day_idx" ON "BizEntry" ("businessId",day)`;
    await tx.$executeRaw`CREATE INDEX IF NOT EXISTS "BizEntry_guildId_userId_day_idx" ON "BizEntry" ("guildId","userId",day)`;
  });
}
