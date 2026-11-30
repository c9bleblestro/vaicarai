import {logEvent} from '../../utils/superLogs.js';
import {
  SlashCommandBuilder,
  AttachmentBuilder,
  ActionRowBuilder,
  ContainerBuilder,
  TextDisplayBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  MessageFlags,
} from 'discord.js';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { REWARD_PERIODS, activeStreak, dailyMilestones, makeWorkChallenge, timeLeft, cosmeticCandidates, ECONOMY_COSMETICS } from '../../utils/economyProgress.js';
import prisma from '../../database/client.js';
import { Prisma } from '@prisma/client';
import { getEmoji } from '../../utils/emojiManager.js';
import { generateBalanceCard, generateTopCard, generateEconomyRewardArt } from '../../utils/economyCards.js';
import { spendCoins, totalCoins } from '../../utils/economyFunds.js';
import { ROBBERY_WEAPONS, getRobberyWeapon } from '../../utils/robberyData.js';
import { hasConfiguredEconomyBypass } from '../../utils/economyPermissions.js';
import { isEconomyGameActive } from '../../utils/gameHandlers.js';

// ─── Emojis — resolvidos como application emojis (sem dependência de boost) ──
const COIN = () => getEmoji('futecoins');
const CAL  = () => getEmoji('calendario');
const STAR = () => getEmoji('4branco_estrela');
const CLK  = () => getEmoji('relogio');
const KNIFE = '<:05_angels:1507575385074831441>';
const ROBBERY_BANNER_PATH = fileURLToPath(new URL('../../../assets/roubo-banner.jpg', import.meta.url));
const ARREST_BANNER_PATH = fileURLToPath(new URL('../../../assets/prisao-banner.gif', import.meta.url));

// ─── V2 helpers ───────────────────────────────────────────────────────────────

function v2Rich(text) {
  const c = new ContainerBuilder()
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(text));
  return { components: [c], flags: MessageFlags.IsComponentsV2 };
}

function v2Err(text) {
  const c = new ContainerBuilder()
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(`❌  ${text}`));
  return { components: [c], flags: MessageFlags.IsComponentsV2, ephemeral: true };
}

function robberyPayload(text, arrested = false, ephemeral = false) {
  const filename = arrested ? 'prisao-banner.gif' : 'roubo-banner.jpg';
  const attachment = new AttachmentBuilder(
    arrested ? ARREST_BANNER_PATH : ROBBERY_BANNER_PATH,
    { name: filename },
  );
  const c = new ContainerBuilder()
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(text))
    .addMediaGalleryComponents(
      new MediaGalleryBuilder().addItems(
        new MediaGalleryItemBuilder().setURL(`attachment://${filename}`),
      ),
    );
  return {
    components: [c],
    files: [attachment],
    flags: MessageFlags.IsComponentsV2,
    ...(ephemeral ? { ephemeral: true } : {}),
  };
}

function rewardPayload(kind,text,data,components=[],animated=false){
  try{
    const buf=generateEconomyRewardArt(kind,data,animated);
    const filename='economia-'+kind+(buf.subarray(0,3).toString()==='GIF'?'.gif':'.png');
    const c=new ContainerBuilder().addTextDisplayComponents(new TextDisplayBuilder().setContent(text))
      .addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL('attachment://'+filename)));
    return {components:[c,...components],files:[new AttachmentBuilder(buf,{name:filename})],flags:MessageFlags.IsComponentsV2};
  }catch(error){console.warn('[economy-art]',error?.message??error);return {...v2Rich(text),components:[...v2Rich(text).components,...components]};}
}
function trabalhoPayload(text,components=[],data={},animated=false){
  return rewardPayload('work',text,data,components,animated);
}

// ─── Eco helpers ──────────────────────────────────────────────────────────────

const DAILY_AMOUNT  = () => Math.floor(Math.random() * 1001) + 1000;
const WEEKLY_AMOUNT = () => Math.floor(Math.random() * 3001) + 3000;
const MONTHLY_AMOUNT = () => Math.floor(Math.random() * 15001) + 15000;
const DAILY_CD      = 24 * 60 * 60 * 1000;
const WEEKLY_CD     = 7 * 24 * 60 * 60 * 1000;
const MONTHLY_CD    = 30 * 24 * 60 * 60 * 1000;
const WORK_CD       = 60 * 60 * 1000;
const WORK_LEVEL_MAX = 10;
const WORK_XP_PER_LEVEL = 100;
const ROB_CD        = 60 * 60 * 1000;
const DEFAULT_ROBBERY_WEAPON = 'faca';
const ROBBERY_FINE_MIN = 1500;

export const WORK_JOBS = Object.freeze([
  {
    key: 'entregador',
    name: 'Entregador de pizza',
    emoji: '🍕',
    minLevel: 1,
    min: 450,
    max: 700,
    xp: 25,
    description: 'Entrega pizzas quentes e desvia de cachorros.',
  },
  {
    key: 'freelancer',
    name: 'Freelancer digital',
    emoji: '💻',
    minLevel: 2,
    min: 700,
    max: 1050,
    xp: 30,
    description: 'Resolve bugs e cobra por hora de reunião.',
  },
  {
    key: 'investidor',
    name: 'Investidor Midas',
    emoji: '📈',
    minLevel: 4,
    min: 1000,
    max: 1550,
    xp: 35,
    description: 'Compra baixo e finge que sabia que ia subir.',
  },
  {
    key: 'gerente',
    name: 'Gerente de negócios',
    emoji: '🏢',
    minLevel: 6,
    min: 1450,
    max: 2200,
    xp: 45,
    description: 'Participa de reuniões que poderiam ser mensagens.',
  },
  {
    key: 'magnata',
    name: 'Magnata do servidor',
    emoji: '👑',
    minLevel: 8,
    min: 2100,
    max: 3200,
    xp: 55,
    description: 'Ganha dinheiro até quando está aparentemente parado.',
  },
]);

