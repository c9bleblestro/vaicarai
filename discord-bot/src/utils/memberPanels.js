import {MessageFlags,escapeMarkdown} from 'discord.js';
import prisma from '../database/client.js';
import {walletSummary} from './walletView.js';
import {rewardStatus,activeStreak,workProgressValue} from './economyProgress.js';
import {getMemberLevel} from './chatLevel.js';
import {computeEarnedBadgeKeys,BADGE_DEFS} from './profileCard.js';

const hidden={flags:MessageFlags.Ephemeral};
const safe=v=>escapeMarkdown(String(v??'').slice(0,420));
const plain=content=>({content,allowedMentions:{parse:[],repliedUser:false}});
const number=v=>Number(v??0).toLocaleString('pt-BR');
export function walletDetails(eco){
  const summary=walletSummary(eco?.balance,eco?.bank);
  const daily=activeStreak(eco),work=workProgressValue(eco?.workXp);
  const times=rewardStatus(eco).map(r=>'**'+(r.key==='daily'?'Diária':r.label)+'** · '+(r.ready?'Disponível':'<t:'+Math.ceil(r.next/1000)+':R>'));
  return plain([
    '## Minha carteira',
    '**'+summary.total+' coins** no total',
    'Carteira · '+summary.cash+'\nBanco · '+summary.saved+(summary.share==null?'':' ('+summary.share+'%)'),
    '### Recompensas',...times,
    '### Progresso',
    'Sequência diária · '+daily+(daily===1?' dia':' dias'),
    'Carreira · Nível '+work.level+' de 10 · '+number(eco?.workXp)+' XP',
  ].join('\n'));
}
async function profileDetails(i,userId){
  const guildId=i.guildId;
  const member=await i.guild.members.fetch(userId);
  const [p,level,eco,purchases]=await Promise.all([
    prisma.userProfile.findUnique({where:{userId}}),
    getMemberLevel(guildId,userId),
    prisma.economy.findUnique({where:{userId_guildId:{userId,guildId}},select:{balance:true,bank:true}}),
    prisma.userPurchase.count({where:{userId}}),
  ]);
  const badges=computeEarnedBadgeKeys({...eco,purchases,activeBanner:p?.activeBanner,activePet:p?.activePet,activeRing:p?.activeRing});
  const lines=[
    '## '+safe(member.displayName),
    safe(p?.bio),
    p?.profileSignature?'*'+safe(p.profileSignature)+'*':'',
    '### Atividade',
    '**Nível '+level.level+'** · '+number(level.xp)+' XP no total',
    number(level.current)+' / '+number(level.required)+' XP · faltam '+number(level.required-level.current)+' XP para o próximo nível',
    'Reputação · '+number(p?.reps),
    p?.bestFriendName?'Melhor amizade · '+safe(p.bestFriendName):'',
    p?.marriedToName?'Casamento · '+safe(p.marriedToName):'',
    '### Conquistas',
    BADGE_DEFS.filter(b=>badges.includes(b.key)).map(b=>b.name).join(' · ')||'Nenhum emblema equipado.',
  ];
  return plain(lines.filter(Boolean).join('\n').slice(0,1950));
}
export async function openMemberPanel(i,action,targetId){
  // Cross-navigation always opens the clicker's own private copy, never edits the shared card.
  if(action==='walletInfo'&&targetId!==i.user.id)
    return i.reply({...hidden,...plain('Só o titular pode consultar os detalhes da carteira.')});
  await i.deferReply(hidden);
  const userId=i.user.id,guildId=i.guildId;
  try{
    if(action==='walletInfo'){
      const data=await prisma.economy.findUnique({where:{userId_guildId:{userId,guildId}}});
      return await i.editReply(walletDetails(data));
    }
    if(action==='profileInfo')return await i.editReply(await profileDetails(i,targetId));
    if(action==='myWallet'){
      const {buildWalletCard,walletPayload}=await import('../commands/economia/pf.js');
      const file=await buildWalletCard(userId,guildId,i.guild,i.user);
      return await i.editReply(walletPayload(file,userId,true));
    }
    if(action==='myProfile'){
      const {buildProfilePayload}=await import('../commands/general/perfil.js');
      return await i.editReply(await buildProfilePayload({guildId,guild:i.guild,userId,target:i.user,includeCustomization:true}));
    }
  }catch(error){
    console.warn('[member panel]',action,error?.code??error?.name);
    return i.editReply(plain('Não consegui abrir esse painel agora. Tente novamente em instantes.'));
  }
}
