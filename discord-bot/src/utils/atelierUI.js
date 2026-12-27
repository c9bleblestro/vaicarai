import {
  ActionRowBuilder,AttachmentBuilder,ButtonBuilder,ButtonStyle,ContainerBuilder,
  MediaGalleryBuilder,MediaGalleryItemBuilder,MessageFlags,StringSelectMenuBuilder,TextDisplayBuilder,
} from 'discord.js';
import prisma from '../database/client.js';
import {ITEMS,SLOTS,itemFor,COLLECTIONS} from './atelierCatalog.js';
import {wardrobe,changeAtelier} from './atelierStore.js';
import {atlas} from './atelierArt.js';

const fmt=n=>n.toLocaleString('pt-BR');
const row=(...components)=>new ActionRowBuilder().addComponents(...components);
const text=s=>new TextDisplayBuilder().setContent(s);
const flags=MessageFlags.IsComponentsV2;
const privateFlags=flags|MessageFlags.Ephemeral;
const messages={
  bought:'Compra concluída. Use Equipar para aplicar a peça.',
  equipped:'Peça equipada. Use Atualizar no card que já está no chat.',
  removed:'Peça retirada. Ela continua na sua coleção.',
  owned:'Você já tem essa peça. Nenhum novo débito.',
  stale:'Essa peça já saiu do perfil.',
  missing:'Você ainda não tem essa peça.',
  insufficient:'Saldo insuficiente. A compra não foi realizada.',
  expired:'O preço mudou. Confira o novo valor antes de confirmar.',
  invalid:'Opção inválida. Abra a loja novamente.',
};
export function atelierPanel(owner,state,item,mode,preview,notice='',view='shop'){
  const {style,owned,total,cash}=state;
  const mine=view==='mine',active=style[item.slot]?.id===item.id,have=owned.has(item.id);
  const available=have||total>=item.price;
  const confirm=!have&&available&&mode==='ask';
  const group=COLLECTIONS[item.index];
  const list=ITEMS.filter(i=>mine?owned.has(i.id):i.slot===item.slot);
  const cmd=(op,key=item.id)=>['shop_atelier',owner,op,key,view].join(':');
  const button=(label,id,style=ButtonStyle.Secondary,disabled=false)=>new ButtonBuilder()
    .setCustomId(id).setLabel(label).setStyle(style).setDisabled(disabled);
  const tags=[item.price?fmt(item.price)+' coins':'Grátis',active?'Em uso':have?'Na coleção':'Prévia'];
  const hero=new ContainerBuilder().setAccentColor(parseInt(group.accent.slice(1),16));
  const title='## '+item.name+' · '+group.name;
  hero.addTextDisplayComponents(text([
    '-# ATELIÊ   /   '+(mine?'Minha coleção':SLOTS[item.slot].label)+'   ·   '+fmt(total)+' coins disponíveis',
    title,tags.join('   ·   '),notice?'**'+notice+'**':'',
  ].filter(Boolean).join('\n')));
  if(preview)hero.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(
    new MediaGalleryItemBuilder().setURL('attachment://prova.png').setDescription('Prévia de '+item.name+' no seu perfil.')));
  const details=[];
  if(!preview)details.push('A prévia não carregou. Tente novamente antes de comprar.');
  else if(confirm){
    const wallet=Math.min(Math.max(0,cash),item.price),bank=item.price-wallet;
    details.push('**Confirmar a compra por '+fmt(item.price)+' coins?**',
      'Carteira −'+fmt(wallet)+(bank?'   ·   Banco −'+fmt(bank):'')+'   ·   Restam '+fmt(total-item.price)+' coins',
      '-# O débito usa primeiro a carteira e depois o banco. Compra única, sem equipar automaticamente.');
  }else{
    details.push(SLOTS[item.slot].hint);
    if(!available)details.push('Faltam **'+fmt(item.price-total)+' coins**.');
    details.push('-# '+(active?'Visual em uso':'Simulação sem salvar')+' · Imagem estática');
  }
  hero.addTextDisplayComponents(text(details.join('\n')));
  const tabs=Object.entries(SLOTS).map(([key,slot])=>button(slot.label,cmd('tab',key),
    !mine&&key===item.slot?ButtonStyle.Primary:ButtonStyle.Secondary,!mine&&key===item.slot));
  tabs.push(button('Coleção',cmd('tab','mine'),mine?ButtonStyle.Primary:ButtonStyle.Secondary,mine));
  const select=new StringSelectMenuBuilder().setCustomId(cmd('pick')).setPlaceholder('Experimentar uma peça')
    .addOptions(list.map(i=>({label:i.name,value:i.id,default:i.id===item.id,description:
      SLOTS[i.slot].label+' · '+COLLECTIONS[i.index].name+' · '+(style[i.slot]?.id===i.id?'Em uso':owned.has(i.id)?'Na coleção':fmt(i.price)+' coins')})));
  const actions=[];
  if(confirm&&preview){
    actions.push(button('Confirmar '+fmt(item.price),cmd('buy')+':'+item.price,ButtonStyle.Success),button('Cancelar',cmd('view')));
  }else{
    const index=list.findIndex(i=>i.id===item.id);
    if(list.length>2)actions.push(button('Anterior',cmd('view',list[(index+list.length-1)%list.length].id)));
    if(active)actions.push(button('Retirar',cmd('remove')));
    else if(have)actions.push(button('Equipar',cmd('equip'),ButtonStyle.Success,!preview));
    else actions.push(button('Comprar · '+fmt(item.price),cmd('ask'),ButtonStyle.Primary,!available||!preview));
    if(list.length>1)actions.push(button('Próxima',cmd('view',list[(index+1)%list.length].id)));
    if(!preview)actions.push(button('Tentar de novo',cmd('view')));
  }
  return {flags,attachments:[],files:preview?[new AttachmentBuilder(preview,{name:'prova.png'})]:[],
    components:[hero,row(...tabs),row(select),row(...actions)],allowedMentions:{parse:[]}};
}

