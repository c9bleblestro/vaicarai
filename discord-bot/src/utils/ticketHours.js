import prisma from '../database/client.js';
import {ticketHoursState,outsideHoursMessage} from './ticketHoursCore.js';
export async function getTicketHours(guildId){return prisma.ticketHoursConfig.findUnique({where:{guildId}});}
export async function getTicketAvailability(guildId,now=new Date()){
 const cfg=await getTicketHours(guildId);
 const state=ticketHoursState(cfg,now);
 return {...state,message:outsideHoursMessage(state)};
}
