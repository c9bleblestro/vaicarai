import {userIdentityChanges,recordIdentityChanges} from '../utils/userIdentityHistory.js';
export default {
 name:'userUpdate',once:false,
 async execute(oldUser,newUser,client){
  if(newUser.bot)return;
  const changes=userIdentityChanges(oldUser,newUser);if(!changes.length)return;
  for(const guild of client.guilds.cache.values()){
   if(!guild.members.cache.has(newUser.id))continue;
   await recordIdentityChanges(guild.id,newUser.id,changes).catch(e=>console.warn('[IDENTITY HISTORY]',e.code??e.name));
  }
 }
};
