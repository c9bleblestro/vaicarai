import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelSelectMenuBuilder, ChannelType,
  ContainerBuilder, MediaGalleryBuilder, MediaGalleryItemBuilder, MessageFlags, ModalBuilder, FileUploadBuilder, LabelBuilder,
  PermissionFlagsBits as P, RoleSelectMenuBuilder, SectionBuilder, SeparatorBuilder,
  StringSelectMenuBuilder, TextDisplayBuilder, TextInputBuilder, TextInputStyle, ThumbnailBuilder,
  escapeMarkdown,
} from 'discord.js';
import { MODES, usesTag, usesStatus, configurationIssue, validImage } from './promotionCore.js';
import { adminAction, getPanel, getPanelMedia, savePanel, checkMember, hasPresence, roleIssue } from './promotionService.js';

const prefix='promo:';
const styles={primary:ButtonStyle.Primary,secondary:ButtonStyle.Secondary,success:ButtonStyle.Success};
const styleNames={primary:'Azul',secondary:'Cinza',success:'Verde'};
const noPing={parse:[]};
const text=s=>new TextDisplayBuilder().setContent(s);
const row=(...components)=>new ActionRowBuilder().addComponents(...components);
const line=c=>c.addSeparatorComponents(new SeparatorBuilder().setDivider(true));
const add=(c,...components)=>c.addActionRowComponents(row(...components));
const button=(id,label,style=ButtonStyle.Secondary,disabled=false)=>{const b=new ButtonBuilder().setCustomId(prefix+id).setStyle(style).setDisabled(disabled);if(label)b.setLabel(label);else b.setEmoji(({verify:'🖼️',help:'❔',leave:'✖️'}[id]??'•'));return b;};
const color=s=>/^#[0-9a-f]{6}$/i.test(s)?parseInt(s.slice(1),16):null;
const container=s=>{const c=new ContainerBuilder(),v=color(s);if(v!==null)c.setAccentColor(v);return c;};
const payload=c=>({flags:MessageFlags.IsComponentsV2,components:[c],allowedMentions:noPing});
const safe=s=>escapeMarkdown(String(s??'')).replace(/@/g,'@\u200b');
// User-authored panel copy supports Discord Markdown; only neutralize pings.
const formatted=s=>String(s??'').replace(/@/g,'@\u200b');
const phrase=s=>'**'+safe(s)+'**';
const roleMention=id=>id?'<@&'+id+'>':'*Não configurado*';
const channelMention=id=>id?'<#'+id+'>':'*Não selecionado*';
const banner=(c,url)=>{if(url)c.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(url)));};
const replyPrivate=(i,content)=>i.reply({content,flags:MessageFlags.Ephemeral,allowedMentions:noPing});
export const isPromotionAdmin=i=>!!i.guildId&&!!i.memberPermissions?.has(P.Administrator);

