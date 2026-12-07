import { PermissionFlagsBits } from 'discord.js';
import prisma from '../database/client.js';

export function configuredDropRoleIds(config) {
  return String(config?.dropAllowedRoles ?? '')
    .split(',')
    .map(id => id.trim())
    .filter(Boolean);
}

export async function hasConfiguredEconomyBypass({ guildId, member, db = prisma }) {
  if (!guildId || !member) return false;

  const config = await db.guildConfig.findUnique({
    where: { guildId },
    select: { dropAllowedRoles: true },
  });
  const allowedRoleIds = configuredDropRoleIds(config);

  return allowedRoleIds.length > 0
    && allowedRoleIds.some(roleId => member.roles?.cache?.has(roleId));
}

// Drop launch access is independent of economy cooldown bypass.
export function canConfigureDropRoles(interaction) {
  return Boolean(interaction.guildId && interaction.memberPermissions?.has(PermissionFlagsBits.Administrator));
}

export async function canLaunchDropFor(interaction, db = prisma) {
  if (!interaction.guildId) return false;
  if (canConfigureDropRoles(interaction)) return true;
  const config = await db.guildConfig.findUnique({
    where: { guildId: interaction.guildId },
    select: { dropAllowedRoles: true },
  });
  const roles = configuredDropRoleIds(config).filter(id => id !== interaction.guildId);
  if (!roles.length) return Boolean(interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild));
  return roles.some(id => interaction.member?.roles?.cache?.has(id)
    || (Array.isArray(interaction.member?.roles) && interaction.member.roles.includes(id)));
}
