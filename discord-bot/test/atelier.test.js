import test from 'node:test';
import assert from 'node:assert/strict';
import {MessageFlags} from 'discord.js';
import {ITEMS,SLOTS,outfit,itemFor} from '../src/utils/atelierCatalog.js';
import {changeAtelier,wardrobe} from '../src/utils/atelierStore.js';
import {atelierPanel,handleAtelier} from '../src/utils/atelierUI.js';
import {generateProfileCard} from '../src/utils/profileCard.js';
import {atlas} from '../src/utils/atelierArt.js';
import {drawWalletView} from '../src/utils/walletView.js';

const userId='12345678912345678',guildId='444';
const sale=(db,id,action='buy',quotedPrice=itemFor(id)?.price)=>changeAtelier(db,{userId,guildId,id,action,quotedPrice});
function memory(balance=1000,bank=5000){
  let state={eco:{balance,bank},profile:{bio:'oi',activeRing:'original',activeBanner:'original'},purchases:[]};
  let serial=Promise.resolve();
  const db={
    read:()=>structuredClone(state),
    economy:{
      findUnique:async()=>state.eco,upsert:async()=>state.eco,
      update:async({data})=>{for(const [key,d] of Object.entries(data))state.eco[key]-=d.decrement;},
    },
    userProfile:{
      findUnique:async()=>state.profile,
      upsert:async({update})=>Object.assign(state.profile,update),
      updateMany:async({where,data})=>{
        for(const k of Object.keys(data))if(state.profile[k]!==where[k])return {count:0};
        Object.assign(state.profile,data);return {count:1};
      },
    },
    userPurchase:{
      findUnique:async({where})=>state.purchases.find(p=>p.itemRef===where.userId_itemType_itemRef.itemRef),
      findMany:async()=>state.purchases,create:async({data})=>state.purchases.push(data),
    },
    $transaction(fn,options){
      assert.equal(options.isolationLevel,'Serializable');
      const task=serial.then(async()=>{
        const snapshot=db.read();
        try{return await fn(db);}catch(e){state=snapshot;throw e;}
      });
      serial=task.catch(()=>{});return task;
    },
  };
  return db;
}

