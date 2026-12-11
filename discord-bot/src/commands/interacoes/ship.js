import {SlashCommandBuilder,EmbedBuilder,AttachmentBuilder,escapeMarkdown} from 'discord.js';
import {randomInt} from 'node:crypto';
import {getEmoji} from '../../utils/emojiManager.js';
import {renderShip,SHIP_COLOR} from '../../utils/shipArt.js';
const safe={parse:[],repliedUser:false};
const simple=content=>({content,allowedMentions:safe});
export function shipName(a,b){
 const clean=v=>{const raw=String(typeof v==='string'?v:v?.user?.username??v?.username??'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]/g,'');return (raw.replace(/\d+/g,'')||raw).slice(0,32);};
 const x=clean(a),y=clean(b);
 if(!x||!y)return 'Cupido';
 const candidates=new Map(),vowel=c=>/[aeiouy]/.test(c??'');
 for(const [p,q] of [[x,y],[y,x]]){
  for(let i=1;i<=Math.min(p.length,7);i++)for(let j=1;j<=Math.min(q.length,7);j++){
   const l=p.slice(0,i),r=q.slice(-j);
   let overlap=0;while(overlap<Math.min(2,i-1,j-1)&&l.slice(-overlap-1)===r.slice(0,overlap+1))overlap++;
   if(!overlap&&l.at(-1)===r[0]&&i>1&&j>1)overlap=1;
   const s=l+r.slice(overlap);
   if(s===x||s===y||s.length>15)continue;
   let score=24-2.5*Math.abs(s.length-7)-1.5*Math.abs(i-j);
   score+=Math.min(i,4)*2+Math.min(j,4)*2;
   if(i===p.length&&p.length>3)score-=3;
   if(j===q.length&&q.length>3)score-=3;
   if(i===1||j===1)score-=7;
   if(i>1&&vowel(p[i-1])&&!vowel(p[i]))score+=2;
   const at=q.length-j;
   if(at>0&&!vowel(q[at])&&vowel(q[at+1]))score+=3;
   if(at>0&&vowel(q[at-1])&&!vowel(q[at]))score+=2;
   if(vowel(s.at(-1)))score+=2;
   if(vowel(l.at(-1))!==vowel(r[overlap]))score+=2;
   if(overlap)score+=2;
   score-= (s.match(/[^aeiouy0-9]{3,}/g)??[]).reduce((n,v)=>n+3*(v.length-2),0);
   score-= (s.match(/[aeiouy]{3,}/g)??[]).reduce((n,v)=>n+3*(v.length-2),0);
   if(!/[aeiouy]/.test(s))score-=10;
   if(/(.)\1\1/.test(s))score-=6;
   if(/^[a-z]/.test(s))score+=1;
   candidates.set(s,Math.max(candidates.get(s)??-Infinity,score));
  }
 }
 const best=[...candidates].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]))[0]?.[0]??(x.slice(0,7)+y.slice(-7));
 return best[0].toUpperCase()+best.slice(1);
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
 const name=escapeMarkdown(shipName(a,b));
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
