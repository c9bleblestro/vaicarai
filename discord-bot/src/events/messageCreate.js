import { chat as recordAlbumChat } from '../album/activity.js';
import {processAutomations} from '../utils/automationEngine.js';
import {handleAssistantMention,isAssistantAddressed,rememberAssistantReply,settings as assistantSettings,answer as newAssistantAnswer,friendly as assistantError,noMentions as assistantNoMentions} from '../utils/substancyAssistant.js';
import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  ContainerBuilder,
  TextDisplayBuilder,
  SeparatorBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
  PermissionFlagsBits,
} from 'discord.js';
import prisma from '../database/client.js';
import { isInstaVerified } from '../utils/instaAwards.js';
import { buildInstaPost } from '../utils/instaFeed.js';
import { getEmoji } from '../utils/emojiManager.js';
import { buildPartnershipPost } from '../utils/partnershipPanels.js';
import {
  askAdminCommand,
  askTicketAI,
  isAIConfigured,
  isGroqConfigured,
} from '../utils/aiManager.js';
import { answerWithVoice, isVoiceConfigured } from '../utils/voiceAiManager.js';
import { sendVoiceMessageReply } from '../utils/discordVoiceMessage.js';
import { clearAfkOnMessage, handleAfkMessage } from '../commands/general/afk.js';
import { enforceAntiLink } from '../utils/antiLink.js';
import { processChatLevelMessage } from '../utils/chatLevel.js';
import { DISBOARD_BOT_ID, handleDisboardBump } from '../utils/bumpReminder.js';
import { isCommandBlocked, COMMAND_BLOCK_COMMAND } from '../utils/commandBlock.js';
import {
  commandFineMessage,
  getCommandFine,
  isCommandFinePending,
  payCommandFine,
} from '../utils/commandFine.js';
import { findMatchingTrigger, getTriggerFile, getTriggerFileName } from '../utils/messageTriggers.js';
import { applyReactionTrigger } from '../utils/reactionTriggers.js';
import {
  checkMessageSpam,
  formatRetryAfter,
  shouldSendNotice,
} from '../utils/antiSpam.js';
import {
  canCloseTicket,
  getTicketNotificationTargets,
} from '../utils/ticketPermissions.js';

const PREFIXES = ['savage ', 's '];
const IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'avif']);
const VIDEO_EXTENSIONS = new Set(['mp4', 'mov', 'webm', 'm4v', 'avi', 'mkv']);
const VOICE_AI_MENTIONS_ENABLED = process.env.VOICE_AI_MENTIONS_ENABLED?.trim().toLowerCase() !== 'false';

function getMentionPrompt(message, client) {
  return message.content
    .replace(new RegExp(`<@!?${client.user.id}>`, 'g'), '')
    .trim();
}

function getLoadedCommandCatalog(client) {
  const unique = new Map();
  for (const command of client.prefixCmds.values()) {
    if (command?.name && command.executePrefix && !unique.has(command.name)) {
      unique.set(command.name, {
        name: command.name,
        description: command.data?.description || '',
      });
    }
  }
  return [...unique.values()];
}

function parseDirectAdminCommand(prompt, client) {
  const normalized = prompt
    .replace(/^\/+/, '')
    .replace(/^(?:savage|s)\s+/i, '')
    .trim();
  const [name, ...args] = normalized.split(/\s+/).filter(Boolean);
  if (!name || !client.prefixCmds.has(name.toLowerCase())) return null;
  return { command: name.toLowerCase(), args };
}

async function closeTicketFromAdmin(message) {
  const targetChannelId = message.mentions.channels.first()?.id ?? message.channelId;
  const ticket = await prisma.ticket.findUnique({ where: { channelId: targetChannelId } }).catch(() => null);
  if (!ticket || ticket.status !== 'open') {
    await message.reply(
      'Não encontrei um ticket aberto neste canal. Mencione o canal de um ticket ou use o comando dentro dele.',
    ).catch(() => {});
    return true;
  }

  await prisma.ticket.update({ where: { channelId: targetChannelId }, data: { status: 'closed' } }).catch(() => {});
  const target = message.guild.channels.cache.get(targetChannelId)
    ?? await message.guild.channels.fetch(targetChannelId).catch(() => null);
  await message.reply(
    `🔒 Ticket <#${targetChannelId}> fechado pela administração. O canal será removido em 5 segundos.`,
  ).catch(() => {});
  setTimeout(() => target?.delete('Ticket fechado por administrador').catch(() => {}), 5_000);
  return true;
}

