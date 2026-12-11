import prisma from '../database/client.js';
import {randomUUID} from 'node:crypto';
let schema;
const exec=(sql,...args)=>prisma.$executeRawUnsafe(sql,...args);
const query=(sql,...args)=>prisma.$queryRawUnsafe(sql,...args);
const RETENTION=90*86400000;
export function ensureIdentityHistory(){
 if(!schema)schema=(async()=>{
 await exec('CREATE TABLE IF NOT EXISTS "UserIdentityHistory" ("id" TEXT PRIMARY KEY, "guildId" TEXT NOT NULL, "userId" TEXT NOT NULL, "kind" TEXT NOT NULL, "before" TEXT, "after" TEXT, "observedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())');
 await exec('CREATE INDEX IF NOT EXISTS "UserIdentityHistory_lookup" ON "UserIdentityHistory" ("guildId","userId","observedAt" DESC)');
 })().catch(e=>{schema=null;throw e;});
 return schema;
}
export function identityChanges(oldObj,newObj,fields){
 return fields.flatMap(([kind,get])=>{const before=get(oldObj)??null,after=get(newObj)??null;return before!==after?[{kind,before,after}]:[];});
}
export function userIdentityChanges(oldUser,newUser){
 if(!oldUser||oldUser.partial||!newUser)return [];
 return identityChanges(oldUser,newUser,[['username',u=>u.username],['display',u=>u.globalName],['avatar',u=>u.avatar?u.displayAvatarURL({size:256,forceStatic:false}):null]]);
}
export function memberIdentityChanges(oldMember,newMember){
 if(!oldMember||oldMember.partial||!newMember)return [];
 return identityChanges(oldMember,newMember,[['nickname',m=>m.nickname],['guildAvatar',m=>m.avatar?m.displayAvatarURL({size:256,forceStatic:false}):null]]);
}
export async function recordIdentityChanges(guildId,userId,changes){
 if(!changes.length)return;
 await ensureIdentityHistory();
 await prisma.$transaction(async tx=>{
 for(const change of changes)await tx.$executeRawUnsafe('INSERT INTO "UserIdentityHistory" ("id","guildId","userId","kind","before","after") VALUES ($1,$2,$3,$4,$5,$6)',randomUUID(),guildId,userId,change.kind,change.before,change.after);
 await tx.$executeRawUnsafe('DELETE FROM "UserIdentityHistory" WHERE "guildId"=$1 AND "userId"=$2 AND "id" IN (SELECT "id" FROM "UserIdentityHistory" WHERE "guildId"=$1 AND "userId"=$2 ORDER BY "observedAt" DESC,"id" DESC OFFSET 30)',guildId,userId);
 });
}
export async function getIdentityHistory(guildId,userId,viewerId){
 if(viewerId!==userId)throw Error('Histórico disponível apenas para o titular.');
 await ensureIdentityHistory();
 return query('SELECT "kind","before","after","observedAt" FROM "UserIdentityHistory" WHERE "guildId"=$1 AND "userId"=$2 AND "observedAt">=$3 ORDER BY "observedAt" DESC,"id" DESC LIMIT 12',guildId,userId,new Date(Date.now()-RETENTION));
}
export async function purgeIdentityHistory(){
 await ensureIdentityHistory();await exec('DELETE FROM "UserIdentityHistory" WHERE "observedAt"<$1',new Date(Date.now()-RETENTION));
}
export function startIdentityHistoryCleanup(){
 const purge=()=>purgeIdentityHistory().catch(e=>console.warn('[IDENTITY HISTORY]',e.code??e.name));
 void purge();const timer=setInterval(purge,86400000);timer.unref?.();
}
