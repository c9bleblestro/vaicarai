import test from 'node:test';
import assert from 'node:assert/strict';
import {ChannelType} from 'discord.js';
import {eligible,splitDay,MIN,DAY,quote,aggregate,tracker,claim} from '../src/social/voice.js';
import {catalog,draft,confirm,provision,retire,sweep,openGift,permitted} from '../src/social/orders.js';
import {voiceCard,giftCard,passCard} from '../src/social/art.js';

const user=(id,extra={})=>({id,channelId:'c',member:{user:{bot:false}},...extra});
const guild=(...users)=>({id:'g',afkChannelId:'afk',voiceStates:{cache:new Map(users.map(u=>[u.id,u]))}});
const monday=Date.parse('2026-12-28T00:00:00-03:00');
test('voz exclui AFK, bots, palco e áudio desativado sem excluir microfone mudo',()=>{
  const g=guild(user('a'),user('b',{selfMute:true}),user('c',{member:{user:{bot:true}}}),
    user('d',{channelId:'afk'}),user('e',{selfDeaf:true}),user('f',{channelId:'b'}),
    user('g',{serverDeaf:true}),user('h',{channel:{type:ChannelType.GuildStageVoice}}));
  assert.deepEqual([...eligible(g)],['a','b']);
  g.voiceStates.cache.delete('a');assert.equal(eligible(g).size,0);
});
test('mudança de sala, pausa e volta conservam segundos de todos os presentes',async()=>{
  const log=[],t=tracker(async(g,parts)=>log.push(...parts));
  const a=user('a'),b=user('b');
  t.observe(guild(a),0);t.observe(guild(a,b),1000);
  t.observe(guild(a,user('b',{selfDeaf:true})),35000);
  t.observe(guild(a,b),50000);
  t.observe(guild(user('a',{channelId:'d'}),b),85000);
  await t.checkpoint(guild(a),90000);
  for(const id of ['a','b'])assert.equal(log.filter(p=>p.uid===id).reduce((n,p)=>n+p.stop_ms-p.start_ms,0),69000);
});
test('checkpoint indisponível fica na fila e não é reaplicado no sucesso',async()=>{
  let n=0;const parts=[];
  const t=tracker(async(g,p)=>{if(!n++)throw Error('offline');parts.push(...p);});
  const g=guild(user('a'),user('b'));
  t.observe(g,0);await assert.rejects(t.checkpoint(g,10000));
  await Promise.all([t.checkpoint(g,20000),t.flush(g.id)]);
  assert.equal(parts.length,4);
  assert.equal(parts.filter(x=>x.uid==='a').reduce((n,p)=>n+p.stop_ms-p.start_ms,0),20000);
});
test('meia-noite brasileira e segunda-feira separam o histórico',()=>{
  const parts=splitDay(monday-1000,monday+1000);
  assert.deepEqual(parts.map(p=>p.day),['2026-12-27','2026-12-28']);
  const a=aggregate(parts.map(p=>({day:p.day,ms:p.stop-p.start})),0,null,monday+1000);
  assert.deepEqual([a.weekMs,a.month,a.todayMs,a.total],[1000,2000,1000,2000]);
});
test('400/h, frações sem perda e preservação da taxa antiga',()=>{
  assert.equal(quote(60,0).paid,500);
  assert.equal(quote(0,60*MIN).paid,400);
  assert.equal(quote(0,15*MIN-1).paid,0);
  assert.equal(quote(0,15*MIN).paid,100);
  assert.equal(quote(45,30*MIN).paid,575);
  const q=quote(7,8*MIN);
  assert.equal(q.paid,112);
  const next=quote(7,24*MIN,q);
  assert.equal(next.available,100);assert.equal(next.rest,MIN);
});
function matches(row,where){
  return Object.entries(where).every(([k,v])=>v?.in?v.in.includes(row[k]):v?.gt?row[k]>v.gt:
    v?.lte?row[k]<=v.lte:row[k]===v);
}
function mock(balance=1100,bank=300){
  const eco={balance,bank,callMinutes:60},orders=[],days=[{day:'2026-12-27',ms:30*MIN}];
  let last=null,promise=Promise.resolve();
  return {orders,eco,days,
    $transaction(fn,options){
      assert.equal(options.isolationLevel,'Serializable');
      const task=promise.then(()=>fn(this));promise=task.catch(()=>{});return task;
    },
    socialVoiceDay:{findMany:async()=>days},
    socialVoiceClaim:{findUnique:async()=>last,upsert:async({update})=>{last=update;}},
    economy:{findUnique:async()=>eco,upsert:async({update})=>{eco.balance+=update.balance?.increment??0;return eco;},
      update:async({data})=>{for(const [k,v] of Object.entries(data))eco[k]-=v.decrement;}},
    socialOrder:{
      findUnique:async({where})=>orders.find(r=>matches(r,where)),
      findFirst:async({where})=>orders.find(r=>matches(r,where)),
      findMany:async({where})=>orders.filter(r=>matches(r,where)),
      deleteMany:async()=>{},
      create:async({data})=>{const row={...data,asset:null,openedAt:null};orders.push(row);return {...row};},
      update:async({where,data})=>({...Object.assign(orders.find(r=>matches(r,where)),data)}),
      updateMany:async({where,data})=>{const rows=orders.filter(r=>matches(r,where));rows.forEach(r=>Object.assign(r,data));return {count:rows.length};}
    }
  };
}
test('dois resgates não duplicam crédito, nem reduzem tempo histórico',async()=>{
  const db=mock();
  assert.deepEqual(await Promise.all([claim(db,'g','a'),claim(db,'g','a')]),[700,0]);
  assert.equal(db.eco.balance,1800);assert.equal(db.eco.callMinutes,60);assert.equal(db.days[0].ms,30*MIN);
  db.days[0].ms+=15*MIN;
  assert.equal(await claim(db,'g','a'),100);
});
const order=(db,sku='teddy',id='1',target='b')=>draft(db,{id,userId:'a',guildId:'g',sku,target,note:'Oi'});
const buy=(db,id='1')=>confirm(db,id,'g','a');
test('presente é único, abre apenas para o destinatário e fica na coleção',async()=>{
  const db=mock(100,400);await order(db);
  const [a,b]=await Promise.all([buy(db),buy(db)]);
  assert.equal(a.order.status,'gift');assert.equal(b.error,'stale');
  assert.equal(db.eco.bank,100);assert.equal(db.eco.balance,0);
  assert.ok(!await openGift(db,'1','g','c'));
  assert.ok(!await openGift(db,'1','x','b'));
  assert.ok((await openGift(db,'1','g','b')).openedAt);
  await order(db,'rose','2');assert.equal((await buy(db,'2')).error,'limit');
});
test('sem fundos, SKU falso, si mesmo, preço alterado e pedido vencido',async()=>{
  const db=mock(1,0);
  await assert.rejects(order(db,'invalid'));await assert.rejects(order(db,'rose','2','a'));
  await order(db);assert.equal((await buy(db)).error,'funds');
  db.orders[0].price=1;assert.equal((await buy(db)).error,'stale');
  db.orders[0].price=400;assert.equal((await confirm(db,'1','g','a',Date.now()+DAY)).error,'stale');
  assert.equal(db.eco.balance,1);
});
function discord(){
  const files=new Map();
  const create=async opts=>{
    const obj={id:'r',type:opts.type,permissions:{bitfield:0n},opts,delete:async()=>files.delete('r')};
    files.set('r',obj);return obj;
  };
  const manager={create,fetch:async id=>files.get(id)};
  const g={id:'g',channels:manager,roles:manager,
    members:{me:{id:'bot',permissions:{has:()=>true}},fetch:async()=>({roles:{add:async()=>{}}})}};
  return {g,files,client:{guilds:{cache:new Map([['g',g]])}}};
}
for(const sku of ['room','iris'])test('ativa e remove somente o benefício vencido · '+sku,async()=>{
  const db=mock(),{g,files,client}=discord();
  await order(db,sku,'1','a');const {order:o}=await buy(db);
  assert.equal(db.eco.balance,1100);assert.ok(permitted(g,catalog.find(p=>p.id===sku)));
  await order(db,sku,'2','a');assert.equal((await buy(db,'2')).error,'active');
  const live=(await provision(db,g,o)).order;
  assert.equal(live.status,'live');assert.equal(db.eco.balance,1100-live.price);
  if(sku==='room')assert.equal(files.get('r').opts.userLimit,8);
  else assert.deepEqual(files.get('r').opts.permissions,[]);
  await sweep(db,client,new Date(+live.expires-100));assert.equal(files.size,1);
  await sweep(db,client,new Date(+live.expires+1));assert.equal(files.size,0);
  assert.equal(db.orders[0].status,'closed');
});
test('se o Discord falhar ao atribuir o cargo, não há cobrança',async t=>{
  t.mock.method(console,'warn',()=>{});
  const db=mock(),{g,files}=discord();
  await order(db,'iris','1','a');const {order:o}=await buy(db);
  g.members.fetch=async()=>{throw Error('no access');};
  assert.equal((await provision(db,g,o)).error,'blocked');
  assert.equal(db.eco.balance,1100);assert.equal(files.size,0);
});
test('não exclui cargo que ganhou permissões administrativas',async()=>{
  const db=mock(),{g,files}=discord();
  const a=await g.roles.create({});a.permissions.bitfield=8n;
  await assert.rejects(retire(db,g,{asset:a.id,sku:'iris'}),/protected/);
  assert.equal(files.size,1);
});
test('painéis e animação renderizam com fonte e ilustração locais',async()=>{
  const stats=aggregate([],0,null,monday);
  const buf=await voiceCard(stats,'Um nome muito comprido '.repeat(4),false);
  assert.equal(buf.readUInt32BE(16),960);assert.equal(buf.readUInt32BE(20),708);
  assert.equal((await passCard(1234)).readUInt32BE(20),494);
  for(const p of catalog.filter(p=>!p.ttl)){
    const gif=await giftCard(p,'A','B','Uma mensagem '.repeat(12),true);
    assert.equal(gif.subarray(0,3).toString(),'GIF');assert.ok(gif.length<8*1024*1024);
  }
});
