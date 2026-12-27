import {
  ActionRowBuilder,AttachmentBuilder,ButtonBuilder,ButtonStyle as B,ContainerBuilder,
  MediaGalleryBuilder,MediaGalleryItemBuilder,MessageFlags as F,ModalBuilder,PermissionFlagsBits as P,
  StringSelectMenuBuilder,TextDisplayBuilder,TextInputBuilder,TextInputStyle,UserSelectMenuBuilder,escapeMarkdown
} from 'discord.js';
import db from '../database/client.js';
import {totalCoins} from '../utils/economyFunds.js';
import {meter} from './runtime.js';
import {MIN,DAY,number,time,summary,claim} from './voice.js';
import {catalog,item,errors,draft,confirm,openGift,provision,permitted,check} from './orders.js';
import {giftCard,voiceCard,passCard} from './art.js';

const row=(...components)=>new ActionRowBuilder().addComponents(...components);
const button=(id,label,style=B.Secondary,disabled=false)=>new ButtonBuilder()
  .setCustomId(id).setLabel(label).setStyle(style).setDisabled(disabled);
const text=value=>new TextDisplayBuilder().setContent(value);
const media=(file,description)=>new MediaGalleryBuilder().addItems(
  new MediaGalleryItemBuilder().setURL('attachment://'+file).setDescription(description));
const attachment=(buf,name)=>new AttachmentBuilder(buf,{name});
const mentions={parse:[],repliedUser:false};
const stamp=d=>'<t:'+Math.floor(d.getTime()/1000)+':R>';
const memberName=m=>m?.displayName??m?.user?.username??'Membro';
const findMember=(i,id)=>i.guild.members.fetch(id).catch(()=>null);
const modal=(id,title,label,max,required)=>new ModalBuilder().setCustomId(id).setTitle(title)
  .addComponents(row(new TextInputBuilder().setCustomId('note').setLabel(label)
    .setMaxLength(max).setStyle(max>40?TextInputStyle.Paragraph:TextInputStyle.Short).setRequired(required)));
const picks=(id,title,options)=>row(new StringSelectMenuBuilder().setCustomId(id).setPlaceholder(title).addOptions(options));
const person=(id,label)=>row(new UserSelectMenuBuilder().setCustomId(id).setPlaceholder(label).setMinValues(1).setMaxValues(1));
const dates=day=>day.slice(8)+'/'+day.slice(5,7);
const tiers=[[1,'Estreia'],[5,'Sintonia'],[15,'Frequência'],[30,'Voz de ouro'],[60,'Lenda da rádio']];

