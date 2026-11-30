export const TICKET_TIMEZONE='America/Sao_Paulo';
export function parseTime(value){
 const s=String(value??'').trim(),m=/^([01]\d|2[0-3]):([0-5]\d)$/.exec(s);
 return m?Number(m[1])*60+Number(m[2]):null;
}
const formatter=new Intl.DateTimeFormat('en-GB',{timeZone:TICKET_TIMEZONE,hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export function localMinutes(now=new Date()){
 const parts=formatter.formatToParts(now);
 return Number(parts.find(p=>p.type==='hour').value)*60+Number(parts.find(p=>p.type==='minute').value);
}
export function ticketHoursState(config,now=new Date()){
 if(!config?.enabled)return {enabled:false,open:true,block:false};
 const start=parseTime(config.start),end=parseTime(config.end);
 if(start===null||end===null||start===end)return {enabled:false,open:true,block:false,invalid:true};
 const minute=localMinutes(now);
 const open=start<end?minute>=start&&minute<end:minute>=start||minute<end;
 return {enabled:true,open,block:!open&&config.mode==='block',start:config.start,end:config.end,mode:config.mode==='block'?'block':'notice',overnight:start>end};
}
export function outsideHoursMessage(state){
 if(!state.enabled||state.open)return '';
 return '**Atendimento fora do expediente**\nNosso horário diário é das **'+state.start+' às '+state.end+'**'+(state.overnight?' (dia seguinte)':'')+' — horário de Brasília.\n'+(state.block?'Volte a partir das **'+state.start+'** para abrir um novo ticket.':'Seu ticket pode ser aberto, mas a equipe poderá responder somente no próximo expediente.');
}
