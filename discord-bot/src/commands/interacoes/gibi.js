import {SlashCommandBuilder,EmbedBuilder,AttachmentBuilder} from 'discord.js';
import {getEmoji} from '../../utils/emojiManager.js';
import {renderGibi,GIBI_COLOR} from '../../utils/gibiArt.js';
import {pickStory} from '../../utils/gibiStories.js';
const safe={parse:[],repliedUser:false};
const reply=content=>({content,allowedMentions:safe});
const last=new Map();
const usage='Use **s gibi @membro** ou **s gibi @membro @membro**.';
async function resolve(g,u){return g.members.cache.get(u.id)??await g.members.fetch(u.id).catch(()=>u);}
export async function buildGibi(a,b,story){
 if(!a||!b||a.id===b.id||a.bot||b.bot||a.user?.bot||b.user?.bot)return reply('Escolha dois membros diferentes. '+usage);
 const key=[a.id,b.id].sort().join(':');
 const selected=story??pickStory(last.get(key));if(last.size>=512)last.delete(last.keys().next().value);last.set(key,selected.id);
 const png=await renderGibi(a,b,selected);
 const embed=new EmbedBuilder().setColor(GIBI_COLOR).setDescription(getEmoji('gibi_comic')+' | **'+selected.title+'**').setImage('attachment://gibi.png');
 return {embeds:[embed],files:[new AttachmentBuilder(png,{name:'gibi.png'})],allowedMentions:safe};
}
export default {
 name:'gibi',aliases:['comic','tirinha'],
 data:new SlashCommandBuilder().setName('gibi').setDescription('Cria uma tirinha aleatória com as fotos de perfil dos membros')
 .addUserOption(o=>o.setName('usuario').setDescription('Quem vai participar da tirinha').setRequired(true))
 .addUserOption(o=>o.setName('segunda').setDescription('Outra pessoa, opcional')),
 async execute(i){
 if(!i.guild)return i.reply(reply('Use em um servidor.'));
 await i.deferReply();
 try{const u=i.options.getUser('usuario',true),v=i.options.getUser('segunda');
 const [a,b]=await Promise.all([v?resolve(i.guild,u):Promise.resolve(i.member??i.user),resolve(i.guild,v??u)]);
 return await i.editReply(await buildGibi(a,b));
 }catch(e){console.warn('[GIBI]',e?.message??e);return i.editReply(reply('Não consegui montar a tirinha. Tente de novo.'));}
 },
 async executePrefix(m){
 if(!m.guild)return m.reply(reply('Use em um servidor.'));
 const users=[...m.mentions.users.values()];
 if(!users.length)return m.reply(reply(usage));
 try{const [a,b]=await Promise.all([users.length>1?resolve(m.guild,users[0]):Promise.resolve(m.member??m.author),resolve(m.guild,users[1]??users[0])]);return await m.reply(await buildGibi(a,b));}
 catch(e){console.warn('[GIBI]',e?.message??e);return m.reply(reply('Não consegui montar a tirinha. Tente de novo.'));}
 }
};