async function setTicketAIFromAdmin(message, enabled) {
  await prisma.guildConfig.upsert({
    where: { guildId: message.guildId },
    create: { guildId: message.guildId, ticketAiEnabled: enabled },
    update: { ticketAiEnabled: enabled },
  });
  invalidateGuildCfgCache(message.guildId);
  await message.reply(
    `Atendimento por IA nos tickets ${enabled ? '**ativado**' : '**desativado**'} para este servidor.`,
  ).catch(() => {});
  return true;
}

async function handleAdminAIMention(message, client) {
  if (!message.member?.permissions.has(PermissionFlagsBits.Administrator)) return false;

  const prompt = getMentionPrompt(message, client);
  if (!prompt) return false;

  if (/^(fechar|fecha|encerra|encerrar)\s+(este\s+|o\s+|um\s+)?ticket\b/i.test(prompt)) {
    return closeTicketFromAdmin(message);
  }

  if (/^(ativar|ative|ligar|liga)\b.*\b(ia|atendimento por ia|ia dos tickets)\b/i.test(prompt)) {
    return setTicketAIFromAdmin(message, true);
  }

  if (/^(desativar|desative|desligar|desliga)\b.*\b(ia|atendimento por ia|ia dos tickets)\b/i.test(prompt)) {
    return setTicketAIFromAdmin(message, false);
  }

  if (/^(enviar|envia|envie|mandar|manda|mande)\b.*\b(painel|menu).*\bticket/i.test(prompt)) {
    const ticketCommand = client.prefixCmds.get('ticket');
    if (ticketCommand?.executePrefix) {
      await ticketCommand.executePrefix(message, ['painel'], client, 'ticket');
      return true;
    }
  }

  if (!isGroqConfigured()) {
    return false;
  }

  try {
    const direct = parseDirectAdminCommand(prompt, client);
    const parsed = direct ?? await askAdminCommand({
      prompt,
      commands: getLoadedCommandCatalog(client),
      serverName: message.guild?.name,
    });

    if (!parsed?.command || !client.prefixCmds.has(parsed.command)) {
      return false;
    }

    const command = client.prefixCmds.get(parsed.command);
    await command.executePrefix(message, parsed.args, client, parsed.command);
  } catch (err) {
    console.error('[IA ADMIN]', err?.message ?? err);
    return false;
  }
  return true;
}

const processedMessages = new Set();

const cfgCache = new Map();
export async function getGuildCfg(guildId) {
  const cached=cfgCache.get(guildId);
  if(cached&&cached.expiresAt>Date.now())return cached.cfg;
  const cfg = await prisma.guildConfig.findUnique({ where: { guildId } });
  cfgCache.set(guildId, {cfg,expiresAt:Date.now()+10000});
  setTimeout(() => cfgCache.delete(guildId), 5_000);
  return cfg;
}

export function invalidateGuildCfgCache(guildId) {
  cfgCache.delete(guildId);
}

const ticketAiInFlight = new Set();
const ticketAiMissingKeyNotified = new Set();
const triggerCooldowns = new Map();
const voiceAiInFlight = new Set();
const voiceAiCooldowns = new Map();

async function isReplyToBot(message, client) {
  if (!message.reference?.messageId) return false;
  if (message.mentions.repliedUser?.id === client.user.id) return true;

  const referencedMessage = await message.fetchReference().catch(() => null);
  return referencedMessage?.author?.id === client.user.id;
}

