import { Prisma } from '@prisma/client';
import { SlashCommandBuilder,ContainerBuilder,TextDisplayBuilder,SeparatorBuilder,ButtonBuilder,ButtonStyle,ActionRowBuilder,StringSelectMenuBuilder,MessageFlags,SectionBuilder,ThumbnailBuilder,AttachmentBuilder } from 'discord.js';
import {businessThumbnail} from '../../utils/businessArtwork.js';
import { CONTRACTS,contractQuote,dayKey } from '../../utils/economyExpansionCore.js';
import prisma from '../../database/client.js';
import { spendCoins, totalCoins } from '../../utils/economyFunds.js';
import {
  BUSINESS_DEFS,
  BUSINESS_MAX_LEVEL,
  BUSINESS_STORAGE_HOURS,
  businessIncomePerHour,
  businessRefund,
  businessUpgradeCost,
  calculateBusinessIncome,
  getBusiness,
} from '../../utils/businessData.js';
import { buildUtilityV2 } from '../../utils/utilityV2.js';

const HOUR_MS = 60 * 60 * 1000;

class BusinessError extends Error {
  constructor(code, data = {}) {
    super(code);
    this.code = code;
    Object.assign(this, data);
  }
}

function formatCoins(value) {
  return Number(value).toLocaleString('pt-BR');
}

function businessChoice(option) {
  return option
    .addChoices(...BUSINESS_DEFS.map(definition => ({
      name: `${definition.emoji} ${definition.name}`.slice(0, 100),
      value: definition.key,
    })));
}

function replyText(text, reply) {
  return reply(buildUtilityV2({ text }));
}

function storeText() {
  return (
    `## 🏢 Mercado de empresas\n\n` +
    `Compre negócios para gerar renda passiva. O lucro acumula por até **${BUSINESS_STORAGE_HOURS} horas**.\n\n` +
    BUSINESS_DEFS.map(definition =>
      `${definition.emoji} **${definition.name}** — investimento: **${formatCoins(definition.price)} coins**\n` +
      `> Renda inicial: **${formatCoins(definition.incomePerHour)} coins/h** · Upgrade: **${formatCoins(definition.upgradeBase)} coins**\n` +
      `> ${definition.description}`,
    ).join('\n\n') +
    `\n\nUse \`/empresa (Mercado)\` para começar.`
  );
}

function businessLine(business, now = Date.now()) {
  const definition = getBusiness(business.businessKey);
  if (!definition) return null;
  const income = calculateBusinessIncome(business, now);
  const nextUpgrade = business.level < BUSINESS_MAX_LEVEL
    ? `Próximo upgrade: **${formatCoins(businessUpgradeCost(definition, business.level))}**`
    : 'Nível máximo atingido';
  return (
    `${definition.emoji} **${definition.name}** — nível **${business.level}/${BUSINESS_MAX_LEVEL}**\n` +
    `> Renda: **${formatCoins(income.incomePerHour)} coins/h** · Disponível: **${formatCoins(income.amount)} coins**\n` +
    `> ${nextUpgrade}`
  );
}

async function withTransaction(callback) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await prisma.$transaction(callback, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (error) {
      if (error?.code === 'P2034' && attempt < 2) continue;
      throw error;
    }
  }
  throw new Error('transaction-retries-exhausted');
}

async function collectBusiness(tx, business, now = Date.now()) {
  const income = calculateBusinessIncome(business, now);
  if (income.amount <= 0) {
    return { ...income, business, collected: false };
  }

  const updated = await tx.business.update({
    where: { id: business.id },
    data: {
      lastCollectedAt: income.nextCollectedAt,
      totalEarned: { increment: income.amount },
    },
  });
  return { ...income, business: updated, collected: true };
}