const WORK_MESSAGES = Object.freeze({
  entregador: [
    'Você entregou uma pizza e recebeu gorjeta porque não comeu o recheio no caminho.',
    'Você venceu o trânsito, três cachorros e uma rua sem saída.',
  ],
  freelancer: [
    'Você resolveu um bug que ninguém sabia explicar e cobrou taxa de urgência.',
    'Você entrou numa reunião que poderia ser uma mensagem e saiu com pagamento.',
  ],
  investidor: [
    'Você analisou o mercado Midas e apostou antes da notícia sair.',
    'Você comprou uma ação duvidosa e, por algum milagre, ela subiu.',
  ],
  gerente: [
    'Você aprovou uma reunião sobre outra reunião e recebeu seu salário.',
    'Você delegou tudo com confiança e chamou isso de liderança.',
  ],
  magnata: [
    'Seu dinheiro trabalhou enquanto você olhava para o saldo.',
    'Você assinou um contrato tão lucrativo que até o banco ficou desconfiado.',
  ],
});

export function workLevelFromXp(workXp = 0) {
  return Math.min(
    WORK_LEVEL_MAX,
    Math.floor(Math.max(0, Number(workXp) || 0) / WORK_XP_PER_LEVEL) + 1,
  );
}

function workProgress(workXp, level) {
  if (level >= WORK_LEVEL_MAX) return `${workXp} XP · nível máximo`;
  return `${workXp % WORK_XP_PER_LEVEL}/${WORK_XP_PER_LEVEL} XP para o nível ${level + 1}`;
}

function randomBetween(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function workMenuPayload(eco) {
  const workXp = Number(eco.workXp ?? 0);
  const level = workLevelFromXp(workXp);
  const availableJobs = WORK_JOBS.filter(job => job.minLevel <= level);
  const nextJob = WORK_JOBS.find(job => job.minLevel > level);
  const menu = new StringSelectMenuBuilder()
    .setCustomId(`work_select:${eco.userId}`)
    .setPlaceholder('Escolha uma profissão');

  menu.addOptions(
    availableJobs.map(job => new StringSelectMenuOptionBuilder()
      .setLabel(`${job.emoji} ${job.name}`)
      .setValue(job.key)
      .setDescription(`${job.min.toLocaleString('pt-BR')}-${job.max.toLocaleString('pt-BR')} coins · +${job.xp} XP`)),
  );

  const lockedText = nextJob
    ? `\nPróxima profissão: **${nextJob.name}** no nível **${nextJob.minLevel}**.`
    : '\nVocê desbloqueou todas as profissões!';
  return trabalhoPayload(
    `## 💼 Central de Trabalho\n\n` +
    `**Nível trabalhista:** ${level}/${WORK_LEVEL_MAX}\n` +
    `**Progresso:** ${workProgress(workXp, level)}\n\n` +
    `${availableJobs.map(job => `${job.emoji} **${job.name}** — ${job.min.toLocaleString('pt-BR')}–${job.max.toLocaleString('pt-BR')} coins`).join('\n')}` +
    `${lockedText}\n\nEscolha uma profissão para trabalhar:`,
    [new ActionRowBuilder().addComponents(menu)],
    {status:'Nível '+level+' / 10',subtitle:'CARREIRA',detail:workProgress(workXp,level),footer:nextJob?'Próxima: '+nextJob.name:'Todas as profissões desbloqueadas'},
  );
}

function msToHuman(ms) {
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  if (h) return `${h}h ${m}m`;
  if (m) return `${m}m ${s}s`;
  return `${s}s`;
}

async function getEco(userId, guildId, db = prisma) {
  return db.economy.upsert({
    where:  { userId_guildId: { userId, guildId } },
    create: { userId, guildId },
    update: {},
  });
}

export async function claimRewardAtomic({userId,guildId,kind,canBypassCooldown=false,now=Date.now(),db=prisma,amountFactory}){
  const p=REWARD_PERIODS[kind];if(!p||kind==='work')throw Error('Recompensa inválida');
  await getEco(userId,guildId,db);
  return db.$transaction(async tx=>{
    const eco=await tx.economy.findUnique({where:{userId_guildId:{userId,guildId}}});
    const diff=now-(eco[p.field]?.getTime()??0);
    if(!canBypassCooldown&&diff<p.cooldown)return {ok:false,remaining:p.cooldown-diff,streak:activeStreak(eco,now),next:now+p.cooldown-diff};
    // Compare-and-set also prevents a simultaneous slash/prefix claim.
    const streak=kind==='daily'?activeStreak(eco,now)+1:0;
    const bonus=kind==='daily'?Math.min(streak,30)*.02:0;
    const base=amountFactory?amountFactory():randomBetween(p.min,p.max);
    const amount=Math.floor(base*(1+bonus));
    const result=await tx.economy.updateMany({where:{userId,guildId,[p.field]:eco[p.field]},data:{balance:{increment:amount},[p.field]:new Date(now),...(kind==='daily'?{dailyStreak:streak}:{})}});
    if(result.count!==1)return {ok:false,remaining:p.cooldown,streak:activeStreak(eco,now),next:now+p.cooldown};
    const unlocked=[];
    if(diff>=p.cooldown){for(const key of cosmeticCandidates(kind,streak)){
      const grant=await tx.userPurchase.createMany({data:[{userId,guildId,itemType:'economy_cosmetic',itemRef:key}],skipDuplicates:true});
      if(grant.count)unlocked.push(ECONOMY_COSMETICS[key]);
    }}
    return {ok:true,amount,base,streak,bonus,unlocked,next:now+p.cooldown};
  });
}
async function claimPeriodicReward({userId,guildId,member,reply,field,amountFactory}){
  const kind={lastDaily:'daily',lastWeekly:'weekly',lastMonthly:'monthly'}[field],p=REWARD_PERIODS[kind];
  const canBypassCooldown=await hasConfiguredEconomyBypass({guildId,member});
  const result=await claimRewardAtomic({userId,guildId,kind,canBypassCooldown,amountFactory});
  const next='<t:'+Math.floor(result.next/1000)+':R>';
  const milestones=kind==='daily'?dailyMilestones(result.streak).filter(m=>m.achieved).map(m=>m.day+' dias').join(', '):'';
  if(!result.ok)return reply(rewardPayload(kind,'## '+p.label+' — já resgatado\nPróximo resgate '+next+'.',{status:timeLeft(result.remaining),streak:result.streak,bonus:Math.min(result.streak,30)*2,detail:'Baú indisponível',footer:'Volte quando o tempo acabar.'}));
  const title='## '+p.label+' resgatado!\n'+COIN()+' **+'+result.amount.toLocaleString('pt-BR')+' coins**\n'+(kind==='daily'?'Sequência: **'+result.streak+' dias** • bônus: **'+Math.round(result.bonus*100)+'%**\n'+(milestones?'Marcos da sequência: '+milestones+'\n':''):'')+(result.unlocked?.length?'Nova decoração: **'+result.unlocked.join(', ')+'**. Equipe no Estúdio de perfil.\n':'')+'Próximo resgate '+next+'.';
  return reply(rewardPayload(kind,title,{amount:result.amount,streak:result.streak,bonus:Math.round(result.bonus*100),detail:'Recompensa creditada',footer:'Próximo resgate em '+timeLeft(p.cooldown)},[],true));
}

class RobberyError extends Error {
  constructor(code, data = {}) {
    super(code);
    this.code = code;
    Object.assign(this, data);
  }
}

const ROBBERY_MSGS = [
  'Você distraiu a vítima com um “olha, um pombo!” e saiu correndo.',
  'Você vestiu o moletom mais suspeito do servidor e entrou em ação.',
  'A vítima estava olhando o saldo... você estava olhando a vítima.',
  'Você fez um curso intensivo de “mão leve” e acabou de se formar.',
  'Você chegou tão silenciosamente que até o saldo pediu desculpas.',
];

async function robUser(thiefId, victimId, guildId, canBypassCooldown = false) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await prisma.$transaction(async tx => {
        const now = Date.now();
        const thief = await getEco(thiefId, guildId, tx);
        const victim = await getEco(victimId, guildId, tx);
        const criminal = await tx.criminalRecord.upsert({
          where: { userId_guildId: { userId: thiefId, guildId } },
          create: { userId: thiefId, guildId },
          update: {},
        });
        if (criminal.debt > 0) {
          throw new RobberyError('fine', { debt: criminal.debt });
        }
        const ownedWeapons = await tx.userPurchase.findMany({
          where: { userId: thiefId, itemType: 'weapon' },
        });
        const weaponKeys = new Set(ownedWeapons.map(item => item.itemRef));
        const weapon = ROBBERY_WEAPONS
          .filter(item => weaponKeys.has(item.key) || item.key === DEFAULT_ROBBERY_WEAPON)
          .sort((a, b) => b.stealMultiplier - a.stealMultiplier)[0] ?? getRobberyWeapon(DEFAULT_ROBBERY_WEAPON);
        const elapsed = now - (thief.lastRob?.getTime() ?? 0);

        if (!canBypassCooldown && elapsed < ROB_CD) {
          throw new RobberyError('cooldown', { remaining: ROB_CD - elapsed });
        }
        if (victim.balance <= 0) {
          throw new RobberyError('no-money');
        }

        const stolen = Math.min(victim.balance, Math.floor(victim.balance * 0.5 * weapon.stealMultiplier));
        if (stolen <= 0) {
          throw new RobberyError('too-little');
        }

        await tx.economy.update({
          where: { userId_guildId: { userId: victimId, guildId } },
          data: { balance: { decrement: stolen } },
        });
        const arrested = Math.random() < weapon.arrestChance;
        const fine = arrested
          ? Math.max(ROBBERY_FINE_MIN, Math.floor(stolen * (0.35 + weapon.arrestChance)))
          : 0;
        const updatedThief = await tx.economy.update({
          where: { userId_guildId: { userId: thiefId, guildId } },
          data: { balance: { increment: stolen }, lastRob: new Date(now) },
        });
        await tx.criminalRecord.update({
          where: { userId_guildId: { userId: thiefId, guildId } },
          data: {
            crimes: { increment: 1 },
            arrests: arrested ? { increment: 1 } : undefined,
            debt: fine ? { increment: fine } : undefined,
            lastCrime: new Date(now),
          },
        });

        return {
          stolen,
          victimRemaining: victim.balance - stolen,
          thiefBalance: updatedThief.balance,
          weapon,
          arrested,
          fine,
        };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error?.code === 'P2034' && attempt < 2) continue;
      throw error;
    }
  }
}