async function handleVoiceAIMention(message, client, isBotInteraction = false) {
  if (!message.guildId || (!message.mentions.has(client.user) && !isBotInteraction)) return false;

  const prompt = getMentionPrompt(message, client)
    || 'Cumprimente o membro de forma natural e puxe uma conversa descontraída, como alguém da galera. Não ofereça ajuda nem pergunte como pode ajudar.';
  const key = `${message.guildId}:${message.author.id}`;
  const lastReplyAt = voiceAiCooldowns.get(key) ?? 0;
  if (Date.now() - lastReplyAt < 8_000) return true;
  if (voiceAiInFlight.has(key)) return true;

  if (!isGroqConfigured()) {
    await message.reply('⚠️ A IA de voz ainda não está configurada neste ambiente.').catch(() => {});
    return true;
  }

  if (!isVoiceConfigured()) {
    await message.reply(
      '⚠️ A resposta de voz não está configurada. Verifique `CARTESIA_API_KEY` e `VOICE_TTS_DISABLED` no ambiente.',
    ).catch(() => {});
    return true;
  }

  voiceAiInFlight.add(key);
  const cooldownStartedAt = Date.now();
  voiceAiCooldowns.set(key, cooldownStartedAt);
  try {
    await message.channel.sendTyping().catch(() => {});
    const { audio } = await answerWithVoice({ message, prompt });
    await sendVoiceMessageReply(message, audio);
    return true;
  } catch (error) {
    const technicalCode = error?.code || 'VOICE_TTS_ERROR';
    console.error(`[IA VOZ] ${technicalCode}:`, error?.message ?? error);
    // Não polui o chat com resposta em texto quando o áudio falha.
    return true;
  } finally {
    voiceAiInFlight.delete(key);
    setTimeout(() => {
      if (voiceAiCooldowns.get(key) === cooldownStartedAt) voiceAiCooldowns.delete(key);
    }, 20_000);
  }
}

async function handleMessageTrigger(message) {
  if (!message.guildId || !message.content?.trim()) return false;

  const trigger = await findMatchingTrigger(message.guildId, message.content).catch(() => null);
  if (!trigger) return false;

  const cooldownKey = `${message.guildId}:${message.author.id}:${trigger.id}`;
  const lastSentAt = triggerCooldowns.get(cooldownKey) ?? 0;
  if (Date.now() - lastSentAt < 3_000) return true;
  triggerCooldowns.set(cooldownKey, Date.now());
  setTimeout(() => triggerCooldowns.delete(cooldownKey), 10_000);

  try {
    const filePath = await getTriggerFile(trigger);
    if (filePath) {
      await message.channel.send({
        files: [{ attachment: filePath, name: getTriggerFileName(trigger) }],
      });
      return true;
    }

    // Legacy records can still have a valid Discord CDN URL even when their
    // local cache was lost after a restart or deployment.
    if (trigger.responseUrl) {
      await message.channel.send({
        files: [{ attachment: trigger.responseUrl, name: getTriggerFileName(trigger) }],
      });
      return true;
    }
  } catch (error) {
    console.error('[MESSAGE TRIGGER]', error?.message ?? error);
    if (trigger.responseUrl) {
      await message.channel.send({
        files: [{ attachment: trigger.responseUrl, name: getTriggerFileName(trigger) }],
      }).catch(() => {});
    }
  }
  return false;
}

async function canCloseTicketByMention(message, ticket) {
  const { roleIds } = await getTicketNotificationTargets(ticket);
  return canCloseTicket(ticket, message.author.id, message.member, roleIds);
}

async function closeTicketFromStaffMention(message, client) {
  // Only a literal user mention, never @everyone, a role mention or a reply.
  if (!message.guildId || message.reference || !new RegExp('<@!?'+client.user.id+'>').test(message.content ?? '')) return false;

  const ticket = await prisma.ticket.findUnique({ where: { channelId: message.channelId } }).catch(() => null);
  if (!ticket || ticket.guildId !== message.guildId || !['open', 'closing'].includes(ticket.status)) return false;
  if (!await canCloseTicketByMention(message, ticket)) return false;

  // Claim the close atomically so simultaneous mentions cannot schedule twice.
  const result = await prisma.ticket.updateMany({
    where: { channelId: message.channelId, guildId: message.guildId, status: { in: ['open', 'closing'] } },
    data: { status: 'closed' },
  });
  if (!result.count) return true;
  await message.reply('🔒 Ticket fechado diretamente. O canal será removido em 5 segundos.').catch(() => {});
  setTimeout(() => message.channel?.delete('Ticket fechado por menção direta ao bot').catch(error => console.warn('[TICKET CLOSE]', error?.code ?? error?.name)), 5000);
  return true;
}

