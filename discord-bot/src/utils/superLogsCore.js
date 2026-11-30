export const CATEGORIES={members:['👥','Membros'],messages:['💬','Mensagens'],voice:['🎙️','Calls'],moderation:['🛡️','Moderação'],roles:['🏷️','Cargos'],channels:['📁','Canais'],tickets:['🎫','Tickets'],economy:['💰','Economia'],benefits:['💎','Benefícios'],security:['🔗','Segurança'],config:['⚙️','Configurações'],bot:['🤖','Bot'],invites:['📨','Convites'],server:['🎨','Servidor']};
export const EVENTS={
 members:{join:'Entrada',leave:'Saída',nickname:'Apelido',profile:'Perfil do servidor',screening:'Verificação'},
 messages:{delete:'Exclusão',edit:'Edição',bulk:'Exclusão em massa'},
 voice:{join:'Entrada',leave:'Saída',move:'Movimentação',state:'Microfone, áudio e transmissão'},
 moderation:{case:'Ações de moderação pelo bot',ban:'Banimento',unban:'Desbanimento',timeout:'Silenciamento temporário',audit:'Auditoria de moderação'},
 roles:{create:'Criação',delete:'Exclusão',update:'Alteração',member:'Cargos do membro'},
 channels:{create:'Criação',delete:'Exclusão',update:'Alteração',thread:'Tópicos'},
 tickets:{create:'Abertura',update:'Alteração/encerramento',delete:'Remoção',rating:'Avaliação'},
 economy:{balance:'Alterações de saldo',purchase:'Compra',card:'Transação de cartas',transfer:'Transferência'},
 benefits:{boost:'Impulso',vip:'VIP',custom:'Cargo personalizado'},
 security:{antilink:'Anti-Link',audit:'Ações de segurança do Discord'},
 config:{change:'Configuração alterada',automation:'Automação',hours:'Expediente'},
 bot:{ready:'Inicialização',error:'Falha'},
 invites:{create:'Criação',delete:'Exclusão'},
 server:{update:'Servidor',emoji:'Emoji',sticker:'Figurinha',audit:'Auditoria do Discord'}
};
export const DEFAULT={enabled:false,content:false,retention:30,style:'detailed',categories:{},exceptions:{channels:[],roles:[]}};
export const NO_MENTIONS={parse:[],users:[],roles:[],repliedUser:false};
export const clean=(v,n=500)=>String(v??'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replace(/(?:mfa\.[\w-]{20,}|[\w-]{24,}\.[\w-]{6,}\.[\w-]{20,}|(?:https?:\/\/)?(?:discord(?:app)?\.com\/api\/webhooks\/)\S+)/gi,'[redigido]').replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi,'[e-mail redigido]').slice(0,n);
export function configOf(v){return {...DEFAULT,...(v??{}),categories:v?.categories??{},exceptions:{...DEFAULT.exceptions,...v?.exceptions}};}
export function enabledEvent(cfg,category,event){return cfg?.enabled===true&&Object.hasOwn(EVENTS[category]??{},event)&&cfg.categories?.[category]?.enabled!==false&&(!Array.isArray(cfg.categories?.[category]?.events)||cfg.categories[category].events.includes(event));}
export function excluded(cfg,{channelIds=[],roleIds=[],bot=false}={}){const e=cfg.exceptions??{};return (bot&&e.bots!==false)||channelIds.some(id=>id&&e.channels?.includes(id))||roleIds.some(id=>e.roles?.includes(id));}
export function sourceIds(channel){return [channel?.id,channel?.parentId,channel?.parent?.parentId].filter(Boolean);}
export function changed(before,after,fields){return fields.flatMap(([key,label])=>{const a=before?.[key],b=after?.[key];return String(a??'')===String(b??'')?[]:[[label,clean(a??'—',120)+' → '+clean(b??'—',120)]];});}
export function safeContent(message,cfg,publicSource){return cfg.content&&publicSource&&!message?.partial?clean(message?.content,700)||'[sem texto]':'[conteúdo não armazenado ou indisponível]';}
export function mergeIds(current,values,remove=false){const valid=values.filter(v=>/^\d{17,20}$/.test(v));return remove?(current??[]).filter(x=>!valid.includes(x)):[...new Set([...(current??[]),...valid])].slice(0,500);}
export function groups(rows){const map=new Map();for(const r of rows){const key=r.guildId+':'+r.category;const a=map.get(key)??[];a.push(r);map.set(key,a);}return [...map.values()];}