function requirementLines(cfg,guild){
  const lines=[];
  if(usesTag(cfg.mode))lines.push('**TAG do servidor**\n'+(cfg.tag?phrase(cfg.tag)+' · ':'')+(cfg.targetGuildId&&cfg.targetGuildId!==guild.id?'[Servidor da TAG](https://discord.com/channels/'+cfg.targetGuildId+')':'Use a TAG deste servidor no perfil.'));
  if(usesStatus(cfg.mode))lines.push('**Status personalizado**\n'+(cfg.statusText?phrase(cfg.statusText):'*Texto ainda não definido*'));
  return lines.join('\n\n');
}
export function publicPromotionPanel(guild,cfg,{preview=false,retired=false,media=null}={}){
  const files=[];
  cfg={...cfg};
  for(const kind of ['banner','thumbnail'])if(media?.[kind+'Bytes']&&media?.[kind+'Name']){
    const name=media[kind+'Name'];files.push({attachment:Buffer.from(media[kind+'Bytes']),name});cfg[kind]='attachment://'+name;
  }
  const c=container(cfg.color);
  if(cfg.bannerPosition==='top')banner(c,cfg.banner);
  const heading=[cfg.title&&('## '+formatted(cfg.title)),cfg.description&&formatted(cfg.description)].filter(Boolean).join('\n');
  if(heading){const head=text(heading);if(cfg.thumbnail)c.addSectionComponents(new SectionBuilder().addTextDisplayComponents(head).setThumbnailAccessory(new ThumbnailBuilder().setURL(cfg.thumbnail)));else c.addTextDisplayComponents(head);}
  else if(cfg.thumbnail)c.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(cfg.thumbnail)));
  if(cfg.bannerPosition==='bottom')banner(c,cfg.banner);
  const rules=requirementLines(cfg,guild);
  c.addTextDisplayComponents(text('**Recompensa**\n'+roleMention(cfg.roleId)+(rules?'\n\n**'+(cfg.mode==='both'?'Cumpra os dois requisitos':cfg.mode==='either'?'Cumpra um dos requisitos':MODES[cfg.mode]??'Requisitos')+'**\n'+rules:'')));
  line(c);
  if(retired)c.addTextDisplayComponents(text('Este painel foi substituído. Procure a mensagem atual do servidor.'));
  else if(!cfg.enabled)c.addTextDisplayComponents(text('**Sistema pausado** · A verificação está temporariamente indisponível.'));
  add(c,button('verify',cfg.verifyLabel,styles[cfg.verifyStyle]??ButtonStyle.Primary,preview||retired||!cfg.enabled),button('help',cfg.helpLabel,ButtonStyle.Secondary,preview||retired),button('leave',cfg.leaveLabel,ButtonStyle.Secondary,preview||retired));
  if(cfg.footer)c.addTextDisplayComponents(text('-# '+formatted(cfg.footer.replace(/\n/g,' '))));
  return {...payload(c),...(files.length?{files}:{})};
}
export function adminPromotionPanel(guild,record,note=''){
  const cfg=record.settings,c=container(cfg.color),presence=hasPresence(guild.client);
  c.addTextDisplayComponents(text('## Divulgação • Configuração\n'+(cfg.enabled?'🟢 **Ativo**':'⚪ **Pausado**')+' · '+(presence?'Status disponível':'Status indisponível')+'\n-# Selecione os requisitos e personalize a mensagem fixa.'));
  if(note)c.addTextDisplayComponents(text(note));
  const issue=configurationIssue(cfg,presence);
  if(issue)c.addTextDisplayComponents(text('⚠️ '+issue));
  line(c);
  c.addTextDisplayComponents(text('**Recompensa** '+roleMention(cfg.roleId)+'\n**Canal de publicação** '+channelMention(record.targetChannelId)+'\n**Painel publicado** '+(record.messageId?'[Abrir mensagem](https://discord.com/channels/'+guild.id+'/'+record.channelId+'/'+record.messageId+')':'Ainda não publicado')));
  add(c,new RoleSelectMenuBuilder().setCustomId(prefix+'role').setPlaceholder('Selecionar cargo de recompensa').setMaxValues(1));
  add(c,new ChannelSelectMenuBuilder().setCustomId(prefix+'channel').setPlaceholder('Selecionar canal do painel').setChannelTypes(ChannelType.GuildText,ChannelType.GuildAnnouncement).setMaxValues(1));
  line(c);
  const modes=new StringSelectMenuBuilder().setCustomId(prefix+'mode').setPlaceholder('Modo de verificação').addOptions(Object.entries(MODES).map(([value,label])=>({value,label,default:cfg.mode===value})));
  c.addTextDisplayComponents(text('**Regras**\n'+requirementLines(cfg,guild)));
  add(c,modes);
  add(c,button('rules','Editar requisitos',ButtonStyle.Primary),button('appearance','Textos e cor'),button('media','URLs de imagens'),button('upload','Anexar imagens'),button('buttons','Botões'));
  line(c);
  add(c,button('preview','Prévia'),button('publish',record.messageId?'Publicar / atualizar':'Publicar painel',ButtonStyle.Primary),button('toggle',cfg.enabled?'Pausar':'Ativar',cfg.enabled?ButtonStyle.Danger:ButtonStyle.Success));
  c.addTextDisplayComponents(text('-# O bot monitora apenas quem verificar o perfil. Configure as permissões de imagem ou a exceção anti-link no cargo escolhido. Pausar mantém as concessões.'));
  return payload(c);
}
const input=(id,label,value,max,{optional=false,paragraph=false,placeholder}={})=>{
  const field=new TextInputBuilder().setCustomId(id).setLabel(label).setMaxLength(max).setRequired(!optional).setStyle(paragraph?TextInputStyle.Paragraph:TextInputStyle.Short);
  if(value)field.setValue(String(value));if(placeholder)field.setPlaceholder(placeholder);
  return row(field);
};
function buildModal(action,cfg){
  let fields,title;
  if(action==='rules'){
    title='Requisitos de divulgação';
    fields=[input('tag','TAG exata (opcional)',cfg.tag,16,{optional:true}),input('guild','ID da TAG (vazio = este servidor)',cfg.targetGuildId,20,{optional:true}),input('status','Texto ou convite do status',cfg.statusText,128,{optional:true,placeholder:'discord.gg/seuconvite'})];
  }else if(action==='appearance'){
    title='Aparência do painel';
    fields=[input('title','Título (opcional)',cfg.title,100,{optional:true}),input('description','Texto principal (opcional)',cfg.description,1200,{optional:true,paragraph:true}),input('footer','Rodapé (opcional)',cfg.footer,250,{optional:true}),input('color','Cor hexadecimal (vazio = sem cor)',cfg.color,7,{optional:true,placeholder:'#252A34'})];
  }else if(action==='upload'){
    const upload=(id,label)=>new LabelBuilder().setLabel(label).setDescription('PNG, JPG, GIF ou WebP • até 3 MB').setFileUploadComponent(new FileUploadBuilder().setCustomId(id).setMinValues(0).setMaxValues(1).setRequired(false));
    return new ModalBuilder().setCustomId(prefix+'modal:upload').setTitle('Enviar imagens do painel').addLabelComponents(upload('banner','Banner'),upload('thumbnail','Miniatura'));
  }else if(action==='media'){
    title='Imagens do painel';
    fields=[input('banner','URL do banner (vazio = remover)',cfg.banner,500,{optional:true}),input('thumbnail','URL miniatura (vazio = remover)',cfg.thumbnail,500,{optional:true}),input('position','Posição do banner: top ou bottom',cfg.bannerPosition,6)];
  }else {
    title='Personalizar botões';
    fields=[input('verify','Texto do botão de verificação',cfg.verifyLabel,60),input('help','Texto do botão de ajuda',cfg.helpLabel,60),input('leave','Texto do botão de saída',cfg.leaveLabel,60),input('style','Cor: azul, cinza ou verde',styleNames[cfg.verifyStyle]??'Azul',12)];
  }
  return new ModalBuilder().setTitle(title).setCustomId(prefix+'modal:'+action).addComponents(...fields);
}
function modalPatch(i,action){
  const v=k=>i.fields.getTextInputValue(k).trim();
  if(action==='rules'){
    const tag=v('tag'),targetGuildId=v('guild'),statusText=v('status');
    if([...tag].length>4)throw Error('A TAG pode ter até 4 caracteres.');
    if(targetGuildId&&!/^\d{17,20}$/.test(targetGuildId))throw Error('O ID da TAG deve ser o ID do servidor, ou vazio.');
    if(/discord(?:app)?\.(?:gg|com)\//i.test(statusText)&&! /^(?:https?:\/\/)?(?:www\.)?(?:discord\.gg\/|discord(?:app)?\.com\/invite\/)[A-Za-z0-9_-]+\/?$/i.test(statusText))throw Error('Informe o convite completo sem parâmetros, ou um texto sem URL do Discord.');
    return {tag,targetGuildId,statusText};
  }
  if(action==='appearance'){
    const title=v('title'),description=v('description'),footer=v('footer'),color=v('color');
    if(color&&!/^#[0-9a-f]{6}$/i.test(color))throw Error('Informe uma cor hexadecimal válida (#252A34) ou deixe vazio para remover a cor lateral.');
    return {title,description,footer,color};
  }
  if(action==='media'){
    const banner=v('banner'),thumbnail=v('thumbnail'),bannerPosition=v('position').toLowerCase();
    if(!validImage(banner)||!validImage(thumbnail)||!['top','bottom'].includes(bannerPosition))throw Error('Use URLs HTTPS válidas e posição top ou bottom.');
    return {banner,thumbnail,bannerPosition};
  }
  if(action==='buttons'){
    const verifyLabel=v('verify'),helpLabel=v('help'),leaveLabel=v('leave');
    const verifyStyle=Object.keys(styleNames).find(k=>styleNames[k].toLowerCase()===v('style').toLowerCase());
    if(!verifyStyle)throw Error('Escolha azul, cinza ou verde para o estilo dos botões. Os textos podem ficar vazios.');
    return {verifyLabel,helpLabel,leaveLabel,verifyStyle};
  }
  throw Error('Configuração inválida.');
}


const imageTypes={'image/png':'png','image/jpeg':'jpg','image/gif':'gif','image/webp':'webp'};
export async function uploadedMedia(i){
  const fields={},patch={};
  for(const kind of ['banner','thumbnail']){
    const a=i.fields.getUploadedFiles(kind,false)?.first();
    if(!a)continue;
    const ext=imageTypes[a.contentType?.split(';')[0]];
    const url=new URL(a.url);
    const max=3*1024*1024;
    if(!ext||!a.size||a.size>max||url.protocol!=='https:'||!['cdn.discordapp.com','media.discordapp.net'].includes(url.hostname)||!url.pathname.startsWith('/attachments/'))throw Error('Envie um PNG, JPG, GIF ou WebP de até 3 MB.');
    const res=await fetch(url,{signal:AbortSignal.timeout(12000),redirect:'error'});
    if(!res.ok||!res.body)throw Error('Não foi possível baixar a imagem anexada.');
    const reader=res.body.getReader(),chunks=[];let size=0;
    for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max){await reader.cancel();throw Error('O arquivo excede 3 MB.');}chunks.push(value);}
    const bytes=Buffer.concat(chunks);
    const valid=ext==='png'?bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):ext==='jpg'?bytes[0]===255&&bytes[1]===216:ext==='gif'?['GIF87a','GIF89a'].includes(bytes.subarray(0,6).toString()):bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP';
    if(!valid)throw Error('O conteúdo não corresponde ao formato da imagem.');
    fields[kind+'Bytes']=bytes;fields[kind+'Name']='divulgacao-'+kind+'.'+ext;patch[kind]='';
  }
  if(!Object.keys(fields).length)throw Error('Anexe pelo menos uma imagem.');
  return {fields,patch};
}
async function publishedPayload(guild,cfg,options={}){
  const media=await getPanelMedia(guild.id);
  return publicPromotionPanel(guild,cfg,{...options,media});
}

