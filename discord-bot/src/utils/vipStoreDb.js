import {readFile} from 'node:fs/promises';
import prisma from '../database/client.js';
import {CATALOG,COLLECTIONS,rewardFor,available,dailyItems,priceFor,normalizePalette} from './vipStoreData.js';
import {randomUUID} from 'node:crypto';
const BUNDLED_VIP_KEYS=new Set([...CATALOG.map(i=>i.key),...COLLECTIONS.flatMap(c=>['reward_'+c.key,'cover_'+c.key])]);
const bundledVipImages=new Map();
let ready;
export function ensureVipStore(db=prisma){
 if(db!==prisma)return createTables(db);
 return ready??=createTables(db).catch(e=>{ready=null;throw e;});
}
async function createTables(db){
 await db.$executeRawUnsafe('CREATE TABLE IF NOT EXISTS "VipStoreArt" ("guildId" TEXT NOT NULL,"key" TEXT NOT NULL,"imageData" BYTEA NOT NULL,PRIMARY KEY ("guildId","key"))');
 await db.$executeRawUnsafe('CREATE TABLE IF NOT EXISTS "VipStoreSettings" ("guildId" TEXT PRIMARY KEY,"roleId" TEXT)');
 await db.$executeRawUnsafe('CREATE TABLE IF NOT EXISTS "VipStoreCatalog" ("guildId" TEXT NOT NULL,"key" TEXT NOT NULL,"data" JSONB NOT NULL,"imageData" BYTEA,PRIMARY KEY ("guildId","key"))');
 await db.$executeRawUnsafe('CREATE TABLE IF NOT EXISTS "VipStoreCollections" ("guildId" TEXT NOT NULL,"key" TEXT NOT NULL,"data" JSONB NOT NULL,PRIMARY KEY ("guildId","key"))');
 await db.$executeRawUnsafe('CREATE TABLE IF NOT EXISTS "VipStoreOwned" ("guildId" TEXT NOT NULL,"userId" TEXT NOT NULL,"itemKey" TEXT NOT NULL,"kind" TEXT NOT NULL,"equipped" BOOLEAN NOT NULL DEFAULT FALSE,"paid" INTEGER NOT NULL DEFAULT 0,"payerId" TEXT,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),PRIMARY KEY ("guildId","userId","itemKey"))');
 await db.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "VipStoreOwned_stock_idx" ON "VipStoreOwned" ("guildId","itemKey")');
 await db.$executeRawUnsafe('CREATE TABLE IF NOT EXISTS "VipStoreWish" ("guildId" TEXT NOT NULL,"userId" TEXT NOT NULL,"itemKey" TEXT NOT NULL,PRIMARY KEY ("guildId","userId","itemKey"))');
}
export async function getSettings(guildId,db=prisma){await ensureVipStore(db);return (await db.$queryRawUnsafe('SELECT "roleId" FROM "VipStoreSettings" WHERE "guildId"=$1',guildId))[0]??{roleId:null};}
export async function saveAccess(guildId,roleId){await ensureVipStore();await prisma.$executeRawUnsafe('INSERT INTO "VipStoreSettings" ("guildId","roleId") VALUES ($1,$2) ON CONFLICT ("guildId") DO UPDATE SET "roleId"=EXCLUDED."roleId"',guildId,roleId);}
export async function readCatalog(guildId,db=prisma){
 const overrides=await db.$queryRawUnsafe('SELECT "key","data" FROM "VipStoreCatalog" WHERE "guildId"=$1',guildId);
 const custom=await db.$queryRawUnsafe('SELECT "key","data" FROM "VipStoreCollections" WHERE "guildId"=$1',guildId);
 const collections=[...COLLECTIONS,...custom.map(r=>({...r.data,key:r.key}))];
 const items=new Map(CATALOG.map(i=>[i.key,{...i}]));
 for(const r of overrides){const original=items.get(r.key);items.set(r.key,{...original,...r.data,key:r.key});}
 const regular=[...items.values()];
 return {collections,items:[...regular,...collections.filter(c=>regular.some(i=>i.collectionKey===c.key)).map(rewardFor)]};
}
export async function readImage(guildId,key,db=prisma){
 const custom=await db.$queryRawUnsafe('SELECT "imageData" FROM "VipStoreCatalog" WHERE "guildId"=$1 AND "key"=$2',guildId,key);
 if(custom[0]?.imageData)return custom[0].imageData;
 if(BUNDLED_VIP_KEYS.has(key)){
  // The original collection assets ship with the bot. No manual import or DB write.
  if(!bundledVipImages.has(key))bundledVipImages.set(key,readFile(new URL('../../assets/vip/'+key+'.png',import.meta.url)).catch(error=>{bundledVipImages.delete(key);throw error;}));
  return bundledVipImages.get(key);
 }
 const art=await db.$queryRawUnsafe('SELECT "imageData" FROM "VipStoreArt" WHERE "guildId"=$1 AND "key"=$2',guildId,key);
 return art[0]?.imageData??null;
}
export async function installVipArtwork(guildId,assets){
 await ensureVipStore();
 return prisma.$transaction(async tx=>{
  await lock(tx,guildId);
  for(const [key,bytes] of assets)await tx.$executeRawUnsafe('INSERT INTO "VipStoreArt" ("guildId","key","imageData") VALUES ($1,$2,$3) ON CONFLICT ("guildId","key") DO UPDATE SET "imageData"=EXCLUDED."imageData"',guildId,key,bytes);
  return assets.length;
 },{timeout:30000});
}
export async function storeState(guildId,userId,date=new Date(),db=prisma){
 await ensureVipStore(db);
 const [catalog,owned,wishes,eco,sold]=await Promise.all([
 readCatalog(guildId,db),db.$queryRawUnsafe('SELECT * FROM "VipStoreOwned" WHERE "guildId"=$1 AND "userId"=$2',guildId,userId),
 db.$queryRawUnsafe('SELECT "itemKey" FROM "VipStoreWish" WHERE "guildId"=$1 AND "userId"=$2',guildId,userId),
 db.economy.findUnique({where:{userId_guildId:{userId,guildId}},select:{balance:true}}),
 db.$queryRawUnsafe('SELECT "itemKey",count(*)::int AS n FROM "VipStoreOwned" WHERE "guildId"=$1 GROUP BY "itemKey"',guildId)]);
 const daily=dailyItems(catalog.items,guildId,date);
 return {...catalog,owned,wishes:wishes.map(x=>x.itemKey),balance:eco?.balance??0,sold:Object.fromEntries(sold.map(r=>[r.itemKey,r.n])),daily,date,guildId,userId};
}
const lock=async(tx,g)=>{await tx.$queryRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1))::text','vipstore:'+g);};
export async function purchaseVip({guildId,payerId,recipientId,itemKey,quotedPrice,now=new Date()},db=prisma){
 await ensureVipStore(db);
 return db.$transaction(async tx=>{
  await lock(tx,guildId);
  const {items}=await readCatalog(guildId,tx),item=items.find(x=>x.key===itemKey),daily=dailyItems(items,guildId,now);
  if(!available(item,daily,now))throw Error('Este item não está disponível agora.');
  const price=priceFor(item,guildId,payerId,daily,now);
  if(price!==quotedPrice)throw Error('A oferta mudou. Abra o item e confirme o novo preço.');
  if(!Number.isSafeInteger(price)||price<1)throw Error('Preço inválido.');
  if((await tx.$queryRawUnsafe('SELECT 1 FROM "VipStoreOwned" WHERE "guildId"=$1 AND "userId"=$2 AND "itemKey"=$3',guildId,recipientId,itemKey)).length)throw Error('O destinatário já possui este item.');
  if(item.stock!=null){const [r]=await tx.$queryRawUnsafe('SELECT count(*)::int AS n FROM "VipStoreOwned" WHERE "guildId"=$1 AND "itemKey"=$2',guildId,itemKey);if(r.n>=item.stock)throw Error('Estoque esgotado.');}
  const debit=await tx.economy.updateMany({where:{guildId,userId:payerId,balance:{gte:price}},data:{balance:{decrement:price}}});
  if(debit.count!==1)throw Error('Coins insuficientes.');
  await tx.$executeRawUnsafe('INSERT INTO "VipStoreOwned" ("guildId","userId","itemKey","kind","paid","payerId") VALUES ($1,$2,$3,$4,$5,$6)',guildId,recipientId,itemKey,item.kind,price,payerId);
  return {item,price};
 });
}
export async function equipVip(guildId,userId,key,db=prisma){await ensureVipStore(db);return db.$transaction(async tx=>{await lock(tx,guildId);const [owned]=await tx.$queryRawUnsafe('SELECT * FROM "VipStoreOwned" WHERE "guildId"=$1 AND "userId"=$2 AND "itemKey"=$3',guildId,userId,key);if(!owned)throw Error('Você não possui este item.');await tx.$executeRawUnsafe('UPDATE "VipStoreOwned" SET "equipped"=FALSE WHERE "guildId"=$1 AND "userId"=$2 AND "kind"=$3',guildId,userId,owned.kind);if(!owned.equipped)await tx.$executeRawUnsafe('UPDATE "VipStoreOwned" SET "equipped"=TRUE WHERE "guildId"=$1 AND "userId"=$2 AND "itemKey"=$3',guildId,userId,key);return !owned.equipped;});}
export async function wishVip(guildId,userId,key){await ensureVipStore();return prisma.$transaction(async tx=>{await lock(tx,guildId);const n=await tx.$executeRawUnsafe('DELETE FROM "VipStoreWish" WHERE "guildId"=$1 AND "userId"=$2 AND "itemKey"=$3',guildId,userId,key);if(n)return false;await tx.$executeRawUnsafe('INSERT INTO "VipStoreWish" ("guildId","userId","itemKey") VALUES ($1,$2,$3)',guildId,userId,key);return true;});}
export async function claimCollection(guildId,userId,key,db=prisma){await ensureVipStore(db);return db.$transaction(async tx=>{await lock(tx,guildId);const {items,collections}=await readCatalog(guildId,tx);const c=collections.find(x=>x.key===key);if(!c)throw Error('Coleção desconhecida.');const required=items.filter(i=>i.collectionKey===key&&!i.reward);if(!required.length)throw Error('Coleção vazia.');const owned=await tx.$queryRawUnsafe('SELECT "itemKey" FROM "VipStoreOwned" WHERE "guildId"=$1 AND "userId"=$2',guildId,userId);if(!required.every(i=>owned.some(o=>o.itemKey===i.key)))throw Error('Complete todos os itens da coleção primeiro.');const reward=rewardFor(c);const n=await tx.$executeRawUnsafe('INSERT INTO "VipStoreOwned" ("guildId","userId","itemKey","kind") VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING',guildId,userId,reward.key,'badge');return !!n;});}
export async function getVipVisuals(guildId,userId,preview=null){
 if(!guildId)return {};
 await ensureVipStore();const rows=await prisma.$queryRawUnsafe('SELECT "itemKey","kind" FROM "VipStoreOwned" WHERE "guildId"=$1 AND "userId"=$2 AND "equipped"=TRUE',guildId,userId);
 if(!rows.length&&!preview)return {};
 const catalog=await readCatalog(guildId);
 const out={};for(const row of rows){const item=catalog.items.find(x=>x.key===row.itemKey);if(item)out[item.kind]=item;}if(preview)out[preview.kind]=preview;
 await Promise.all(Object.keys(out).map(async kind=>{out[kind]={...out[kind],imageData:await readImage(guildId,out[kind].key)};}));return out;
}
export async function editProduct(guildId,key,changes){await ensureVipStore();return prisma.$transaction(async tx=>{await lock(tx,guildId);const {items}=await readCatalog(guildId,tx);const item=items.find(i=>i.key===key&&!i.reward);if(!item)throw Error('Item inválido.');const data={...item,...changes};await tx.$executeRawUnsafe('INSERT INTO "VipStoreCatalog" ("guildId","key","data") VALUES ($1,$2,$3::jsonb) ON CONFLICT ("guildId","key") DO UPDATE SET "data"=EXCLUDED."data"',guildId,key,JSON.stringify(data));return data;});}
export async function createCollection(guildId,name){await ensureVipStore();if(typeof name!=='string'||!name.trim()||name.length>60)throw Error('Nome inválido.');return prisma.$transaction(async tx=>{await lock(tx,guildId);const {collections}=await readCatalog(guildId,tx);if(collections.length>=23)throw Error('Limite de 20 coleções adicionais atingido.');if(collections.some(c=>c.name.toLowerCase()===name.toLowerCase()))throw Error('Já existe uma coleção com esse nome.');const key='c_'+randomUUID().replaceAll('-','').slice(0,12);await tx.$executeRawUnsafe('INSERT INTO "VipStoreCollections" ("guildId","key","data") VALUES ($1,$2,$3::jsonb)',guildId,key,JSON.stringify({name,description:'Coleção exclusiva do servidor.',palette:normalizePalette(null),symbol:'star'}));return key;});}
export async function addBanner(guildId,{name,description,price,collectionKey,imageData}){await ensureVipStore();return prisma.$transaction(async tx=>{await lock(tx,guildId);const {collections,items}=await readCatalog(guildId,tx);const c=collections.find(x=>x.key===collectionKey);if(!c)throw Error('Coleção inválida.');if(typeof name!=='string'||!name.trim()||name.length>60||!Number.isSafeInteger(price)||price<1||price>1000000000)throw Error('Nome ou preço inválido.');if(items.filter(x=>x.key.startsWith('banner_')).length>=40)throw Error('Limite de 40 banners personalizados atingido.');if(!imageData?.length||imageData.length>1500000)throw Error('Imagem final muito grande.');const key='banner_'+randomUUID().replaceAll('-','').slice(0,12);const data={key,name,description,price,collectionKey,kind:'banner',palette:c.palette,symbol:c.symbol,enabled:true,stock:null,limited:false,startsAt:null,endsAt:null};await tx.$executeRawUnsafe('INSERT INTO "VipStoreCatalog" ("guildId","key","data","imageData") VALUES ($1,$2,$3::jsonb,$4)',guildId,key,JSON.stringify(data),imageData);return key;});}
