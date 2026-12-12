import {SlashCommandBuilder,ContainerBuilder,TextDisplayBuilder,SeparatorBuilder,ActionRowBuilder,StringSelectMenuBuilder,ButtonBuilder,ButtonStyle,MessageFlags} from 'discord.js';
import {TOOLS,toolById} from '../../utils/toolsCore.js';
import {runTool,resultPayload,isPrivateTool} from '../../utils/toolsDiscord.js';
import {buildToolModal,readToolModal,toolFormSpec} from '../../utils/toolsForms.js';
const categories=[...new Set(TOOLS.map(t=>t[2]))];
const labels={Imagem:'🖼️',Vídeo:'🎬',Áudio:'🎧',Design:'🎨',Documentos:'📄',Texto:'✏️',Discord:'💬',Segurança:'🛡️'};
const txt=s=>new TextDisplayBuilder().setContent(s);
export function toolsPanel(owner,category=null,tool=null){
 const c=new ContainerBuilder().setAccentColor(0xb8a4e7);
 c.addTextDisplayComponents(txt('### SUBSTANCY / UTILIDADES\n## Tools\n'+TOOLS.length+' ferramentas digitais, dentro do Discord.'));
 c.addSeparatorComponents(new SeparatorBuilder());
 if(tool){
  const t=toolById.get(tool);c.addTextDisplayComponents(txt('### '+t[1]+'\n'+t[3]+'\n\n'+(toolFormSpec(tool).length?'Abra o formulário para preencher os dados e anexar o arquivo, quando necessário.':'Execute diretamente para consultar suas mensagens salvas.')+'\n-# '+(isPrivateTool(tool)?'Resultado privado.':'O resultado aparecerá neste canal.')+' Nenhum outro comando necessário.')); 
 }else if(category)c.addTextDisplayComponents(txt('### '+category+'\n'+TOOLS.filter(t=>t[2]===category).map(t=>'**'+t[1]+'** — '+t[3]).join('\n')));
 else c.addTextDisplayComponents(txt(categories.map(k=>labels[k]+' **'+k+'** · '+TOOLS.filter(t=>t[2]===k).length+' ferramentas').join('\n')+'\n\n-# Escolha a categoria abaixo para encontrar a ferramenta.'));
 c.addActionRowComponents(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('tools:category:'+owner).setPlaceholder('Selecionar categoria').addOptions(categories.map(k=>({label:k,value:k,emoji:labels[k],default:k===category})))));
 if(category)c.addActionRowComponents(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('tools:tool:'+owner).setPlaceholder('Selecionar ferramenta').addOptions(TOOLS.filter(t=>t[2]===category).map(t=>({label:t[1],value:t[0],description:t[3].slice(0,100),default:tool===t[0]})))));
 if(category){
  const controls=new ActionRowBuilder();
  if(tool)controls.addComponents(new ButtonBuilder().setCustomId('tools:run:'+owner+':'+tool).setLabel(toolFormSpec(tool).length?'Abrir ferramenta':'Consultar favoritos').setEmoji('▶️').setStyle(ButtonStyle.Primary));
  controls.addComponents(new ButtonBuilder().setCustomId('tools:home:'+owner).setLabel('Voltar').setStyle(ButtonStyle.Secondary));
  c.addActionRowComponents(controls);
 }
 c.addSeparatorComponents(new SeparatorBuilder());
 c.addTextDisplayComponents(txt('-# Anexos até 20 MB • limite de processamento • IA externa somente em tradução e transcrição.'));
 return {components:[c],flags:MessageFlags.IsComponentsV2,allowedMentions:{parse:[]}};
}
function resultControls(owner,id){
 return new ActionRowBuilder().addComponents(
  new ButtonBuilder().setCustomId('tools:run:'+owner+':'+id).setLabel('Usar novamente').setStyle(ButtonStyle.Primary),
  new ButtonBuilder().setCustomId('tools:new:'+owner).setLabel('Outras ferramentas').setStyle(ButtonStyle.Secondary));
}
async function executeFromPanel(i,id,data){
 // Reply instead of updating the original V2 panel: it remains available, and results support files/embeds.
 await i.deferReply(isPrivateTool(id)?{flags:MessageFlags.Ephemeral}:{});
 try{
  const result=await runTool(id,ctx(i),data);
  return await i.editReply({...resultPayload(id,result),components:[resultControls(i.user.id,id)]});
 }catch(e){return i.editReply({...failure(e),components:[resultControls(i.user.id,id)]});}
}
export async function handleToolsInteraction(i){
 const [,action,owner,id]=i.customId.split(':');
 if(i.user.id!==owner)return i.reply({content:'Abra seu próprio painel com /tools painel.',flags:MessageFlags.Ephemeral});
 if(action==='new'&&i.isButton())return i.reply(toolsPanel(owner));
 if(action==='home'&&i.isButton())return i.update(toolsPanel(owner));
 if(action==='category'&&i.isStringSelectMenu()&&categories.includes(i.values[0]))return i.update(toolsPanel(owner,i.values[0]));
 if(action==='tool'&&i.isStringSelectMenu()&&toolById.has(i.values[0]))return i.update(toolsPanel(owner,toolById.get(i.values[0])[2],i.values[0]));
 if(action==='run'&&i.isButton()&&toolById.has(id)){
  const modal=buildToolModal(owner,id);
  return modal?i.showModal(modal):executeFromPanel(i,id,{});
 }
 if(action==='submit'&&i.isModalSubmit()&&toolById.has(id)&&toolFormSpec(id).length){
  let data;
  try{data=readToolModal(id,i.fields);}catch(e){return i.reply({...failure(e),flags:MessageFlags.Ephemeral,components:[resultControls(owner,id)]});}
  return executeFromPanel(i,id,data);
 }
 return i.reply({content:'Seleção inválida.',flags:MessageFlags.Ephemeral});
}
function ctx(source){return {user:source.user??source.author,guild:source.guild,client:source.client,channel:source.channel};}
function failure(e){return {content:'Não foi possível concluir: '+String(e.message??'erro inesperado').slice(0,250),allowedMentions:{parse:[]}};}
async function prefixRun(message,id,args){
 let attachment=message.attachments.first(),referenced=null;
 if(message.reference?.messageId){referenced=await message.fetchReference().catch(()=>null);if(!attachment)attachment=referenced?.attachments.first();}
 let [input='',arg='']=args.join(' ').split(/\s+\|\s+/);
 const argOnly=new Set(['converter','removerfundo','qualidade','recortar','girar','cortar','paginas']);
 if(argOnly.has(id)){arg=input;input='';}
 if(!input&&referenced&&['traduzir','ocr','markdown','contar','hash'].includes(id))input=referenced.content??'';
 if(id==='salvar'&&!input&&referenced)input=referenced.url;
 if(id==='permissoes'&&message.mentions.users.size)input='';
 if(['traduzir','transcrever'].includes(id)&&!message.guild)throw Error('Use /tools executar; o conteúdo será enviado ao serviço de IA configurado.');
 const target=message.mentions.users.first();
 const result=await runTool(id,ctx(message),{attachment,input,arg,target});
 const payload=resultPayload(id,result);
 if(isPrivateTool(id)){await message.author.send(payload).catch(()=>{throw Error('Ative mensagens diretas ou use /tools executar para receber o resultado privado.');});return message.reply({content:'Resultado enviado por mensagem direta.',allowedMentions:{parse:[],repliedUser:false}});}
 return message.reply(payload);
}
export default {
 data:new SlashCommandBuilder().setName('tools').setDescription('Central de ferramentas digitais do Substancy')
 .addSubcommand(s=>s.setName('painel').setDescription('Abre a central de ferramentas'))
 .addSubcommand(s=>s.setName('executar').setDescription('Executa uma ferramenta')
 .addStringOption(o=>o.setName('ferramenta').setDescription('Escolha a ferramenta').setRequired(true).setAutocomplete(true))
 .addAttachmentOption(o=>o.setName('arquivo').setDescription('Arquivo de entrada'))
 .addStringOption(o=>o.setName('texto').setDescription('Texto, link ou expressão').setMaxLength(4000))
 .addStringOption(o=>o.setName('formato').setDescription('Formato, idioma ou parâmetro adicional').setMaxLength(100))
 .addUserOption(o=>o.setName('usuario').setDescription('Membro para consulta de permissões'))),
 name:'tools',aliases:['ferramentas',...TOOLS.map(t=>t[0])],
 async autocomplete(i){const q=i.options.getFocused().toLowerCase();return i.respond(TOOLS.filter(t=>t[0].includes(q)||t[1].toLowerCase().includes(q)).slice(0,25).map(t=>({name:t[1],value:t[0]})));},
 async execute(i){
  if(i.options.getSubcommand()==='painel')return i.reply(toolsPanel(i.user.id));
  const id=i.options.getString('ferramenta',true),attachment=i.options.getAttachment('arquivo'),input=i.options.getString('texto')??'',arg=i.options.getString('formato')??'',target=i.options.getUser('usuario');
  await i.deferReply(isPrivateTool(id)?{flags:MessageFlags.Ephemeral}:{});
  try{return i.editReply(resultPayload(id,await runTool(id,ctx(i),{attachment,input,arg,target})));}catch(e){return i.editReply(failure(e));}
 },
 async executePrefix(message,args=[]){
  // Loader passes the actual command in message content; existing commands keep their own names.
  const alias=message.content.trim().split(/\s+/)[1]?.toLowerCase();
  let id=toolById.has(alias)?alias:args[0]?.toLowerCase(),rest=toolById.has(alias)?args:args.slice(1);
  if(!id||!toolById.has(id))return message.reply(toolsPanel(message.author.id));
  try{return await prefixRun(message,id,rest);}catch(e){return message.reply(failure(e));}
 }
};