async function buyBusiness(userId, guildId, businessKey) {
  const definition = getBusiness(businessKey);
  if (!definition) throw new BusinessError('invalid-business');

  return withTransaction(async tx => {
    const existing = await tx.business.findUnique({
      where: { userId_guildId_businessKey: { userId, guildId, businessKey } },
    });
    if (existing) throw new BusinessError('already-owned', { definition });

    const spent = await spendCoins(tx, {
      userId,
      guildId,
      amount: definition.price,
    });
    if (!spent.ok) throw new BusinessError('funds', { available: spent.available, definition });

    const business = await tx.business.create({
      data: { userId, guildId, businessKey },
    });
    return { business, definition };
  });
}

async function listBusinesses(userId, guildId) {
  return prisma.business.findMany({
    where: { userId, guildId },
    orderBy: { createdAt: 'asc' },
  });
}

async function collectBusinesses(userId, guildId, businessKey = null) {
  return withTransaction(async tx => {
    const businesses = await tx.business.findMany({
      where: {
        userId,
        guildId,
        ...(businessKey ? { businessKey } : {}),
      },
      orderBy: { createdAt: 'asc' },
    });
    if (!businesses.length) throw new BusinessError('not-owned');

    const now = Date.now();
    const collected = [];
    let total = 0;
    for (const business of businesses) {
      const result = await collectBusiness(tx, business, now);
      if (result.collected) {
        collected.push({ business, amount: result.amount });
        total += result.amount;
      }
    }
    if (total > 0) {
      await tx.economy.upsert({
        where: { userId_guildId: { userId, guildId } },
        create: { userId, guildId, balance: total },
        update: { balance: { increment: total } },
      });
    }
    return { businesses, collected, total };
  });
}

async function upgradeBusiness(userId, guildId, businessKey) {
  const definition = getBusiness(businessKey);
  if (!definition) throw new BusinessError('invalid-business');

  return withTransaction(async tx => {
    const business = await tx.business.findUnique({
      where: { userId_guildId_businessKey: { userId, guildId, businessKey } },
    });
    if (!business) throw new BusinessError('not-owned', { definition });
    if (business.level >= BUSINESS_MAX_LEVEL) throw new BusinessError('max-level', { business, definition });

    const collected = await collectBusiness(tx, business);
    const cost = businessUpgradeCost(definition, business.level);
    const spent = await spendCoins(tx, { userId, guildId, amount: cost });
    if (!spent.ok) throw new BusinessError('funds', { available: spent.available, definition, cost });

    const upgraded = await tx.business.update({
      where: { id: business.id },
      data: { level: { increment: 1 } },
    });
    if (collected.collected) {
      await tx.economy.update({
        where: { userId_guildId: { userId, guildId } },
        data: { balance: { increment: collected.amount } },
      });
    }
    return { business: upgraded, definition, cost, collected: collected.amount };
  });
}

async function sellBusiness(userId, guildId, businessKey) {
  const definition = getBusiness(businessKey);
  if (!definition) throw new BusinessError('invalid-business');

  return withTransaction(async tx => {
    const business = await tx.business.findUnique({
      where: { userId_guildId_businessKey: { userId, guildId, businessKey } },
    });
    if (!business) throw new BusinessError('not-owned', { definition });

    const collected = await collectBusiness(tx, business);
    if (business.contractKey) throw new BusinessError('active-contract');
    const refund = businessRefund(definition, business.level);
    await tx.business.delete({ where: { id: business.id } });
    await tx.economy.upsert({
      where: { userId_guildId: { userId, guildId } },
      create: { userId, guildId, balance: refund + collected.amount },
      update: { balance: { increment: refund + collected.amount } },
    });
    return { business, definition, refund, collected: collected.amount };
  });
}

function errorMessage(error) {
  if (error instanceof BusinessError) {
    if (error.code === 'invalid-business') return 'Essa empresa não existe. Use `/empresa (Mercado)` para ver as opções.';
    if (error.code === 'already-owned') return `Você já possui a empresa **${error.definition.name}**.`;
    if (error.code === 'active-contract') return 'Conclua e receba o contrato antes de vender a empresa.';
    if (error.code === 'not-owned') return 'Você não possui essa empresa.';
    if (error.code === 'max-level') return `**${error.definition.name}** já está no nível máximo.`;
    if (error.code === 'funds') {
      return `Saldo insuficiente. Você possui **${formatCoins(error.available)} coins**, mas precisa de **${formatCoins(error.cost ?? error.definition.price)} coins**.`;
    }
  }
  console.error('[EMPRESA]', error);
  return 'Não foi possível concluir a operação da empresa agora.';
}