function buildTicketServerContext(message, cfg) {
  const visibleChannels = [...(message.guild?.channels?.cache?.values() ?? [])]
    .filter(channel => {
      const userCanView = message.member
        ? channel.permissionsFor(message.member)?.has(PermissionFlagsBits.ViewChannel)
        : false;
      return userCanView && (channel.isTextBased?.() || channel.type === 4);
    })
    .sort((a, b) => (a.parent?.position ?? -1) - (b.parent?.position ?? -1) || a.position - b.position)
    .slice(0, 80)
    .map(channel => {
      const parent = channel.parent?.name ? `${channel.parent.name}/` : '';
      return `- ${parent}${channel.name}: <#${channel.id}>`;
    });

  const visibleRoles = [...(message.guild?.roles?.cache?.values() ?? [])]
    .filter(role => role.id !== message.guild.id && role.name !== '@everyone')
    .sort((a, b) => b.position - a.position)
    .slice(0, 40)
    .map(role => `- ${role.name}: <@&${role.id}>`);

  const configured = [
    `Tickets: ${cfg.ticketAiEnabled ? 'atendimento por IA ativo' : 'atendimento por IA desativado'}; painel de abertura é enviado com \`/ticket painel\` por um administrador; configuração em \`/ticket config\`.`,
    cfg.ticketCategory ? `Categoria dos tickets: <#${cfg.ticketCategory}>.` : 'Categoria dos tickets: não configurada; o ticket é criado sem categoria.',
    cfg.ticketPingRole ? `Equipe de tickets marcada: ${cfg.ticketPingRole.split(',').map(id => `<@&${id.trim()}>`).join(' ')}.` : 'Equipe de tickets: nenhum cargo de ping configurado.',
    cfg.partnerEnabled
      ? `Parcerias: sistema ativo no canal <#${cfg.partnerChannel}>${cfg.partnerResponsibleRole ? `, para membros com o cargo <@&${cfg.partnerResponsibleRole}>` : ''}. Para registrar, envie um convite Discord nesse canal e, se houver representante, mencione-o. O bot publica a parceria automaticamente.`
      : 'Parcerias: sistema atualmente desativado ou sem canal configurado.',
    'Ajuda: use `/ajuda` para abrir a central de comandos. Comandos de texto usam os prefixos `savage ` ou `s `.',
    'Economia: `/eco saldo`, `/eco daily`, `/eco semanal`, `/eco mensal`, `/eco trabalho`, `/eco pagar`, `/eco depositar`, `/eco sacar`, `/eco top` e `/eco roubar` quando permitido.',
    'Loja e perfil: `/loja painel` mostra a loja; `/perfil` mostra o perfil; `/bio` altera a bio; `/pet` gerencia o pet.',
    'Pesca: `/pescar` inicia uma pescaria; `/pesca loja` abre varas e iscas; `/pesca pontos` escolhe o local; `/pesca colecao` mostra o livro; `/pesca missoes` traz a missão diária; `/pesca inventario` mostra capturas; `/pesca vender` vende peixes por coins. Há cooldown de 1 minuto entre pescarias.',
    'Jogos: `/jogo` abre os jogos e apostas disponíveis.',
    'Música e voz: `/musica` toca música, `/radio` liga o rádio e `/call` mantém o bot em call quando permitido.',
    'Social e utilidades: `/instagram`, `/tellonym`, `/conquista`, `/quest` e os comandos de interação como `/kiss`, `/hug` e `/pat`.',
    'Denúncias: peça ao usuário para explicar o ocorrido, indicar envolvidos, canal, horário aproximado e enviar provas; não prometa punição. Um moderador deve assumir o ticket para decidir.',
  ];

  return [
    'RECURSOS E CONFIGURAÇÕES:',
    ...configured,
    '',
    'CANAIS VISÍVEIS PARA O USUÁRIO:',
    ...(visibleChannels.length ? visibleChannels : ['- Não foi possível listar canais visíveis.']),
    '',
    'CARGOS DO SERVIDOR:',
    ...(visibleRoles.length ? visibleRoles : ['- Não foi possível listar cargos.']),
  ].join('\n');
}

