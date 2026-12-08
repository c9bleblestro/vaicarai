import { randomBytes } from 'node:crypto';
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SectionBuilder, ThumbnailBuilder, StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, MessageFlags, escapeMarkdown } from 'discord.js';
import { config, link, action, buildActivity } from './rpcBeta.js';

const PRIVATE=MessageFlags.Ephemeral;
const V2=MessageFlags.IsComponentsV2;
const mentions={parse:[],repliedUser:false};
const ttl=20*60*1000;
const sessions=new Map();
const types={0:'Jogando',2:'Ouvindo',3:'Assistindo',5:'Competindo'};
const initial=()=>({name:'',type:0,details:'',state:'',image:'',clock:true});
function model(p){return {...initial(),...(p||{})};}
function sanitize(s){return escapeMarkdown(String(s??'').replace(/[\r\n]+/g,' ').trim());}
function text(s){return new TextDisplayBuilder().setContent(s);}
const row=(...parts)=>new ActionRowBuilder().addComponents(...parts);
function id(s,op){return 'rpcstudio:'+s.owner+':'+s.nonce+':'+op;}
function button(s,op,label,style=ButtonStyle.Secondary,disabled=false){
  return new ButtonBuilder().setCustomId(id(s,op)).setLabel(label).setStyle(style).setDisabled(disabled);
}
function prune(now=Date.now()){
  for(const [key,s] of sessions)if(s.expires<=now&&!s.busy)sessions.delete(key);
}
function sync(s,record,replace=false){
  s.connected=!!record?.credentials;
  s.active=!!record?.enabled;
  s.error=record?.last_error||'';
  s.saved=!!record?.activity;
  if(replace){s.draft=model(record?.activity);s.dirty=false;}
}
function settings(s){const p=s.draft;return {name:p.name.trim(),type:p.type,details:p.details.trim(),state:p.state.trim(),image:p.image.trim(),clock:!!p.clock};}
function valid(s){try{buildActivity({id:'0'},settings(s));return true;}catch{return false;}}
export function buildRpcPanel(s){
  const p=s.draft;
  const ready=valid(s);
  const frozen=s.active;
  const c=new ContainerBuilder();
  c.addTextDisplayComponents(text('## ✦ GAMESTANCY / RPC\n-# ESTÚDIO DE ATIVIDADE · BETA'));
  c.addSeparatorComponents(new SeparatorBuilder());
  c.addTextDisplayComponents(text('**Conta**  '+(s.available?(s.connected?'🟢 Vinculada':'⚪ Não vinculada'):'⚪ Beta fechado')+'　 **RPC**  '+(s.active?'🟢 Renovação ativa':'⚪ Inativo')));
  if(s.notice)c.addTextDisplayComponents(text('-# '+sanitize(s.notice)));
  if(s.error)c.addTextDisplayComponents(text('-# Última falha: '+sanitize(s.error)));
  c.addSeparatorComponents(new SeparatorBuilder());
  const preview=['-# PRÉVIA • '+types[p.type].toUpperCase(),'**'+(sanitize(p.name)||'Nome da atividade')+'**',sanitize(p.details)||'-# Primeira linha de detalhes',sanitize(p.state)||'-# Segunda linha de detalhes',p.clock?'◷ Cronômetro ligado':'-# Sem cronômetro',p.image?' -# Imagem: '+sanitize(p.image):'-# Nenhuma imagem configurada'].join('\n');
  c.addSectionComponents(new SectionBuilder().addTextDisplayComponents(text(preview)).setThumbnailAccessory(new ThumbnailBuilder().setURL(s.avatar)));
  c.addSeparatorComponents(new SeparatorBuilder());
  c.addTextDisplayComponents(text('**Personalização** · '+(s.dirty?'Alterações não salvas':s.saved?'Modelo salvo':'Novo modelo')+'\n-# '+(frozen?'Desative o RPC para editar.':'Escolha o tipo, edite os campos e salve quando terminar.')));
  const select=new StringSelectMenuBuilder().setCustomId(id(s,'type')).setPlaceholder('Tipo de atividade').setDisabled(frozen).addOptions(Object.entries(types).map(([value,label])=>({label,value,default:Number(value)===p.type})));
  c.addActionRowComponents(row(select));
  c.addActionRowComponents(row(button(s,'text','Nome e textos',ButtonStyle.Secondary,frozen),button(s,'image','Imagem',ButtonStyle.Secondary,frozen),button(s,'clock',p.clock?'Cronômetro: sim':'Cronômetro: não',ButtonStyle.Secondary,frozen)));
  c.addActionRowComponents(row(button(s,'save','Salvar',ButtonStyle.Primary,!s.available||frozen||!ready||!s.dirty),button(s,s.active?'stop':'start',s.active?'Desativar':'Ativar RPC',s.active?ButtonStyle.Danger:ButtonStyle.Success,!s.available||(!s.active&&(!s.connected||!ready)))));
  c.addSeparatorComponents(new SeparatorBuilder());
  if(s.confirm){
    c.addTextDisplayComponents(text('**Desvincular a conta?**\n-# Isso revoga a autorização e exclui seu modelo salvo.'));
    c.addActionRowComponents(row(button(s,'unlink','Confirmar',ButtonStyle.Danger),button(s,'cancel','Cancelar')));
  }else{
    c.addActionRowComponents(row(button(s,s.connected?'confirm':'link',s.connected?'Desvincular':'Vincular Discord',ButtonStyle.Secondary,!s.available),button(s,'refresh','Atualizar'),button(s,'local','Modo local')));
  }
  if(!s.available)c.addTextDisplayComponents(text('-# Você pode experimentar o editor. Salvar e publicar dependem da liberação do beta.'));
  return {components:[c],flags:V2,allowedMentions:mentions};
}
function input(key,label,value,placeholder,required=false){
  const field=new TextInputBuilder().setCustomId(key).setLabel(label).setStyle(TextInputStyle.Short).setRequired(required).setMaxLength(128).setPlaceholder(placeholder);
  if(value)field.setValue(value.slice(0,128));
  return row(field);
}
export function buildRpcModal(s,op){
  const p=s.draft;
  const m=new ModalBuilder().setCustomId(id(s,op==='text'?'text_submit':'image_submit')).setTitle(op==='text'?'Identidade da atividade':'Imagem da atividade');
  if(op==='text')m.addComponents(input('name','Nome da atividade',p.name,'Ex.: GAMESTANCY',true),input('details','Detalhes · primeira linha',p.details,'Ex.: Explorando novos mundos'),input('state','Estado · segunda linha',p.state,'Ex.: No servidor Substancy'));
  else m.addComponents(input('image','Chave da imagem cadastrada',p.image,'Ex.: logo_gamestancy'));
  return m;
}
function friendly(e){
  const allowed=['Vincule sua conta primeiro.','Vincule a conta e configure sua atividade primeiro.','Conta já vinculada. Desvincule antes de conectar novamente.','Atividade inválida.','Texto muito longo.','Use uma chave de imagem cadastrada na aplicação Discord.','Desative a atividade antes de editar o modelo.'];
  if(allowed.includes(e?.message))return e.message;
  return e?.status?'Discord recusou a operação (HTTP '+e.status+'). Confira sua autorização.':'Não foi possível concluir. Tente atualizar o painel.';
}
export async function openRpcPanel(i,instructions){
  await i.deferReply({flags:PRIVATE});
  prune();
  if(sessions.size>=1000&&!sessions.has(i.user.id))return i.editReply('O estúdio está ocupado. Tente novamente mais tarde.');
  const c=config();
  const s={owner:i.user.id,nonce:randomBytes(8).toString('hex'),expires:Date.now()+ttl,avatar:i.user.displayAvatarURL({extension:'png',size:128}),instructions,available:!!c?.users.has(i.user.id),draft:initial(),dirty:false,connected:false,active:false,saved:false,confirm:false,notice:'',busy:false,error:''};
  if(s.available){
    try{sync(s,await action(c,s.owner,'painel'),true);}
    catch{ s.available=false;s.notice='Não foi possível consultar os dados do RPC.';}
  }
  sessions.set(s.owner,s);
  return i.editReply(buildRpcPanel(s));
}
export async function handleRpcPanel(i){
  prune();
  const [,owner,nonce,op]=i.customId.split(':');
  if(owner!==i.user.id)return i.reply({content:'Este painel é privado.',flags:PRIVATE});
  const s=sessions.get(owner);
  if(!s||s.nonce!==nonce)return i.reply({content:'Painel expirado. Abra /rpc novamente.',flags:PRIVATE});
  if(s.busy)return i.reply({content:'Já existe uma operação em andamento neste painel.',flags:PRIVATE});
  s.expires=Date.now()+ttl;
  if(op==='local'&&i.isButton())return i.reply({content:s.instructions,flags:PRIVATE,allowedMentions:mentions});
  if(['text','image'].includes(op)&&i.isButton()){
    if(s.active)return i.reply({content:'Desative a atividade antes de editar.',flags:PRIVATE});
    return i.showModal(buildRpcModal(s,op));
  }
  const modal=i.isModalSubmit();
  if(modal&&!i.isFromMessage())return i.reply({content:'Abra /rpc e tente novamente.',flags:PRIVATE});
  const allowedOp=(modal&&['text_submit','image_submit'].includes(op))||(i.isStringSelectMenu()&&op==='type')||(i.isButton()&&['clock','save','start','stop','link','confirm','cancel','unlink','refresh'].includes(op));
  if(!allowedOp)return i.reply({content:'Ação inválida.',flags:PRIVATE});
  s.busy=true;
  try{
    await i.deferUpdate();
    s.notice='';
    const c=config();
    s.available=!!c?.users.has(owner);
    if(['text_submit','image_submit','type','clock'].includes(op)){
      if(s.active)throw Error('Desative a atividade antes de editar o modelo.');
      if(op==='text_submit'){
        const name=i.fields.getTextInputValue('name').trim();
        if(!name)throw Error('Atividade inválida.');
        s.draft={...s.draft,name,details:i.fields.getTextInputValue('details').trim(),state:i.fields.getTextInputValue('state').trim()};
      }
      if(op==='image_submit'){
        const image=i.fields.getTextInputValue('image').trim();
        if(image&&!/^[a-zA-Z0-9_-]{1,128}$/.test(image))throw Error('Use uma chave de imagem cadastrada na aplicação Discord.');
        s.draft.image=image;
      }
      if(op==='type'){
        const type=Number(i.values[0]);
        if(!Object.hasOwn(types,type))throw Error('Atividade inválida.');
        s.draft.type=type;
      }
      if(op==='clock')s.draft.clock=!s.draft.clock;
      s.dirty=true;s.confirm=false;
    }else if(op==='refresh'){
      if(s.available)sync(s,await action(c,owner,'painel'),!s.dirty);
      s.confirm=false;s.notice='Painel atualizado.';
    }else if(op==='cancel'){s.confirm=false;}
    else {
      if(!s.available){s.notice='Beta ainda não liberado.';}
      else if(op==='link'){
        const url=await link(c,owner);
        await i.followUp({content:'Autorize apenas se concordar com as permissões do Discord. O escopo Social SDK também permite acesso a amizades, que este módulo não utiliza. Não compartilhe o link. Após autorizar, clique em Atualizar no painel.',components:[row(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Autorizar no Discord').setURL(url))],flags:PRIVATE,allowedMentions:mentions});
        s.notice='Autorização solicitada. Atualize após concluir.';
      }else if(op==='confirm'){s.confirm=true;}
      else if(op==='unlink'){
        if(!s.confirm)throw Error('Confirmação necessária.');
        s.notice=await action(c,owner,'desvincular');sync(s,null,true);s.confirm=false;
      }else if(op==='save'){
        if(!valid(s))throw Error('Atividade inválida.');
        await action(c,owner,'configurar',settings(s));
        sync(s,await action(c,owner,'painel'),true);s.notice='Modelo salvo.';
      }else if(op==='start'){
        const record=await action(c,owner,'painel');
        sync(s,record);
        if(!s.connected)throw Error('Vincule sua conta primeiro.');
        if(s.active){s.notice='A renovação já está ativa.';}
        else{
          if(!valid(s))throw Error('Atividade inválida.');
          if(s.dirty||!s.saved){await action(c,owner,'configurar',settings(s));sync(s,await action(c,owner,'painel'),true);}
          s.notice=await action(c,owner,'ativar');sync(s,await action(c,owner,'painel'),true);
        }
      }else if(op==='stop'){
        s.notice=await action(c,owner,'desativar');sync(s,await action(c,owner,'painel'),true);
      }
    }
    return await i.editReply(buildRpcPanel(s));
  }catch(e){
    s.notice=friendly(e);
    if(i.deferred){try{return await i.editReply(buildRpcPanel(s));}catch{return;}}
    if(!i.replied)return i.reply({content:s.notice,flags:PRIVATE});
  }finally{s.busy=false;}
}
