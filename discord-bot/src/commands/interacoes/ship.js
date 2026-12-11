import {SlashCommandBuilder,EmbedBuilder,AttachmentBuilder,escapeMarkdown} from 'discord.js';
import {randomInt} from 'node:crypto';
import {getEmoji} from '../../utils/emojiManager.js';
import {renderShip,SHIP_COLOR} from '../../utils/shipArt.js';
const safe={parse:[],repliedUser:false};
const simple=content=>({content,allowedMentions:safe});
const nameOf=u=>String(u?.displayName??u?.globalName??u?.username??u?.user?.username??'Membro');
export function shipName(a,b){
 const clean=x=>Array.from(String(x).normalize('NFC').replace(/[\p{C}\p{Z}]/gu,'').replace(/[^\p{L}\p{N}\p{M}]/gu,'')).slice(0,24);
 const x=clean(a),y=clean(b),first=x.slice(0,Math.ceil(x.length/2)),last=y.slice(Math.floor(y.length/2));
 const s=[...first,...last].join('');return s||'Cupido';
}
export function shipPhrase(n){
 if(n===100)return 'Duas almas, um só coração.';
 if(n>=95)return 'Até o universo torce por vocês! ♡';
 if(n>=80)return 'Vocês combinam demais!';
 if(n>=60)return 'Tem algo especial acontecendo.';
 if(n>=40)return 'Talvez exista uma química...';
 if(n>=20)return 'Melhor ficarem na amizade.';
 return 'O cupido errou a flecha.';
}
export async function buildShip(a,b,score=randomInt(101)){
 if(!a||!b||a.id===b.id||a.bot||b.bot||a.user?.bot||b.user?.bot)return simple('Escolha duas pessoas diferentes. Ex.: s ship @membro.');
 const name=escapeMarkdown(shipName(nameOf(a),nameOf(b)));
 const content=getEmoji('ship_heart')+' | O nome do ship é **'+name+'**\n'+getEmoji('ship_sparkles')+' | A compatibilidade é de **'+score+'%**';
 const embed=new EmbedBuilder().setColor(SHIP_COLOR).setDescription(shipPhrase(score)).setFooter({text:'Compatibilidade sorteada • apenas uma brincadeira'});
 try{
 const png=await renderShip(a,b,score);
 embed.setImage('attachment://ship.png');
 return {content,embeds:[embed],files:[new AttachmentBuilder(png,{name:'ship.png'})],allowedMentions:safe};
 }catch(e){console.warn('[SHIP ART]',e?.message??e);return {content,embeds:[embed],allowedMentions:safe};}
}
async function resolve(g,u){return g.members.cache.get(u.id)??await g.members.fetch(u.id).catch(()=>u);}
export default {
 name:'ship',aliases:['crush'],
 data:new SlashCommandBuilder().setName('ship').setDescription('Sorteie a compatibilidade de duas pessoas')
 .addUserOption(o=>o.setName('usuario').setDescription('Pessoa para shippar').setRequired(true))
 .addUserOption(o=>o.setName('segunda').setDescription('Outra pessoa, opcional')),
 async execute(i){
 if(!i.guild)return i.reply(simple('Use em um servidor.'));
 await i.deferReply();
 try{const u=i.options.getUser('usuario',true),v=i.options.getUser('segunda');
 const [a,b]=await Promise.all([v?resolve(i.guild,u):Promise.resolve(i.member??i.user),resolve(i.guild,v??u)]);
 return await i.editReply(await buildShip(a,b));
 }catch(e){console.warn('[SHIP]',e?.message??e);return i.editReply(simple('Não consegui gerar o ship agora. Tente novamente.'));}
 },
 async executePrefix(m,args){
 if(!m.guild)return m.reply(simple('Use em um servidor.'));
 const users=[...m.mentions.users.values()];
 if(!users.length)return m.reply(simple('Use **s ship @membro** ou **s ship @membro @membro**.'));
 try{const [a,b]=await Promise.all([users.length>1?resolve(m.guild,users[0]):Promise.resolve(m.member??m.author),resolve(m.guild,users[1]??users[0])]);return await m.reply(await buildShip(a,b));}
 catch(e){console.warn('[SHIP]',e?.message??e);return m.reply(simple('Não consegui gerar o ship agora. Tente novamente.'));}
 }
};