export async function handleClub(i){
  const u=i.user.id,g=i.guildId;
  if(!g)return i.reply({content:'Abra a loja no servidor.',flags:F.Ephemeral});
  const [prefix,verb,owner,key,extra]=i.customId.split(':');
  const op=prefix==='shop_gift'?'gifts':prefix==='shop_conv_call'?'claim':verb??'voice';
  const id=(action,v='')=>'club:'+action+':'+u+(v?':'+v:'');
  const btn=(action,label,style=B.Secondary,value='',disabled=false)=>button(id(action,value),label,style,disabled);
  const nav=(active)=>row(...[['voice','Minha call'],['gifts','Presentes'],['benefits','Benefícios'],['inbox','Coleção']]
    .map(([k,title])=>btn(k,title,active===k?B.Primary:B.Secondary,'',active===k)));
  const denied=content=>i.reply({content,flags:F.Ephemeral,allowedMentions:mentions});
  if(owner&&owner!==u)return denied('Abra seu painel na loja para usar essa opção.');
  if(op==='recipient'){
    const target=i.values[0];
    if(!item(key)||item(key).ttl||target===u||i.users?.get(target)?.bot)return denied('Escolha outro membro do servidor.');
    return i.showModal(modal(id('draft',key+':'+target),'Preparar presente','Dedicatória pública (opcional)',140,false));
  }
  if(op==='choose'&&i.values[0]==='room')
    return i.showModal(modal(id('draft','room:'+u),'Sala privativa','Nome da sala',28,true));
  const nested=owner&&(!i.isModalSubmit()||i.isFromMessage?.());
  if(nested)await i.deferUpdate();
  else await i.deferReply({flags:F.Ephemeral});
  const show=(lines,rows=[],file=null,alt='',accent=0xb6a1ff)=>{
    const card=new ContainerBuilder().setAccentColor(accent);
    if(file)card.addMediaGalleryComponents(media(file.name,alt));
    if(lines.length)card.addTextDisplayComponents(text(lines.filter(Boolean).join('\n')));
    return i.editReply({flags:F.IsComponentsV2,attachments:[],files:file?[file]:[],components:[card,...rows],allowedMentions:mentions});
  };
  const info=(title,body)=>show(['## '+title,body],[nav()]);
  const eco=()=>db.economy.findUnique({where:{userId_guildId:{userId:u,guildId:g}}});
  const render=async(p,from,to,note,animate=false)=>{
    try{return attachment(await giftCard(p,from,to,note,animate),animate?'presente.gif':'presente.png');}
    catch(e){
      console.warn('[social art]',e.code??e.name);
      if(animate)return render(p,from,to,note,false);
      return null;
    }
  };
  const giftLabel=o=>item(o.sku).name+' · '+o.createdAt.toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'});
  const canPost=()=>i.memberPermissions?.has(i.channel?.isThread?.()?P.SendMessagesInThreads:P.SendMessages);
  try{
    if(['voice','claim','history','milestones'].includes(op)){
      const live=(await meter.checkpoint(i.guild)).has(u);
      const coins=op==='claim'?await claim(db,g,u):null;
      const s=await summary(db,g,u);
      const badge=tiers.filter(([hours])=>s.total>=hours*60*MIN).at(-1)?.[1];
      const lines=[coins===null?'':coins?'**+'+number(coins)+' moedas** adicionadas à carteira.':'Nenhum bloco novo disponível.'];
      if(op==='history'){
        const byDay=await db.socialVoiceDay.findMany({where:{guildId:g,userId:u},orderBy:{day:'desc'},take:14});
        return show(['## Histórico de voz','Hoje · **'+time(s.todayMs)+'**    Semana · **'+time(s.weekMs)+'**    Mês · **'+time(s.month)+'**',
          ...byDay.map(d=>'**'+dates(d.day)+'**　'+time(d.ms)),
          !byDay.length?'Seu primeiro registro aparecerá aqui.':'',
          '-# Últimos 14 dias com atividade · Brasília. Minutos anteriores à atualização entram apenas no total.'],
          [row(btn('voice','Voltar'),btn('milestones','Conquistas'))]);
      }
      if(op==='milestones')return show(['## Conquistas de voz','Os títulos aparecem no seu painel de call.',
        ...tiers.map(([hours,title])=>(s.total>=hours*60*MIN?'✦':'◇')+'　**'+title+'** · '+hours+' h'),
        'Tempo acumulado · **'+time(s.total)+'**'],[row(btn('voice','Voltar'),btn('history','Histórico'))]);
      const alt='Hoje '+time(s.todayMs)+', semana '+time(s.weekMs)+', mês '+time(s.month)+', total '+time(s.total)+'. '+number(s.available)+' moedas disponíveis.';
      const file=await voiceCard(s,memberName(i.member),live).then(buf=>attachment(buf,'voz.png')).catch(()=>null);
      lines.push(file?'':alt,badge?'✦ **'+badge+'**':'',
        live?'Acompanhe sem sair da call. Resgatar mantém seu ranking.':'Entre em uma call com outra pessoa e o áudio ligado. O microfone pode ficar mudo.',
        '-# 400 moedas por hora · Resgate em blocos de 15 min · Sem bots, palco ou AFK.');
      return show(lines,[row(btn('claim','Resgatar '+number(s.available),B.Success,'',!s.available),
        btn('voice','Atualizar'),btn('history','Histórico'),btn('milestones','Conquistas')),
        row(btn('messages','Converter mensagens'),btn('gifts','Presentes'),btn('benefits','Benefícios'))],file,alt);
    }
    if(op==='messages'){
      const count=(await eco())?.messageCount??0,n=Math.floor(count/1000)*500;
      return show(['## Mensagens','**'+number(count)+'** mensagens acumuladas.','1.000 mensagens valem 500 moedas.'],
        [row(button('shop_conv_msgs','Converter · '+number(n),B.Success,!n)),nav()]);
    }
    if(op==='benefits'||op==='manage'){
      const list=await db.socialOrder.findMany({where:{guildId:g,userId:u,status:'live',expires:{gt:new Date()}},orderBy:{expires:'asc'}});
      const balance=totalCoins(await eco());
      const lines=['## Benefícios temporários','**'+number(balance)+' moedas** disponíveis.',
        '**Sala privativa · 400 moedas / 3 horas**','Dê um nome à sua sala e gerencie convidados. Até 8 pessoas simultâneas. A sala é excluída ao expirar.',
        '**Cargo de cor · 800 moedas / 7 dias**','Escolha Íris, Coral ou Oceano. Cargos superiores podem ter prioridade na cor.',
        '-# Sem renovação automática. Um de cada tipo por pessoa.',
        ...list.map(o=>'✦ '+(o.sku==='room'?'<#'+o.asset+'>':item(o.sku).name)+' · termina '+stamp(o.expires))];
      const room=list.find(o=>o.sku==='room'),hasColor=list.some(o=>o.sku!=='room');
      const options=catalog.filter(p=>p.ttl&&(p.id==='room'?!room:!hasColor)).map(p=>({
        label:p.name,value:p.id,emoji:p.emoji,description:p.price+' moedas · '+p.duration}));
      const rows=[];
      if(options.length)rows.push(picks(id('choose'),'Escolher benefício',options));
      if(room)rows.push(row(btn('guests','Gerenciar convidados',B.Primary,room.id)));
      const file=await passCard(balance).then(buf=>attachment(buf,'passes.png')).catch(()=>null);
      return show(lines,[...rows,nav('benefits')],file,'Sala privativa por 3 horas ou cargo de cor por 7 dias');
    }
    if(['guests','invite','revoke'].includes(op)){
      const room=await db.socialOrder.findFirst({where:{id:key,userId:u,guildId:g,sku:'room',status:'live',expires:{gt:new Date()}}});
      if(!room)return info('Sala indisponível','A locação terminou ou a sala não pertence a você.');
      const channel=await i.guild.channels.fetch(room.asset);
      const rows=[person(id('invite',key),'Permitir acesso de um membro'),person(id('revoke',key),'Retirar acesso de um convidado'),row(btn('benefits','Voltar'))];
      let notice='';
      if(op!=='guests'){
        const target=await findMember(i,i.values[0]);
        if(!target||target.user.bot||target.id===u)notice='Escolha outro membro do servidor.';
        else if(op==='invite'){
          if(channel.permissionOverwrites.cache.size>=23)notice='Limite de 20 convidados. Retire um acesso antes.';
          else{
            await channel.permissionOverwrites.edit(target,{ViewChannel:true,Connect:true});
            notice='Acesso liberado para <@'+target.id+'>.';
          }
        }else{
          await channel.permissionOverwrites.delete(target);
          if(target.voice?.channelId===room.asset&&i.guild.members.me.permissions.has(P.MoveMembers))
            await target.voice.disconnect('Acesso à sala temporária retirado').catch(()=>{});
          notice='Acesso retirado. Administradores mantêm acesso ao servidor.';
        }
      }
      const invited=[...channel.permissionOverwrites.cache.keys()].filter(x=>![g,u,i.guild.members.me.id].includes(x));
      return show(['## Convidados · <#'+room.asset+'>',notice,invited.map(x=>'<@'+x+'>').join(' · ')||'Sem convidados.', 'A sala expira '+stamp(room.expires)+'.'],rows);
    }
    if(op==='gifts'||op==='pick'){
      const p=item(op==='pick'?i.values[0]:key)??catalog[0];
      const file=await render(p,memberName(i.member),'alguém especial','Escolha um membro e escreva sua dedicatória.');
      return show(['## '+p.name+' · '+p.price+' moedas','**'+number(totalCoins(await eco()))+' moedas** disponíveis.',
        'O cartão animado será publicado neste canal e ficará na coleção do destinatário. Confira antes de confirmar.'],
        [picks(id('pick'),'Escolher presente',catalog.filter(x=>!x.ttl).map(x=>({label:x.name,value:x.id,emoji:x.emoji,description:x.price+' moedas',default:p===x}))),
        person(id('recipient',p.id),'Para quem é o presente?'),
        row(button('shop_gift_items','Presentear itens da loja')),nav('gifts')],file,p.name,parseInt(p.accent.slice(1),16));
    }
    if(op==='draft'||op==='choose'){
      const p=item(op==='draft'?key:i.values[0]),target=p?.ttl?u:extra;
      if(!p)return info('Item indisponível',errors.stale);
      const member=await findMember(i,target);
      if(!member||member.user.bot||(!p.ttl&&target===u))return info('Destinatário inválido',errors.missing);
      if(p.ttl&&!permitted(i.guild,p))return info('Permissões',errors.permission);
      if(!p.ttl&&!canPost())return info('Envio indisponível','Você precisa poder enviar mensagens neste canal.');
      const note=op==='draft'?i.fields.getTextInputValue('note'):'';
      const o=await draft(db,{id:i.id,guildId:g,userId:u,target,sku:p.id,note});
      const balance=await eco(),total=totalCoins(balance),missing=p.price-total;
      const file=p.ttl?null:await render(p,memberName(i.member),memberName(member),o.note);
      const what=p.ttl?'Duração · **'+p.duration+'** · Sem renovação.':'Para <@'+target+'> · Cartão e dedicatória públicos neste canal.';
      return show(['## Confirmar · '+p.name,what,o.note?'“'+escapeMarkdown(o.note)+'”':'',
        '**'+p.price+' moedas** · '+(missing>0?'Faltam '+number(missing):'Restarão '+number(total-p.price)),
        '-# Primeiro a carteira, depois o banco. Pedido válido por 10 minutos.'],
        [row(btn('pay',p.ttl?'Confirmar compra':'Confirmar e publicar',B.Success,o.id,missing>0),btn(p.ttl?'benefits':'gifts','Cancelar'))],
        file,p.name,parseInt(p.accent.slice(1),16));
    }
    if(op==='pay'){
      const pending=await db.socialOrder.findFirst({where:{id:key,guildId:g,userId:u}});
      const p=check(pending,Date.now());
      if(!p)return info('Pedido indisponível',errors.stale);
      const target=await findMember(i,pending.target);
      if(!target||target.user.bot)return info('Pedido indisponível',errors.missing);
      if(p.ttl&&!permitted(i.guild,p))return info('Permissões',errors.permission);
      if(!p.ttl&&!canPost())return info('Envio indisponível','Você precisa poder enviar mensagens neste canal.');
      let result=await confirm(db,key,g,u);
      if(!result.error&&p.ttl)result=await provision(db,i.guild,result.order);
      if(result.error)return info('Pedido não concluído',errors[result.error]);
      const o=result.order;
      if(p.ttl)return show(['## '+p.name+' · ativado',p.id==='room'?'Entre em <#'+o.asset+'> e libere o acesso dos convidados.':'A cor depende da ordem dos cargos no servidor.',
        'Termina '+stamp(o.expires)+' · **'+o.price+' moedas**'],[row(btn('benefits','Meus benefícios',B.Primary))]);
      const file=await render(p,memberName(i.member),memberName(target),o.note,true);
      const sent=await i.followUp({content:'**'+p.name+'** de <@'+u+'> para <@'+o.target+'> 💌'+(!file&&o.note?'\n'+escapeMarkdown(o.note):''),
        files:file?[file]:[],allowedMentions:mentions,flags:F.SuppressEmbeds}).catch(()=>null);
      return info('Presente entregue','O presente está na coleção de <@'+o.target+'>.'+(sent?'':' Não consegui publicar no canal. O presente foi guardado.'));
    }
    if(op==='inbox'){
      const page=Math.max(0,Number(key)||0);
      const where={guildId:g,target:u,status:'gift'};
      const orders=await db.socialOrder.findMany({where,orderBy:[{createdAt:'desc'},{id:'desc'}],skip:page*5,take:6});
      if(!orders.length)return info('Minha coleção','Você ainda não tem presentes nesta página.');
      const visible=orders.slice(0,5);
      return show(['## Minha coleção · página '+(page+1),...visible.map(o=>(o.openedAt?'◇':'✦')+' **'+giftLabel(o)+'** · <@'+o.userId+'>')],
        [picks(id('open',String(page)),'Rever um cartão',visible.map((o,j)=>({label:(j+1)+' · '+giftLabel(o),value:o.id}))),
        row(btn('inbox','Anterior',B.Secondary,String(page-1),!page),btn('inbox','Próxima',B.Secondary,String(page+1),orders.length<=5)),nav('inbox')]);
    }
    if(op==='open'){
      const o=await openGift(db,i.values[0],g,u);
      if(!o)return info('Presente indisponível',errors.stale);
      const p=item(o.sku),sender=await findMember(i,o.userId);
      const file=await render(p,memberName(sender),memberName(i.member),o.note,true);
      return show(['## '+giftLabel(o),'De <@'+o.userId+'>',o.note?escapeMarkdown(o.note):''],
        [row(btn('inbox','Minha coleção',B.Primary,key))],file,p.name);
    }
    return info('Loja','Abra o painel novamente.');
  }catch(e){
    console.warn('[social panel]',op,e.code??e.name);
    return info('Não consegui atualizar','Verifique o saldo e a coleção antes de tentar novamente.');
  }
}