async function executeBusiness({ userId, guildId, action, businessKey, reply }) {
  if (!guildId) return replyText('❌ Este comando só pode ser usado dentro de um servidor.', reply);

  try {
    if (action === 'loja') return replyText(storeText(), reply);

    if (action === 'minhas') {
      const businesses = await listBusinesses(userId, guildId);
      if (!businesses.length) {
        return replyText(
          '## 🏢 Minhas empresas\n\nVocê ainda não possui empresas. Use `/empresa (Mercado)` para conhecer as opções.',
          reply,
        );
      }
      const totalPending = businesses.reduce(
        (sum, business) => sum + calculateBusinessIncome(business).amount,
        0,
      );
      return replyText(
        `## 🏢 Minhas empresas\n\n${businesses.map(businessLine).filter(Boolean).join('\n\n')}\n\n` +
        `💰 Total disponível para coletar: **${formatCoins(totalPending)} coins**\n` +
        `Use \`/empresa (Coletar lucros)\` para receber os lucros.`,
        reply,
      );
    }

    if (action === 'comprar') {
      const result = await buyBusiness(userId, guildId, businessKey);
      return replyText(
        `## ✅ Empresa adquirida\n\n` +
        `${result.definition.emoji} Você comprou a **${result.definition.name}** por **${formatCoins(result.definition.price)} coins**.\n` +
        `Ela começa a gerar **${formatCoins(result.definition.incomePerHour)} coins por hora**.\n\n` +
        `Use \`/empresa\` para acompanhar seu negócio.`,
        reply,
      );
    }

    if (action === 'coletar') {
      const result = await collectBusinesses(userId, guildId, businessKey);
      if (!result.total) {
        return replyText(
          '## ⏳ Ainda não há lucro disponível\n\nSuas empresas ainda estão trabalhando. Volte depois para coletar.',
          reply,
        );
      }
      const lines = result.collected.map(item =>
        `${getBusiness(item.business.businessKey)?.emoji ?? '🏢'} **${getBusiness(item.business.businessKey)?.name ?? item.business.businessKey}**: +${formatCoins(item.amount)} coins`,
      );
      return replyText(
        `## 💰 Lucro coletado\n\n${lines.join('\n')}\n\n` +
        `Total recebido na carteira: **+${formatCoins(result.total)} coins**.`,
        reply,
      );
    }

    if (action === 'melhorar') {
      const result = await upgradeBusiness(userId, guildId, businessKey);
      return replyText(
        `## 📈 Empresa melhorada\n\n` +
        `${result.definition.emoji} **${result.definition.name}** agora está no nível **${result.business.level}/${BUSINESS_MAX_LEVEL}**.\n` +
        `Investimento: **${formatCoins(result.cost)} coins**\n` +
        `Nova renda: **${formatCoins(businessIncomePerHour(result.definition, result.business.level))} coins/h**` +
        (result.collected ? `\nLucro coletado antes do upgrade: **+${formatCoins(result.collected)} coins**` : ''),
        reply,
      );
    }

    if (action === 'vender') {
      const result = await sellBusiness(userId, guildId, businessKey);
      return replyText(
        `## 🧾 Empresa vendida\n\n` +
        `${result.definition.emoji} **${result.definition.name}** nível **${result.business.level}** foi vendida.\n` +
        `Reembolso: **+${formatCoins(result.refund)} coins**` +
        (result.collected ? `\nLucro pendente coletado: **+${formatCoins(result.collected)} coins**` : ''),
        reply,
      );
    }

    return replyText('Use `/empresa (Mercado)`, `/empresa (Mercado)`, `/empresa`, `/empresa (Coletar lucros)`, `/empresa (Gerenciar)` ou `/empresa (Gerenciar)`.', reply);
  } catch (error) {
    return replyText(`❌ ${errorMessage(error)}`, reply);
  }
}


