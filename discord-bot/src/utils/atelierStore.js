import {ITEMS,itemFor,SLOTS,outfit} from './atelierCatalog.js';
import {totalCoins,spendCoins} from './economyFunds.js';

const itemType='atelier';
const purchaseKey=(userId,itemRef)=>({userId_itemType_itemRef:{userId,itemType,itemRef}});
export async function wardrobe(db,userId,guildId){
  const [profile,eco,rows]=await Promise.all([
    db.userProfile.findUnique({where:{userId},select:{atelierScene:true,atelierFrame:true,atelierPin:true}}),
    db.economy.findUnique({where:{userId_guildId:{userId,guildId}},select:{balance:true,bank:true}}),
    db.userPurchase.findMany({where:{userId,itemType},select:{itemRef:true}}),
  ]);
  const owned=new Set([...ITEMS.filter(i=>!i.price).map(i=>i.id),...rows.map(r=>r.itemRef)]);
  return {style:outfit(profile),owned,total:totalCoins(eco),cash:eco?.balance??0};
}

// A sale is durable only when the debit and the unique ownership record both commit.
// This intentionally never equips on purchase. A stale tab cannot replace an active look.
export async function changeAtelier(db,{userId,guildId,action,id,quotedPrice}){
  const item=itemFor(id);
  if(!item||!['buy','equip','remove'].includes(action))return 'invalid';
  if(action==='buy'&&(!item.price||quotedPrice!==item.price))return 'expired';
  const field=SLOTS[item.slot].field;
  for(let attempt=0;attempt<3;attempt++){
    try{
      return await db.$transaction(async tx=>{
        if(action==='remove'){
          const result=await tx.userProfile.updateMany({where:{userId,[field]:id},data:{[field]:null}});
          return result.count?'removed':'stale';
        }
        const owned=!item.price||await tx.userPurchase.findUnique({where:purchaseKey(userId,id)});
        if(action==='equip'){
          if(!owned)return 'missing';
          await tx.userProfile.upsert({where:{userId},create:{userId,guildId,[field]:id},update:{[field]:id}});
          return 'equipped';
        }
        if(owned)return 'owned';
        const paid=await spendCoins(tx,{userId,guildId,amount:item.price});
        if(!paid.ok)return 'insufficient';
        await tx.userPurchase.create({data:{userId,guildId,itemType,itemRef:id}});
        return 'bought';
      },{isolationLevel:'Serializable'});
    }catch(error){
      if(error.code==='P2002'&&action==='buy'&&await db.userPurchase.findUnique({where:purchaseKey(userId,id)}))return 'owned';
      if(error.code!=='P2034'||attempt===2)throw error;
    }
  }
}
