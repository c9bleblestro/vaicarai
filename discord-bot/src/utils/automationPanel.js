import {randomUUID} from 'node:crypto';
import {ContainerBuilder,TextDisplayBuilder,SeparatorBuilder,ActionRowBuilder,ButtonBuilder,ButtonStyle,StringSelectMenuBuilder,RoleSelectMenuBuilder,ChannelSelectMenuBuilder,ModalBuilder,TextInputBuilder,TextInputStyle,MessageFlags,PermissionFlagsBits as P} from 'discord.js';
import prisma from '../database/client.js';
import {NO_MENTIONS,makeDrafts,validRule,MAX_RULES,trim} from './staffAutomationCore.js';
import {validTarget} from './automationEngine.js';
const drafts=makeDrafts(),row=(...a)=>new ActionRowBuilder().addComponents(...a),btn=(id,label,style=ButtonStyle.Secondary)=>new ButtonBuilder().setCustomId('auto:'+id).setLabel(label).setStyle(style),txt=(c,t)=>c.addTextDisplayComponents(new TextDisplayBuilder().setContent(t)),add=(c,...a)=>c.addActionRowComponents(row(...a));
const payload=c=>({components:[c],flags:MessageFlags.IsComponentsV2,allowedMentions:NO_MENTIONS});
const title=r=>r.trigger==='join'?'Ao entrar no servidor':'Ao atingir nível '+r.threshold;
const action=r=>r.action==='role'?'Conceder <@&'+r.targetId+'>':'Enviar mensagem em <#'+r.targetId+'>';
const safe=s=>trim(s,100).replace(/[@]/g,'＠');
const owner=i=>i.guildId&&i.memberPermissions?.has(P.ManageGuild);
export function automationLauncher(){const c=new ContainerBuilder();txt(c,'## Automações\nCrie regras de entrada e progressão sem programação.');add(c,btn('open','Abrir central',ButtonStyle.Primary));return payload(c);}
export async function automationHome(guildId){
 const rules=await prisma.automationRule.findMany({where:{guildId},orderBy:{createdAt:'desc'},take:MAX_RULES});const c=new ContainerBuilder();txt(c,'## Automações · Substancy\n**'+rules.filter(r=>r.enabled).length+' ativas / '+rules.length+' cadastradas**\nEscolha quando uma ação deve acontecer e o que o bot deve fazer.');
 if(rules.length){txt(c,rules.slice(0,8).map(r=>(r.enabled?'🟢':'⚪')+' **'+safe(r.name)+'** — '+title(r)+' → '+action(r)).join('\n')+(rules.length>8?'\n-# Selecione uma regra para ver as demais.':''));add(c,new StringSelectMenuBuilder().setCustomId('auto:manage').setPlaceholder('Gerenciar uma automação').addOptions(rules.map(r=>({label:trim(r.name,100),value:r.id,description:trim((r.enabled?'Ativa · ':'Pausada · ')+title(r),100)}))));}else txt(c,'Nenhuma regra criada.');
 add(c,btn('new','Criar automação',ButtonStyle.Primary).setDisabled(rules.length>=MAX_RULES),btn('runs','Execuções recentes'),btn('open','Atualizar'));return c;
}
function wizard(d,token){
 const c=new ContainerBuilder();txt(c,'## Criar automação\n-# CONFIGURAÇÃO  •  GATILHO → AÇÃO → DESTINO\n**Nome:** '+(safe(d.name)||'Sem nome')+'\n**Gatilho:** '+(d.trigger?title(d):'Selecione abaixo')+'\n**Ação:** '+(d.action?(d.targetId?action(d):d.action==='role'?'Conceder cargo':'Enviar mensagem'):'Selecione abaixo'));
 add(c,new StringSelectMenuBuilder().setCustomId('auto:trigger:'+token).setPlaceholder('Quando acontece?').addOptions([{label:'Membro entra no servidor',value:'join',default:d.trigger==='join'},{label:'Membro atinge um nível de conversa',value:'level',default:d.trigger==='level'}]));
 add(c,new StringSelectMenuBuilder().setCustomId('auto:action:'+token).setPlaceholder('O que fazer?').addOptions([{label:'Conceder cargo',value:'role',default:d.action==='role'},{label:'Enviar mensagem',value:'message',default:d.action==='message'}]));
 if(d.action==='role')add(c,new RoleSelectMenuBuilder().setCustomId('auto:target:'+token).setPlaceholder('Escolher cargo').setMaxValues(1));
 if(d.action==='message')add(c,new ChannelSelectMenuBuilder().setCustomId('auto:target:'+token).setChannelTypes(0,5).setPlaceholder('Escolher canal').setMaxValues(1));
 txt(c,'**Detalhes:** '+(d.trigger==='level'?'Nível '+(d.threshold??'não definido')+' · ':'')+(d.action==='message'?(d.message?safe(d.message):'Mensagem não definida'):'Cargo sem permissões administrativas.'));
 add(c,btn('details:'+token,'Editar detalhes'),btn('save:'+token,d.editId?'Salvar alterações':'Salvar e ativar',ButtonStyle.Success).setDisabled(!d.name||!validRule(d)),btn('open','Cancelar'));return c;
}
async function rulePanel(guildId,id,confirm=false){
 const r=await prisma.automationRule.findFirst({where:{guildId,id}});if(!r)throw Error('Regra não encontrada.');const c=new ContainerBuilder();txt(c,'## '+safe(r.name)+'\n'+(r.enabled?'🟢 Ativa':'⚪ Pausada')+'\n**Quando:** '+title(r)+'\n**Ação:** '+action(r)+(r.action==='message'?'\n**Mensagem:** '+trim(r.message,600):''));
 const runs=await prisma.automationRun.findMany({where:{guildId,ruleId:id},orderBy:{createdAt:'desc'},take:4});txt(c,'**Últimas execuções**\n'+(runs.map(x=>'<@'+x.userId+'> · '+x.status+' · '+safe(x.detail)).join('\n')||'Ainda não executada.'));
 if(confirm){txt(c,'Excluir esta regra? Os registros anteriores serão preservados.');add(c,btn('delete:'+id,'Confirmar exclusão',ButtonStyle.Danger),btn('rule:'+id,'Cancelar'));}
 else add(c,btn('toggle:'+id,r.enabled?'Pausar':'Ativar'),btn('edit:'+id,'Editar'),btn('confirm:'+id,'Excluir',ButtonStyle.Danger),btn('open','Voltar'));return c;
}
export async function handleAutomationInteraction(i){
 if(!owner(i))return i.reply({content:'Você precisa de Gerenciar Servidor.',flags:MessageFlags.Ephemeral});
 const [_,key,id]=i.customId.split(':');
 const d=id?drafts.get(id,i.guildId,i.user.id):null;
 if(key==='details'){
  if(!d)return i.reply({content:'Configuração expirada.',flags:MessageFlags.Ephemeral});
  const m=new ModalBuilder().setCustomId('auto:details_save:'+id).setTitle('Detalhes da automação');
  const name=new TextInputBuilder().setCustomId('name').setLabel('Nome da regra').setStyle(TextInputStyle.Short).setMaxLength(60).setRequired(true);if(d.name)name.setValue(d.name);m.addComponents(row(name));
  if(d.trigger==='level')m.addComponents(row(new TextInputBuilder().setCustomId('threshold').setLabel('Nível necessário (1 a 10000)').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(5).setValue(String(d.threshold??1))));
  if(d.action==='message'){const field=new TextInputBuilder().setCustomId('message').setLabel('Mensagem: {member}, {server}, {level}').setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(900);if(d.message)field.setValue(d.message);m.addComponents(row(field));}
  return i.showModal(m);
 }
 const publicLauncher=key==='open'&&!i.message?.flags?.has(MessageFlags.Ephemeral);
 if(publicLauncher)await i.deferReply({flags:MessageFlags.Ephemeral});else await i.deferUpdate();
 const fail=async text=>i.followUp({content:text,flags:MessageFlags.Ephemeral,allowedMentions:NO_MENTIONS});
 try{
  let c;
  if(key==='open')c=await automationHome(i.guildId);
  else if(key==='new'){const token=randomUUID().replaceAll('-','');const value={guildId:i.guildId,userId:i.user.id,threshold:1};drafts.set(token,value);c=wizard(value,token);}
  else if(key==='edit'){const r=await prisma.automationRule.findFirst({where:{guildId:i.guildId,id}});if(!r)return fail('Regra não encontrada.');const token=randomUUID().replaceAll('-','');const value={guildId:i.guildId,userId:i.user.id,editId:r.id,name:r.name,trigger:r.trigger,action:r.action,targetId:r.targetId,threshold:r.threshold??1,message:r.message??''};drafts.set(token,value);c=wizard(value,token);}
  else if(['trigger','action','target','details_save','save'].includes(key)){
   if(!d)return fail('Configuração expirada. Abra a central novamente.');
   if(key==='trigger'){if(!['join','level'].includes(i.values[0]))return fail('Gatilho inválido.');d.trigger=i.values[0];}
   if(key==='action'){if(!['role','message'].includes(i.values[0]))return fail('Ação inválida.');if(d.action!==i.values[0])d.targetId=null;d.action=i.values[0];}
   if(key==='target')d.targetId=i.values[0];
   if(key==='details_save'){d.name=trim(i.fields.getTextInputValue('name'),60);if(d.trigger==='level')d.threshold=Number(i.fields.getTextInputValue('threshold'));if(d.action==='message')d.message=trim(i.fields.getTextInputValue('message'),900);}
   if(key==='save'){
    if(!d.name||!validRule(d)||!await validTarget(i.guild,i.member,d))return fail('Revise os detalhes e escolha um destino permitido. Cargos administrativos ou acima da hierarquia não são aceitos.');
    // Serialize creation per guild through an advisory transaction lock.
    const data={createdBy:i.user.id,name:d.name,trigger:d.trigger,action:d.action,targetId:d.targetId,threshold:d.trigger==='level'?d.threshold:null,message:d.action==='message'?d.message:null};
    if(d.editId){const result=await prisma.automationRule.updateMany({where:{guildId:i.guildId,id:d.editId},data});if(!result.count)return fail('Regra não encontrada.');}else await prisma.$transaction(async tx=>{await tx.$queryRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1))::text AS locked',i.guildId);if(await tx.automationRule.count({where:{guildId:i.guildId}})>=MAX_RULES)throw Error('Limite de regras atingido.');await tx.automationRule.create({data:{...data,guildId:i.guildId,enabled:true}});});
    drafts.delete(id);c=await automationHome(i.guildId);
   }else{drafts.set(id,d);c=wizard(d,id);}
  }else if(key==='manage'||key==='rule'||key==='confirm')c=await rulePanel(i.guildId,key==='manage'?i.values[0]:id,key==='confirm');
  else if(key==='toggle'){const r=await prisma.automationRule.findFirst({where:{guildId:i.guildId,id}});if(!r)return fail('Regra não encontrada.');if(!r.enabled&&!await validTarget(i.guild,i.member,r))return fail('Destino ou permissões inválidas.');await prisma.automationRule.update({where:{id},data:{enabled:!r.enabled,...(!r.enabled?{createdBy:i.user.id}:{})}});c=await rulePanel(i.guildId,id);}
  else if(key==='delete'){await prisma.automationRule.deleteMany({where:{guildId:i.guildId,id}});c=await automationHome(i.guildId);}
  else if(key==='runs'){const rows=await prisma.automationRun.findMany({where:{guildId:i.guildId},orderBy:{createdAt:'desc'},take:12});c=new ContainerBuilder();txt(c,'## Execuções recentes\n'+(rows.map(r=>'<@'+r.userId+'> · '+r.status+' · '+safe(r.detail)+' · <t:'+Math.floor(r.createdAt.getTime()/1000)+':R>').join('\n')||'Nenhuma execução registrada.'));add(c,btn('open','Voltar'));}
  else return fail('Ação inválida.');
  return i.editReply(payload(c));
 }catch(e){console.warn('[AUTOMAÇÃO UI]',e?.code??e?.name);return fail('Não foi possível concluir a operação. Verifique a configuração e tente novamente.');}
}
