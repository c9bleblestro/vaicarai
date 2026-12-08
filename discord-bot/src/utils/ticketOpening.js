import {ChannelType,OverwriteType,PermissionFlagsBits as P} from 'discord.js';
import {TICKET_OWNER_PERMISSIONS} from './ticketPermissions.js';
const snowflake=id=>/^\d{17,20}$/.test(id);
export const ticketIds=(...values)=>[...new Set(values.flatMap(v=>String(v??'').split(',')).map(v=>v.trim()).filter(snowflake))];
export async function resolveTicketOpening(guild,ownerId,botId,categoryId,...configuredRoles){
 // Resolve every role against the actual guild, not a potentially cold cache.
 // A failed Discord request is not evidence that a role was deleted.
 const roles=await guild.roles.fetch();
 const requested=ticketIds(...configuredRoles);
 const roleIds=requested.filter(id=>id!==guild.id&&roles.has(id));
 const ignored=requested.filter(id=>!roleIds.includes(id));
 let category=null;
 if(categoryId){
  const channel=guild.channels.cache.get(categoryId)??await guild.channels.fetch(categoryId);
  if(!channel||channel.guildId!==guild.id||channel.type!==ChannelType.GuildCategory)throw Error('Categoria de tickets inválida.');
  category=channel.id;
 }
 // Explicit overwrite types work even when the requester is not cached.
 // Never allow @everyone to override its private-channel denial.
 const permissionOverwrites=[
  {id:guild.id,type:OverwriteType.Role,deny:[P.ViewChannel]},
  {id:ownerId,type:OverwriteType.Member,allow:[...TICKET_OWNER_PERMISSIONS]},
  {id:botId,type:OverwriteType.Member,allow:[P.ViewChannel,P.SendMessages,P.ReadMessageHistory,P.ManageChannels,P.AttachFiles,P.EmbedLinks]},
  ...roleIds.map(id=>({id,type:OverwriteType.Role,allow:[P.ViewChannel,P.SendMessages,P.ReadMessageHistory]}))
 ];
 if(ignored.length)console.warn('[TICKET CONFIG] Ignorando cargos indisponíveis:',guild.id,ignored.join(','),'cargos válidos:',roleIds.join(',')||'nenhum');
 return {roleIds,category,permissionOverwrites};
}