export async function handleAtelier(i){
  const [prefix,owner,op,value,tab,price]=i.customId.split(':');
  const userId=i.user.id,guildId=i.guildId;
  const nested=prefix==='shop_atelier'&&!!owner;
  if(!guildId||(nested&&owner!==userId))return i.reply({content:'Abra o seu próprio ateliê na loja do servidor.',flags:MessageFlags.Ephemeral});
  if(nested||prefix==='shop_type_sel')await i.deferUpdate();
  else await i.deferReply({flags:privateFlags});
  let notice='';
  try{
    let view=(op==='tab'?value:tab)==='mine'?'mine':'shop';
    const id=op==='pick'?i.values?.[0]:value;
    let item=itemFor(id);
    if(nested&&['buy','equip','remove'].includes(op)){
      const result=await changeAtelier(prisma,{userId,guildId,id,action:op,quotedPrice:Number(price)});
      notice=messages[result];
    }
    const state=await wardrobe(prisma,userId,guildId);
    if(view==='mine'&&(!item||!state.owned.has(item.id)))item=ITEMS.find(i=>state.owned.has(i.id)&&i.price)||ITEMS[0];
    if(!item){
      const slot=op==='tab'&&Object.hasOwn(SLOTS,value)?value:'scene';
      item=state.style[slot]||ITEMS.find(i=>i.slot===slot);
    }
    let preview;
    try{
      const sheet=await atlas({scene:'scenes',frame:'frames',pin:'pins'}[item.slot]);
      if(!sheet)throw Error('asset');
      const {buildProfilePayload}=await import('../commands/general/perfil.js');
      preview=await buildProfilePayload({userId,guildId,guild:i.guild,target:i.user,previewOnly:true,atelierPreview:item});
    }catch(e){console.warn('[atelier preview]',e.code??e.name);}
    return await i.editReply(atelierPanel(userId,state,item,op,preview,notice,view));
  }catch(e){
    console.warn('[atelier]',e.code??e.name);
    return i.editReply({flags,attachments:[],components:[new ContainerBuilder().addTextDisplayComponents(
      text(notice||'Não foi possível atualizar o ateliê. Consulte a coleção antes de tentar novamente.')),
      row(new ButtonBuilder().setCustomId('shop_atelier:'+userId+':tab:mine:mine').setLabel('Ver coleção').setStyle(ButtonStyle.Secondary))]});
  }
}
