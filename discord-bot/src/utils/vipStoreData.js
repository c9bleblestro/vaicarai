import {createHash} from 'node:crypto';
export const KINDS={banner:'Banners',effect:'Animações',decor:'Decorações',pet:'Pets',badge:'Insígnias'};
export const COLLECTIONS=[
 {key:'fallen',name:'Fallen Angel',palette:['#11151c','#758492','#e8eff7'],symbol:'wing',description:'Prata, asas e céu noturno.'},
 {key:'heart',name:'Heart Club',palette:['#26131e','#b14c70','#ffcee1'],symbol:'heart',description:'Rosa acetinado, laços e corações.'},
 {key:'midnight',name:'Midnight',palette:['#081c25','#257c87','#c5fff5'],symbol:'moon',description:'Noite, lua e cristais azul-petróleo.'},
];
const names={
 fallen:['Fallen Angel','Silver Orbit','Chrome Wings','Ash • gatinho','Silver Seal'],
 heart:['Heart Club','Heart Aura','Satin Bow','Mochi • coelhinho','Love Letter'],
 midnight:['Midnight Sky','Moonlight','Crystal Halo','Nox • raposinha','Lunar Seal'],
};
const prices=[25000,18000,14000,40000,9000];
const effects={fallen:'reflection',heart:'hearts',midnight:'aurora'};
export const CATALOG=COLLECTIONS.flatMap(c=>Object.keys(KINDS).map((kind,i)=>({
 key:c.key+'_'+kind,collectionKey:c.key,name:names[c.key][i],kind,price:prices[i],
 description:['Arte panorâmica exclusiva para o perfil.','Animação GIF aplicada ao seu perfil.','Acessórios desenhados na moldura do perfil.','Companheiro ilustrado que aparece no perfil.','Insígnia exibida no perfil.'][i],
 palette:c.palette,symbol:c.symbol,motion:effects[c.key],limited:kind==='pet',stock:null,enabled:true,startsAt:null,endsAt:null,
})));
export const rewardFor=c=>({key:'reward_'+c.key,collectionKey:c.key,name:c.name+' • Completa',kind:'badge',description:'Recompensa por completar a coleção.',palette:c.palette??['#18222a','#8d9da9','#ffffff'],symbol:c.symbol??'star',price:0,reward:true});
export const dayKey=(date=new Date())=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
const hash=s=>createHash('sha256').update(s).digest('hex');
export function dailyItems(items,guildId,date=new Date()){
 const day=dayKey(date);
 return items.filter(x=>x.enabled&&inWindow(x,date)&&!x.reward).sort((a,b)=>hash(guildId+day+a.key).localeCompare(hash(guildId+day+b.key))).slice(0,6);
}
export function inWindow(item,now=new Date()){
 return (!item.startsAt||new Date(item.startsAt)<=now)&&(!item.endsAt||now<new Date(item.endsAt));
}
export function available(item,daily,now=new Date()){
 return !!item&&!item.reward&&item.enabled&&inWindow(item,now)&&(!item.limited||daily.some(x=>x.key===item.key));
}
export function priceFor(item,guildId,userId,daily,date=new Date()){
 if(!daily.some(x=>x.key===item.key))return item.price;
 const n=parseInt(hash(guildId+userId+dayKey(date)+item.key).slice(0,6),16);
 const discount=n%3===0?20:n%3===1?10:0;
 return Math.max(1,Math.floor(item.price*(100-discount)/100));
}
export const defaultPalette=['#18222a','#708998','#e3f4ff'];
export const normalizePalette=p=>Array.isArray(p)&&p.length===3&&p.every(c=>/^#[0-9a-f]{6}$/i.test(c))?p:defaultPalette;
