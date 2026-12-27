import db from '../database/client.js';
import {tracker,persist} from './voice.js';
import {sweep} from './orders.js';
export const meter=tracker((guildId,batch)=>persist(db,guildId,batch));
let timer,cleaning=false;
export async function checkpointAll(client){
  await Promise.all([...client.guilds.cache.values()].filter(g=>g.available!==false).map(g=>meter.checkpoint(g)));
}
export function startSocial(client){
  clearInterval(timer);
  const tick=()=>{
    checkpointAll(client).catch(e=>console.warn('[social voice]',e.code??e.name));
    if(!cleaning){
      cleaning=true;
      sweep(db,client).catch(e=>console.warn('[social cleanup]',e.code??e.name)).finally(()=>{cleaning=false;});
    }
  };
  tick();
  timer=setInterval(tick,30000);
  timer.unref?.();
}
