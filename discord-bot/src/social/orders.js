import {ChannelType,PermissionFlagsBits as P} from 'discord.js';
import {spendCoins,totalCoins} from '../utils/economyFunds.js';
import {serial,MIN,DAY} from './voice.js';

export const catalog=[
  {id:'rose',name:'Buquê de rosas',price:200,art:1,emoji:'🌹',accent:'#ff8ea9'},
  {id:'teddy',name:'Urso de pelúcia',price:400,art:2,emoji:'🧸',accent:'#6bdaff'},
  {id:'cocoa',name:'Caixa de trufas',price:300,art:3,emoji:'🍫',accent:'#ffbf7b'},
  {id:'room',name:'Sala privativa',price:400,ttl:3*60*MIN,duration:'3 horas',emoji:'🎧',art:0,accent:'#bda9ff'},
  ...[['iris','Íris','#ac93fc'],['coral','Coral','#ff8795'],['aqua','Oceano','#45c7d9']].map(([id,name,accent])=>({
    id,name:'Cor · '+name,price:800,ttl:7*DAY,duration:'7 dias',emoji:'🎨',art:0,accent
  })),
];
export const item=id=>catalog.find(x=>x.id===id);
const roles=catalog.filter(x=>x.ttl&&x.id!=='room').map(x=>x.id);
const own=(id,guildId,userId)=>({id,guildId,userId});
export const clean=(str,len)=>Array.from(String(str??'').replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu,' ').replace(/\s+/g,' ').trim()).slice(0,len).join('');
export async function draft(db,{id,guildId,userId,target,sku,note},now=Date.now()){
  const p=item(sku);
  if(!p||!target||(p.ttl?target!==userId:target===userId))throw Error('invalid selection');
  return db.socialOrder.create({data:{id,guildId,userId,target,sku,price:p.price,
    note:clean(note,sku==='room'?28:140),status:'draft',expires:new Date(now+10*MIN)}});
}
export function check(o,now){
  const p=item(o?.sku);
  if(!p||p.price!==o.price||o.status!=='draft'||o.expires<=new Date(now))return null;
  return p;
}
export const errors={
  stale:'Este pedido expirou ou já foi usado. Confira suas compras.',
  funds:'Saldo insuficiente. Nenhuma moeda foi descontada.',
  active:'Você já tem um benefício desse tipo ativo ou em preparação.',
  missing:'Esse membro não está mais disponível.',
  permission:'O bot não tem as permissões necessárias para entregar este benefício.',
  blocked:'Não foi possível entregar o benefício. Nenhuma moeda foi descontada.',
  limit:'Aguarde um minuto antes de enviar outro presente.',
};
async function pay(tx,o){
  const result=await spendCoins(tx,{guildId:o.guildId,userId:o.userId,amount:o.price});
  return result.ok;
}
export function confirm(db,id,guildId,userId,now=Date.now()){
  return serial(db,async tx=>{
    const o=await tx.socialOrder.findFirst({where:own(id,guildId,userId)});
    const p=check(o,now);
    if(!p)return {error:'stale'};
    if(!p.ttl){
      if(await tx.socialOrder.findFirst({where:{guildId,userId,status:'gift',createdAt:{gt:new Date(now-MIN)}}}))return {error:'limit'};
      if(!await pay(tx,o))return {error:'funds'};
      const order=await tx.socialOrder.update({where:{id},data:{status:'gift',createdAt:new Date(now),expires:null}});
      return {order};
    }
    const existing=await tx.socialOrder.findFirst({where:{guildId,userId,status:{in:['creating','live','cleanup']},
      sku:{in:o.sku==='room'?['room']:roles}}});
    if(existing)return {error:'active'};
    const eco=await tx.economy.findUnique({where:{userId_guildId:{userId,guildId}}});
    if(totalCoins(eco)<o.price)return {error:'funds'};
    const order=await tx.socialOrder.update({where:{id},data:{status:'creating',expires:new Date(now+3*MIN)}});
    return {order};
  });
}
export async function openGift(db,id,guildId,userId){
  await db.socialOrder.updateMany({where:{id,guildId,target:userId,status:'gift',openedAt:null},data:{openedAt:new Date()}});
  return db.socialOrder.findFirst({where:{id,guildId,target:userId,status:'gift'}});
}
export const reason=o=>'Nicotine • Loja • '+o.id;
export function permitted(guild,p){
  const me=guild.members.me;
  return !!me&&me.permissions.has(p.id==='room'?[P.ManageChannels,P.ManageRoles,P.Connect,P.ViewChannel,P.Speak]:[P.ManageRoles]);
}
async function createAsset(guild,o,p){
  if(o.sku==='room'){
    // Never inherit access to existing staff or VIP channels. The owner can
    // only invite current members via our picker, never edit permissions.
    return guild.channels.create({
      name:'🎧 · '+(o.note||'Sala privada'),type:ChannelType.GuildVoice,userLimit:8,reason:reason(o),
      permissionOverwrites:[
        {id:guild.id,deny:[P.ViewChannel,P.Connect]},
        {id:guild.members.me.id,allow:[P.ViewChannel,P.Connect,P.ManageChannels,P.ManageRoles]},
        {id:o.userId,allow:[P.ViewChannel,P.Connect,P.Speak]},
      ],
    });
  }
  return guild.roles.create({name:'✦ '+p.name,colors:{primaryColor:parseInt(p.accent.slice(1),16)},
    permissions:[],hoist:false,mentionable:false,reason:reason(o)});
}
export async function retire(db,guild,o){
  if(o.asset){
    const room=o.sku==='room';
    const entity=await (room?guild.channels:guild.roles).fetch(o.asset).catch(e=>{
      if(e.code===10003||e.code===10011)return null;
      throw e;
    });
    if(entity){
      if(room?entity.type!==ChannelType.GuildVoice:entity.managed||entity.permissions.bitfield!==0n)
        throw Error('protected resource');
      await entity.delete(reason(o));
    }
  }
  await db.socialOrder.updateMany({where:{id:o.id,status:o.status},data:{status:'closed'}});
}
// Create and link the Discord asset before charging. Only this order can
// transition from creating to live. Failed deliveries are cleaned up on retry.
export async function provision(db,guild,o){
  const p=item(o.sku);
  let entity;
  try{
    entity=await createAsset(guild,o,p);
    const linked=await db.socialOrder.updateMany({where:{id:o.id,status:'creating',asset:null},data:{asset:entity.id}});
    if(!linked.count)throw Error('expired');
    if(o.sku!=='room'){
      const member=await guild.members.fetch(o.userId);
      await member.roles.add(entity.id,reason(o));
    }
    return await serial(db,async tx=>{
      const row=await tx.socialOrder.findFirst({where:{id:o.id,status:'creating',asset:entity.id,expires:{gt:new Date()}}});
      if(!row||!await pay(tx,row))throw Error('delivery');
      const order=await tx.socialOrder.update({where:{id:o.id},data:{status:'live',expires:new Date(Date.now()+p.ttl)}});
      return {order};
    });
  }catch(error){
    console.warn('[social delivery]',error.code??error.name);
    const current=await db.socialOrder.findUnique({where:{id:o.id}});
    if(current?.status==='live')return {order:current};
    if(current?.status==='creating'){
      const next=await db.socialOrder.update({where:{id:o.id},data:{status:'cleanup',asset:entity?.id??null,expires:new Date()}});
      await retire(db,guild,next).catch(()=>{});
    }else if(entity)await entity.delete(reason(o)).catch(()=>{});
    return {error:'blocked'};
  }
}
export async function sweep(db,client,now=new Date()){
  await db.socialOrder.deleteMany({where:{status:'draft',expires:{lte:now}}});
  const due=await db.socialOrder.findMany({where:{status:{in:['live','creating','cleanup']},expires:{lte:now}},
    orderBy:{expires:'asc'},take:100});
  for(const o of due){
    const guild=client.guilds.cache.get(o.guildId);
    if(!guild)continue;
    try{await retire(db,guild,o);}catch(e){console.warn('[social expiry]',o.id,e.code??e.name);}
  }
}
