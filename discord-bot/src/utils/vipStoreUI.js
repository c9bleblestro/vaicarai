import {ActionRowBuilder,ButtonBuilder,ButtonStyle,ContainerBuilder,TextDisplayBuilder,SeparatorBuilder,StringSelectMenuBuilder,RoleSelectMenuBuilder,UserSelectMenuBuilder,ModalBuilder,TextInputBuilder,TextInputStyle,MediaGalleryBuilder,MediaGalleryItemBuilder,AttachmentBuilder,MessageFlags,PermissionFlagsBits as P} from 'discord.js';
import {randomUUID} from 'node:crypto';
import {KINDS,available,priceFor,dayKey} from './vipStoreData.js';
import {storeState,purchaseVip,equipVip,wishVip,claimCollection,getSettings,saveAccess,editProduct,readImage} from './vipStoreDb.js';
import {vipProductArt,vipShowcase} from './vipStoreArt.js';
const privateFlags=MessageFlags.Ephemeral,flags=MessageFlags.IsComponentsV2,mentions={parse:[],repliedUser:false};
const coin=n=>Number(n).toLocaleString('pt-BR')+' coins';
const esc=s=>String(s??'').replace(/[@\x00-\x1f]/g,' ').replace(/([*_\x60~|])/g,'\\$1').slice(0,140);
const row=(...components)=>new ActionRowBuilder().addComponents(...components);
const id=(u,a,v='')=>'vshop:'+u+':'+a+(v?':'+v:'');
const btn=(u,a,label,v='',style=ButtonStyle.Secondary)=>new ButtonBuilder().setCustomId(id(u,a,v)).setLabel(label).setStyle(style);
const add=(c,s)=>c.addTextDisplayComponents(new TextDisplayBuilder().setContent(s));
const sep=c=>c.addSeparatorComponents(new SeparatorBuilder());
const nav=(c,u)=>c.addActionRowComponents(row(btn(u,'home','Vitrine'),btn(u,'catalog','Catálogo'),btn(u,'inventory','Inventário'),btn(u,'collections','Coleções'),btn(u,'wish','Desejos')));
const select=(u,action,placeholder,opts,v='')=>row(new StringSelectMenuBuilder().setCustomId(id(u,action,v)).setPlaceholder(placeholder).addOptions(opts));
const payload=(c,files=[])=>({components:[c],files,flags,allowedMentions:mentions});
const gallery=(c,name)=>c.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL('attachment://'+name)));
const owned=(s,k)=>s.owned.find(x=>x.itemKey===k);
const sellable=(s,i)=>available(i,s.daily,s.date)&&(i.stock==null||(s.sold[i.key]??0)<i.stock);
const quote=(s,i)=>priceFor(i,s.guildId,s.userId,s.daily,s.date);
const title=(c,name,s,notice)=>add(c,'## '+name+'\n-# SUBSTANCY / VIP • Saldo: '+coin(s.balance)+(notice?'\n'+notice:''));
function pageItems(c,u,items,s,page,action,filter='all'){
 const size=7,last=Math.max(0,Math.ceil(items.length/size)-1);page=Math.max(0,Math.min(last,page||0));
 const list=items.slice(page*size,page*size+size);
 if(!list.length)add(c,'Nenhum item nesta seção.');
 else{
  add(c,list.map(i=>'**'+esc(i.name)+'** · '+(owned(s,i.key)?(owned(s,i.key).equipped?'Equipado':'Adquirido'):i.reward?'Recompensa':sellable(s,i)?coin(quote(s,i)):'Indisponível')).join('\n'));
  c.addActionRowComponents(select(u,'item','Ver detalhes de um item',list.map(i=>({label:i.name.slice(0,100),value:i.key,description:KINDS[i.kind]??'Item'}))));
 }
 if(last>0)c.addActionRowComponents(row(btn(u,action,'Anterior',filter+'~'+Math.max(0,page-1)).setDisabled(page===0),btn(u,action,'Próxima',filter+'~'+Math.min(last,page+1)).setDisabled(page===last)));
 add(c,'-# Página '+(page+1)+' de '+(last+1));
}
const sessions=new Map();
function makeQuote(i,itemKey,price,recipient){const key=randomUUID().replaceAll('-','').slice(0,20);const t=Date.now();for(const [k,v] of sessions)if(v.until<t)sessions.delete(k);if(sessions.size>=1000)sessions.delete(sessions.keys().next().value);sessions.set(key,{guildId:i.guildId,userId:i.user.id,itemKey,price,recipient,until:t+180000});return key;}
function takeQuote(i,key){const q=sessions.get(key);if(!q||q.until<Date.now()||q.userId!==i.user.id||q.guildId!==i.guildId)throw Error('Confirmação expirada. Abra o item novamente.');return q;}
export async function checkVipAccess(guild,member,userId){const setting=await getSettings(guild.id);if(!setting.roleId)return true;const m=member?.roles?.cache?member:await guild.members.fetch(userId).catch(()=>null);return !!(m?.permissions?.has(P.Administrator)||m?.roles?.cache?.has(setting.roleId));}
export async function buildVipPage({guildId,userId,view='home',value='',notice='',admin=false}){
 const s=await storeState(guildId,userId),c=new ContainerBuilder(),files=[];
 if(view==='home'){
  title(c,'VIP STORE',s,notice);
  const list=s.daily.filter(i=>sellable(s,i));
  if(list.length){const artItems=await Promise.all(list.slice(0,3).map(async i=>({...i,imageData:await readImage(guildId,i.key)})));files.push(new AttachmentBuilder(await vipShowcase(artItems),{name:'vip-vitrine.png'}));gallery(c,'vip-vitrine.png');}
  add(c,'**Destaques de hoje**\n'+(list.length?list.map(i=>'• '+esc(i.name)+' — '+coin(quote(s,i))+(quote(s,i)<i.price?' (−'+Math.round(100-quote(s,i)*100/i.price)+'%)':'')).join('\n'):'Sem ofertas disponíveis.'));
  if(list.length)c.addActionRowComponents(select(userId,'item','Escolher destaque',list.map(i=>({label:i.name,value:i.key}))));
  add(c,'-# A vitrine e os descontos pessoais mudam à meia-noite (Brasília).');
 }else if(['catalog','inventory','wish'].includes(view)){
  title(c,{catalog:'Catálogo VIP',inventory:'Seu inventário',wish:'Lista de desejos'}[view],s,notice);
  const [filter='all',n='0']=value.split('~');
  const items=s.items.filter(i=>(view==='catalog'?(!i.reward&&(i.enabled||owned(s,i.key))):view==='inventory'?!!owned(s,i.key):s.wishes.includes(i.key))&&(filter==='all'||i.kind===filter));
  c.addActionRowComponents(select(userId,'filter','Filtrar categoria',[{label:'Todos',value:'all'},...Object.entries(KINDS).map(([value,label])=>({label,value}))],view));
  pageItems(c,userId,items,s,Number(n),view,filter);
 }else if(view==='item'){
  const i=s.items.find(x=>x.key===value);if(!i)throw Error('Item não encontrado.');
  const o=owned(s,i.key),buy=sellable(s,i),p=quote(s,i);
  title(c,esc(i.name),s,notice);
  const art={...i,imageData:await readImage(guildId,i.key)};
  files.push(new AttachmentBuilder(await vipProductArt(art),{name:'vip-item.png'}));gallery(c,'vip-item.png');
  add(c,'**'+KINDS[i.kind]+'** · '+esc(s.collections.find(x=>x.key===i.collectionKey)?.name??'Coleção')+'\n'+esc(i.description)+'\n'+(o?(o.equipped?'Equipado no perfil':'No seu inventário'):i.reward?'Recompensa de coleção':buy?'**'+coin(p)+'**'+(p<i.price?' · de ~~'+coin(i.price)+'~~':''):'Indisponível agora')+(i.stock!=null?'\n-# Estoque: '+Math.max(0,i.stock-(s.sold[i.key]??0))+' unidades':'')+(i.limited?'\n-# Disponível somente na rotação.':''));
  const buttons=[];
  if(!o&&buy)buttons.push(btn(userId,'buy','Comprar',i.key,ButtonStyle.Success));
  if(buy)buttons.push(btn(userId,'gift','Presentear',i.key));
  if(o)buttons.push(btn(userId,'equip',o.equipped?'Desequipar':'Equipar',i.key,ButtonStyle.Success));
  buttons.push(btn(userId,'preview','Prévia no perfil',i.key),btn(userId,'togglewish',s.wishes.includes(i.key)?'Tirar dos desejos':'Salvar desejo',i.key));
  c.addActionRowComponents(row(...buttons));
 }else if(view==='collections'){
  title(c,'Coleções',s,notice);
  const collectionPage=Math.max(0,Math.min(Math.max(0,Math.ceil(s.collections.length/6)-1),Number(value)||0));
  const list=s.collections.slice(collectionPage*6,collectionPage*6+6);
  const covers=await Promise.all(list.filter(col=>['fallen','heart','midnight'].includes(col.key)).map(async col=>({col,bytes:await readImage(guildId,'cover_'+col.key)})));
  const coverItems=covers.filter(x=>x.bytes).map(({col,bytes})=>{const name='vip-collection-'+col.key+'.png';files.push(new AttachmentBuilder(Buffer.from(bytes),{name}));return new MediaGalleryItemBuilder().setURL('attachment://'+name).setDescription(col.name);});
  if(coverItems.length)c.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(...coverItems));
  for(const col of list){
   const items=s.items.filter(i=>i.collectionKey===col.key&&!i.reward),count=items.filter(i=>owned(s,i.key)).length;
   add(c,'**'+esc(col.name)+'** · '+count+'/'+items.length+'\n'+('▰'.repeat(Math.floor(8*count/Math.max(1,items.length)))+'▱'.repeat(8-Math.floor(8*count/Math.max(1,items.length))))+' '+esc(col.description));
   if(items.length&&count===items.length&&!owned(s,'reward_'+col.key))c.addActionRowComponents(row(btn(userId,'claim','Resgatar insígnia',col.key,ButtonStyle.Success)));
  }
  if(s.collections.length>6)c.addActionRowComponents(row(btn(userId,'collections','Anterior',String(Math.max(0,collectionPage-1))).setDisabled(collectionPage===0),btn(userId,'collections','Próxima',String(collectionPage+1)).setDisabled((collectionPage+1)*6>=s.collections.length)));
 }else if(view==='admin'){
  if(!admin)throw Error('Somente administradores.');
  title(c,'Administração VIP',s,notice);
  const role=(await getSettings(guildId)).roleId;
  add(c,'**Acesso à loja:** '+(role?'<@&'+role+'>':'Todos os membros')+'\n-# Selecione ou desmarque um cargo para definir quem pode acessar a loja. Inventário e perfil não dependem desse cargo.');
  const roleMenu=new RoleSelectMenuBuilder().setCustomId(id(userId,'access')).setPlaceholder('Cargo de acesso (opcional)').setMinValues(0).setMaxValues(1);
  if(role)roleMenu.setDefaultRoles(role);c.addActionRowComponents(row(roleMenu));
  const items=s.items.filter(i=>!i.reward),page=Math.max(0,Math.min(Math.max(0,Math.ceil(items.length/20)-1),Number(value)||0));
  const list=items.slice(page*20,page*20+20);
  c.addActionRowComponents(select(userId,'edit','Editar produto',list.map(i=>({label:i.name,value:i.key,description:coin(i.price)+(i.enabled?' • Ativo':' • Oculto')}))));
  if(items.length>20)c.addActionRowComponents(row(btn(userId,'admin','Anterior',String(Math.max(0,page-1))).setDisabled(page===0),btn(userId,'admin','Próxima',String(page+1)).setDisabled((page+1)*20>=items.length)));
  add(c,'-# Crie coleções em /loja-vip colecao e envie imagens em /loja-vip banner. O editor controla preço, estoque, período e rotação. Use /loja-vip artes para importar o pacote visual.');
 }else throw Error('Página inválida.');
 sep(c);nav(c,userId);if(admin&&view!=='admin')c.addActionRowComponents(row(btn(userId,'admin','Administração')));
 return payload(c,files);
}
function adminModal(i,item){
 const f=(key,label,value,max=100,required=false)=>row(new TextInputBuilder().setCustomId(key).setLabel(label).setStyle(TextInputStyle.Short).setMaxLength(max).setRequired(required).setValue(String(value??'')||' '));
 return new ModalBuilder().setCustomId(id(i.user.id,'save',item.key)).setTitle('Editar produto VIP').addComponents(
  f('price','Preço em coins',item.price,10,true),f('stock','Estoque total (vazio = ilimitado)',item.stock,10),
  f('start','Início (AAAA-MM-DD HH:MM Brasília)',localDate(item.startsAt),16),
  f('end','Fim (AAAA-MM-DD HH:MM Brasília)',localDate(item.endsAt),16),
  f('mode','Modo: ativo, rotativo ou oculto',item.enabled?(item.limited?'rotativo':'ativo'):'oculto',10,true));
}
function localDate(value){if(!value)return '';const d=new Date(value);return new Date(d.getTime()-10800000).toISOString().slice(0,16).replace('T',' ');}
function parseDate(v){v=v.trim();if(!v)return null;if(!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(v))throw Error('Use AAAA-MM-DD HH:MM no horário de Brasília.');const date=new Date(v.replace(' ','T')+':00-03:00');if(!Number.isFinite(date.getTime())||localDate(date)!==v)throw Error('Data inválida.');return date.toISOString();}
function integer(v,min,max){if(!/^\d+$/.test(v.trim()))throw Error('Digite um número inteiro.');const n=Number(v);if(n<min||n>max||!Number.isSafeInteger(n))throw Error('Número fora do limite.');return n;}
const adminActions=new Set(['admin','access','edit','save']);
export async function handleVipStore(i){
 const [,owner,action,value='']=i.customId.split(':');
 const isAdmin=!!i.memberPermissions?.has(P.Administrator);
 const fail=content=>i.deferred||i.replied?i.followUp({content,flags:privateFlags,allowedMentions:mentions}):i.reply({content,flags:privateFlags,allowedMentions:mentions});
 if(!i.guildId||owner!==i.user.id)return fail('Abra sua própria loja VIP para usar este painel.');
 if(adminActions.has(action)&&!isAdmin)return fail('Apenas administradores podem editar a loja VIP.');
 try{
  if(action==='edit'&&i.isStringSelectMenu()){
   const state=await storeState(i.guildId,i.user.id),item=state.items.find(x=>x.key===i.values[0]&&!x.reward);if(!item)throw Error('Produto indisponível.');
   return i.showModal(adminModal(i,item));
  }
  if(action==='save'&&i.isModalSubmit()){
   await i.deferReply({flags:privateFlags});
   const get=k=>i.fields.getTextInputValue(k).trim();
   const price=integer(get('price'),1,1000000000),stock=get('stock')?integer(get('stock'),0,1000000):null,startsAt=parseDate(get('start')),endsAt=parseDate(get('end')),mode=get('mode').toLowerCase();
   if(!['ativo','rotativo','oculto'].includes(mode))throw Error('Modo inválido.');
   if(startsAt&&endsAt&&startsAt>=endsAt)throw Error('O fim precisa ser posterior ao início.');
   await editProduct(i.guildId,value,{price,stock,startsAt,endsAt,enabled:mode!=='oculto',limited:mode==='rotativo'});
   return i.editReply(await buildVipPage({guildId:i.guildId,userId:i.user.id,view:'admin',admin:true,notice:'Produto atualizado.'}));
  }
  if(action==='preview'){
   await i.deferReply({flags:privateFlags});
   const s=await storeState(i.guildId,i.user.id),item=s.items.find(x=>x.key===value);
   if(!item)throw Error('Item não encontrado.');
   if(!owned(s,item.key)&&!await checkVipAccess(i.guild,i.member,i.user.id))throw Error('Você não tem acesso a este produto.');
   const {buildProfilePayload}=await import('../commands/general/perfil.js');
   const p=await buildProfilePayload({userId:i.user.id,guildId:i.guildId,guild:i.guild,target:i.user,vipPreview:item});
   return i.editReply({content:'Prévia privada • nada foi equipado ou comprado.'+(p.content?'\n'+p.content:''),files:p.files,allowedMentions:mentions});
  }
  await i.deferUpdate();
  if(!adminActions.has(action)&&!['inventory','equip','claim','wish','togglewish','item','filter','collections'].includes(action)&&!await checkVipAccess(i.guild,i.member,i.user.id))throw Error('Você não tem o cargo de acesso à loja VIP.');
  const state=()=>storeState(i.guildId,i.user.id);
  const render=async(view='home',v='',notice='')=>i.editReply({attachments:[],...await buildVipPage({guildId:i.guildId,userId:i.user.id,view,value:v,notice,admin:isAdmin})});
  if(['home','catalog','inventory','wish','collections','admin'].includes(action))return render(action,value);
  if(action==='filter'){const view=['catalog','inventory','wish'].includes(value)?value:'catalog';if(view==='catalog'&&!await checkVipAccess(i.guild,i.member,i.user.id))throw Error('Você não tem acesso à loja VIP.');return render(view,i.values[0]+'~0');}
  if(action==='item'){const key=i.values?.[0]??value;if(!await checkVipAccess(i.guild,i.member,i.user.id)){const s=await state();if(!owned(s,key))throw Error('Você não tem acesso a este produto.');}return render('item',key);}
  if(action==='access'&&i.isRoleSelectMenu()){
   const role=i.values[0]?await i.guild.roles.fetch(i.values[0]).catch(()=>null):null;
   if(i.values[0]&&(!role||role.id===i.guildId||role.managed))throw Error('Selecione um cargo normal do servidor.');
   await saveAccess(i.guildId,role?.id??null);return render('admin','','Acesso atualizado.');
  }
  if(action==='togglewish'){const s=await state();if(!s.items.some(x=>x.key===value))throw Error('Item não encontrado.');const yes=await wishVip(i.guildId,i.user.id,value);return render('item',value,yes?'Adicionado aos desejos.':'Removido dos desejos.');}
  if(action==='equip'){const yes=await equipVip(i.guildId,i.user.id,value);return render('item',value,yes?'Equipado! Use /perfil para ver.':'Item desequipado.');}
  if(action==='claim'){const yes=await claimCollection(i.guildId,i.user.id,value);return render('collections','',yes?'Insígnia resgatada!':'Recompensa já resgatada.');}
  if(['buy','gift','recipient'].includes(action)){
   if(!await checkVipAccess(i.guild,i.member,i.user.id))throw Error('Você não tem acesso à loja VIP.');
   const s=await state(),item=s.items.find(x=>x.key===value);if(!item||!sellable(s,item))throw Error('Item indisponível.');
   const c=new ContainerBuilder();title(c,esc(item.name),s);
   if(action==='gift'){
    add(c,'Escolha o membro que receberá o presente. O valor será descontado de você após confirmar.');
    c.addActionRowComponents(row(new UserSelectMenuBuilder().setCustomId(id(i.user.id,'recipient',value)).setPlaceholder('Destinatário do presente').setMinValues(1).setMaxValues(1)));
   }else{
    const recipient=action==='recipient'?i.values[0]:i.user.id;
    const member=await i.guild.members.fetch(recipient).catch(()=>null);
    if(!member||member.user.bot)throw Error('Escolha um membro válido.');
    const price=quote(s,item),token=makeQuote(i,value,price,recipient);
    add(c,'**Confirmar '+(recipient===i.user.id?'compra':'presente')+'**\nDestinatário: <@'+recipient+'>\nValor: **'+coin(price)+'**\n-# Esta confirmação expira em 3 minutos.');
    c.addActionRowComponents(row(btn(i.user.id,'confirm','Confirmar',token,ButtonStyle.Success)));
   }
   c.addActionRowComponents(row(btn(i.user.id,'item','Cancelar',value)));
   return i.editReply({attachments:[],...payload(c)});
  }
  if(action==='confirm'){
   if(!await checkVipAccess(i.guild,i.member,i.user.id))throw Error('Você não tem acesso à loja VIP.');
   const q=takeQuote(i,value),member=await i.guild.members.fetch(q.recipient).catch(()=>null);
   if(!member||member.user.bot)throw Error('Destinatário indisponível.');
   sessions.delete(value);
   const result=await purchaseVip({guildId:i.guildId,payerId:i.user.id,recipientId:q.recipient,itemKey:q.itemKey,quotedPrice:q.price});
   return render('item',q.itemKey,q.recipient===i.user.id?'Compra concluída! '+coin(result.price)+' debitados.':'Presente entregue ao inventário de <@'+q.recipient+'>.');
  }
  throw Error('Controle inválido. Reabra a loja VIP.');
 }catch(e){console.warn('[VIP STORE]',e?.code??e?.name);return fail(e?.code?'Não consegui concluir a operação agora.':(e.message??'Não consegui concluir a operação.'));}
}
