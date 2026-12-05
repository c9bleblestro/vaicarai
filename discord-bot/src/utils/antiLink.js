import {logEvent} from './superLogs.js';
import {PermissionFlagsBits} from 'discord.js';
import prisma from '../database/client.js';
import {detectBlocked,isActiveTicketChannel,ticketChannelIds} from './antiLinkCore.js';

const warnings=new Map(),inFlight=new Map(),recentlyDeleted=new Map();
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function deleteWithRetry(message){
 for(let attempt=0;attempt<3;attempt++){
  try{await message.delete();return true;}
  catch(error){
   if(Number(error?.code)===10008)return true;
   if([50013,50001].includes(Number(error?.code)))return false;
   if(attempt<2)await wait(200*(attempt+1));
  }
 }
 return false;
}
export function containsBlockedLink(message,cfg){
 return detectBlocked(message,cfg,{staff:!!message.member?.permissions?.has(PermissionFlagsBits.ManageGuild)});
}
export async function enforceAntiLink(message,cfg){
 const detected=containsBlockedLink(message,cfg);
 if(!detected)return false;
 const key=message.guildId+':'+message.id;
 if(recentlyDeleted.has(key))return true;
 if(inFlight.has(key))return inFlight.get(key);
 const task=moderate(message,cfg,detected);
 inFlight.set(key,task);
 try{return await task;}finally{inFlight.delete(key);}
}
async function moderate(message,cfg,detected){
 const channels=ticketChannelIds(message);
 const tickets=await prisma.ticket.findMany({
  where:{guildId:message.guildId,channelId:{in:channels},status:{in:['open','closing']}},
  select:{guildId:true,channelId:true,status:true}
 }).catch(error=>{console.warn('[ANTI-LINK] Falha na consulta de ticket:',error?.code??error?.name);return [];});
 if(tickets.some(t=>channels.some(id=>isActiveTicketChannel(t,message.guildId,id))))return false;
 const deleted=await deleteWithRetry(message);
 if(deleted){
  const key=message.guildId+':'+message.id;
  recentlyDeleted.set(key,true);const timer=setTimeout(()=>recentlyDeleted.delete(key),15000);timer.unref?.();
 }
 const action=cfg.antiLinkAction??'delete_warn',warningKey=message.guildId+':'+message.channelId+':'+message.author.id;
 if((action==='delete_warn'||action==='timeout'||!deleted)&&!warnings.has(warningKey)){
  const timer=setTimeout(()=>warnings.delete(warningKey),8000);timer.unref?.();warnings.set(warningKey,timer);
  const content=deleted?'⚠️ <@'+message.author.id+'>, esse conteúdo não é permitido neste chat ('+detected.category+').':'⚠️ Não consegui remover uma mensagem proibida. Verifique a permissão **Gerenciar mensagens** do bot.';
  const warning=await message.channel.send({content,allowedMentions:{parse:[],users:deleted?[message.author.id]:[]}}).catch(()=>null);
  if(warning){const timer=setTimeout(()=>warning.delete().catch(()=>{}),8000);timer.unref?.();}
 }
 if(action==='timeout'&&message.member?.moderatable)await message.member.timeout(5*60*1000,'Anti-link automático').catch(()=>{});
 const logged=await logEvent(message.guild,'security','antilink',{member:message.member,targetId:message.author.id,channel:message.channel,title:'Anti-link: conteúdo bloqueado',fields:[['Categoria',detected.category],['Ação configurada',action],['Exclusão',deleted?'Concluída':'Falhou']]}).catch(()=>false);
 if(cfg.antiLinkLogChannel&&!logged){
  const channel=message.guild.channels.cache.get(cfg.antiLinkLogChannel)??await message.guild.channels.fetch(cfg.antiLinkLogChannel).catch(()=>null);
  await channel?.send({content:'**Anti-link** · <@'+message.author.id+'> em <#'+message.channelId+'> · '+detected.category+' · '+(deleted?'Apagado':'Falha ao apagar'),allowedMentions:{parse:[]}}).catch(()=>{});
 }
 if(!deleted)console.warn('[ANTI-LINK] Não foi possível remover',message.guildId,message.channelId,message.id);
 return true;
}
