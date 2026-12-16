// Pure eligibility policy. null = Discord withheld data, never evidence of failure.
export const MODES = {
  tag: 'Somente TAG',
  status: 'Somente status personalizado',
  either: 'TAG ou status',
  both: 'TAG e status',
};
export const usesTag = mode => mode !== 'status';
export const usesStatus = mode => mode !== 'tag';
export const defaults = {
  enabled: false, roleId: null, targetGuildId: '', tag: '', statusText: '', mode: 'either',
  title: 'Apoie nossa comunidade',
  description: 'Mostre que faz parte da comunidade e desbloqueie o cargo de imagem. Escolha a opção indicada abaixo e verifique seu perfil.',
  footer: 'A verificação é automática após participar. Você pode sair quando quiser.',
  color: '#252A34', banner: '', thumbnail: '', bannerPosition: 'top',
  verifyLabel: 'Verificar meu perfil', helpLabel: 'Como participar', leaveLabel: 'Sair do sistema',
  verifyStyle: 'primary',
};
export function settings(raw = {}) { return { ...defaults, ...(raw ?? {}) }; }
export function tagResult(user, guildId, expectedTag = '') {
  if (!user || !Object.hasOwn(user, 'primary_guild')) return null;
  const p = user.primary_guild;
  if (p === null) return false;
  if (!p || !Object.hasOwn(p, 'identity_enabled') || !Object.hasOwn(p, 'identity_guild_id')) return null;
  if (p.identity_enabled !== true || p.identity_guild_id !== guildId) return false;
  if (!Object.hasOwn(p, 'tag')) return null;
  if (!p.tag) return false;
  return !expectedTag || p.tag.normalize('NFC') === expectedTag.normalize('NFC');
}
const escapeReg = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const inviteRule = /^(?:https?:\/\/)?(?:www\.)?(?:discord\.gg\/|discord(?:app)?\.com\/invite\/)([A-Za-z0-9_-]+)\/?$/i;
export function matchesStatus(actual, expected) {
  const wanted = String(expected ?? '').trim();
  if (!wanted || typeof actual !== 'string') return false;
  const invite = wanted.match(inviteRule);
  if (invite) {
    // Only a real invite host, not a lookalike domain or link embedded in another URL.
    const links = actual.matchAll(/(?:^|[\s(<\[])(?:https?:\/\/)?(?:www\.)?(?:discord\.gg\/|discord(?:app)?\.com\/invite\/)([A-Za-z0-9_-]+)\/?(?=$|[\s)>\],!?]|\.(?=$|\s))/gi);
    return [...links].some(m => m[1] === invite[1]);
  }
  if (/discord(?:app)?\.(?:gg|com)\//i.test(wanted)) return false;
  const phrase = escapeReg(wanted.normalize('NFC'));
  return new RegExp('(?:^|[^\\p{L}\\p{N}_])' + phrase + '(?=$|[^\\p{L}\\p{N}_])','iu').test(actual.normalize('NFC'));
}
export function statusResult(presence, expected) {
  if (!presence || !['online', 'idle', 'dnd'].includes(presence.status) || !Array.isArray(presence.activities)) return null;
  return presence.activities.some(a => a.type === 4 && matchesStatus(a.state, expected));
}
export function eligibility(mode, tag, status) {
  if (mode === 'tag') return tag;
  if (mode === 'status') return status;
  if (mode === 'both') return tag === false || status === false ? false : tag === true && status === true ? true : null;
  if (mode === 'either') return tag === true || status === true ? true : tag === false && status === false ? false : null;
  return null;
}
export function configurationIssue(cfg, presenceAvailable) {
  if (!cfg.roleId) return 'Escolha o cargo de recompensa.';
  if (!Object.hasOwn(MODES, cfg.mode)) return 'Escolha um modo de verificação.';
  if (usesStatus(cfg.mode) && !cfg.statusText.trim()) return 'Informe o texto ou convite do status.';
  if (usesStatus(cfg.mode) && !presenceAvailable) return 'Ative Presence Intent no Developer Portal do Discord e reinicie o bot, ou escolha somente TAG.';
  return null;
}
export function validImage(value) {
  if (!value) return true;
  try { const u = new URL(value); return u.protocol === 'https:' && !u.username && !u.password && value.length <= 500; } catch { return false; }
}
