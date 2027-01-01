import 'dotenv/config';
import {ensureSocial} from './social/schema.js';
import {checkpointAll} from './social/runtime.js';

// ─── Bloqueia execução fora do Railway ───────────────────────────────────────
// Impede o bot de subir no Replit quando não houver nenhuma marca do Railway,
// evitando comandos/interações duplicados com a instância de produção.
const railwayMarkers = [
  process.env.RAILWAY_ENVIRONMENT_NAME,
  process.env.RAILWAY_PROJECT_ID,
  process.env.RAILWAY_ENVIRONMENT_ID,
  process.env.RAILWAY_SERVICE_ID,
  process.env.RAILWAY_DEPLOYMENT_ID,
].filter(Boolean);

if (process.env.REPL_ID && !railwayMarkers.length) {
  console.error('[BLOQUEADO] Este bot só pode rodar no Railway. Encerrando.');
  process.exit(0);
}

import { checkTellonymChannel } from './utils/tellonymDelivery.js';
import { Client, GatewayIntentBits, Partials, Collection } from 'discord.js';
import { loadCommands } from './utils/loader.js';
import {registerSuperLogs} from './utils/superLogs.js';
import {ensureEconomyExpansionSchema} from './utils/economyExpansion.js';
import {ensureSuperLogsSchema} from './utils/superLogsSchema.js';
import prisma, { ensureStaffAutomationSchema, ensureAntiLinkSchema, ensureCallRankSchema, ensureMarriageSchema, ensureChatLevelSchema, ensureInteractionStreakSchema, ensureTicketInviteTemplateSchema, ensureReactionTriggerSchema, ensureCommunityRadioSchema, ensureProfileStudioSchema, ensurePetLifeSchema, ensureInstaVoteSchema } from './database/client.js';
import { migrateIllustratedPetCatalog } from './utils/petCatalogV2.js';
import { ensureCommandFine } from './utils/commandFine.js';
import { applyRequestedCoupleStreakAdjustment } from './utils/interactionStreakAdjustment.js';
import { readdirSync } from 'fs';
import { fileURLToPath, pathToFileURL } from 'url';
import path from 'path';
import {detectPresence,installRawRpc} from './utils/soundPresence.js';
import { ensurePromotionSchema, enablePromotionPresence, installPromotion } from './utils/promotionService.js';
import { startBannerServer } from './utils/shopData.js';
import { ensureVipPanelRevocationSchema } from './utils/vipAccess.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildModeration,
    GatewayIntentBits.GuildInvites,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildEmojisAndStickers,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.DirectMessages,
  ],
  partials: [Partials.Channel, Partials.Message],
});

const bannerServer = startBannerServer();

client.commands   = new Collection();
client.prefixCmds = new Collection();
client.voiceConns = new Map();

// ─── Desligar limpo ───────────────────────────────────────────────────────────

async function desligar(sinal) {
  // Desconecta imediatamente → bot fica offline no Discord na hora
  // Nota: NÃO limpa slash commands — eles persistem no Discord e são
  // re-registrados no próximo boot. Limpar aqui fazia os comandos sumirem
  // sempre que o bot reiniciava sem sucesso.
  try {
    await Promise.race([checkpointAll(client),new Promise(resolve=>setTimeout(resolve,4000))]);
  } catch(e){console.warn('[social exit]',e.code??e.name);}
  try { client.destroy(); } catch {}
  try { bannerServer?.close(); } catch {}
  console.log(`⏹️  Bot offline (${sinal}).`);
  process.exit(0);
}

process.on('SIGTERM', () => desligar('SIGTERM'));
process.on('SIGINT',  () => desligar('SIGINT'));

// ─── Handlers globais de erro — evitam crash do bot ──────────────────────────

client.on('error', err => console.error('[CLIENT ERROR]', err));

process.on('unhandledRejection', reason => console.error('[UNHANDLED REJECTION]', reason));
process.on('uncaughtException',  err    => console.error('[UNCAUGHT EXCEPTION]', err));

// ─── Boot ─────────────────────────────────────────────────────────────────────

(async () => {
  try {
    await ensureVipPanelRevocationSchema(prisma);
    await ensureAntiLinkSchema();
    await ensureStaffAutomationSchema();
    await ensureMarriageSchema();
    await ensureCallRankSchema();
    await ensureSocial(prisma);
    await ensureChatLevelSchema();
    await ensureInteractionStreakSchema();
    await ensureTicketInviteTemplateSchema();
    await ensureReactionTriggerSchema();
    await ensureCommunityRadioSchema();
    await ensureProfileStudioSchema();
    await ensurePetLifeSchema();
    await ensureInstaVoteSchema();
    await ensurePromotionSchema().catch(e=>console.warn('[PROMOTION SCHEMA]',e?.code??e?.name));
    await migrateIllustratedPetCatalog();
    // Ajuste administrativo pontual; nunca impede a inicialização do bot.
    try { await applyRequestedCoupleStreakAdjustment(); }
    catch (error) { console.warn('[FOGUINHO AJUSTE]', error?.message ?? error); }
    await ensureCommandFine();
    await ensureEconomyExpansionSchema();
    await ensureSuperLogsSchema().catch(e=>console.warn('[SUPER LOGS SCHEMA]',e?.code??e?.name));
    await loadCommands(client);

    const eventsDir = path.join(__dirname, 'events');
    for (const file of readdirSync(eventsDir).filter(f => f.endsWith('.js'))) {
      const { default: ev } = await import(pathToFileURL(path.join(eventsDir, file)).href);
      if (ev.once) client.once(ev.name, (...args) => ev.execute(...args, client));
      else          client.on(ev.name,   (...args) => ev.execute(...args, client));
    }

    registerSuperLogs(client);
    if(await detectPresence(client)){client.options.intents.add(GatewayIntentBits.GuildPresences);console.log('[SOUND] Presença Spotify habilitada.');}else console.log('[SOUND] Presença Spotify desabilitada; API e importação continuam disponíveis.');
    installRawRpc(client);
    console.log('[PROMOTION] Presença autorizada:', await enablePromotionPresence(client));
    installPromotion(client);
    client.once('clientReady', checkTellonymChannel);
    await client.login(process.env.DISCORD_TOKEN);
  } catch (error) {
    console.error('[BOOT FATAL] O bot não conseguiu iniciar:', error);
    try {
    await Promise.race([checkpointAll(client),new Promise(resolve=>setTimeout(resolve,4000))]);
  } catch(e){console.warn('[social exit]',e.code??e.name);}
  try { client.destroy(); } catch {}
    process.exit(1);
  }
})();
