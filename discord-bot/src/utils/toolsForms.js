import {ModalBuilder,LabelBuilder,TextInputBuilder,TextInputStyle,FileUploadBuilder,StringSelectMenuBuilder,UserSelectMenuBuilder} from 'discord.js';
import {toolById} from './toolsCore.js';
const files=new Set(['converter','figurinha','comprimir','removerfundo','gif','audio','qualidade','recortar','girar','video','cortar','cor','ocr','pdf','paginas','pdftexto','metadados','transcrever']);
const inputs={
 qrcode:['Conteúdo do QR Code','Texto ou link (até 1000 caracteres)',1000],
 traduzir:['Texto para traduzir','Digite ou cole o texto',3000],
 calcular:['Expressão matemática','(50+20)*3',160],
 sortear:['Opções ou intervalo','Ana, João, Bia ou 1-100',2000],
 timestamp:['Data e horário','2026-12-20 20:00',40],
 emoji:['Emoji personalizado','Cole o emoji no formato <:nome:id>',100],
 link:['Endereço para analisar','https://exemplo.com',2000],
 conviteinfo:['Convite do Discord','discord.gg/codigo',200],
 markdown:['Texto para formatar','Digite ou cole o texto',3500],
 salvar:['Link da mensagem','Cole o link copiado no Discord',200],
 removerfavorito:['Link da mensagem','Cole o link que deseja remover',200],
 hash:['Texto (opcional se enviar arquivo)','Texto para calcular SHA-256',4000],
 base64:['Texto ou Base64','Digite ou cole o conteúdo',4000],
 contar:['Texto','Digite ou cole o texto',4000],
 voz:['Texto para narrar','Até 500 caracteres',500],
};
const args={
 removerfundo:['Tolerância (opcional)','40 (0 a 100)','40'],
 qualidade:['Dimensões','800x800','800x800'],
 recortar:['Dimensões do recorte','800x800','800x800'],
 cortar:['Início e duração em segundos','5,10',''],
 paginas:['Número da página','1','1'],
};
const choices={
 converter:['Formato de saída',[['PNG','png'],['JPG','jpg'],['WEBP','webp'],['GIF','gif']]],
 girar:['Rotação',[['90 graus','90'],['180 graus','180'],['270 graus','270']]],
 traduzir:['Idioma de destino',[['Português','pt'],['Inglês','en'],['Espanhol','es'],['Francês','fr'],['Italiano','it'],['Alemão','de'],['Japonês','ja'],['Coreano','ko']]],
 markdown:['Formatação',[['Negrito','negrito'],['Itálico','italico'],['Bloco de código','codigo'],['Citação','citacao']]],
 base64:['Operação',[['Codificar','encode'],['Decodificar','decode']]],
};
export function toolFormSpec(id){
 if(!toolById.has(id))throw Error('Ferramenta desconhecida.');
 const fields=[];
 if(files.has(id)||id==='hash')fields.push({type:'file',key:'arquivo',label:id==='hash'?'Arquivo (opcional)':'Anexar arquivo',required:id!=='hash',description:id==='transcrever'?'Áudio de até 8 MB; enviado ao serviço de IA.':'Selecione um arquivo do dispositivo (até 20 MB).'});
 if(id==='comparar'){
  fields.push({type:'text',key:'texto',label:'Texto original',placeholder:'Primeira versão',max:3500,required:true},{type:'text',key:'texto2',label:'Texto modificado',placeholder:'Segunda versão',max:3500,required:true});
 }else if(inputs[id]){
  const [label,placeholder,max]=inputs[id];
  fields.push({type:'text',key:'texto',label,placeholder,max,required:id!=='hash'});
 }
 if(args[id]){
  const [label,placeholder,value]=args[id];
  fields.push({type:'text',key:'formato',label,placeholder,max:100,required:id!=='removerfundo',value,short:true});
 }
 if(choices[id]){
  const [label,options]=choices[id];fields.push({type:'select',key:'formato',label,options,required:true});
 }
 if(id==='permissoes')fields.push({type:'user',key:'usuario',label:'Membro (opcional)',required:false,description:'Deixe vazio para consultar suas próprias permissões.'});
 if(id==='traduzir')fields.find(f=>f.key==='texto').description='O texto será enviado ao serviço de IA configurado.';
 return fields;
}
export function buildToolModal(owner,id){
 const def=toolById.get(id),fields=toolFormSpec(id);
 if(!fields.length)return null;
 const modal=new ModalBuilder().setCustomId('tools:submit:'+owner+':'+id).setTitle(def[1].slice(0,45));
 for(const f of fields){
  const label=new LabelBuilder().setLabel(f.label);
  if(f.description)label.setDescription(f.description);
  if(f.type==='file')label.setFileUploadComponent(new FileUploadBuilder().setCustomId(f.key).setRequired(f.required).setMinValues(f.required?1:0).setMaxValues(1));
  else if(f.type==='select')label.setStringSelectMenuComponent(new StringSelectMenuBuilder().setCustomId(f.key).setRequired(true).setMinValues(1).setMaxValues(1).addOptions(f.options.map(([label,value])=>({label,value}))));
  else if(f.type==='user')label.setUserSelectMenuComponent(new UserSelectMenuBuilder().setCustomId(f.key).setRequired(false).setMinValues(0).setMaxValues(1));
  else{
   const input=new TextInputBuilder().setCustomId(f.key).setStyle(f.short||f.max<=200?TextInputStyle.Short:TextInputStyle.Paragraph).setRequired(f.required).setMaxLength(f.max).setPlaceholder(f.placeholder);
   if(f.value)input.setValue(f.value);
   label.setTextInputComponent(input);
  }
  modal.addLabelComponents(label);
 }
 return modal;
}
export function readToolModal(id,fields){
 const data={attachment:null,input:'',arg:'',target:null};let second='';
 for(const f of toolFormSpec(id)){
  if(f.type==='file')data.attachment=fields.getUploadedFiles(f.key,f.required)?.first()??null;
  else if(f.type==='user')data.target=fields.getSelectedUsers(f.key,false)?.first()??null;
  else if(f.type==='select')data.arg=fields.getStringSelectValues(f.key)[0]??'';
  else if(f.key==='formato')data.arg=fields.getTextInputValue(f.key);
  else if(f.key==='texto2')second=fields.getTextInputValue(f.key);
  else data.input=fields.getTextInputValue(f.key);
 }
 if(id==='comparar'){
  if(data.input.includes('|||')||second.includes('|||'))throw Error('Os textos não podem conter o separador |||.');
  data.input+='|||'+second;
 }
 return data;
}
