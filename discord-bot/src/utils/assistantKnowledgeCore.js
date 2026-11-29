// Pure source selection and rendering. No messages from ordinary members are indexed.
const smallcaps=Object.fromEntries([...('ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡxʏᴢ')].map((x,i)=>[x,'abcdefghijklmnopqrstuvwxyz'[i]]));
export function normalize(v){return String(v??'').replace(/[ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡʏᴢ]/gu,x=>smallcaps[x]??x).normalize('NFKD').replace(/[\p{M}\p{Cf}\p{Cc}]/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();}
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
 return /(?:^| )(?:regras?|rules|diretrizes|informacoes|informacao|info|faq|avisos?|anuncios?|announcements|noticias|novidades|cargos?|roles?|autoroles?|booster|boosters|vip|loja|shop|suporte|ticket|tickets|atendimento|support|central|ajuda|selfroles|selfrole|personalizacao|estetica|tags?|parcerias?|beneficios|eventos?|drops?|guia|tutoriais|bem vindos|welcome)(?: |$)/.test(n);
}
export function cleanPublic(value,publicIds,limit=850){
 return String(value??'').replace(/<@!?\d+>/g,'[membro]').replace(/<@&\d+>/g,'[cargo]').replace(/<#(\d+)>/g,(_,id)=>publicIds.has(id)?'<#'+id+'>':'[canal restrito]').replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,'[e-mail omitido]').replace(/\b(?:gsk_|sk-|ghp_|github_pat_)[A-Za-z0-9_-]{12,}/g,'[segredo omitido]').replace(/https?:\/\/[^\s<>]+/gi,'[link omitido]').replace(/[\u0000-\u0008\u000b-\u001f]/g,'').trim().slice(0,limit);
}
export function extractComponents(nodes,depth=0){
 if(depth>6)return {text:[],buttons:[],menus:[]};const text=[],buttons=[],menus=[];
 for(const node of nodes??[]){if(!node)continue;const d=node.data??node;if(d.type===10&&typeof d.content==='string')text.push(d.content);if(d.type===2&&typeof (node.customId??d.custom_id)==='string')buttons.push({id:node.customId??d.custom_id,label:node.label??d.label??'',disabled:!!(node.disabled??d.disabled)});if(d.type===3&&typeof (node.customId??d.custom_id)==='string')menus.push({id:node.customId??d.custom_id,label:node.placeholder??d.placeholder??'',disabled:!!(node.disabled??d.disabled),options:node.options??d.options??[]});const sub=extractComponents(node.components??d.components,depth+1);text.push(...sub.text);buttons.push(...sub.buttons);menus.push(...sub.menus);}
 return {text,buttons,menus};
}
export function rolePanelFacts(message,guild,channel,publicIds){
 const {buttons,menus}=extractComponents(message.components);const out=[];
 for(const menu of menus){if(menu.disabled||!/^msg_/.test(menu.id))continue;for(const opt of menu.options){const id=/^r:(\d+)$/.exec(opt.value??opt.data?.value??'')?.[1];if(id)buttons.push({id:'msg_rb_'+id,label:opt.label??opt.data?.label,disabled:false});}}
 for(const btn of buttons){const m=/^(?:rp|msg)_rb_(\d+)$/.exec(btn.id);if(!m||btn.disabled)continue;const r=guild.roles.cache.get(m[1]);if(!r||r.managed||!r.editable||r.id===guild.id)continue;
 out.push({source:'botão real do bot',title:'Cargo '+cleanPublic(r.name,publicIds,100),text:'Existe um botão ativo de seleção com rótulo '+cleanPublic(btn.label||r.name,publicIds,100)+' no painel público em <#'+channel.id+'>. O botão adiciona ou remove esse cargo; sujeito à disponibilidade e permissões do Discord.',tags:['cargo','cargos','role','painel'],priority:6,channelId:channel.id,roleId:r.id,roleName:r.name});}
 return out;
}

export function ticketPanel(message,channel,ids){
 const {buttons,menus}=extractComponents(message.components);
 const button=buttons.find(b=>b.id==='ticket_open'&&!b.disabled),menu=menus.find(m=>m.id==='ticket_menu_sel'&&!m.disabled&&(m.options?.length??0)>0);
 if(!button&&!menu)return null;
 return {source:'painel de atendimento verificado',title:'Abrir ticket',text:'Vá em <#'+channel.id+'> e '+(button?'toque no botão **'+cleanPublic(button.label||'Abrir Ticket',ids,100)+'**.':'selecione a categoria de atendimento no menu do painel.'),tags:['ticket','suporte','atendimento','abrir','canal','ajuda'],priority:35,channelId:channel.id,kind:'ticket'};
}
export function ticketQuestion(prompt,previous=[]){
 const n=normalize(prompt),last=normalize(previous.filter(m=>m.role==='user').at(-1)?.content);
 const explicit=/\b(?:tickets?|suporte|atendimento)\b/.test(n);
 return (explicit&&/\b(?:abr\w*|onde|canal|como|cria\w*|faz\w*|preciso)\b/.test(n))||(/\b(?:qual|onde|que)\b.*\bcanal\b|\bqual canal\b/.test(n)&&/\b(?:tickets?|suporte|atendimento)\b/.test(last));
}
export function roleQuestion(prompt){const n=normalize(prompt);return /\b(?:cargo|cargos|role|roles|tag|tags)\b/.test(n)&&/\b(?:como|consigo|ganh\w*|peg\w*|obter|quer\w*|compr\w*|onde|qual|quais)\b/.test(n);}
export function directNavigation({prompt,previous=[],facts=[]}){
 if(ticketQuestion(prompt,previous)){
  const panel=facts.find(f=>f.kind==='ticket');if(panel)return panel.text;
  const config=facts.find(f=>f.kind==='ticket-config');if(config)return 'O canal configurado para atendimento é <#'+config.channelId+'>. Procure o painel de abertura de tickets por lá; não consegui confirmar se ele ainda está publicado.';
  const hints=facts.filter(f=>f.kind==='ticket-hint').slice(0,2);if(hints.length)return 'Dá uma olhada em '+hints.map(x=>'<#'+x.channelId+'>').join(' ou ')+'. Encontrei '+(hints.length===1?'esse canal':'esses canais')+' de atendimento, mas não consegui verificar o painel.';
  return 'O Substancy tem sistema de tickets, mas não consegui localizar o painel neste servidor. Se ele não estiver visível para você, a equipe precisa indicar onde fica.';
 }
 if(roleQuestion(prompt)){
  const q=terms(prompt).filter(x=>!['cargo','cargos','role','roles','tag','tags','fofo','fofa','fofinho','fofinha','bonito','bonita','estetico','estetica','personalizado'].includes(x));
  const candidates=facts.filter(f=>f.roleName&&f.roleId),exact=candidates.find(f=>q.length&&q.every(x=>normalize(f.roleName).includes(x)));
  if(exact)return exact.text;
  const cosmetic=/\b(?:fof[oa]|fofinh[oa]|bonit[oa]|estetic[oa]|personalizad[oa])\b/.test(normalize(prompt));
  if(cosmetic){
   const match=candidates.find(f=>/\b(?:fof[oa]|fofinh[oa])\b/.test(normalize(f.roleName)));if(match)return match.text;
   const channels=[...new Set(candidates.filter(f=>f.channelId).map(f=>f.channelId))].slice(0,2);
   if(channels.length)return 'Se você quer um cargo decorativo, dá uma olhada nas opções de '+channels.map(x=>'<#'+x+'>').join(' e ')+'. Se estiver falando de um cargo específico, me diz o nome dele.';
   if(candidates.some(f=>f.source==='estoque ativo da loja'))return 'Tem cargos à venda na loja do servidor. Você quer um cargo decorativo ou um cargo personalizado com seu próprio nome?';
   return 'Você quer um cargo decorativo que já existe no servidor ou um personalizado com seu próprio nome? Cargos personalizados são um recurso para boosters ou membros com VIP ativo.';
  }
 }
 return null;
}