test('catálogo com identificadores únicos, preços fixos e uma peça gratuita',()=>{
  assert.equal(new Set(ITEMS.map(i=>i.id)).size,12);
  assert.equal(ITEMS.filter(i=>i.price===0).length,1);
  for(const slot of Object.keys(SLOTS))assert.equal(ITEMS.filter(i=>i.slot===slot).length,4);
  assert.deepEqual(outfit({atelierScene:'fox',atelierPin:'bad'}),{});
});
test('compra repetida debita uma única vez e equipar não custa coins',async()=>{
  const db=memory();
  assert.deepEqual(await Promise.all([sale(db,'ryu'),sale(db,'ryu')]),['bought','owned']);
  assert.deepEqual(db.read().eco,{balance:0,bank:1500});
  assert.equal(db.read().purchases.length,1);
  assert.equal(db.read().profile.atelierScene,undefined);
  assert.equal(await sale(db,'ryu','equip'),'equipped');
  assert.equal(await sale(db,'dusk','equip'),'equipped');
  assert.equal(await sale(db,'ryu','remove'),'stale');
  assert.equal(await sale(db,'dusk','remove'),'removed');
  assert.equal(db.read().profile.activeBanner,'original');
  assert.equal(db.read().profile.activeRing,'original');
  assert.equal(db.read().eco.bank,1500);
});
test('sem saldo, sem posse, SKU falso e preço desatualizado não alteram dados',async()=>{
  const db=memory(0,1),prev=db.read();
  assert.equal(await sale(db,'fox'),'insufficient');
  assert.equal(await sale(db,'fox','equip'),'missing');
  assert.equal(await sale(db,'apple'),'invalid');
  assert.equal(await sale(db,'fox','buy',1),'expired');
  assert.equal(await sale(db,'dusk'),'expired');
  assert.deepEqual(db.read(),prev);
});
test('falha ao registrar a peça desfaz o débito e conflito de escrita é repetido',async()=>{
  const db=memory(),prev=db.read(),create=db.userPurchase.create;
  db.userPurchase.create=async()=>{throw Error('offline');};
  await assert.rejects(sale(db,'pearl'),/offline/);
  assert.deepEqual(db.read(),prev);
  let attempts=0;
  db.userPurchase.create=async data=>{
    if(!attempts++)throw Object.assign(Error('conflict'),{code:'P2034'});
    return create(data);
  };
  assert.equal(await sale(db,'pearl'),'bought');
  assert.deepEqual(db.read().eco,{balance:0,bank:3200});
});
test('três espaços independentes e remoção de uma peça sem perder a coleção',async()=>{
  const db=memory(30000,0);
  for(const id of ['saturn','pearl','bow']){
    await sale(db,id);await sale(db,id,'equip');
  }
  const result=await wardrobe(db,userId,guildId);
  assert.equal(result.style.scene.id,'saturn');assert.equal(result.style.frame.id,'pearl');
  assert.equal(result.style.pin.id,'bow');
  await sale(db,'pearl','remove');
  const after=await wardrobe(db,userId,guildId);
  assert.ok(!after.style.frame&&after.style.pin&&after.style.scene);
  assert.ok(after.owned.has('pearl'));
});
test('confirmação separada, componentes válidos e prévia obrigatória',async()=>{
  const state=await wardrobe(memory(),userId,guildId);
  for(const item of ITEMS){
    for(const op of ['view','ask']){
      const payload=atelierPanel(userId,state,item,op,Buffer.from('preview'));
      assert.equal(payload.flags,MessageFlags.IsComponentsV2);
      const json=payload.components.map(c=>c.toJSON());
      const buttons=json.at(-1).components;
      const ids=json.slice(1).flatMap(row=>row.components.map(c=>c.custom_id));
      assert.equal(new Set(ids).size,ids.length);
      assert.ok(ids.every(id=>id.length<=100));
      assert.equal(buttons.some(b=>b.custom_id.includes(':buy:')),!!item.price&&op==='ask');
      assert.ok(!('content' in payload));
    }
  }
  const failed=atelierPanel(userId,state,itemFor('fox'),'ask',null);
  assert.ok(!JSON.stringify(failed.components).includes(':buy:'));
});
test('outro usuário não pode ativar botões de uma sessão privada',async()=>{
  const result=await handleAtelier({user:{id:'outro'},guildId,customId:'shop_atelier:'+userId+':buy:fox:shop:1800',reply:v=>v});
  assert.equal(result.flags,MessageFlags.Ephemeral);
});
test('artes locais carregam, cada item modifica o perfil e broche não altera carteira',async()=>{
  for(const n of ['scenes','frames','pins'])assert.ok((await atlas(n))?.width>400);
  const data={username:'Exemplo',xp:45,balance:0,bank:0,purchases:0,reps:0,avatarUrl:null,appearance:{theme:'graphite'},_resolvedBanner:{gradient:['#001122','#ffee11']},dashboard:{status:[]}};
  const base=await generateProfileCard(data);
  const wallet=await drawWalletView(data);
  for(const item of ITEMS){
    const sample={...data,atelier:{[item.slot]:item}};
    assert.ok(!(await generateProfileCard(sample)).equals(base),item.name);
    if(item.slot!=='scene'||item.index!==0)assert.equal((await drawWalletView(sample)).equals(wallet),item.slot==='pin',item.name);
  }
});

test('efeitos animados mantêm os acessórios e o centro da foto',async()=>{
  const {createCanvas}=await import('@napi-rs/canvas');
  const {drawProfileEffect,PROFILE_EFFECTS}=await import('../src/utils/profileStudioArt.js');
  const params={username:'Perfil',xp:123,balance:0,purchases:0,bank:0,reps:0,avatarUrl:null,
    atelier:outfit({atelierScene:'koi',atelierFrame:'surf',atelierPin:'globe'}),_resolvedBanner:{},_returnCanvas:true};
  for(const effect of Object.keys(PROFILE_EFFECTS).filter(k=>!['off','banner'].includes(k))){
    const appearance={theme:'graphite',effect};
    const base=await generateProfileCard({...params,appearance});
    const frame=createCanvas(800,600),ctx=frame.getContext('2d');
    ctx.drawImage(base,0,0);
    const pixel=()=>Array.from(ctx.getImageData(116,190,1,1).data);
    const before=pixel();
    drawProfileEffect(ctx,appearance,.42,base);
    assert.deepEqual(pixel(),before,effect);
  }
});
