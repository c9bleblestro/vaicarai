// A normal active booster (or VIP) can access the panel automatically.
// A manual revocation has priority over both sources and survives restarts.
export async function ensureVipPanelRevocationSchema(db) {
  await db.$executeRaw`
    CREATE TABLE IF NOT EXISTS "VipPanelRevocation" (
      "guildId" TEXT NOT NULL,
      "userId" TEXT NOT NULL,
      "revokedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "VipPanelRevocation_pkey" PRIMARY KEY ("guildId", "userId")
    )
  `;
}

export async function getVipPanelAccess(db, guildId, userId, isBooster = false, now = new Date()) {
  const [grants, revocation] = await Promise.all([
    db.vipGrant.findMany({
      where: { guildId, userId, expiresAt: { gt: now } },
      orderBy: { expiresAt: 'desc' },
    }),
    db.vipPanelRevocation.findUnique({
      where: { guildId_userId: { guildId, userId } },
    }),
  ]);
  return {
    grants,
    isRevoked: Boolean(revocation),
    isBooster: Boolean(isBooster),
    hasVip: grants.length > 0,
    hasAccess: !revocation && (Boolean(isBooster) || grants.length > 0),
  };
}

// Only block the panel. Do not delete any Discord roles, channels, or VIP grants.
export async function revokeVipPanelAccess(db, guildId, userId) {
  const [, cancelled] = await db.$transaction([
    db.vipPanelRevocation.upsert({
      where: { guildId_userId: { guildId, userId } },
      create: { guildId, userId },
      update: {},
    }),
    db.vipRoleGrantRequest.updateMany({
      where: { guildId, giverId: userId, status: 'PENDING' },
      data: { status: 'CANCELLED' },
    }),
  ]);
  return { blocked: true, cancelled: cancelled.count };
}

export async function restoreVipPanelAccess(db, guildId, userId) {
  return db.vipPanelRevocation.deleteMany({ where: { guildId, userId } });
}
