// Pure source selection and rendering. No messages from ordinary members are indexed.
export function normalize(v){return String(v??'').normalize('NFKD').replace(/[\p{M}\p{Cf}\p{Cc}]/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();}
const stop=new Set('a o as os um uma de da do das dos e em no na nos nas por para pra com como consigo conseguir obter pegar ganhar quero qual quais que meu minha voce tem eu aqui servidor bot'.split(' '));
export function terms(q){return [...new Set(normalize(q).split(' ').filter(x=>x.length>1&&!stop.has(x)))];}
const groups=[
 ['cargo','cargos','role','roles','fofo','fofinho','personalizado','cor','tag','badge'],
 ['vip','booster','boost','nitro','beneficio','beneficios','premium','cargo','call'],
 ['loja','comprar','compra','preco','coins','moedas','banner','pet','cargo','vitrine'],
 ['regras','regra','permitido','proibido','punicao','moderacao','aviso','diretrizes'],
 ['ticket','suporte','ajuda','denuncia','problema','atendimento'],
 ['parceria','parcerias','divulgacao','convite'],
 ['instagram','post','foto','tellonym','anonimo','mensagem'],
 ['nivel','xp','rank','ranking','call','atividade'],
 ['drop','drops','sorteio','evento','eventos','premio','recompensa'],
 ['pokemon','cartas','batalha','pesca','pescaria','jogo','jogos','pet','pets','economia','perfil']
];
export function rankFacts(facts,query,{limit=28,budget=9000}={}){
 const words=terms(query),extra=new Set(groups.filter(g=>words.some(x=>g.includes(x))).flat());
 const sorted=facts.map((f,i)=>{const title=normalize(f.title),body=normalize(f.text),tags=normalize((f.tags??[]).join(' '));let score=f.priority??0;for(const w of words){if(title.includes(w))score+=14;if(tags.includes(w))score+=8;if(body.includes(w))score+=4;}for(const w of extra){if(tags.includes(w)||title.includes(w))score+=1;}return {f,i,score};}).sort((a,b)=>b.score-a.score||a.i-b.i);
 const out=[];let size=0;for(const {f} of sorted){const line='['+f.source+'] '+f.title+': '+f.text;if(out.length>=limit||size+line.length+1>budget)continue;out.push(line);size+=line.length+1;}return out.join('\n');
}
export function publicChannel(ch,member,everyone,bot,permission){
 try{return !!(ch&&member&&everyone&&bot&&[0,5].includes(ch.type)&&ch.permissionsFor(member)?.has(permission)&&ch.permissionsFor(everyone)?.has(permission)&&ch.permissionsFor(bot)?.has(permission));}catch{return false;}
}
export function officialChannel(ch){
 const n=normalize(ch?.name);
 return /(?:^| )(?:regras?|rules|diretrizes|informacoes|informacao|info|faq|avisos?|anuncios?|announcements|noticias|novidades|cargos?|roles?|autoroles?|booster|boosters|vip|loja|shop|suporte|ticket|tickets|parcerias?|beneficios|eventos?|drops?|guia|tutoriais|bem vindos|welcome)(?: |$)/.test(n);
}
export function cleanPublic(value,publicIds,limit=850){
 return String(value??'').replace(/<@!?\d+>/g,'[membro]').replace(/<@&\d+>/g,'[cargo]').replace(/<#(\d+)>/g,(_,id)=>publicIds.has(id)?'<#'+id+'>':'[canal restrito]').replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,'[e-mail omitido]').replace(/\b(?:gsk_|sk-|ghp_|github_pat_)[A-Za-z0-9_-]{12,}/g,'[segredo omitido]').replace(/https?:\/\/[^\s<>]+/gi,'[link omitido]').replace(/[\u0000-\u0008\u000b-\u001f]/g,'').trim().slice(0,limit);
}
export function extractComponents(nodes,depth=0){
 if(depth>6)return {text:[],buttons:[]};const text=[],buttons=[];
 for(const node of nodes??[]){if(!node)continue;const d=node.data??node;if(d.type===10&&typeof d.content==='string')text.push(d.content);if(d.type===2&&typeof (node.customId??d.custom_id)==='string')buttons.push({id:node.customId??d.custom_id,label:node.label??d.label??'',disabled:!!(node.disabled??d.disabled)});const sub=extractComponents(node.components??d.components,depth+1);text.push(...sub.text);buttons.push(...sub.buttons);}
 return {text,buttons};
}
export function rolePanelFacts(message,guild,channel,publicIds){
 const {buttons}=extractComponents(message.components);const out=[];
 for(const btn of buttons){const m=/^rp_rb_(\d+)$/.exec(btn.id);if(!m||btn.disabled)continue;const r=guild.roles.cache.get(m[1]);if(!r||r.managed||!r.editable||r.id===guild.id)continue;
 out.push({source:'botão real do bot',title:'Cargo '+cleanPublic(r.name,publicIds,100),text:'Existe um botão ativo de seleção com rótulo '+cleanPublic(btn.label||r.name,publicIds,100)+' no painel público em <#'+channel.id+'>. O botão adiciona ou remove esse cargo; sujeito à disponibilidade e permissões do Discord.',tags:['cargo','cargos','role','painel'],priority:6});}
 return out;
}
