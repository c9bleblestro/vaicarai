import prisma from '../database/client.js';
import {complete,provider,intent,memory,friendly,noMentions,addressedToAssistant,safeAnswer} from './substancyAssistantCore.js';
export {friendly,noMentions,provider};
const sessions=memory(),busy=new Set(),recent=new Map(),assistantReplies=new Map();
export function rememberAssistantReply(m){if(!m?.id)return;assistantReplies.set(m.id,Date.now());while(assistantReplies.size>2000)assistantReplies.delete(assistantReplies.keys().next().value);}
export function isAssistantAddressed(message,client){return addressedToAssistant(message.content,client.user.id,message.reference?.messageId,id=>{const t=assistantReplies.get(id);return !!t&&Date.now()-t<1200000;});}
let schema;
async function ensure(){if(!schema)schema=prisma.$executeRawUnsafe('CREATE TABLE IF NOT EXISTS "SubstancyAssistantConfig" ("guildId" TEXT PRIMARY KEY, "enabled" BOOLEAN NOT NULL DEFAULT TRUE, "mentions" BOOLEAN NOT NULL DEFAULT TRUE, "channelId" TEXT, "rules" TEXT NOT NULL DEFAULT \'\')').catch(e=>{schema=null;throw e;});await schema;}
export async function settings(guildId){await ensure();const rows=await prisma.$queryRawUnsafe('SELECT "enabled","mentions","channelId","rules" FROM "SubstancyAssistantConfig" WHERE "guildId"=$1',guildId);return rows[0]??{enabled:true,mentions:true,channelId:null,rules:''};}
export async function configure(guildId,patch){const v={...await settings(guildId),...patch};await prisma.$executeRawUnsafe('INSERT INTO "SubstancyAssistantConfig" ("guildId","enabled","mentions","channelId","rules") VALUES ($1,$2,$3,$4,$5) ON CONFLICT ("guildId") DO UPDATE SET "enabled"=EXCLUDED."enabled","mentions"=EXCLUDED."mentions","channelId"=EXCLUDED."channelId","rules"=EXCLUDED."rules"',guildId,v.enabled,v.mentions,v.channelId,v.rules);sessions.clear(guildId);return v;}
export function clearMemory(g,u){sessions.clear(g,u);}
export async function answer(ctx,prompt,{scope='public',cfg=null}={}){
 cfg??=await settings(ctx.guildId);if(!cfg.enabled)return 'O assistente está desativado neste servidor.';
 const userId=(ctx.user??ctx.author).id,guildId=ctx.guildId,kind=intent(prompt);
 if(['balance','level','profile'].includes(kind))return 'Não consigo consultar seus dados pessoais por aqui.';
 if(kind==='help')return 'Posso conversar e responder dúvidas por aqui, mas não executar ações no servidor.';
 if(kind==='rules')return cfg.rules?safeAnswer(cfg.rules):'Não tenho as regras confirmadas deste servidor.';
 if(/^(?:oi+|ola|olá|opa|eai|e aí|salve|hey|hello)[!?.\s]*$/iu.test(prompt.trim()))return 'Oi!';
 const id={guildId,channelId:ctx.channelId,userId,scope},key=guildId+':'+userId,t=Date.now();
 for(const [k,v] of recent)if(t-v>60000)recent.delete(k);
 if(busy.has(key)||t-(recent.get(key)??0)<5000)return 'Aguarde alguns segundos antes de enviar outra pergunta.';
 if(busy.size>=12)return 'O assistente está ocupado. Tente novamente em instantes.';
 busy.add(key);recent.set(key,t);
 try{const context=['Servidor: '+ctx.guild.name,'Regras públicas confirmadas pela equipe: '+(cfg.rules||'nenhuma cadastrada'),'Não há informações confirmadas sobre como adquirir cargos, benefícios, drops ou itens, a menos que constem nas regras acima. Não há acesso a dados privados ou ações administrativas.'].join('\n');const r=await complete({prompt,context,history:sessions.read(id),ticket:scope==='ticket'});sessions.save(id,prompt,r);return r;}finally{busy.delete(key);}
}
export async function handleAssistantMention(message,client){
 if(!isAssistantAddressed(message,client))return false;
 const cfg=await settings(message.guildId);if(!cfg.enabled||!cfg.mentions||(cfg.channelId&&cfg.channelId!==message.channelId))return true;
 const p=message.content.replace(new RegExp('<@!?'+client.user.id+'>','g'),'').trim()||'Olá!';
 await message.channel.sendTyping().catch(()=>{});
 try{const content=await answer(message,p,{cfg});if((await settings(message.guildId)).enabled)rememberAssistantReply(await message.reply({content,allowedMentions:noMentions}));}
 catch(e){console.warn('[SUBSTANCY IA]',e?.code??e?.name);if((await settings(message.guildId)).enabled)rememberAssistantReply(await message.reply({content:friendly(e),allowedMentions:noMentions}).catch(()=>null));}
 return true;
}
export async function probe(){await complete({prompt:'Responda apenas OK.'});}
