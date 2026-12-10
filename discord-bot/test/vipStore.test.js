import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {loadImage} from '@napi-rs/canvas';
import prisma from '../src/database/client.js';
import {CATALOG,COLLECTIONS,dailyItems,dayKey,priceFor,available} from '../src/utils/vipStoreData.js';
import {vipProductArt,vipShowcase} from '../src/utils/vipStoreArt.js';
import {ensureVipStore,purchaseVip,equipVip,claimCollection,editProduct,storeState} from '../src/utils/vipStoreDb.js';
import {buildVipPage} from '../src/utils/vipStoreUI.js';
import command from '../src/commands/loja/loja-vip.js';
const guild='test-vip-'+randomUUID(),payer='payer',friend='friend';
const now=new Date('2026-12-10T14:00:00Z');
const daily=dailyItems(CATALOG,guild,now);
const q=(item,user=payer)=>priceFor(item,guild,user,daily,now);
after(async()=>{await prisma.$executeRawUnsafe('DELETE FROM "VipStoreOwned" WHERE "guildId"=$1',guild).catch(()=>{});await prisma.$executeRawUnsafe('DELETE FROM "VipStoreCatalog" WHERE "guildId"=$1',guild).catch(()=>{});await prisma.economy.deleteMany({where:{guildId:guild}});await prisma.$disconnect();});
test('three collections, 15 unique products, deterministic daily rotation and fair prices',()=>{
 assert.equal(COLLECTIONS.length,3);assert.equal(new Set(CATALOG.map(i=>i.key)).size,15);
 assert.equal(dayKey(new Date('2026-12-10T02:59:00Z')),'2026-12-09');
 assert.equal(dayKey(new Date('2026-12-10T03:00:00Z')),'2026-12-10');
 assert.deepEqual(dailyItems(CATALOG,guild,now),daily);
 assert.equal(daily.length,6);
 for(const i of CATALOG){assert.ok(q(i)>0&&q(i)<=i.price);if(i.limited)assert.equal(available(i,daily,now),daily.some(x=>x.key===i.key));}
 assert.equal(command.data.toJSON().name,'loja-vip');
});
test('original catalog art and showcase are actual valid PNG images',async()=>{
 const images=await Promise.all(CATALOG.map(vipProductArt));
 for(let i=0;i<images.length;i++){const image=await loadImage(images[i]);assert.ok(image.width>=480&&image.height>=280);}
 assert.equal(new Set(images.map(b=>b.toString('base64'))).size,15);
 const hero=await loadImage(await vipShowcase(CATALOG.slice(0,3)));assert.equal(hero.width,960);
});
test('atomic purchases, gifts, stock, equip and collection reward',async()=>{
 await ensureVipStore();
 await prisma.economy.create({data:{guildId:guild,userId:payer,balance:1000000}});
 const item=CATALOG.find(i=>i.kind==='banner'),args={guildId:guild,payerId:payer,recipientId:payer,itemKey:item.key,quotedPrice:q(item),now};
 const results=await Promise.allSettled([purchaseVip(args),purchaseVip(args)]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
 assert.equal((await prisma.economy.findUnique({where:{userId_guildId:{userId:payer,guildId:guild}}})).balance,1000000-q(item));
 await assert.rejects(purchaseVip({...args,recipientId:friend,quotedPrice:q(item)+1}),/oferta mudou/);
 await purchaseVip({...args,recipientId:friend});
 assert.equal((await storeState(guild,friend,now)).owned.length,1);
 assert.equal(await equipVip(guild,friend,item.key),true);
 assert.equal(await equipVip(guild,friend,item.key),false);
 await editProduct(guild,item.key,{stock:2});
 await assert.rejects(purchaseVip({...args,recipientId:'other'}),/Estoque esgotado/);
 await assert.rejects(claimCollection(guild,payer,item.collectionKey),/Complete/);
 // Finish same collection through actual transactional purchase, using a
 // controlled current-day catalog with limited flag disabled for this test.
 const coll=CATALOG.filter(i=>i.collectionKey===item.collectionKey&&i.key!==item.key);
 for(const product of coll){if(product.limited)await editProduct(guild,product.key,{limited:false});const s=await storeState(guild,payer,now);const price=priceFor(product,guild,payer,s.daily,now);await purchaseVip({guildId:guild,payerId:payer,recipientId:payer,itemKey:product.key,quotedPrice:price,now});}
 assert.equal(await claimCollection(guild,payer,item.collectionKey),true);
 assert.equal(await claimCollection(guild,payer,item.collectionKey),false);
 const before=(await storeState(guild,payer,now)).balance;
 const expensive=CATALOG.find(i=>i.collectionKey!==item.collectionKey&&i.kind==='banner');
 await editProduct(guild,expensive.key,{price:1000000000});
 const s=await storeState(guild,payer,now);
 const current=s.items.find(i=>i.key===expensive.key);
 await assert.rejects(purchaseVip({guildId:guild,payerId:payer,recipientId:payer,itemKey:current.key,quotedPrice:priceFor(current,guild,payer,s.daily,now),now}),/insuficientes/);
 assert.equal((await storeState(guild,payer,now)).balance,before);
 const page=await buildVipPage({guildId:guild,userId:payer,view:'inventory'});assert.ok(page.components[0].toJSON().components.length>0);
 const home=await buildVipPage({guildId:guild,userId:payer,view:'home'});assert.ok(home.components[0].toJSON().components.length>0);
});
