import {PermissionFlagsBits as P} from 'discord.js';
import prisma from '../database/client.js';
import {matchesRule,eventKey,renderTemplate,validRule,NO_MENTIONS} from './staffAutomationCore.js';
const dangerous=[P.Administrator,P.ManageGuild,P.ManageRoles,P.ManageChannels,P.ManageWebhooks,P.BanMembers,P.KickMembers,P.ModerateMembers,P.ManageMessages,P.MentionEveryone,P.ViewAuditLog,P.ManageThreads,P.ManageNicknames,P.ManageEvents].filter(x=>x!==undefined);
export function safeRole(guild,actor,role){
 return !!(role&&actor&&role.id!==guild.id&&!role.managed&&role.editable&&!role.permissions.any(dangerous)&&(actor.id===guild.ownerId||actor.roles.highest.comparePositionTo(role)>0));
}
export async function validTarget(guild,actor,rule){
 if(!actor?.permissions.has(P.ManageGuild)||!validRule(rule))return false;
 if(rule.action==='role'){const role=guild.roles.cache.get(rule.targetId)??await guild.roles.fetch(rule.targetId).catch(()=>null);const staff=await prisma.staffPanelConfig.findUnique({where:{guildId:guild.id},select:{roleId:true}});return safeRole(guild,actor,role)&&staff?.roleId!==role?.id;}
 const ch=guild.channels.cache.get(rule.targetId)??await guild.channels.fetch(rule.targetId).catch(()=>null);
 const bp=ch?.permissionsFor(guild.members.me),ap=ch?.permissionsFor(actor);
 return !!(ch&&ch.guildId===guild.id&&[0,5].includes(ch.type)&&bp?.has(P.ViewChannel)&&bp.has(P.SendMessages)&&ap?.has(P.ViewChannel)&&ap.has(P.SendMessages));
}
async function run(member,rule,event){
 const guild=member.guild;
 const creator=await guild.members.fetch({user:rule.createdBy,force:true}).catch(()=>null);

 // A role must never be used to grant privileged permissions, even if it was
 // changed after the automation was configured.
 const key=eventKey(event);
 let log;try{log=await prisma.automationRun.create({data:{guildId:guild.id,ruleId:rule.id,userId:member.id,eventKey:key,status:'running'}});}catch(e){if(e?.code==='P2002')return;throw e;}
 let status='success',detail='Concluída';
 try{
  if(!await validTarget(guild,creator,rule))throw Error('Criador, destino ou permissões inválidos');
  const live=await prisma.automationRule.findFirst({where:{id:rule.id,guildId:guild.id,enabled:true}});
  if(!live||live.action!==rule.action||live.targetId!==rule.targetId||live.trigger!==rule.trigger||live.threshold!==rule.threshold||live.message!==rule.message){status='skipped';detail='Regra alterada ou pausada';}
  else if(rule.action==='role'){
   const role=await guild.roles.fetch(rule.targetId,{force:true}).catch(()=>null);
   if(!safeRole(guild,creator,role)||!member.manageable)throw Error('Hierarquia ou permissões alteradas');
   const staff=await prisma.staffPanelConfig.findUnique({where:{guildId:guild.id},select:{roleId:true}});if(staff?.roleId===role.id)throw Error('Cargo reservado à staff');
   if(member.roles.cache.has(role.id)){status='skipped';detail='Cargo já existente';}else await member.roles.add(role,'Automação '+rule.name);
  }else{
   const ch=await guild.channels.fetch(rule.targetId,{force:true}).catch(()=>null);
   if(!ch||![0,5].includes(ch.type)||!ch.permissionsFor(guild.members.me)?.has([P.ViewChannel,P.SendMessages]))throw Error('Canal indisponível');
   const content=renderTemplate(rule.message,{memberId:member.id,username:member.user.username,server:guild.name,level:event.level});
   await ch.send({content,allowedMentions:NO_MENTIONS});
  }
 }catch(e){status='failed';detail=String(e?.code??e?.message??'Erro').slice(0,180);}
 await prisma.automationRun.update({where:{id:log.id},data:{status,detail}});
}
export async function processAutomations(member,event){
 if(!member?.guild||member.user?.bot)return;
 const rules=await prisma.automationRule.findMany({where:{guildId:member.guild.id,enabled:true,trigger:event.trigger},take:25});
 for(const rule of rules){if(!matchesRule(rule,event))continue;try{await run(member,rule,event);}catch(e){console.warn('[AUTOMAÇÃO]',e?.code??e?.name);}}
}
