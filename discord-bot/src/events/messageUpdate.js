import {enforceAntiLink} from '../utils/antiLink.js';
import {getGuildCfg} from './messageCreate.js';
export default {
 name:'messageUpdate',
 async execute(_old,message){
  try{
   if(message.partial)message=await message.fetch().catch(()=>null);
   if(!message?.guildId||!message.author||message.author.bot||message.webhookId)return;
   const cfg=await getGuildCfg(message.guildId);
   if(cfg?.antiLinkEnabled)await enforceAntiLink(message,cfg);
  }catch(error){console.warn('[ANTI-LINK EDIT]',error?.code??error?.name);}
 }
};
