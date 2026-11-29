import {PermissionFlagsBits} from 'discord.js';
import prisma from '../database/client.js';
import {getMemberLevel} from './chatLevel.js';
import {complete,provider,intent,formatBalance,memory,friendly,noMentions} from './substancyAssistantCore.js';
export {friendly,noMentions,provider};
const sessions=memory(),busy=new Set(),recent=new Map();
let schema;
async function ensure(){if(!schema)schema=prisma.$executeRawUnsafe('CREATE TABLE IF NOT EXISTS "SubstancyAssistantConfig" ("guildId" TEXT PRIMARY KEY, "enabled" BOOLEAN NOT NULL DEFAULT TRUE, "mentions" BOOLEAN NOT NULL DEFAULT TRUE, "channelId" TEXT, "rules" TEXT NOT NULL DEFAULT \'\')').catch(e=>{schema=null;throw e;});await schema;}
export async function settings(guildId){await ensure();const rows=await prisma.$queryRawUnsafe('SELECT "enabled","mentions","channelId","rules" FROM "SubstancyAssistantConfig" WHERE "guildId"=$1',guildId);return rows[0]??{enabled:true,mentions:true,channelId:null,rules:''};}
export async function configure(guildId,patch){const v={...await settings(guildId),...patch};await prisma.$executeRawUnsafe('INSERT INTO "SubstancyAssistantConfig" ("guildId","enabled","mentions","channelId","rules") VALUES ($1,$2,$3,$4,$5) ON CONFLICT ("guildId") DO UPDATE SET "enabled"=EXCLUDED."enabled","mentions"=EXCLUDED."mentions","channelId"=EXCLUDED."channelId","rules"=EXCLUDED."rules"',guildId,v.enabled,v.mentions,v.channelId,v.rules);sessions.clear(guildId);return v;}
export function clearMemory(g,u){sessions.clear(g,u);}
function catalog(ctx,priv=false){const out=[];for(const cmd of ctx.client.commands?.values?.()??[]){try{const d=cmd.data.toJSON(),p=d.default_member_permissions;if(p==='0'||(p&&(!priv||!ctx.member?.permissions?.has(BigInt(p)))))continue;const subs=(d.options??[]).flatMap(o=>o.type===1?[o.name]:o.type===2?(o.options??[]).map(x=>o.name+' '+x.name):[]);out.push('/'+d.name+(subs.length?' ('+subs.join(', ')+')':'')+' — '+d.description);}catch{}}return out.join('\n').slice(0,5500);}
function view(ch,member){try{return !!ch.permissionsFor(member)?.has(PermissionFlagsBits.ViewChannel);}catch{return false;}}
function channels(ctx,priv){return [...(ctx.guild?.channels.cache.values()??[])].filter(ch=>ctx.member&&view(ch,ctx.member)&&(priv||view(ch,ctx.guild.roles.everyone))&&[0,2,5,15,16].includes(ch.type)).slice(0,50).map(ch=>'<#'+ch.id+'> '+ch.name).join('\n').slice(0,2100);}
export async function answer(ctx,prompt,{scope='public',cfg=null}={}){
 cfg??=await settings(ctx.guildId);if(!cfg.enabled)return 'O assistente está desativado neste servidor.';
 const userId=(ctx.user??ctx.author).id,guildId=ctx.guildId,priv=scope==='private',kind=intent(prompt);
 if(['balance','level','profile'].includes(kind)){
  if(!priv)return 'Para proteger seus dados, use **/ia perguntar**. A resposta será visível apenas para você.';
  if(kind==='balance')return formatBalance(await prisma.economy.findUnique({where:{userId_guildId:{userId,guildId}},select:{balance:true,bank:true}}));
  if(kind==='level'){const l=await getMemberLevel(guildId,userId);return 'Seu nível de conversa: **'+l.level+'** · XP: **'+l.xp+'**. Use /nivel para mais detalhes.';}
  const p=await prisma.userProfile.findUnique({where:{userId},select:{reps:true,profileTheme:true,profileEffect:true}});return '**Seu perfil**\nReputações: '+(p?.reps??0)+'\nTema: '+(p?.profileTheme??'graphite')+'\nEfeito: '+(p?.profileEffect??'off')+'\nUse /perfil para ver o cartão.';
 }
 if(kind==='help')return 'Abra **/ajuda** para a lista completa de comandos.\n'+catalog(ctx).split('\n').map(x=>x.split(' — ')[0]).slice(0,22).join(' · ').slice(0,1450);
 if(kind==='rules')return cfg.rules?cfg.rules.slice(0,1800):'A equipe ainda não cadastrou as regras para a IA.';
 const id={guildId,channelId:ctx.channelId,userId,scope},key=guildId+':'+userId,t=Date.now();
 for(const [k,v] of recent)if(t-v>60000)recent.delete(k);
 if(busy.has(key)||t-(recent.get(key)??0)<5000)return 'Aguarde alguns segundos antes de enviar outra pergunta.';
 if(busy.size>=12)return 'O assistente está ocupado. Tente novamente em instantes.';
 busy.add(key);recent.set(key,t);
 try{const context=['Servidor: '+ctx.guild.name,'Regras públicas: '+(cfg.rules||'não cadastradas'),'Catálogo de comandos (permissões/configurações podem variar):',catalog(ctx,priv),'Canais visíveis:',channels(ctx,priv)].join('\n');const r=await complete({prompt,context,history:sessions.read(id),ticket:scope==='ticket'});sessions.save(id,prompt,r);return r;}finally{busy.delete(key);}
}
export async function handleAssistantMention(message,client){const cfg=await settings(message.guildId);if(!cfg.enabled||!cfg.mentions||(cfg.channelId&&cfg.channelId!==message.channelId))return false;const p=message.content.replace(new RegExp('<@!?'+client.user.id+'>','g'),'').trim()||'Olá!';await message.channel.sendTyping().catch(()=>{});try{await message.reply({content:await answer(message,p,{cfg}),allowedMentions:noMentions});}catch(e){console.warn('[SUBSTANCY IA]',e?.code??e?.name);await message.reply({content:friendly(e),allowedMentions:noMentions}).catch(()=>{});}return true;}
export async function probe(){await complete({prompt:'Responda apenas OK.'});}