const B=(id,label,style=ButtonStyle.Secondary)=>new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
const line=(c,t)=>c.addTextDisplayComponents(new TextDisplayBuilder().setContent(t));
const row=(c,...items)=>c.addActionRowComponents(new ActionRowBuilder().addComponents(...items));
const sep=c=>c.addSeparatorComponents(new SeparatorBuilder());
const panel=c=>({components:[c],flags:MessageFlags.IsComponentsV2,allowedMentions:{parse:[]}});
const money=n=>formatCoins(n)+' coins';
const timer=t=>'<t:'+Math.floor(new Date(t).getTime()/1000)+':R>';
const bid=(owner,action,key='')=>'biz:'+owner+':'+action+(key?':'+key:'');
export async function startContract(userId,guildId,key,contractKey){
 return withTransaction(async tx=>{
  const def=getBusiness(key),contract=CONTRACTS.find(x=>x.key===contractKey);
  const b=await tx.business.findUnique({where:{userId_guildId_businessKey:{userId,guildId,businessKey:key}}});
  if(!def||!contract||!b)throw new BusinessError('not-owned');
  if(b.contractKey)throw new BusinessError('active-contract');
  const now=Date.now(),day=dayKey(now);
  // A per-user day claim survives selling/rebuying a business. Scoped to the guild and business.
  const claim=await tx.businessContractDay.findUnique({where:{guildId_userId_businessKey_day:{guildId,userId,businessKey:key,day}}});
  if(claim)return 'Esta empresa já iniciou um contrato hoje.';
  const q=contractQuote(contract,b.level,businessIncomePerHour(def,b.level));
  if(!q.available)return 'Este contrato exige nível '+contract.level+'.';
  if(q.cost){const spent=await spendCoins(tx,{userId,guildId,amount:q.cost});if(!spent.ok)return 'Saldo insuficiente: precisa de '+money(q.cost)+'.';}
  await tx.businessContractDay.create({data:{guildId,userId,businessKey:key,day}});
  await tx.business.update({where:{id:b.id},data:{contractKey:contract.key,contractEndsAt:new Date(now+contract.minutes*60000),contractReward:q.reward,contractDay:day}});
  return 'Contrato iniciado! Receita garantida de '+money(q.reward)+' quando concluir.';
 });
}
export async function claimContract(userId,guildId,key){
 return withTransaction(async tx=>{
  const b=await tx.business.findUnique({where:{userId_guildId_businessKey:{userId,guildId,businessKey:key}}});
  if(!b?.contractKey)return 'Não há contrato pendente.';
  if(!b.contractEndsAt||b.contractEndsAt.getTime()>Date.now())return 'O contrato ainda está em andamento.';
  const reward=b.contractReward;
  await tx.business.update({where:{id:b.id},data:{contractKey:null,contractEndsAt:null,contractReward:0,contractsDone:{increment:1},totalEarned:{increment:reward}}});
  await tx.economy.upsert({where:{userId_guildId:{userId,guildId}},create:{userId,guildId,balance:reward},update:{balance:{increment:reward}}});
  return 'Contrato entregue! +'+money(reward)+' na carteira.';
 });
}
// One thumbnail, at most a few lines of metrics; all actions remain native Discord components.
async function businessPanel(userId,guildId,page='home',key='',notice=''){
 const [businesses,eco]=await Promise.all([listBusinesses(userId,guildId),prisma.economy.findUnique({where:{userId_guildId:{userId,guildId}}})]);
 const c=new ContainerBuilder(),owned=new Map(businesses.map(b=>[b.businessKey,b])),now=Date.now(),files=[];
 const validBusinesses=businesses.filter(b=>getBusiness(b.businessKey));
 const header=async(title,body,art=null)=>{
  const text='## '+title+'\n'+body;
  if(art){try{const data=await businessThumbnail(art);files.push(new AttachmentBuilder(data,{name:'business-thumb.png'}));c.addSectionComponents(new SectionBuilder().addTextDisplayComponents(new TextDisplayBuilder().setContent(text)).setThumbnailAccessory(new ThumbnailBuilder().setURL('attachment://business-thumb.png').setDescription('Ilustração da empresa')));}catch(e){console.warn('[BUSINESS ART]',e?.name);line(c,text);}}
  else line(c,text);
  if(notice)line(c,'-# '+notice);
 };
 const back=()=>row(c,B(bid(userId,'home'),'Voltar'));
 const finish=()=>({...panel(c),files,attachments:[]});
 if(page==='home'){
  const income=businesses.reduce((n,b)=>n+calculateBusinessIncome(b,now).incomePerHour,0),pending=businesses.reduce((n,b)=>n+calculateBusinessIncome(b,now).amount,0);
  const ready=businesses.filter(b=>b.contractKey&&b.contractEndsAt?.getTime()<=now).length;
  await header('Midas Business','-# Seu império empresarial\n**'+money(pending)+'** disponíveis para coletar\n'+money(income)+'/h · '+businesses.length+'/'+BUSINESS_DEFS.length+' empresas\n-# Saldo: '+money(totalCoins(eco))+(ready?' · '+ready+' contrato(s) pronto(s)':''),'home');
  if(validBusinesses.length)row(c,new StringSelectMenuBuilder().setCustomId(bid(userId,'manage')).setPlaceholder('Minhas empresas').addOptions(validBusinesses.map(b=>({label:getBusiness(b.businessKey).name,value:b.businessKey,emoji:getBusiness(b.businessKey).emoji,description:'Nível '+b.level+(b.contractKey?' · '+(b.contractEndsAt?.getTime()<=now?'Contrato pronto':'Em contrato'):' · '+money(calculateBusinessIncome(b,now).amount)+' disponíveis')}))));
  row(c,B(bid(userId,'store'),'Mercado',ButtonStyle.Primary),B(bid(userId,'collect'),'Coletar').setDisabled(!pending),B(bid(userId,'rank'),'Ranking'),B(bid(userId,'home'),'Atualizar'));
 }else if(page==='store'){
  const available=[...BUSINESS_DEFS].filter(d=>!owned.has(d.key)).sort((a,b)=>a.price-b.price);
  await header('Mercado empresarial','**'+available.length+' negócios disponíveis**\n-# Saldo: '+money(totalCoins(eco))+'\n'+(available.length?'Selecione uma empresa para conferir os detalhes.':'Você já possui todos os negócios.'),'store');
  if(available.length)row(c,new StringSelectMenuBuilder().setCustomId(bid(userId,'inspect')).setPlaceholder('Escolher empresa').addOptions(available.map(d=>({label:d.name,value:d.key,emoji:d.emoji,description:money(d.price)+' · '+money(d.incomePerHour)+'/h'}))));back();
 }else if(page==='rank'){
  const top=await prisma.business.groupBy({by:['userId'],where:{guildId},_sum:{totalEarned:true},orderBy:{_sum:{totalEarned:'desc'}},take:10});
  await header('Ranking empresarial','-# Receita registrada nas empresas atuais\n'+(top.length?top.map((x,i)=>(i+1)+'. <@'+x.userId+'> · '+money(x._sum.totalEarned??0)).join('\n'):'Nenhuma empresa registrada.'));back();
 }else{
  const d=getBusiness(key),b=owned.get(key);if(!d)return businessPanel(userId,guildId,'home','','Empresa indisponível.');
  if(!b){
   await header(d.name,d.description+'\n**'+money(d.price)+'** · '+money(d.incomePerHour)+'/h',d.key);
   row(c,B(bid(userId,'buy',key),'Comprar',ButtonStyle.Success),B(bid(userId,'store'),'Voltar'));return finish();
  }
  const income=calculateBusinessIncome(b,now),storage=Math.min(100,Math.floor(income.amount/(income.incomePerHour*BUSINESS_STORAGE_HOURS)*100));
  if(page==='sell_confirm'){
   await header('Vender '+d.name,'**Reembolso:** '+money(businessRefund(d,b.level))+'\n-# Mais '+money(income.amount)+' de lucro pendente.',d.key);
   row(c,B(bid(userId,'sell',key),'Confirmar venda',ButtonStyle.Danger).setDisabled(!!b.contractKey),B(bid(userId,'view',key),'Cancelar'));return finish();
  }
  if(page==='contracts'){
   const daily=await prisma.businessContractDay.findUnique({where:{guildId_userId_businessKey_day:{guildId,userId,businessKey:key,day:dayKey(now)}}});
   await header('Contratos · '+d.name,b.contractKey?'Você tem um contrato em andamento.':daily?'Contrato diário já utilizado.':'-# Um contrato por dia · renda passiva mantida\nEscolha uma proposta de acordo com seu nível.',d.key);
   if(!daily&&!b.contractKey)row(c,new StringSelectMenuBuilder().setCustomId(bid(userId,'contract_select',key)).setPlaceholder('Escolher contrato').addOptions(CONTRACTS.filter(x=>b.level>=x.level).map(x=>{const q=contractQuote(x,b.level,income.incomePerHour);return {label:x.name,value:x.key,emoji:x.emoji,description:x.minutes+' min · lucro '+money(q.profit)+' · custo '+money(q.cost)};})));
   row(c,B(bid(userId,'view',key),'Voltar'));return finish();
  }
  await header(d.name,'-# Nível '+b.level+'/'+BUSINESS_MAX_LEVEL+' · '+money(income.incomePerHour)+'/h\n**'+money(income.amount)+'** para coletar\n-# Armazenamento '+storage+'% · '+b.contractsDone+' contratos concluídos',d.key);
  if(b.contractKey){const contract=CONTRACTS.find(x=>x.key===b.contractKey);line(c,'**'+(contract?.name??'Contrato comercial')+'** · '+money(b.contractReward)+'\n-# Entrega '+timer(b.contractEndsAt));row(c,B(bid(userId,'claim',key),'Receber contrato',ButtonStyle.Success).setDisabled(b.contractEndsAt?.getTime()>now));}
  else row(c,B(bid(userId,'contracts',key),'Contratos',ButtonStyle.Secondary));
  row(c,B(bid(userId,'upgrade_confirm',key),'Melhorar',ButtonStyle.Primary).setDisabled(b.level>=BUSINESS_MAX_LEVEL),B(bid(userId,'sell_confirm',key),'Vender').setDisabled(!!b.contractKey),B(bid(userId,'home'),'Voltar'));
 }
 return finish();
}
export async function handleBusinessInteraction(i){
 const [,owner,action,key,extra]=i.customId.split(':');
 if(!i.guildId||owner!==i.user.id)return i.reply({content:'Este painel pertence a outro membro. Use /empresa para abrir o seu.',flags:MessageFlags.Ephemeral});
 await i.deferUpdate();
 const userId=i.user.id,guildId=i.guildId;
 let page='home',target=key,notice='';
 try{
  if(action==='home'||action==='store'||action==='rank')page=action;
  else if(action==='manage'||action==='inspect'){page='view';target=i.values[0];}
  else if(['view','sell_confirm','contracts'].includes(action))page=action;
  else if(action==='upgrade_confirm'){
   const d=getBusiness(key),b=(await listBusinesses(userId,guildId)).find(x=>x.businessKey===key);if(!d||!b)throw new BusinessError('not-owned');
   if(b.level>=BUSINESS_MAX_LEVEL)throw new BusinessError('max-level',{definition:d});
   const c=new ContainerBuilder();line(c,'## Melhorar '+d.name+'\nNível **'+b.level+' → '+(b.level+1)+'**\n**Custo:** '+money(businessUpgradeCost(d,b.level))+'\n**Nova renda:** '+money(businessIncomePerHour(d,b.level+1))+'/h');row(c,B(bid(userId,'upgrade',key),'Confirmar melhoria',ButtonStyle.Success),B(bid(userId,'view',key),'Cancelar'));return i.editReply({...panel(c),attachments:[],files:[]});
  }
  else if(action==='collect'){const r=await collectBusinesses(userId,guildId);notice='Lucro recebido: '+money(r.total);}
  else if(action==='buy'){const r=await buyBusiness(userId,guildId,key);page='view';notice='Empresa adquirida por '+money(r.definition.price)+'.';}
  else if(action==='upgrade'){const r=await upgradeBusiness(userId,guildId,key);page='view';notice='Empresa melhorada para nível '+r.business.level+'.';}
  else if(action==='sell'){const r=await sellBusiness(userId,guildId,key);notice='Empresa vendida por '+money(r.refund)+' mais '+money(r.collected)+' de lucro.';}
  else if(action==='claim'){page='view';notice=await claimContract(userId,guildId,key);}
  else if(action==='contract_select'){
   const contract=CONTRACTS.find(x=>x.key===i.values[0]),b=(await listBusinesses(userId,guildId)).find(x=>x.businessKey===key),d=getBusiness(key);
   if(!contract||!b||!d)throw new BusinessError('not-owned');
   const q=contractQuote(contract,b.level,businessIncomePerHour(d,b.level)),c=new ContainerBuilder();
   line(c,'## '+contract.emoji+' '+contract.name+'\n-# '+d.name+' · '+contract.minutes+' min\n**Investimento:** '+money(q.cost)+'\n**Receita:** '+money(q.reward)+' · lucro '+money(q.profit));
   row(c,B(bid(userId,'contract',key)+':'+contract.key,'Iniciar contrato',ButtonStyle.Success).setDisabled(!q.available),B(bid(userId,'view',key),'Cancelar'));
   return i.editReply({...panel(c),attachments:[],files:[]});
  }else if(action==='contract'){page='view';notice=await startContract(userId,guildId,key,extra);}
  else return i.followUp({content:'Ação indisponível.',flags:MessageFlags.Ephemeral});
 }catch(e){notice=errorMessage(e);page=key?'view':'home';}
 return i.editReply(await businessPanel(userId,guildId,page,target,notice));
}

