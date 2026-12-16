import { GatewayIntentBits, ApplicationFlags, PermissionFlagsBits as P, Routes } from 'discord.js';
import prisma from '../database/client.js';
import { settings, usesTag, usesStatus, tagResult, statusResult, eligibility, configurationIssue } from './promotionCore.js';

export async function ensurePromotionSchema() {
  await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "PromotionPanel" (
    "guildId" TEXT PRIMARY KEY, "settings" JSONB NOT NULL,
    "targetChannelId" TEXT, "channelId" TEXT, "messageId" TEXT,
    "bannerBytes" BYTEA, "bannerName" TEXT, "thumbnailBytes" BYTEA, "thumbnailName" TEXT)`);
  await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "PromotionEnrollment" (
    "guildId" TEXT NOT NULL, "userId" TEXT NOT NULL, "grantedRoleId" TEXT,
    "nextCheckAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY ("guildId","userId"))`);
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "PromotionEnrollment_nextCheckAt_idx" ON "PromotionEnrollment" ("nextCheckAt")`);
}
export function hasPresence(client) { return client.options.intents.has(GatewayIntentBits.GuildPresences); }
// Do not force privileged intents: an unauthorized request can disconnect the whole bot.
export async function enablePromotionPresence(client) {
  if (hasPresence(client)) return true;
  try {
    const app = await client.rest.setToken(process.env.DISCORD_TOKEN).get('/oauth2/applications/@me');
    const allowed = Number(app?.flags ?? 0) & (ApplicationFlags.GatewayPresence | ApplicationFlags.GatewayPresenceLimited);
    if (allowed) client.options.intents.add(GatewayIntentBits.GuildPresences);
    return !!allowed;
  } catch { return false; }
}
export const keyOf = (guildId, userId) => ({ guildId_userId: { guildId, userId } });
const memberKey = (g,u) => g+':'+u;
const enrolled = new Set(), busy = new Map(), adminBusy = new Map(), scheduled = new Map(), recent = new Map();
const log = e => console.warn('[PROMOTION]', e?.code ?? e?.name ?? 'error');
export function serial(map, key, fn) {
  const prior = map.get(key) ?? Promise.resolve();
  const next = prior.catch(()=>{}).then(fn);
  map.set(key, next);
  return next.finally(()=>{ if (map.get(key) === next) map.delete(key); });
}
export const adminAction = (gid,fn) => serial(adminBusy,gid,fn);
const panelSelect={guildId:true,settings:true,targetChannelId:true,channelId:true,messageId:true,bannerName:true,thumbnailName:true};
export async function getPanelMedia(guildId){
  return prisma.promotionPanel.findUnique({where:{guildId},select:{bannerBytes:true,bannerName:true,thumbnailBytes:true,thumbnailName:true}});
}
export async function getPanel(guildId) {
  const row = await prisma.promotionPanel.findUnique({ where: { guildId }, select:panelSelect });
  return { guildId, ...row, settings: settings(row?.settings) };
}
export async function savePanel(guildId, patch = {}, fields = {}) {
  const row = await getPanel(guildId);
  const next = settings({ ...row.settings, ...patch });
  const saved = await prisma.promotionPanel.upsert({
    where: { guildId }, create: { guildId, settings: next, ...fields }, update: { settings: next, ...fields }, select:panelSelect,
  });
  return { ...saved, settings: settings(saved.settings) };
}
const risky = Object.entries(P).filter(([name]) =>
  /^(Manage|Administrator|KickMembers|BanMembers|ModerateMembers|MuteMembers|DeafenMembers|MoveMembers|MentionEveryone|ViewAuditLog|ViewGuildInsights|PinMessages)/.test(name)
).map(([,bit])=>bit);
export function roleIssue(guild, role) {
  if (!role || role.guild.id !== guild.id || role.id === guild.id || role.managed) return 'Escolha um cargo comum deste servidor.';
  if (!guild.members.me?.permissions.has(P.ManageRoles) || !role.editable) return 'O bot precisa de Gerenciar Cargos e de um cargo acima da recompensa.';
  if (risky.some(bit=>role.permissions.has(bit))) return 'Não é permitido utilizar cargos com permissões administrativas ou de moderação.';
  return null;
}
function checkLater() { return new Date(Date.now()+10*60*1000); }
async function record(g,u,patch) { return prisma.promotionEnrollment.update({ where: keyOf(g,u), data: patch }); }
async function forget(g,u) {
  await prisma.promotionEnrollment.deleteMany({ where: { guildId:g,userId:u } });
  enrolled.delete(memberKey(g,u));
  const k=memberKey(g,u);clearTimeout(scheduled.get(k));scheduled.delete(k);recent.delete(k);
}
async function roleFor(guild,id) {
  return guild.roles.cache.get(id) ?? await guild.roles.fetch(id);
}
async function removeOwned(guild, member, entry) {
  if (!entry.grantedRoleId) return;
  const role = await roleFor(guild,entry.grantedRoleId);
  if (role && member.roles.cache.has(role.id)) {
    const issue = roleIssue(guild,role);
    if (issue) throw new Error(issue);
    await member.roles.remove(role, 'Divulgação: critério não atendido ou saída do sistema');
  }
  await record(guild.id,member.id,{grantedRoleId:null});
}
async function doCheck(guild, userId, { join=false, leave=false, refreshPresence=false } = {}) {
  const g=guild.id, k=memberKey(g,userId), cfgRow=await getPanel(g), cfg=cfgRow.settings;
  let entry=await prisma.promotionEnrollment.findUnique({where:keyOf(g,userId)});
  if (leave && !entry) return { outcome:'left' };
  if (!leave && (!cfg.enabled || configurationIssue(cfg,hasPresence(guild.client)))) return { outcome:'paused' };
  if (!entry && !join) return { outcome:'not_enrolled' };
  // Single-user REST request, no bulk member scraping. Unknown member is definitive only on 10007.
  let member;
  try { member=await guild.members.fetch({user:userId,force:true}); }
  catch(e) { if(Number(e.code)===10007){await forget(g,userId);return {outcome:'left'};} throw e; }
  if(member.user.bot) return {outcome:'not_enrolled'};
  if(leave){await removeOwned(guild,member,entry);await forget(g,userId);return {outcome:'left'};}
  const role=await roleFor(guild,cfg.roleId), issue=roleIssue(guild,role);
  if(issue) return {outcome:'role_error',issue};
  if(!entry) {
    entry=await prisma.promotionEnrollment.upsert({where:keyOf(g,userId),create:{guildId:g,userId,nextCheckAt:checkLater()},update:{nextCheckAt:checkLater()}});
    enrolled.add(k);
  } else await record(g,userId,{nextCheckAt:checkLater()});
  let tag=null,status=null;
  if(usesTag(cfg.mode)){
    const raw=await guild.client.rest.get(Routes.user(userId)).catch(()=>null);
    tag=tagResult(raw,cfg.targetGuildId||g,cfg.tag);
  }
  if(usesStatus(cfg.mode) && hasPresence(guild.client) && guild.available!==false && (guild.client.isReady?.()??true)){
    if(refreshPresence && statusResult(member.presence,cfg.statusText)===null){
      await guild.members.fetch({user:[userId],withPresences:true,time:4000}).catch(()=>null);
    }
    status=statusResult(guild.presences.cache.get(userId),cfg.statusText);
  }
  const verdict=eligibility(cfg.mode,tag,status);
  // Configuration may have changed while REST was in flight. Never act on stale settings.
  const live=(await getPanel(g)).settings;
  if(JSON.stringify(live)!==JSON.stringify(cfg))return {outcome:'changed',tag,status};
  if(verdict===null)return {outcome:'unknown',tag,status,owned:!!entry.grantedRoleId};
  if(entry.grantedRoleId && (entry.grantedRoleId!==role.id || verdict===false)){
    await removeOwned(guild,member,entry);
    entry={...entry,grantedRoleId:null};
  }
  if(verdict===false)return {outcome:'failed',tag,status};
  if(member.roles.cache.has(role.id))return {outcome:'already',tag,status};
  // A failed add does not create an ownership record. If persistence fails, attempt rollback.
  await member.roles.add(role,'Divulgação: perfil verificado');
  try { await record(g,userId,{grantedRoleId:role.id}); }
  catch(e){ await member.roles.remove(role,'Divulgação: falha ao registrar concessão').catch(log); throw e; }
  return {outcome:'granted',tag,status};
}
export function checkMember(guild,userId,options={}) {
  return serial(busy,memberKey(guild.id,userId),()=>doCheck(guild,userId,options));
}
function schedule(guild,userId) {
  const k=memberKey(guild.id,userId);
  if(!enrolled.has(k)||scheduled.has(k)||busy.has(k))return;
  const delay=Math.max(4000,30000-(Date.now()-(recent.get(k)??0)));
  const timer=setTimeout(()=>{scheduled.delete(k);recent.set(k,Date.now());void checkMember(guild,userId).catch(log);},delay);
  timer.unref?.();scheduled.set(k,timer);
}
export function installPromotion(client) {
  client.on('presenceUpdate',(old,p)=>{
    // Only custom status/presence changes, not Spotify or games.
    const signal=x=>[x?.status,x?.activities?.filter(a=>a.type===4).map(a=>a.state).join('\n')].join('|');
    if(p?.guild&&signal(old)!==signal(p))schedule(p.guild,p.userId);
  });
  // Raw member/user packets with explicit tag data are the only tag signal we need.
  client.ws.on('GUILD_MEMBER_UPDATE',d=>{if(d.user&&'primary_guild'in d.user){const guild=client.guilds.cache.get(d.guild_id);if(guild)schedule(guild,d.user.id);}});
  client.on('userUpdate',(old,u)=>{
    if(JSON.stringify(old?.primaryGuild)===JSON.stringify(u.primaryGuild))return;
    for(const g of client.guilds.cache.values())schedule(g,u.id);
  });
  client.on('guildMemberRemove',m=>{if(enrolled.has(memberKey(m.guild.id,m.id)))void serial(busy,memberKey(m.guild.id,m.id),()=>forget(m.guild.id,m.id)).catch(log);});
  client.once('clientReady',async()=>{
    try {
      const rows=await prisma.promotionEnrollment.findMany({select:{guildId:true,userId:true}});
      for(const r of rows)enrolled.add(memberKey(r.guildId,r.userId));
      let sweeping=false;
      const sweep=async()=>{
        if(sweeping)return;sweeping=true;
        try{
          const due=await prisma.promotionEnrollment.findMany({where:{nextCheckAt:{lte:new Date()}},orderBy:{nextCheckAt:'asc'},take:20});
          for(const r of due){
            const g=client.guilds.cache.get(r.guildId);
            // Advance even when the guild is unavailable or the system is paused.
            await prisma.promotionEnrollment.updateMany({where:{guildId:r.guildId,userId:r.userId},data:{nextCheckAt:checkLater()}});
            if(g?.available&&!busy.has(memberKey(r.guildId,r.userId)))await checkMember(g,r.userId).catch(log);
          }
        }finally{sweeping=false;}
      };
      const timer=setInterval(()=>void sweep().catch(log),20000);timer.unref?.();
      void sweep().catch(log);
      console.log('[PROMOTION] Verificação ativa; participantes:',rows.length);
    }catch(e){log(e);}
  });
}
