// Discord exposes whether a user boosts a server, not how many active boosts
// that user has. An active grant is the team's authorization for the panel.
export async function getVipPanelAccess(db, guildId, userId, now = new Date()) {
  const grants = await db.vipGrant.findMany({
    where: { guildId, userId, expiresAt: { gt: now } },
    orderBy: { expiresAt: 'desc' },
  });
  return { grants, hasAccess: grants.length > 0 };
}

// Expire rather than delete grants: the existing VIP expiration scheduler
// removes the associated Discord benefits. Authorization stops immediately.
export async function revokeVipPanelAccess(db, guildId, userId, now = new Date()) {
  const [expired, cancelled] = await db.$transaction([
    db.vipGrant.updateMany({
      where: { guildId, userId, expiresAt: { gt: now } },
      data: { expiresAt: now },
    }),
    db.vipRoleGrantRequest.updateMany({
      where: { guildId, giverId: userId, status: 'PENDING' },
      data: { status: 'CANCELLED' },
    }),
  ]);
  return { revoked: expired.count, cancelled: cancelled.count };
}
