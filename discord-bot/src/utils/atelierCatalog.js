// Shared catalogue. The server resolves the SKU and price again on confirmation.
export const SLOTS={
  scene:{label:'Cenários',field:'atelierScene',hint:'Substitui a arte de capa nos dois cards. Remova para voltar aos fundos anteriores.'},
  frame:{label:'Molduras',field:'atelierFrame',hint:'Envolve o avatar nos dois cards. Sua argola anterior fica guardada.'},
  pin:{label:'Broches',field:'atelierPin',hint:'Adiciona uma joia à assinatura do seu perfil.'},
};
export const COLLECTIONS=[
  {name:'Luar',accent:'#b6a2ff',second:'#ffabd4',panel:'#222337',bg:'#0f1020'},
  {name:'Eclipse',accent:'#ff737d',second:'#ffc699',panel:'#301f27',bg:'#160f16'},
  {name:'Sakura',accent:'#f7aacf',second:'#ffe2a4',panel:'#352737',bg:'#211624'},
  {name:'Maré',accent:'#73dbff',second:'#a4adff',panel:'#14283e',bg:'#0a1424'},
];
export const ITEMS=[
  ['dusk','scene',0,'Cidade ao luar',0],
  ['ryu','scene',1,'Dragão carmesim',4500],
  ['saturn','scene',2,'Saturno em flor',3500],
  ['koi','scene',3,'Mar de carpas',4000],
  ['orbit','frame',0,'Órbita de prata',2800],
  ['ember','frame',1,'Chamas de rubi',3200],
  ['pearl','frame',2,'Pérolas de cerejeira',2800],
  ['surf','frame',3,'Espuma do mar',3000],
  ['iris','pin',0,'Borboleta de ametista',1500],
  ['fox','pin',1,'Máscara de kitsune',1800],
  ['bow','pin',2,'Laço de cetim',1200],
  ['globe','pin',3,'Oceano de bolso',1500],
].map(([id,slot,index,name,price])=>Object.freeze({id,slot,index,name,price}));
export const itemFor=id=>ITEMS.find(item=>item.id===id);
export function outfit(profile,preview){
  const result={};
  for(const [slot,{field}] of Object.entries(SLOTS)){
    const item=itemFor(profile?.[field]);
    if(item?.slot===slot)result[slot]=item;
  }
  if(preview)result[preview.slot]=preview;
  return result;
}
