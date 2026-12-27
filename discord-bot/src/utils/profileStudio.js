import {ActionRowBuilder,ButtonBuilder,ButtonStyle,StringSelectMenuBuilder,ModalBuilder,TextInputBuilder,TextInputStyle,MessageFlags,escapeMarkdown} from 'discord.js';
import prisma from '../database/client.js';
import {ECONOMY_COSMETICS} from './economyProgress.js';
import {PROFILE_THEMES,PROFILE_EFFECTS,PROFILE_DECORS,normalizeAppearance} from './profileStudioArt.js';
const PRIVATE=MessageFlags.Ephemeral;
const allowedMentions={parse:[],repliedUser:false};
export function profileAppearance(profile){
  return normalizeAppearance({theme:profile?.profileTheme,effect:profile?.profileEffect,decor:profile?.profileDecor,signature:profile?.profileSignature});
}
const groups={theme:{field:'profileTheme',options:PROFILE_THEMES},effect:{field:'profileEffect',options:PROFILE_EFFECTS},decor:{field:'profileDecor',options:PROFILE_DECORS}};
export async function saveProfileAppearance(userId,guildId,key,value,db=prisma){
  if(key==='signature'){
    if(typeof value!=='string'||value.length>42)throw Error('Assinatura inválida.');
    value=normalizeAppearance({signature:value}).signature||null;
  }else if(!groups[key]||!Object.hasOwn(groups[key].options,value))throw Error('Opção inválida.');
  if(key==='decor'&&Object.hasOwn(ECONOMY_COSMETICS,value)){
    const owned=await db.userPurchase.findUnique({where:{userId_itemType_itemRef:{userId,itemType:'economy_cosmetic',itemRef:value}}});
    if(!owned)throw Error('Decoração ainda não conquistada.');
  }
  const data={[key==='signature'?'profileSignature':groups[key].field]:value};
  return db.userProfile.upsert({where:{userId},create:{userId,guildId,...data},update:data});
}
const row=(...components)=>new ActionRowBuilder().addComponents(...components);
const label=v=>typeof v==='string'?v:v.name;
export function buildProfileStudioPayload(userId,profile,owned=[]){
  const a=profileAppearance(profile);
  const select=(key,title)=>row(new StringSelectMenuBuilder().setCustomId('profile_studio:'+key+':'+userId).setPlaceholder(title).addOptions(Object.entries(groups[key].options).filter(([v])=>key!=='decor'||!Object.hasOwn(ECONOMY_COSMETICS,v)||owned.includes(v)).map(([value,name])=>({label:label(name),value,default:a[key]===value}))));
  const summary=[
    '## Estúdio de perfil',
    '**'+PROFILE_THEMES[a.theme].name+'** · '+PROFILE_EFFECTS[a.effect]+' · '+PROFILE_DECORS[a.decor],
    'Assinatura · '+(a.signature?escapeMarkdown(a.signature):'Sem assinatura'),
    profile?.cardBg1||profile?.cardBg2||profile?.cardPanelColor?'As cores personalizadas têm prioridade sobre o tema.':'',
    '-# As mudanças são salvas automaticamente. Use Atualizar no card público para exibi-las.',
  ];
  return {content:summary.filter(Boolean).join('\n'),components:[
    select('theme','Escolha um tema'),select('effect','Escolha uma animação'),select('decor','Escolha uma decoração'),
    row(new ButtonBuilder().setCustomId('profile_studio:signature:'+userId).setLabel('Assinatura').setStyle(ButtonStyle.Secondary),new ButtonBuilder().setCustomId('profile_studio:preview:'+userId).setLabel('Prévia real').setStyle(ButtonStyle.Primary),new ButtonBuilder().setCustomId('profile_studio:reset:'+userId).setLabel('Restaurar visual').setStyle(ButtonStyle.Secondary))
  ],allowedMentions};
}
async function ownedDecor(userId){return (await prisma.userPurchase.findMany({where:{userId,itemType:'economy_cosmetic'},select:{itemRef:true}})).map(r=>r.itemRef);}
export async function handleProfileStudio(i){
  if(!i.guildId)return i.reply({content:'Use no servidor.',flags:PRIVATE});
  const [,action,owner]=i.customId.split(':');
  if(i.isButton()&&['myProfile','myWallet','profileInfo','walletInfo'].includes(action)){
    const {openMemberPanel}=await import('./memberPanels.js');
    return openMemberPanel(i,action,owner);
  }
  if(owner&&owner!==i.user.id)return i.reply({content:'Este estúdio pertence a outro membro.',flags:PRIVATE});
  const where={userId:i.user.id};
  if(i.customId==='profile_menu'){
    // profile_menu is shared with the old shop; only this user's preferences can be edited.
    await i.deferReply({flags:PRIVATE});
    return i.editReply(buildProfileStudioPayload(i.user.id,await prisma.userProfile.findUnique({where}),await ownedDecor(i.user.id)));
  }
  if(action==='signature'&&i.isButton()){
    const input=new TextInputBuilder().setCustomId('signature').setLabel('Assinatura (vazio para remover)').setStyle(TextInputStyle.Short).setMaxLength(42).setRequired(false);
    const current=await prisma.userProfile.findUnique({where,select:{profileSignature:true}}).catch(()=>null);
    if(current?.profileSignature)input.setValue(current.profileSignature.slice(0,42));
    return i.showModal(new ModalBuilder().setCustomId('profile_studio:signature:'+i.user.id).setTitle('Sua assinatura').addComponents(row(input)));
  }
  if(action==='preview'&&i.isButton()){
    await i.deferReply({flags:PRIVATE});
    try{
      const {buildProfilePayload}=await import('../commands/general/perfil.js');
      const p=await buildProfilePayload({userId:i.user.id,guildId:i.guildId,guild:i.guild,target:i.user});
      return i.editReply({content:p.content??'Prévia com seus dados e itens atuais.',files:p.files,allowedMentions});
    }catch(error){console.warn('[PROFILE STUDIO]',error?.message??error);return i.editReply('Não consegui gerar a prévia. Tente novamente.');}
  }
  if(action==='reset'&&i.isButton()){
    const confirm=(key,label,style)=>new ButtonBuilder().setLabel(label).setStyle(style).setCustomId('profile_studio:'+key+':'+i.user.id);
    return i.update({content:'**Restaurar o visual padrão?**\nO tema voltará a Grafite. Animação, decoração e assinatura serão removidas. Cores, banner, argola e itens serão mantidos.',components:[
      row(confirm('cancelReset','Cancelar',ButtonStyle.Secondary),confirm('confirmReset','Restaurar',ButtonStyle.Danger))
    ],allowedMentions});
  }
  if(action==='cancelReset'&&i.isButton()){
    await i.deferUpdate();
    return i.editReply(buildProfileStudioPayload(i.user.id,await prisma.userProfile.findUnique({where}),await ownedDecor(i.user.id)));
  }
  if(!['theme','effect','decor','signature','confirmReset'].includes(action))return;
  if(action==='signature'&&i.isModalSubmit()){
    await i.deferReply({flags:PRIVATE});
    const p=await saveProfileAppearance(i.user.id,i.guildId,'signature',i.fields.getTextInputValue('signature'));
    return i.editReply(buildProfileStudioPayload(i.user.id,p,await ownedDecor(i.user.id)));
  }
  await i.deferUpdate();
  let p;
  if(action==='confirmReset'&&i.isButton()){
    const data={profileTheme:'graphite',profileEffect:'off',profileDecor:'none',profileSignature:null};
    p=await prisma.userProfile.upsert({where,create:{userId:i.user.id,guildId:i.guildId,...data},update:data});
  }else {
    try{p=await saveProfileAppearance(i.user.id,i.guildId,action,i.values?.[0]);}
    catch(error){return i.followUp({content:error.message,flags:PRIVATE});}
  }
  return i.editReply(buildProfileStudioPayload(i.user.id,p,await ownedDecor(i.user.id)));
}