async function handleTicketAI(message,cfg){
 if(!cfg?.ticketAiEnabled||!message.guildId||ticketAiInFlight.has(message.channelId)||!message.content?.trim()||/^(?:savage|s)\s+/i.test(message.content))return false;
 const ticket=await prisma.ticket.findUnique({where:{channelId:message.channelId}}).catch(()=>null);
 if(!ticket||ticket.status!=='open'||ticket.claimedBy||ticket.userId!==message.author.id)return false;
 if(!(await assistantSettings(message.guildId).catch(()=>({enabled:false}))).enabled)return false;
 ticketAiInFlight.add(message.channelId);
 try{await message.channel.sendTyping().catch(()=>{});const content=await newAssistantAnswer(message,message.content,{scope:'ticket'});if((await assistantSettings(message.guildId)).enabled)rememberAssistantReply(await message.reply({content,allowedMentions:assistantNoMentions}));}
 catch(error){console.warn('[SUBSTANCY TICKET IA]',error?.code??error?.name);if((await assistantSettings(message.guildId).catch(()=>({enabled:false}))).enabled&&!ticketAiMissingKeyNotified.has(message.channelId)){ticketAiMissingKeyNotified.add(message.channelId);setTimeout(()=>ticketAiMissingKeyNotified.delete(message.channelId),300000).unref?.();await message.reply({content:assistantError(error)+' A equipe pode continuar seu atendimento.',allowedMentions:assistantNoMentions}).catch(()=>{});}}
 finally{ticketAiInFlight.delete(message.channelId);}return true;
}

// ─── Utilitário: converte string de emoji para formato do Discord.js ──────────
// Aceita: "💜" (unicode) ou "<a:name:id>" / "<:name:id>" (custom de qualquer servidor)
function parseEmoji(str) {
  const raw = (str ?? '💜').trim();
  const match = raw.match(/^<(a?):([^:>\s]+):(\d+)>$/);
  if (match) {
    return { animated: match[1] === 'a', name: match[2], id: match[3] };
  }
  return raw; // emoji unicode padrão
}