function robberyError(error) {
  if (error instanceof RobberyError) {
    if (error.code === 'cooldown')
      return v2Err(`${KNIFE} Você já está sendo procurado pela polícia! Espere **${msToHuman(error.remaining)}** para tentar outro roubo.`);
    if (error.code === 'fine')
      return robberyPayload(
        `${KNIFE} Você está preso! Pague a multa de **${error.debt.toLocaleString('pt-BR')} ${COIN()}** com \`/ficha pagar\` antes de roubar novamente.`,
        true,
        true,
      );
    if (error.code === 'no-money')
      return v2Err(`${KNIFE} Essa pessoa está lisa: não há dinheiro em mãos para roubar.`);
    if (error.code === 'too-little')
      return v2Err(`${KNIFE} A carteira tinha tão pouco que até o roubo ficou sem troco.`);
  }
  console.error('[ROUBO]', error);
  return v2Err('O plano deu errado e a polícia apareceu. Tente novamente em instantes.');
}

// ─── /roubar ───────────────────────────────────────────────────────────────────
const cmdRoubar = {
  data: new SlashCommandBuilder()
    .setName('roubar')
    .setDescription('Roube 50% das coins na carteira de alguém (1h cooldown)')
    .addUserOption(o =>
      o.setName('usuario')
        .setDescription('A vítima do roubo')
        .setRequired(true),
    ),
  name: 'roubar',
  aliases: ['roubo', 'assaltar', 'assalto'],

  async execute(interaction) {
    const target = interaction.options.getUser('usuario');
    if (target.id === interaction.user.id) return interaction.reply(v2Err(`${KNIFE} Você não pode roubar a própria carteira. Isso é só transferir dinheiro com passos extras.`));
    if (target.bot) return interaction.reply(v2Err(`${KNIFE} Bots não carregam carteira. A tentativa foi vergonhosa.`));

    try {
      const canBypassCooldown = await hasConfiguredEconomyBypass({
        guildId: interaction.guildId,
        member: interaction.member,
      });
      const result = await robUser(interaction.user.id, target.id, interaction.guildId, canBypassCooldown);
      const scene = ROBBERY_MSGS[Math.floor(Math.random() * ROBBERY_MSGS.length)];
      return interaction.reply(robberyPayload(
        `## ${KNIFE} Roubo concluído!\n` +
        `${scene}\n\n` +
        `${interaction.user} surrupiou ${COIN()} **${result.stolen.toLocaleString('pt-BR')}** de ${target} usando **${result.weapon.name}**.\n` +
        `💸 A vítima ficou com ${COIN()} **${result.victimRemaining.toLocaleString('pt-BR')}**.\n\n` +
        `${result.arrested ? `🚔 A polícia chegou! Você foi preso e recebeu uma multa de **${result.fine.toLocaleString('pt-BR')} ${COIN()}**. Pague com \`/ficha pagar\` para voltar a roubar.\n\n` : ''}` +
        `${CLK()} ${result.weapon.name} descansa por **1 hora** antes do próximo golpe.`,
        result.arrested,
      ));
    } catch (error) {
      return interaction.reply(robberyError(error));
    }
  },

  async executePrefix(message) {
    const target = message.mentions.users.first();
    if (!target) return message.reply(v2Err(`${KNIFE} Mencione alguém. Ex: \`savage roubar @usuario\``));
    if (target.id === message.author.id) return message.reply(v2Err(`${KNIFE} Você não pode roubar a própria carteira. Isso é só transferir dinheiro com passos extras.`));
    if (target.bot) return message.reply(v2Err(`${KNIFE} Bots não carregam carteira. A tentativa foi vergonhosa.`));

    try {
      const canBypassCooldown = await hasConfiguredEconomyBypass({
        guildId: message.guildId,
        member: message.member,
      });
      const result = await robUser(message.author.id, target.id, message.guildId, canBypassCooldown);
      const scene = ROBBERY_MSGS[Math.floor(Math.random() * ROBBERY_MSGS.length)];
      return message.reply(robberyPayload(
        `## ${KNIFE} Roubo concluído!\n` +
        `${scene}\n\n` +
        `${message.author} surrupiou ${COIN()} **${result.stolen.toLocaleString('pt-BR')}** de ${target} usando **${result.weapon.name}**.\n` +
        `💸 A vítima ficou com ${COIN()} **${result.victimRemaining.toLocaleString('pt-BR')}**.\n\n` +
        `${result.arrested ? `🚔 A polícia chegou! Você foi preso e recebeu uma multa de **${result.fine.toLocaleString('pt-BR')} ${COIN()}**. Pague com \`savage ficha pagar\` para voltar a roubar.\n\n` : ''}` +
        `${CLK()} ${result.weapon.name} descansa por **1 hora** antes do próximo golpe.`,
        result.arrested,
      ));
    } catch (error) {
      return message.reply(robberyError(error));
    }
  },
};

// ─── /saldo ───────────────────────────────────────────────────────────────────
const cmdSaldo = {
  data: new SlashCommandBuilder()
    .setName('saldo')
    .setDescription('💰 Veja seu saldo de coins (ou de outro membro)')
    .addUserOption(o => o.setName('usuario').setDescription('Membro alvo (opcional)')),
  name: 'saldo',
  aliases: ['eco', 'economia', 'dinheiro', 'bal'],

  async execute(interaction) {
    const target    = interaction.options.getUser('usuario') ?? interaction.user;
    const eco       = await getEco(target.id, interaction.guildId);
    const member    = await interaction.guild.members.fetch(target.id).catch(() => null);
    const username  = member?.displayName ?? target.username;
    const avatarUrl = target.displayAvatarURL({ extension: 'png', size: 256 });
    const buf = await generateBalanceCard({ username, avatarUrl, balance: eco.balance, bank: eco.bank });
    return interaction.reply({ files: [new AttachmentBuilder(buf, { name: 'saldo.png' })] });
  },

  async executePrefix(message, args) {
    // Mantém `savage economia` como alias de saldo, mas permite usar o novo
    // subcomando administrativo sem alterar os aliases existentes.
    if (['operador', 'admin'].includes(args[0]?.toLowerCase())) {
      const { default: operatorCommand } = await import('./operador.js');
      return operatorCommand.executePrefix(message, args);
    }
    const target    = message.mentions.users.first() ?? message.author;
    const eco       = await getEco(target.id, message.guildId);
    const member    = await message.guild.members.fetch(target.id).catch(() => null);
    const username  = member?.displayName ?? target.username;
    const avatarUrl = target.displayAvatarURL({ extension: 'png', size: 256 });
    const buf = await generateBalanceCard({ username, avatarUrl, balance: eco.balance, bank: eco.bank });
    return message.reply({ files: [new AttachmentBuilder(buf, { name: 'saldo.png' })] });
  },
};

// ─── /daily ───────────────────────────────────────────────────────────────────
const cmdDaily = {
  data:new SlashCommandBuilder().setName('daily').setDescription('Colete sua recompensa diária'),
  name:'daily',aliases:['diario','d'],
  async execute(i){await i.deferReply();return claimPeriodicReward({userId:i.user.id,guildId:i.guildId,member:i.member,reply:p=>i.editReply(p),field:'lastDaily',amountFactory:DAILY_AMOUNT});},
  async executePrefix(m){return claimPeriodicReward({userId:m.author.id,guildId:m.guildId,member:m.member,reply:p=>m.reply(p),field:'lastDaily',amountFactory:DAILY_AMOUNT});}
};

// ─── /semanal e /mensal ───────────────────────────────────────────────────────
const cmdSemanal = {
  data: new SlashCommandBuilder()
    .setName('semanal')
    .setDescription('💰 Colete sua recompensa semanal'),
  name: 'semanal',
  aliases: ['weekly', 'week'],

  async execute(interaction) {
    await interaction.deferReply();
    return claimPeriodicReward({
      userId: interaction.user.id,
      guildId: interaction.guildId,
      member: interaction.member,
      reply: payload => interaction.editReply(payload),
      field: 'lastWeekly',
      cooldown: WEEKLY_CD,
      amountFactory: WEEKLY_AMOUNT,
      label: 'Semanal',
      nextLabel: '7 dias',
    });
  },

  async executePrefix(message) {
    return claimPeriodicReward({
      userId: message.author.id,
      guildId: message.guildId,
      member: message.member,
      reply: payload => message.reply(payload),
      field: 'lastWeekly',
      cooldown: WEEKLY_CD,
      amountFactory: WEEKLY_AMOUNT,
      label: 'Semanal',
      nextLabel: '7 dias',
    });
  },
};

const cmdMensal = {
  data: new SlashCommandBuilder()
    .setName('mensal')
    .setDescription('💰 Colete sua recompensa mensal'),
  name: 'mensal',
  aliases: ['monthly', 'month'],

  async execute(interaction) {
    await interaction.deferReply();
    return claimPeriodicReward({
      userId: interaction.user.id,
      guildId: interaction.guildId,
      member: interaction.member,
      reply: payload => interaction.editReply(payload),
      field: 'lastMonthly',
      cooldown: MONTHLY_CD,
      amountFactory: MONTHLY_AMOUNT,
      label: 'Mensal',
      nextLabel: '30 dias',
    });
  },

  async executePrefix(message) {
    return claimPeriodicReward({
      userId: message.author.id,
      guildId: message.guildId,
      member: message.member,
      reply: payload => message.reply(payload),
      field: 'lastMonthly',
      cooldown: MONTHLY_CD,
      amountFactory: MONTHLY_AMOUNT,
      label: 'Mensal',
      nextLabel: '30 dias',
    });
  },
};

// ─── /trabalho ────────────────────────────────────────────────────────────────
async function performWork({ userId, guildId, jobKey, canBypassCooldown = false, correct=true }) {
  return prisma.$transaction(async tx => {
    const eco = await getEco(userId, guildId, tx);
    const now = Date.now();
    const last = eco.lastWork?.getTime() ?? 0;
    const diff = now - last;
    const workXp = Number(eco.workXp ?? 0);
    const level = workLevelFromXp(workXp);
    const job = WORK_JOBS.find(item => item.key === jobKey);

    if (!canBypassCooldown && diff < WORK_CD) {
      return { ok: false, reason: 'cooldown', remaining: WORK_CD - diff };
    }
    if (!job || job.minLevel > level) {
      return { ok: false, reason: 'locked', job };
    }

    const amount = correct?randomBetween(Math.ceil((job.min+job.max)/2),job.max):randomBetween(job.min,Math.floor((job.min+job.max)/2));
    const message = WORK_MESSAGES[job.key][Math.floor(Math.random() * WORK_MESSAGES[job.key].length)];
    const nextXp = workXp + job.xp;
    const nextLevel = workLevelFromXp(nextXp);
    const updated=await tx.economy.updateMany({
      where: { userId, guildId, lastWork:eco.lastWork },
      data: {
        balance: { increment: amount },
        lastWork: new Date(now),
        workXp: nextXp,
        workLevel: nextLevel,
      },
    });
    if(updated.count!==1)return {ok:false,reason:'cooldown',remaining:WORK_CD};
    return {
      ok: true,
      correct,
      amount,
      message,
      job,
      level,
      nextLevel,
      workXp: nextXp,
    };
  });
}

function workResultPayload(result) {
  const levelUp = result.nextLevel > result.level
    ? `\n🎉 Você subiu para o **nível trabalhista ${result.nextLevel}**!`
    : '';
  return trabalhoPayload(
    `## 💼 Trabalho concluído!\n` +
    (result.correct?'Desafio concluído com sucesso!\n':'Resposta incorreta — pagamento parcial da faixa da profissão.\n') +
    `${result.job.emoji} **${result.message}**\n` +
    `Você ganhou ${COIN()} **${result.amount.toLocaleString('pt-BR')}** como **${result.job.name}**.\n\n` +
    `📊 Nível trabalhista: **${result.nextLevel}/${WORK_LEVEL_MAX}**\n` +
    `✨ XP: **+${result.job.xp}** · ${workProgress(result.workXp, result.nextLevel)}${levelUp}\n\n` +
    `${CLK()} Volte em **1 hora** para trabalhar novamente.`,
    [],{amount:result.amount,job:result.job.key,detail:result.job.name+' • +'+result.job.xp+' XP',footer:'Nível '+result.nextLevel+' / 10'},true,
  );
}

function workErrorPayload(result) {
  if (result.reason === 'cooldown') {
    return v2Err(`Você está cansado! Descanse mais **${msToHuman(result.remaining)}** antes de trabalhar novamente.`);
  }
  return v2Err(`Essa profissão ainda está bloqueada. Alcance o nível trabalhista **${result.job?.minLevel ?? 1}** para desbloqueá-la.`);
}

// Challenges are short-lived and bound to the member, guild and single message.
const workChallenges=new Map();
function pruneChallenges(now=Date.now()){
  for(const [k,v] of workChallenges)if(v.expires<=now)workChallenges.delete(k);
  while(workChallenges.size>=2000)workChallenges.delete(workChallenges.keys().next().value);
}
export async function handleWorkInteraction(i){
  const [type,ownerId,token]=i.customId.split(':');
  if(ownerId!==i.user.id)return i.reply(v2Err('Esse menu de trabalho pertence a outra pessoa.'));
  if(type==='work_answer'){
    const ch=workChallenges.get(token);
    if(!ch||ch.owner!==i.user.id||ch.guild!==i.guildId||ch.message!==i.message.id||ch.expires<=Date.now())return i.reply(v2Err('Desafio expirado. Abra o trabalho novamente.'));
    const index=Number(i.values[0]);
    if(!Number.isInteger(index)||index<0||index>=ch.options.length)return i.reply(v2Err('Resposta inválida.'));
    workChallenges.delete(token); // one attempt, before any asynchronous operation
    await i.deferUpdate();
    const result=await performWork({userId:i.user.id,guildId:i.guildId,jobKey:ch.job,correct:index===ch.correctIndex,canBypassCooldown:await hasConfiguredEconomyBypass({guildId:i.guildId,member:i.member})});
    if(!result.ok){const {ephemeral,...error}=workErrorPayload(result);return i.editReply({attachments:[],...error});}
    return i.editReply({attachments:[],...workResultPayload(result)});
  }
  await i.deferUpdate();
  const eco=await getEco(i.user.id,i.guildId),job=WORK_JOBS.find(j=>j.key===i.values[0]),level=workLevelFromXp(eco.workXp);
  if(!job||job.minLevel>level)return i.followUp(workErrorPayload({reason:'locked',job}));
  const elapsed=Date.now()-(eco.lastWork?.getTime()??0);
  if(elapsed<WORK_CD&&!await hasConfiguredEconomyBypass({guildId:i.guildId,member:i.member}))return i.followUp(workErrorPayload({reason:'cooldown',remaining:WORK_CD-elapsed}));
  pruneChallenges();
  const key=randomBytes(8).toString('hex'),ch=makeWorkChallenge(job.key);
  workChallenges.set(key,{...ch,job:job.key,owner:i.user.id,guild:i.guildId,message:i.message.id,expires:Date.now()+120000});
  const menu=new StringSelectMenuBuilder().setCustomId('work_answer:'+i.user.id+':'+key).setPlaceholder('Escolha a resposta').addOptions(ch.options.map((label,index)=>({label,value:String(index)})));
  return i.editReply({attachments:[],...trabalhoPayload('## '+job.emoji+' '+job.name+'\n'+ch.prompt+'\nVocê tem 2 minutos. Responda para receber seu pagamento.',[new ActionRowBuilder().addComponents(menu)],{job:job.key,status:'Desafio ativo',subtitle:'MISSÃO PROFISSIONAL',detail:job.name,footer:'Uma tentativa • 2 minutos'})});
}
async function careerRankingPayload(guildId,userId){
  const [top,own]=await Promise.all([
    prisma.economy.findMany({where:{guildId,workXp:{gt:0}},orderBy:[{workXp:'desc'},{userId:'asc'}],take:10,select:{userId:true,workXp:true}}),
    getEco(userId,guildId)
  ]);
  const rank=1+await prisma.economy.count({where:{guildId,workXp:{gt:own.workXp}}});
  const text=top.map((r,i)=>'**'+(i+1)+'.** <@'+r.userId+'> — '+r.workXp.toLocaleString('pt-BR')+' XP · nível '+workLevelFromXp(r.workXp)).join('\n')||'Ainda não há trabalhadores no ranking.';
  return {...trabalhoPayload('## Ranking de carreiras\n'+text+'\n\nSua carreira: nível **'+workLevelFromXp(own.workXp)+'** · '+own.workXp+' XP'+(own.workXp>0?' · posição '+rank:''),[],{status:'Top trabalhadores',subtitle:'RANKING DO SERVIDOR',detail:'Seu XP: '+own.workXp,footer:'Ranking por XP trabalhista'}),allowedMentions:{parse:[],repliedUser:false}};
}
const cmdTrabalho = {
  data: new SlashCommandBuilder()
    .setName('trabalho')
    .setDescription('Escolha uma profissão, trabalhe ou veja o ranking')
    .addStringOption(o=>o.setName('acao').setDescription('Consultar ranking de carreiras').addChoices({name:'Ranking',value:'ranking'})),
  name: 'trabalho',
  aliases: ['trab', 'work'],

  async execute(interaction) {
    if(interaction.options.getString('acao')==='ranking'){await interaction.deferReply();return interaction.editReply(await careerRankingPayload(interaction.guildId,interaction.user.id));}
    const eco     = await getEco(interaction.user.id, interaction.guildId);
    const canBypassCooldown = await hasConfiguredEconomyBypass({
      guildId: interaction.guildId,
      member: interaction.member,
    });
    const now     = Date.now();
    const last    = eco.lastWork?.getTime() ?? 0;
    const diff    = now - last;
    if (!canBypassCooldown && diff < WORK_CD)
      return interaction.reply(v2Err(`Você está cansado! Descanse mais **${msToHuman(WORK_CD - diff)}** antes de trabalhar novamente.`));
    return interaction.reply(workMenuPayload(eco));
  },

  async executePrefix(message,args=[]) {
    if(['ranking','top'].includes(args[0]?.toLowerCase()))return message.reply(await careerRankingPayload(message.guildId,message.author.id));
    const eco     = await getEco(message.author.id, message.guildId);
    const canBypassCooldown = await hasConfiguredEconomyBypass({
      guildId: message.guildId,
      member: message.member,
    });
    const now     = Date.now();
    const last    = eco.lastWork?.getTime() ?? 0;
    const diff    = now - last;
    if (!canBypassCooldown && diff < WORK_CD)
      return message.reply(v2Err(`Você está cansado! Descanse mais **${msToHuman(WORK_CD - diff)}** antes de trabalhar novamente.`));
    return message.reply(workMenuPayload(eco));
  },
};

// ─── /pagar ───────────────────────────────────────────────────────────────────
const cmdPagar = {
  data: new SlashCommandBuilder()
    .setName('pagar')
    .setDescription('💸 Transfira coins para alguém')
    .addUserOption(o => o.setName('usuario').setDescription('Quem vai receber').setRequired(true))
    .addIntegerOption(o => o.setName('valor').setDescription('Quantidade').setRequired(true).setMinValue(1)),
  name: 'pagar',
  aliases: ['pay', 'transferir'],

  async execute(interaction) {
    const target = interaction.options.getUser('usuario');
    const valor  = interaction.options.getInteger('valor');
    if (target.id === interaction.user.id) return interaction.reply(v2Err('Você não pode pagar a si mesmo.'));
    if (target.bot) return interaction.reply(v2Err('Não é possível pagar bots.'));
    const eco = await getEco(interaction.user.id, interaction.guildId);
    if (totalCoins(eco) < valor) return interaction.reply(v2Err(`Saldo insuficiente. Você tem **${totalCoins(eco).toLocaleString('pt-BR')}** ${COIN()} disponíveis.`));
    const taxa   = Math.floor(valor * 0.03);
    const recebe = valor - taxa;
    await getEco(target.id, interaction.guildId);
    const spent = await spendCoins(prisma, { userId: interaction.user.id, guildId: interaction.guildId, amount: valor });
    if (!spent.ok) return interaction.reply(v2Err('Saldo insuficiente.'));
    await prisma.economy.update({ where: { userId_guildId: { userId: target.id,            guildId: interaction.guildId } }, data: { balance: { increment: recebe } } });
    void logEvent(interaction.guild,'economy','transfer',{actorId:interaction.user.id,targetId:target.id,channel:interaction.channel,member:interaction.member,title:'Transferência concluída',fields:[['Valor enviado',valor],['Taxa',taxa],['Valor recebido',recebe]]});
    return interaction.reply(v2Rich(
      `## ✅ Transferência concluída\n` +
      `${interaction.user} enviou ${COIN()} **${valor.toLocaleString('pt-BR')}** para ${target}.\n` +
      `${COIN()} Taxa de 3%: **${taxa.toLocaleString('pt-BR')}**\n` +
      `${COIN()} ${target.username} recebeu: **${recebe.toLocaleString('pt-BR')}**`
    ));
  },

  async executePrefix(message, args) {
    const target = message.mentions.users.first();
    const valor  = parseInt(args[2] ?? args[1]);
    if (!target) return message.reply(v2Err('Mencione o usuário. Ex: `savage pagar @user 500`'));
    if (target.id === message.author.id) return message.reply(v2Err('Você não pode pagar a si mesmo.'));
    if (target.bot) return message.reply(v2Err('Não é possível pagar bots.'));
    if (isNaN(valor) || valor <= 0) return message.reply(v2Err('Informe o valor. Ex: `savage pagar @user 500`'));
    const eco = await getEco(message.author.id, message.guildId);
    if (totalCoins(eco) < valor) return message.reply(v2Err(`Saldo insuficiente. Você tem **${totalCoins(eco).toLocaleString('pt-BR')}** ${COIN()} disponíveis.`));
    const taxa   = Math.floor(valor * 0.03);
    const recebe = valor - taxa;
    await getEco(target.id, message.guildId);
    const spent = await spendCoins(prisma, { userId: message.author.id, guildId: message.guildId, amount: valor });
    if (!spent.ok) return message.reply(v2Err('Saldo insuficiente.'));
    await prisma.economy.update({ where: { userId_guildId: { userId: target.id,           guildId: message.guildId } }, data: { balance: { increment: recebe } } });
    void logEvent(message.guild,'economy','transfer',{actorId:message.author.id,targetId:target.id,channel:message.channel,member:message.member,title:'Transferência concluída',fields:[['Valor enviado',valor],['Taxa',taxa],['Valor recebido',recebe]]});
    return message.reply(v2Rich(
      `## ✅ Transferência concluída\n` +
      `${message.author} enviou ${COIN()} **${valor.toLocaleString('pt-BR')}** para ${target}.\n` +
      `${COIN()} Taxa de 3%: **${taxa.toLocaleString('pt-BR')}**\n` +
      `${COIN()} ${target.username} recebeu: **${recebe.toLocaleString('pt-BR')}**`
    ));
  },
};

// ─── /top ─────────────────────────────────────────────────────────────────────
function rankingCoins(value) {
  const amount = Number(value);
  return Number.isFinite(amount) ? Math.max(0, Math.trunc(amount)) : 0;
}

async function getTopData(guildId, guild) {
  const allRows = await prisma.economy.findMany({ where: { guildId } });
  const normalizedRows = allRows.map(row => {
    const balance = rankingCoins(row.balance);
    const bank = rankingCoins(row.bank);
    return {
      userId: row.userId,
      balance,
      bank,
      eliteTotal: balance + bank,
      coins: balance,
    };
  });

  const eliteCandidates = [...normalizedRows]
    .filter(row => row.eliteTotal > 0)
    .sort((a, b) => b.eliteTotal - a.eliteTotal)
    .slice(0, 18);
  const coinCandidates = [...normalizedRows]
    .filter(row => row.coins > 0)
    .sort((a, b) => b.coins - a.coins)
    .slice(0, 18);
  const candidateRows = [...new Map(
    [...eliteCandidates, ...coinCandidates].map(row => [row.userId, row]),
  ).values()];

  const rowsWithMembers = await Promise.all(candidateRows.map(async row => {
    const cachedMember = guild?.members.cache.get(row.userId);
    const member = cachedMember
      ?? await guild?.members.fetch(row.userId).catch(() => null);
    if (!member || member.user.bot) return null;

    return {
      ...row,
      username: member.displayName,
      avatarUrl: member.displayAvatarURL({ extension: 'png', size: 256 }),
    };
  }));

  const validRows = rowsWithMembers.filter(Boolean);
  const makeEntries = (sortKey, valueKey) => [...validRows]
    .filter(row => row[valueKey] > 0)
    .sort((a, b) => b[sortKey] - a[sortKey])
    .slice(0, 6)
    .map((row, index) => ({
      rank: index + 1,
      username: row.username,
      avatarUrl: row.avatarUrl,
      eliteTotal: row.eliteTotal,
      coins: row.coins,
      total: row[valueKey],
    }));

  return {
    eliteEntries: makeEntries('eliteTotal', 'eliteTotal'),
    coinEntries: makeEntries('coins', 'coins'),
  };
}

const cmdTop = {
  data: new SlashCommandBuilder()
    .setName('top')
    .setDescription('🏆 Ranking de economia do servidor'),
  name: 'top',
  aliases: ['ranking', 'rank'],

  async execute(interaction) {
    await interaction.deferReply();
    const topData = await getTopData(interaction.guildId, interaction.guild);
    if (!topData.eliteEntries.length && !topData.coinEntries.length)
      return interaction.editReply(v2Err('Ninguém tem coins ainda!'));
    const buf = await generateTopCard(topData);
    return interaction.editReply({ files: [new AttachmentBuilder(buf, { name: 'top.png' })] });
  },

  async executePrefix(message) {
    const topData = await getTopData(message.guildId, message.guild);
    if (!topData.eliteEntries.length && !topData.coinEntries.length)
      return message.reply(v2Err('Ninguém tem coins ainda!'));
    const buf = await generateTopCard(topData);
    return message.reply({ files: [new AttachmentBuilder(buf, { name: 'top.png' })] });
  },
};

// ─── /depositar ───────────────────────────────────────────────────────────────
const cmdDepositar = {
  data: new SlashCommandBuilder()
    .setName('depositar')
    .setDescription('🏦 Depositar coins no banco')
    .addStringOption(o => o.setName('valor').setDescription('Valor ou "tudo"').setRequired(true)),
  name: 'depositar',
  aliases: ['dep', 'deposito'],

  async execute(interaction) {
    if (isEconomyGameActive(interaction.user.id)) {
      return interaction.reply(v2Err('Finalize seu jogo antes de movimentar coins entre carteira e banco.'));
    }
    const eco   = await getEco(interaction.user.id, interaction.guildId);
    const input = interaction.options.getString('valor').toLowerCase();
    const valor = input === 'tudo' ? eco.balance : parseInt(input);
    if (isNaN(valor) || valor <= 0) return interaction.reply(v2Err('Valor inválido.'));
    if (eco.balance < valor) return interaction.reply(v2Err(`Saldo insuficiente. Você tem **${eco.balance.toLocaleString('pt-BR')}** ${COIN()} na carteira.`));
    await prisma.economy.update({
      where: { userId_guildId: { userId: interaction.user.id, guildId: interaction.guildId } },
      data:  { balance: { decrement: valor }, bank: { increment: valor } },
    });
    return interaction.reply(v2Rich(
      `## 🏦 Depósito Realizado!\n` +
      `${COIN()} **${valor.toLocaleString('pt-BR')}** depositados com segurança!\n\n` +
      `🔒 Coins no banco estão protegidos de roubos.`
    ));
  },

  async executePrefix(message, args) {
    if (isEconomyGameActive(message.author.id)) {
      return message.reply(v2Err('Finalize seu jogo antes de movimentar coins entre carteira e banco.'));
    }
    const eco   = await getEco(message.author.id, message.guildId);
    const input = (args[0] ?? '').toLowerCase();
    const valor = input === 'tudo' ? eco.balance : parseInt(input);
    if (isNaN(valor) || valor <= 0) return message.reply(v2Err('Informe o valor ou "tudo". Ex: `savage depositar 1000`'));
    if (eco.balance < valor) return message.reply(v2Err(`Saldo insuficiente. Você tem **${eco.balance.toLocaleString('pt-BR')}** ${COIN()} na carteira.`));
    await prisma.economy.update({
      where: { userId_guildId: { userId: message.author.id, guildId: message.guildId } },
      data:  { balance: { decrement: valor }, bank: { increment: valor } },
    });
    return message.reply(v2Rich(
      `## 🏦 Depósito Realizado!\n` +
      `${COIN()} **${valor.toLocaleString('pt-BR')}** depositados com segurança!\n\n` +
      `🔒 Coins no banco estão protegidos de roubos.`
    ));
  },
};

// ─── /sacar ───────────────────────────────────────────────────────────────────
const cmdSacar = {
  data: new SlashCommandBuilder()
    .setName('sacar')
    .setDescription('🏧 Sacar coins do banco')
    .addStringOption(o => o.setName('valor').setDescription('Valor ou "tudo"').setRequired(true)),
  name: 'sacar',
  aliases: ['saque', 'withdraw'],

  async execute(interaction) {
    if (isEconomyGameActive(interaction.user.id)) {
      return interaction.reply(v2Err('Finalize seu jogo antes de movimentar coins entre carteira e banco.'));
    }
    const eco   = await getEco(interaction.user.id, interaction.guildId);
    const input = interaction.options.getString('valor').toLowerCase();
    const valor = input === 'tudo' ? eco.bank : parseInt(input);
    if (isNaN(valor) || valor <= 0) return interaction.reply(v2Err('Valor inválido.'));
    if (eco.bank < valor) return interaction.reply(v2Err(`Banco insuficiente. Você tem **${eco.bank.toLocaleString('pt-BR')}** ${COIN()} no banco.`));
    await prisma.economy.update({
      where: { userId_guildId: { userId: interaction.user.id, guildId: interaction.guildId } },
      data:  { bank: { decrement: valor }, balance: { increment: valor } },
    });
    return interaction.reply(v2Rich(
      `## 🏧 Saque Realizado!\n` +
      `${COIN()} **${valor.toLocaleString('pt-BR')}** sacados para sua carteira!\n\n` +
      `🎰 Pronto para apostar nos jogos.`
    ));
  },

  async executePrefix(message, args) {
    if (isEconomyGameActive(message.author.id)) {
      return message.reply(v2Err('Finalize seu jogo antes de movimentar coins entre carteira e banco.'));
    }
    const eco   = await getEco(message.author.id, message.guildId);
    const input = (args[0] ?? '').toLowerCase();
    const valor = input === 'tudo' ? eco.bank : parseInt(input);
    if (isNaN(valor) || valor <= 0) return message.reply(v2Err('Informe o valor ou "tudo". Ex: `savage sacar 1000`'));
    if (eco.bank < valor) return message.reply(v2Err(`Banco insuficiente. Você tem **${eco.bank.toLocaleString('pt-BR')}** ${COIN()} no banco.`));
    await prisma.economy.update({
      where: { userId_guildId: { userId: message.author.id, guildId: message.guildId } },
      data:  { bank: { decrement: valor }, balance: { increment: valor } },
    });
    return message.reply(v2Rich(
      `## 🏧 Saque Realizado!\n` +
      `${COIN()} **${valor.toLocaleString('pt-BR')}** sacados para sua carteira!\n\n` +
      `🎰 Pronto para apostar nos jogos.`
    ));
  },
};

export default [
  cmdSaldo,
  cmdDaily,
  cmdSemanal,
  cmdMensal,
  cmdTrabalho,
  cmdRoubar,
  cmdPagar,
  cmdTop,
  cmdDepositar,
  cmdSacar,
];
