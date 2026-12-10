import {SlashCommandBuilder,MessageFlags,PermissionFlagsBits as P} from 'discord.js';
import {createCanvas,loadImage} from '@napi-rs/canvas';
import {importVipArtPack} from '../../utils/vipStoreImport.js';
import {buildVipPage,checkVipAccess} from '../../utils/vipStoreUI.js';
import {ensureVipStore,readCatalog,createCollection,addBanner} from '../../utils/vipStoreDb.js';
const PRIVATE=MessageFlags.Ephemeral;
async function uploadBanner(a){
 if(!a||!Number.isSafeInteger(a.size)||a.size>4*1024*1024||!['image/png','image/jpeg','image/webp'].includes(a.contentType))throw Error('Anexe uma imagem PNG, JPG ou WEBP de até 4 MB.');
 if(a.width&&a.height&&a.width*a.height>16000000)throw Error('Imagem excede o limite de resolução.');
 const u=new URL(a.url);if(u.protocol!=='https:'||!['cdn.discordapp.com','media.discordapp.net'].includes(u.hostname))throw Error('Anexo inválido.');
 const res=await fetch(u.href,{signal:AbortSignal.timeout(10000),redirect:'error'});if(!res.ok)throw Error('Não consegui baixar a imagem.');
 const reader=res.body.getReader();const chunks=[];let n=0;
 while(true){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>4*1024*1024){await reader.cancel();throw Error('Imagem muito grande.');}chunks.push(Buffer.from(value));}
 const img=await loadImage(Buffer.concat(chunks));if(img.width*img.height>16000000)throw Error('Imagem excede o limite de resolução.');
 const c=createCanvas(960,280),ctx=c.getContext('2d'),scale=Math.max(960/img.width,280/img.height);
 ctx.drawImage(img,(960-img.width*scale)/2,(280-img.height*scale)/2,img.width*scale,img.height*scale);
 return c.toBuffer('image/png');
}
export default {
 name:'loja-vip',aliases:['lojavip','vipstore'],
 data:new SlashCommandBuilder().setName('loja-vip').setDescription('Vitrine VIP independente do Substancy')
 .addSubcommand(s=>s.setName('abrir').setDescription('Abrir vitrine VIP'))
 .addSubcommand(s=>s.setName('inventario').setDescription('Ver itens VIP adquiridos'))
 .addSubcommand(s=>s.setName('config').setDescription('Administrar estoque, preço, datas e acesso'))
 .addSubcommand(s=>s.setName('colecao').setDescription('Criar coleção VIP (admin)').addStringOption(o=>o.setName('nome').setDescription('Nome da coleção').setRequired(true).setMaxLength(60)))
 .addSubcommand(s=>s.setName('artes').setDescription('Importar pacote completo de artes VIP (admin)').addAttachmentOption(o=>o.setName('pacote').setDescription('Arquivo JSON das 21 artes').setRequired(true)))
 .addSubcommand(s=>s.setName('banner').setDescription('Cadastrar banner exclusivo com anexo (admin)')
   .addStringOption(o=>o.setName('nome').setDescription('Nome do produto').setRequired(true).setMaxLength(60))
   .addIntegerOption(o=>o.setName('preco').setDescription('Preço em coins').setRequired(true).setMinValue(1).setMaxValue(1000000000))
   .addStringOption(o=>o.setName('colecao').setDescription('Escolher coleção').setRequired(true).setAutocomplete(true))
   .addAttachmentOption(o=>o.setName('imagem').setDescription('Imagem PNG, JPG ou WEBP').setRequired(true))
   .addStringOption(o=>o.setName('descricao').setDescription('Descrição opcional').setMaxLength(140))),
 async autocomplete(i){if(!i.guildId||!i.memberPermissions?.has(P.Administrator))return i.respond([]);try{await ensureVipStore();const {collections}=await readCatalog(i.guildId),q=i.options.getFocused().toLowerCase();return i.respond(collections.filter(c=>c.name.toLowerCase().includes(q)).slice(0,25).map(c=>({name:c.name,value:c.key})));}catch{return i.respond([]);}},
 async execute(i){
  if(!i.guildId)return i.reply({content:'Use em um servidor.',flags:PRIVATE});
  const sub=i.options.getSubcommand(),admin=!!i.memberPermissions?.has(P.Administrator);
  if(['config','colecao','banner','artes'].includes(sub)&&!admin)return i.reply({content:'Somente administradores.',flags:PRIVATE});
  await i.deferReply({flags:PRIVATE});
  try{
   if(sub==='colecao'){const name=i.options.getString('nome',true).trim();if(!name)throw Error('Nome inválido.');await createCollection(i.guildId,name);return i.editReply('Coleção criada: **'+name.replace(/[@*]/g,'')+'**. Cadastre banners em /loja-vip banner.');}
   if(sub==='artes'){const count=await importVipArtPack(i.guildId,i.options.getAttachment('pacote',true));return i.editReply({content:'✅ '+count+' artes VIP instaladas. Use /loja-vip abrir ou atualize seu perfil. Compras e saldos preservados.',allowedMentions:{parse:[]}});}
   if(sub==='banner'){const name=i.options.getString('nome',true).trim();if(!name)throw Error('Nome inválido.');const imageData=await uploadBanner(i.options.getAttachment('imagem',true));await addBanner(i.guildId,{name,price:i.options.getInteger('preco',true),collectionKey:i.options.getString('colecao',true),description:i.options.getString('descricao')??'Banner exclusivo.',imageData});return i.editReply(await buildVipPage({guildId:i.guildId,userId:i.user.id,view:'admin',notice:'Banner cadastrado e armazenado.',admin:true}));}
   if(sub==='abrir'&&!await checkVipAccess(i.guild,i.member,i.user.id))throw Error('Você não tem o cargo de acesso à loja VIP.');
   return i.editReply(await buildVipPage({guildId:i.guildId,userId:i.user.id,view:sub==='config'?'admin':sub==='inventario'?'inventory':'home',admin}));
  }catch(e){console.warn('[VIP STORE COMMAND]',e?.code??e?.name);return i.editReply({content:e.code?'Não consegui carregar a loja agora.':e.message,allowedMentions:{parse:[]}});}
 },
 async executePrefix(m,args){
  if(!m.guildId)return;
  const admin=m.member?.permissions?.has(P.Administrator),view=args[0]==='config'?'admin':args[0]==='inventario'?'inventory':'home';
  if(view==='admin'&&!admin)return m.reply('Somente administradores.');
  try{if(view==='home'&&!await checkVipAccess(m.guild,m.member,m.author.id))return m.reply('Você não tem acesso à loja VIP.');return m.reply(await buildVipPage({guildId:m.guildId,userId:m.author.id,view,admin}));}
  catch(e){return m.reply({content:'Não consegui carregar a loja VIP.',allowedMentions:{parse:[]}});}
 }
};