const cmdEmpresa = {
  data: new SlashCommandBuilder()
    .setName('empresa')
    .setDescription('Abra seu painel de empresas e contratos')
    .addStringOption(o=>o.setName('acao').setDescription('Atalho opcional').addChoices(...['loja','minhas','comprar','coletar','melhorar','vender'].map(value=>({name:value,value}))))
    .addStringOption(o=>businessChoice(o.setName('negocio').setDescription('Empresa para a ação selecionada'))),
  name: 'empresa',
  aliases: ['empresas', 'negocio', 'negocios'],

  async execute(interaction) {
    if(!interaction.guildId)return interaction.reply({content:'Use em um servidor.',flags:MessageFlags.Ephemeral});
    const action = interaction.options.getString('acao');
    if(!action||action==='minhas'||action==='loja'){await interaction.deferReply({flags:MessageFlags.Ephemeral});return interaction.editReply(await businessPanel(interaction.user.id,interaction.guildId,action==='loja'?'store':'home'));}
    return executeBusiness({
      userId: interaction.user.id,
      guildId: interaction.guildId,
      action,
      businessKey: interaction.options.getString('negocio'),
      reply: payload => interaction.reply(payload),
    });
  },

  async executePrefix(message, args) {
    const aliases = {
      loja: 'loja',
      catalogo: 'loja',
      catálogo: 'loja',
      minhas: 'minhas',
      meus: 'minhas',
      status: 'minhas',
      comprar: 'comprar',
      compra: 'comprar',
      coletar: 'coletar',
      receber: 'coletar',
      melhorar: 'melhorar',
      upgrade: 'melhorar',
      vender: 'vender',
      venda: 'vender',
    };
    const action = aliases[args[0]?.toLowerCase()];
    if(message.guildId&&(!action||action==='minhas'||action==='loja'))return message.reply(await businessPanel(message.author.id,message.guildId,action==='loja'?'store':'home'));
    return executeBusiness({
      userId: message.author.id,
      guildId: message.guildId,
      action,
      businessKey: args[1]?.toLowerCase() ?? null,
      reply: payload => message.reply(payload),
    });
  },
};

export default cmdEmpresa;