export default {
  name: 'messageCreate',
  once: false,

  async execute(message, client) {
    if (message.author.bot) {
      if (message.author.id === DISBOARD_BOT_ID) await handleDisboardBump(message);
      return;
    }

    // Moderação antes de AFK, economia, respostas e automações.
    const cfg=message.guildId?await getGuildCfg(message.guildId):null;
    if(message.guildId&&await enforceAntiLink(message,cfg))return;
    try { recordAlbumChat(message); } catch (err) { console.warn('[ALBUM] chat', err?.name); }
    if (message.guildId) {
      const isAfkCommand = /^(?:savage\s+afk|s\s+afk|safk)(?:\s|$)/i.test(message.content);
      if (!isAfkCommand) await clearAfkOnMessage(message);
      await handleAfkMessage(message);
    }

    // ── ECONOMIA: contador de mensagens (XP só vem de interações reais) ────
    if (message.guildId) {
      prisma.economy.upsert({
        where:  { userId_guildId: { userId: message.author.id, guildId: message.guildId } },
        create: { userId: message.author.id, guildId: message.guildId, messageCount: 1 },
        update: { messageCount: { increment: 1 } },
      }).catch(() => {});
    }

    // ── INSTAGRAM AUTO-POST ──────────────────────────────────────────────────
    if (message.guildId) {
      const botMentioned = message.mentions.has(client.user);
      const repliedToBot = await isReplyToBot(message, client);
      const directBotMentioned = botMentioned && !message.reference;

      // ── ANTI-LINK AVANÇADO ───────────────────────────────────────────────
      // A moderação deve acontecer antes de gatilhos e automações para que
      // nenhum handler encerre o fluxo antes de remover um link proibido.
      // O anti-link já foi aplicado antes dos demais handlers.

      // ── NÍVEIS POR CONVERSA: sem XP em mensagens barradas pelo Anti-Link ──
      const levelResult=await processChatLevelMessage(message);
      if(levelResult?.leveled&&message.member)await processAutomations(message.member,{trigger:'level',previous:levelResult.previous,level:levelResult.level}).catch(e=>console.warn('[AUTOMAÇÃO LEVEL]',e?.code??e?.name));

      // ── REAÇÃO POR MARCAÇÃO ──────────────────────────────────────────────
      if (
        cfg?.mentionReactionEnabled
        && cfg.mentionReactionTargetUserId
        && cfg.mentionReactionEmojiId
        && message.mentions.users.has(cfg.mentionReactionTargetUserId)
      ) {
        const reactionEmoji = message.guild.emojis.cache.get(cfg.mentionReactionEmojiId);
        if (reactionEmoji) {
          await message.react(reactionEmoji).catch(error => {
            console.warn('[REAÇÃO POR MARCAÇÃO] Não foi possível reagir:', error?.code ?? error?.message ?? error);
          });
        }
      }

      // ── GATILHOS DE MENSAGEM ──────────────────────────────────────────────
      // A consulta sempre usa o guildId da mensagem; um gatilho nunca vaza
      // para outro servidor. Bots são filtrados no início deste handler.
      if (!botMentioned && !repliedToBot) {
        // Reagir não consome a mensagem nem impede o gatilho de mídia ou comandos.
        await applyReactionTrigger(message).catch(error => {
          console.warn('[GATILHO REAÇÃO]', error?.code ?? error?.message ?? error);
        });
        if (await handleMessageTrigger(message)) return;
      }

      // Ticket staff shortcut takes priority, independently of AI settings.
      if (directBotMentioned && await closeTicketFromStaffMention(message, client)) return;

      // New text assistant: never execute commands from natural-language messages.
      if (isAssistantAddressed(message,client)) {
        try { if(await handleAssistantMention(message,client))return; }
        catch(error){console.warn('[SUBSTANCY IA]',error?.code??error?.name);}
      }
      if (!botMentioned && !repliedToBot && await handleTicketAI(message,cfg)) return;

      // ── PARCERIAS AUTO-DETECT ──────────────────────────────────────────────
      if (cfg?.partnerEnabled && cfg?.partnerChannel && message.channelId === cfg.partnerChannel) {
        const hasRole = cfg.partnerResponsibleRole
          ? message.member?.roles.cache.has(cfg.partnerResponsibleRole)
          : true;

        if (hasRole) {
          const inviteMatch = message.content.match(/discord(?:\.gg|app\.com\/invite|\.com\/invite)\/([a-zA-Z0-9-]+)/i);

          if (!inviteMatch) {
            const warn = await message.reply({ content: '⚠️ Nenhum link de convite detectado. Inclua um link `discord.gg/...` na mensagem.' }).catch(() => null);
            if (warn) setTimeout(() => warn.delete().catch(() => {}), 8_000);
          } else {
            const inviteCode = inviteMatch[1];

            let invite = null;
            let fetchError = null;
            try { invite = await message.client.fetchInvite(inviteCode, { withCounts: true }); } catch (e) { fetchError = e; }

            if (!invite || !invite.guild) {
              const warn = await message.reply({ content: `⚠️ Não consegui buscar o convite \`${inviteCode}\`. Verifique se ele é válido e não expirou.` }).catch(() => null);
              if (warn) setTimeout(() => warn.delete().catch(() => {}), 10_000);
            } else if (invite.guild.id === message.guildId) {
              const warn = await message.reply({ content: '⚠️ O convite enviado é do próprio servidor. Envie o convite do **servidor parceiro**.' }).catch(() => null);
              if (warn) setTimeout(() => warn.delete().catch(() => {}), 8_000);
            } else {
              const minimumMembers = Number(cfg.partnerMinMembers ?? 0);
              const approximateMemberCount = invite.approximateMemberCount
                ?? invite.guild.approximateMemberCount
                ?? invite.guild.memberCount
                ?? null;
              if (minimumMembers > 0 && (
                approximateMemberCount === null
                || approximateMemberCount < minimumMembers
              )) {
                const currentCount = approximateMemberCount === null
                  ? 'não disponível'
                  : approximateMemberCount.toLocaleString('pt-BR');
                const warn = await message.reply({
                  content: `⚠️ Esta parceria não atingiu o mínimo de membros configurado (**${minimumMembers.toLocaleString('pt-BR')}**). Contagem encontrada: **${currentCount}**.`,
                }).catch(() => null);
                if (warn) setTimeout(() => warn.delete().catch(() => {}), 10_000);
                return;
              }

              const partnerServerId = invite.guild.id   || 'unknown';
              const partnerName     = invite.guild.name || 'Desconhecido';

              let representativeId = null;
              const repMatch = message.content.match(/(?:rep(?:resentante)?)\s*:\s*<@!?(\d+)>/i);
              if (repMatch) {
                representativeId = repMatch[1];
              } else if (message.mentions.users.size > 0) {
                representativeId = message.mentions.users.first().id;
              }

              const prevCount = await prisma.partnership.count({
                where: { guildId: message.guildId, promoterId: message.author.id },
              });
              const partnershipCount = prevCount + 1;
              const representativeMember = representativeId
                ? (message.guild.members.cache.get(representativeId)
                  ?? await message.guild.members.fetch(representativeId).catch(() => null))
                : null;

              const allPromoterCounts = await prisma.partnership.groupBy({
                by: ['promoterId'],
                where: { guildId: message.guildId, promoterId: { not: message.author.id } },
                _count: { id: true },
              });
              const rank = allPromoterCounts.filter(p => p._count.id >= partnershipCount).length + 1;

              await prisma.partnership.create({
                data: {
                  guildId: message.guildId,
                  partnerServerId,
                  partnerName,
                  promoterId:       message.author.id,
                  representativeId: representativeId ?? null,
                  inviteCode,
                  messageUrl: message.url,
                },
              }).catch(() => {});

              if (cfg.partnerRole && representativeMember) {
                representativeMember.roles.add(cfg.partnerRole).catch(() => {});
              }

              const thumbUrl = cfg.partnerThumbnail || invite.guild?.iconURL?.({ size: 256 })    || null;
              const imageUrl = cfg.partnerImage     || invite.guild?.bannerURL?.({ size: 1024 }) || null;

              const post = buildPartnershipPost({
                cfg,
                promoterId: message.author.id,
                promoterUsername: message.author.username,
                representativeId,
                representativeUsername: representativeMember?.user?.username,
                partnerName,
                inviteCode,
                partnershipCount,
                rank,
                guildId: message.guildId,
                guildName: partnerName,
                thumbUrl,
                imageUrl,
                messageUrl: message.url,
              });

              if (cfg.partnerPingRole) {
                await message.channel.send({ content: `<@&${cfg.partnerPingRole}>` }).catch(() => {});
              }
              await message.channel.send(post);

              if (cfg.partnerNotifyDm && representativeId) {
                const accentColor = cfg.partnerColor ? (parseInt(cfg.partnerColor, 16) || 0xA020F0) : 0xA020F0;
                if (representativeMember) {
                  representativeMember.user.send({
                    embeds: [new EmbedBuilder()
                      .setColor(accentColor)
                      .setTitle('🤝 Parceria Realizada!')
                      .setDescription(`Você foi marcado como representante da parceria com **${partnerName}** no servidor **${message.guild.name}**.\n\n[Ver parceria](${message.url})`)
                      .setTimestamp()
                    ],
                  }).catch(() => {});
                }
              }
            }
          }
        }
        return;
      }

      if (cfg?.instaChannel && message.channelId === cfg.instaChannel && message.attachments.size > 0) {
        // Pré-busca todos os arquivos ANTES de deletar a mensagem original.
        // Vídeos também precisam ser reanexados: a URL do anexo original pode
        // deixar de estar disponível assim que a mensagem for removida.
        const attachmentFiles = [];
        let downloadFailed = false;
        for (const attachment of message.attachments.values()) {
          const ext = attachment.name?.split('.').pop()?.toLowerCase() ?? '';
          const isImage = attachment.contentType?.startsWith('image/') || IMAGE_EXTENSIONS.has(ext);
          const isVideo = attachment.contentType?.startsWith('video/') || VIDEO_EXTENSIONS.has(ext);
          if (!isImage && !isVideo) continue;

          let mediaBuf = null;
          for (const url of [attachment.url, attachment.proxyURL].filter(Boolean)) {
            try {
              const resp = await fetch(url);
              if (!resp.ok) continue;
              mediaBuf = Buffer.from(await resp.arrayBuffer());
              break;
            } catch {}
          }

          // Sem o buffer, não apagamos a mensagem original: isso evita
          // perder um vídeo quando a CDN estiver temporariamente indisponível.
          if (!mediaBuf) {
            console.error(`[INSTA] Não foi possível baixar o anexo ${attachment.name ?? attachment.id}.`);
            downloadFailed = true;
            break;
          }

          attachmentFiles.push({ attachment, isImage, isVideo, mediaBuf, ext });
        }

        if (downloadFailed || attachmentFiles.length === 0) return;

        const published=[];
        try{
          for(const {attachment,isVideo,mediaBuf,ext} of attachmentFiles){
            const postId=message.id+'_'+attachment.id;
            const fileName='post_'+attachment.id+'.'+(ext||(isVideo?'mp4':'png'));
            const verified=await isInstaVerified(message.guildId,message.author.id).catch(e=>{console.warn('[INSTA VERIFIED]',e.message);return false;});
             const payload=buildInstaPost({postId,authorId:message.author.id,content:message.content||'',imageUrl:'attachment://'+fileName,verified});
            const post=await message.channel.send({...payload,files:[new AttachmentBuilder(mediaBuf,{name:fileName})]});
            published.push(post);
          }
        }catch(error){
          console.error('[INSTA POST]',error?.message??error);
          await Promise.allSettled(published.map(post=>post.delete()));
          return;
        }
        try{await message.delete();}catch(error){console.warn('[INSTA] Original mantido:',error?.message??error);}

        return;
      }
    }

    // ── PREFIX COMMANDS ──────────────────────────────────────────────────────
    // GF também aceita o formato curto `.gf @usuário`, como os membros usam
    // no canal, sem mudar os prefixos `savage ` e `s ` dos outros comandos.
    const isShortGf = /^\.gf(?:\s|$)/i.test(message.content);
    const isShortAfk = /^safk(?:\s|$)/i.test(message.content);
    const prefix = PREFIXES.find(candidate => message.content.toLowerCase().startsWith(candidate));
    if (!prefix && !isShortGf && !isShortAfk) return;

    if (processedMessages.has(message.id)) return;
    processedMessages.add(message.id);
    setTimeout(() => processedMessages.delete(message.id), 10_000);

    const commandText = isShortGf
      ? message.content.slice(3)
      : isShortAfk
        ? message.content.slice(1)
        : message.content.slice(prefix.length);
    const args        = commandText.trim().split(/\s+/);
    let commandName = args.shift().toLowerCase();
    // New VIP store is independent; retain the legacy /loja and its other prefix commands.
    if (commandName === 'loja' && args[0]?.toLowerCase() === 'vip') { args.shift(); commandName = 'loja-vip'; }
    const cmd         = client.prefixCmds.get(commandName);
    if (!cmd?.executePrefix) return;

    let commandFine;
    try {
      commandFine = await getCommandFine(message.author.id);
    } catch (error) {
      console.error('[COMMAND FINE] Falha ao consultar multa:', error);
      await message.reply({ content: '❌ Não foi possível verificar sua situação agora. Tente novamente em instantes.' }).catch(() => {});
      return;
    }

    if (isCommandFinePending(commandFine)) {
      if (commandName === 'pagar' && args.length === 0) {
        try {
          const result = await payCommandFine(message.author.id, message.guildId);
          if (result.status === 'paid') {
            return message.reply(
              `✅ Multa paga: **${result.amount.toLocaleString('pt-BR')} coins**.\nSeus comandos estão liberados novamente.`,
            );
          }
          if (result.status === 'insufficient') {
            return message.reply(
              `🚔 Multa pendente de **${result.amount.toLocaleString('pt-BR')} coins**.\n` +
              `Seu saldo neste servidor é **${result.balance.toLocaleString('pt-BR')} coins**.`,
            );
          }
          return message.reply({ content: commandFineMessage(commandFine) });
        } catch (error) {
          console.error('[COMMAND FINE] Falha ao pagar multa:', error);
          return message.reply({ content: '❌ Não foi possível processar o pagamento agora. Tente novamente em instantes.' });
        }
      }

      const warning = await message.reply({ content: commandFineMessage(commandFine) }).catch(() => null);
      if (warning) setTimeout(() => warning.delete().catch(() => {}), 10_000);
      return;
    }

    const spamCheck = checkMessageSpam(message);
    if (!spamCheck.allowed) {
      if (shouldSendNotice('message', message.guildId, message.author.id)) {
        const warning = await message.reply({
          content: `🚦 Você está usando os comandos muito rápido. Aguarde **${formatRetryAfter(spamCheck.retryAfterMs)}** antes de tentar novamente.`,
        }).catch(() => null);
        if (warning) setTimeout(() => warning.delete().catch(() => {}), 6_000);
      }
      return;
    }

    if (commandName !== COMMAND_BLOCK_COMMAND && message.guildId) {
      const blocked = await isCommandBlocked(message, commandName);
      if (blocked) {
        const warning = await message.reply({ content: blocked.message }).catch(() => null);
        if (warning) setTimeout(() => warning.delete().catch(() => {}), 8_000);
        return;
      }
    }

    try {
      await cmd.executePrefix(message, args, client, commandName);
    } catch (err) {
      console.error(`[PREFIX ERROR] ${commandName}:`, err);
      message.reply({ content: '❌ Ocorreu um erro ao executar esse comando.' }).catch(() => {});
    }
  },
};