async function fetchPanel(guild,cid,mid){
  if(!cid||!mid)return null;
  try{
    const ch=guild.channels.cache.get(cid)??await guild.channels.fetch(cid);
    if(!ch?.isTextBased())return null;
    const m=await ch.messages.fetch(mid);return m.author.id===guild.client.user.id?m:null;
  }
  catch(e){if([10003,10008].includes(Number(e.code)))return null;throw e;}
}
async function updatePublished(guild,record){
  if(!record.messageId)return '';
  try{
    const msg=await fetchPanel(guild,record.channelId,record.messageId);
    if(!msg)return '⚠️ A mensagem anterior não existe mais. Publique novamente.';
    await msg.edit({...await publishedPayload(guild,record.settings),attachments:[]});
    return '';
  }catch{return '⚠️ Configuração salva, mas não consegui atualizar a mensagem pública. Use Publicar / atualizar.';}
}
async function publish(guild,record){
  const id=record.targetChannelId;
  if(!id)throw Error('Selecione o canal do painel.');
  const cfg=record.settings,issue=roleIssue(guild,guild.roles.cache.get(cfg.roleId));
  if(issue)throw Error(issue);
  const setup=configurationIssue(cfg,hasPresence(guild.client));
  if(setup)throw Error(setup);
  const ch=guild.channels.cache.get(id)??await guild.channels.fetch(id);
  if(!ch||ch.guildId!==guild.id||![ChannelType.GuildText,ChannelType.GuildAnnouncement].includes(ch.type))throw Error('Escolha um canal de texto do servidor.');
  const p=ch.permissionsFor(guild.members.me);
  if(!p?.has([P.ViewChannel,P.SendMessages,P.ReadMessageHistory]))throw Error('O bot precisa visualizar, enviar e ler o histórico nesse canal.');
  const old=await fetchPanel(guild,record.channelId,record.messageId);
  let msg=old?.channelId===id?old:null;
  if(msg)await msg.edit({...await publishedPayload(guild,cfg),attachments:[]});
  else {
    msg=await ch.send(await publishedPayload(guild,cfg));
    try{await savePanel(guild.id,{}, {channelId:id,messageId:msg.id});}
    catch(e){await msg.delete().catch(()=>{});throw e;}
    if(old){
      await old.edit({...await publishedPayload(guild,cfg,{retired:true}),attachments:[]}).catch(()=>{});
      await old.unpin().catch(()=>{});
      await old.delete().catch(()=>{});
    }
  }
  const pinned=msg.pinned||await msg.pin().then(()=>true,()=>false);
  return pinned?'✅ Painel publicado e fixado.':'⚠️ Painel publicado, mas não foi possível fixar a mensagem. Confira a permissão Fixar Mensagens / Gerenciar Mensagens.';
}
function help(cfg,guild){
  const instructions=[];
  if(usesTag(cfg.mode))instructions.push('**TAG:** abra seu perfil do Discord → TAG do servidor → escolha '+(cfg.tag?phrase(cfg.tag):'a TAG indicada no painel')+'. Deixe-a visível.');
  if(usesStatus(cfg.mode))instructions.push('**Status:** abra a área de status personalizado e adicione '+phrase(cfg.statusText||'o texto configurado')+'. Não fique invisível durante a primeira verificação.');
  return '## Como participar\n'+instructions.join('\n\n')+'\n\nClique em **'+safe(cfg.verifyLabel)+'** após configurar. O bot passa a verificar os critérios automaticamente. Se o Discord ocultar seu status por estar offline/invisível, não retiramos o cargo por falta de informação. Você pode sair do sistema pelo botão do painel.';
}
const signal=v=>v===true?'✅ Confirmado':v===false?'❌ Não encontrado':'⏳ Indisponível';
function resultText(r,cfg){
  const notes={
    granted:'✅ Cargo liberado! A verificação automática já está ativa.',
    already:'✅ Perfil aprovado! Você já possui a recompensa.',
    failed:'❌ Seu perfil ainda não cumpre os requisitos. Ajuste o perfil; continuaremos verificando automaticamente.',
    unknown:'⏳ Não foi possível confirmar todos os requisitos. Se o status estiver oculto, fique online e tente novamente. Não retiramos cargos com base em dados desconhecidos.',
    paused:'O sistema está pausado ou ainda não foi configurado.',
    changed:'A configuração mudou durante a verificação. Tente novamente.',
    role_error:'Não foi possível gerenciar a recompensa. Avise a administração.',
    left:'Você saiu da verificação automática. Apenas cargos concedidos por este sistema foram removidos.',
    not_enrolled:'Não foi possível inscrever este perfil.',
  };
  const lines=[];
  if('tag'in r&&usesTag(cfg.mode))lines.push('TAG: '+signal(r.tag));
  if('status'in r&&usesStatus(cfg.mode))lines.push('Status: '+signal(r.status));
  return (notes[r.outcome]??'Não foi possível verificar agora.')+(lines.length?'\n\n'+lines.join('\n'):'');
}
export async function openPromotionAdmin(i){
  if(!isPromotionAdmin(i))return replyPrivate(i,'Apenas administradores podem configurar este painel.');
  await i.deferReply({flags:MessageFlags.Ephemeral});
  return i.editReply(adminPromotionPanel(i.guild,await getPanel(i.guildId)));
}
export async function handlePromotionInteraction(i){
  if(!i.guildId)return replyPrivate(i,'Use este painel em um servidor.');
  const action=i.customId.slice(prefix.length);
  const isPublic=['verify','help','leave'].includes(action);
  if(isPublic){
    await i.deferReply({flags:MessageFlags.Ephemeral});
    try{
      const record=await getPanel(i.guildId);
      if(i.message?.id!==record.messageId||i.channelId!==record.channelId)return i.editReply('Este painel foi substituído ou ainda não foi publicado.');
      if(action==='help')return i.editReply({content:help(record.settings,i.guild),allowedMentions:noPing});
      const result=await checkMember(i.guild,i.user.id,action==='leave'?{leave:true}:{join:true,refreshPresence:true});
      return i.editReply({content:resultText(result,record.settings),allowedMentions:noPing});
    }catch(e){console.warn('[PROMOTION VERIFY]',e?.code??e?.name);return i.editReply('Não foi possível concluir a verificação. Confira o cargo e tente novamente.');}
  }
  if(!isPromotionAdmin(i))return replyPrivate(i,'Apenas administradores podem configurar este painel.');
  if(['rules','appearance','media','upload','buttons'].includes(action)&&i.isButton()){
    return i.showModal(buildModal(action,(await getPanel(i.guildId)).settings));
  }
  if(action==='preview'){
    await i.deferReply({flags:MessageFlags.Ephemeral});
    const record=await getPanel(i.guildId);
    return i.editReply(await publishedPayload(i.guild,record.settings,{preview:true}));
  }
  await i.deferUpdate();
  return adminAction(i.guildId,async()=>{
    let record=await getPanel(i.guildId),note='';
    try{
      if(action==='publish')note=await publish(i.guild,record);
      else{
        let patch={},fields={};
        if(action==='role'){
          const role=i.guild.roles.cache.get(i.values[0])??await i.guild.roles.fetch(i.values[0]);
          const issue=roleIssue(i.guild,role);if(issue)throw Error(issue);
          if(i.guild.ownerId!==i.user.id && i.member?.roles?.highest?.comparePositionTo(role)<=0)throw Error('Escolha um cargo abaixo do seu próprio cargo.');
          patch.roleId=role.id;
        }else if(action==='channel'){
          const ch=i.guild.channels.cache.get(i.values[0])??await i.guild.channels.fetch(i.values[0]);
          if(!ch||ch.guildId!==i.guildId||![ChannelType.GuildText,ChannelType.GuildAnnouncement].includes(ch.type))throw Error('Escolha um canal de texto.');
          fields.targetChannelId=ch.id;
        }else if(action==='mode'){
          if(!Object.hasOwn(MODES,i.values[0]))throw Error('Modo inválido.');
          patch.mode=i.values[0];
        }else if(action==='toggle'){
          patch.enabled=!record.settings.enabled;
          if(patch.enabled){
            const issue=configurationIssue(record.settings,hasPresence(i.client))||roleIssue(i.guild,i.guild.roles.cache.get(record.settings.roleId));
            if(issue)throw Error(issue);
          }
        }else if(action==='modal:upload'&&i.isModalSubmit()){({fields,patch}=await uploadedMedia(i));}
        else if(action.startsWith('modal:')&&i.isModalSubmit()){
          patch=modalPatch(i,action.slice(6));
          if(action==='modal:media')fields={bannerBytes:null,bannerName:null,thumbnailBytes:null,thumbnailName:null};
        }
        else throw Error('Controle inválido.');
        // Edits that make the criteria incomplete pause safely rather than revoke access.
        const merged={...record.settings,...patch};
        if(merged.enabled&&configurationIssue(merged,hasPresence(i.client)))patch.enabled=false;
        record=await savePanel(i.guildId,patch,fields);
        note=await updatePublished(i.guild,record)||'✅ Alterações salvas.';
      }
      record=await getPanel(i.guildId);
    }catch(e){note='⚠️ '+String(e.message??'Não foi possível salvar.').slice(0,220);}
    return i.editReply(adminPromotionPanel(i.guild,record,note));
  });
}
