export const dayKey=(now=Date.now())=>new Date(now-3*3600000).toISOString().slice(0,10);
export const CONTRACTS=Object.freeze([
 {key:'local',name:'Atendimento local',emoji:'🤝',minutes:10,costHours:0,rewardHours:0.65,level:1,description:'Serviço rápido, sem investimento inicial.'},
 {key:'campaign',name:'Campanha comercial',emoji:'📣',minutes:30,costHours:0.7,rewardHours:1.9,level:2,description:'Invista em divulgação para conquistar clientes.'},
 {key:'premium',name:'Contrato premium',emoji:'💼',minutes:60,costHours:1.8,rewardHours:4,level:4,description:'Um grande cliente exige preparação e entrega.'}
]);
export function contractQuote(def,level,rate){
 const cost=Math.ceil(rate*def.costHours),reward=Math.floor(rate*def.rewardHours);
 return {cost,reward,profit:reward-cost,minutes:def.minutes,available:level>=def.level};
}
export const BOATS=Object.freeze([
 {key:'margem',name:'À margem',emoji:'🪵',price:0,catches:0,description:'Todos os pontos tradicionais continuam disponíveis.'},
 {key:'canoa',name:'Canoa de expedição',emoji:'🛶',price:8500,catches:25,description:'Abre a Baía das Pérolas.'},
 {key:'lancha',name:'Lancha pesqueira',emoji:'🚤',price:42000,catches:100,description:'Abre as Correntes do Norte.'},
 {key:'navio',name:'Navio oceânico',emoji:'🚢',price:140000,catches:300,description:'Abre o Santuário Abissal.'}
]);
export const boatIndex=key=>Math.max(0,BOATS.findIndex(b=>b.key===key));
export const canReach=(boatKey,spot)=>boatIndex(boatKey)>=(spot?.boatLevel??0);
export function fishingRank(caught=0){const level=Math.floor(Math.sqrt(Math.max(0,caught)/10))+1;return {level,next:level*level*10,name:level>=10?'Mestre dos mares':level>=6?'Capitão':level>=3?'Pescador experiente':'Aprendiz'};}
export const TECHNIQUES=Object.freeze([
 {key:'equilibrada',name:'Equilibrada',emoji:'🎣',quality:0,luck:0,cooldown:1,description:'Ritmo normal e chances originais.'},
 {key:'precisa',name:'Linha de precisão',emoji:'🎯',quality:.20,luck:0,cooldown:1.8,description:'Maior qualidade, espera 80% maior.'},
 {key:'profunda',name:'Linha profunda',emoji:'🌊',quality:0,luck:.20,cooldown:1.6,description:'Mais chance de encontros raros, espera 60% maior.'}
]);
export const technique=key=>TECHNIQUES.find(t=>t.key===key)??TECHNIQUES[0];
export function orderQuote(row,quantity,saleValue){
 if(!row||!Number.isSafeInteger(quantity)||quantity<=0||row.quantity<quantity)return null;
 const qualityTotal=Math.floor((row.qualityTotal??0)*quantity/row.quantity);
 const base=saleValue({...row,quantity,qualityTotal});
 return {quantity,qualityTotal,base,reward:Math.ceil(base*1.25)};
}
export function dailyOrders(fish,day,guildId,userId){
 const pool=fish.filter(x=>x.chance>0&&x.sellable!==false&&x.rarity<=2);
 let hash=2166136261;for(const ch of guildId+':'+userId+':'+day)hash=Math.imul(hash^ch.charCodeAt(0),16777619)>>>0;
 return [...pool].map((x,i)=>({fish:x,sort:Math.imul(hash^(i+1),2654435761)>>>0})).sort((a,b)=>a.sort-b.sort).slice(0,3).map(({fish},i)=>({fish,quantity:fish.rarity<1?5:fish.rarity<1.5?3:2,key:fish.key}));
}

export function legendaryClue(target,round=1){
 const choices=['left','center','right'];if(!choices.includes(target))return null;
 // Clues eliminate one wrong position; they never identify the right one.
 const wrong=choices.filter(x=>x!==target);return wrong[(choices.indexOf(target)+round)%wrong.length];
}
export function lineCooldown(base,condition,lastTechnique,currentTechnique){
 return Math.floor(base*(condition??1)*Math.max(technique(lastTechnique).cooldown,technique(currentTechnique).cooldown));
}
