// Same bootstrap convention as the other additive modules. No rewrite of Economy.
export async function ensureSocial(db){
  await db.$executeRaw`CREATE TABLE IF NOT EXISTS "SocialVoiceDay" (
    "guildId" TEXT NOT NULL,"userId" TEXT NOT NULL,day TEXT NOT NULL,
    ms INTEGER NOT NULL,"lastEnd" BIGINT NOT NULL,PRIMARY KEY("guildId","userId",day))`;
  await db.$executeRaw`CREATE TABLE IF NOT EXISTS "SocialVoiceClaim" (
    "guildId" TEXT NOT NULL,"userId" TEXT NOT NULL,blocks INTEGER NOT NULL DEFAULT 0,
    paid INTEGER NOT NULL DEFAULT 0,PRIMARY KEY("guildId","userId"))`;
  await db.$executeRaw`CREATE TABLE IF NOT EXISTS "SocialOrder" (
    id TEXT PRIMARY KEY,"guildId" TEXT NOT NULL,"userId" TEXT NOT NULL,target TEXT NOT NULL,
    sku TEXT NOT NULL,note TEXT NOT NULL,price INTEGER NOT NULL,status TEXT NOT NULL,asset TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,expires TIMESTAMP(3),"openedAt" TIMESTAMP(3))`;
  await db.$executeRaw`CREATE INDEX IF NOT EXISTS "SocialOrder_guildId_target_status_createdAt_idx"
    ON "SocialOrder" ("guildId",target,status,"createdAt")`;
  await db.$executeRaw`CREATE INDEX IF NOT EXISTS "SocialOrder_status_expires_idx" ON "SocialOrder" (status,expires)`;
}
