import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
  SlashCommandBuilder,
  SectionBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  TextDisplayBuilder,
  ThumbnailBuilder,
} from 'discord.js';
import prisma from '../../database/client.js';
import {economyTransaction} from '../../utils/economyExpansion.js';
import {BOATS,TECHNIQUES,boatIndex,canReach,fishingRank,technique,dailyOrders,dayKey,orderQuote,legendaryClue,lineCooldown} from '../../utils/economyExpansionCore.js';
import { spendCoins } from '../../utils/economyFunds.js';
import { getEmoji } from '../../utils/emojiManager.js';
import { composeFishingArtwork, composeFishingScene } from '../../utils/fishingArtwork.js';
import { hasConfiguredEconomyBypass } from '../../utils/economyPermissions.js';

const COIN = () => getEmoji('futecoins');
const FISH_COMMON = () => getEmoji('fish_common');
const FISH_SEAL = () => getEmoji('fish_seal');
const FISH_LEGENDARY = () => getEmoji('fish_legendary');
const FISH_ROD = () => getEmoji('fish_rod');
const FISH_SHARK = () => getEmoji('fish_shark');
const FISH_PIRANHA = () => getEmoji('fish_piranha');
const FISH_BETTA = () => getEmoji('fish_betta');
const FISH_MARLIN = () => getEmoji('fish_marlin');
const FISH_LOBSTER = () => getEmoji('fish_lobster');
const FISH_STARFISH = () => getEmoji('fish_starfish');
const FISH_OCTOPUS = () => getEmoji('fish_octopus');
const FISH_TURTLE = () => getEmoji('fish_turtle');
const FISH_ORCA = () => getEmoji('fish_orca');
const FISH_SHARK_ANGRY = () => getEmoji('fish_shark_angry');
const FISH_CD = 5 * 1000;
const SHARK_BATTLE_START_HP = 12;
const SHARK_REWARD_MIN = 1300;
const SHARK_REWARD_MAX = 1900;
const LEGENDARY_ROUNDS = 2;
const LEGENDARY_BATTLE_MS = 10 * 60 * 1000;
const LEGENDARY_CHOICES = ['left', 'center', 'right'];
const MARKET_INTERVAL_MS = 6 * 60 * 60 * 1000;
const QUALITY_MULTIPLIERS = Object.freeze([0.7, 0.85, 1, 1.35, 1.8]);
const QUALITY_NAMES = Object.freeze(['Comum', 'Regular', 'Boa', 'Excelente', 'Perfeita']);
const fishAbilityClaims = new Map();

function fishEmoji(fish) {
  return fish?.emoji?.() ?? fish?.emoji ?? FISH_COMMON();
}

function rodEmoji(rod) {
  return rod?.emoji?.() ?? rod?.emoji ?? FISH_ROD();
}

export const FISH = Object.freeze([
  { key: 'peixe_comum', name: 'Peixe comum', emoji: FISH_COMMON, value: 42, chance: 48, rarity: 0, artwork: 'common', description: 'O peixe mais comum e fácil de conseguir.' },
  { key: 'tubarao_comum', name: 'Tubarão comum', emoji: FISH_SHARK, value: 324, chance: 13, rarity: 1, artwork: 'shark', description: 'Um tubarão que vale muitas coins.' },
  { key: 'carpa_lendaria', name: 'Carpa Solar lendária', emoji: FISH_LEGENDARY, value: 1200, chance: 4, rarity: 2.2, artwork: 'legendary', description: 'Uma carpa dourada rara que pode aparecer por conta própria — e ainda exige duas escolhas certeiras.' },
  { key: 'piranha_rubra', name: 'Piranha Rubra', emoji: FISH_PIRANHA, value: 282, chance: 6, rarity: 1.2, artwork: 'piranha', ability: 'piranha', description: 'Uma mordida nervosa que transforma respeito em coins.' },
  { key: 'betta_fogo', name: 'Betta de Fogo', emoji: FISH_BETTA, value: 210, chance: 5, rarity: 1.1, artwork: 'betta', ability: 'betta', description: 'Dança com as nadadeiras e chama a sorte para perto.' },
  { key: 'marlin_neon', name: 'Agulhão Neon', emoji: FISH_MARLIN, value: 450, chance: 3.5, rarity: 2, artwork: 'marlin', ability: 'marlin', description: 'Um velocista do oceano que encurta a espera da próxima pescaria.' },
  { key: 'lagosta_espinhosa', name: 'Lagosta Espinhosa', emoji: FISH_LOBSTER, value: 378, chance: 7, rarity: 1.4, artwork: 'lobster', ability: 'lobster', description: 'Uma pinça dourada que recompensa quem tem coragem de segurá-la.' },
  { key: 'estrela_do_mar', name: 'Estrela do Mar', emoji: FISH_STARFISH, value: 252, chance: 5.5, rarity: 1.2, artwork: 'starfish', ability: 'starfish', description: 'Faça um pedido: esta estrela pode abrir uma maré lendária.' },
  { key: 'polvo_rosa', name: 'Polvo Rosa', emoji: FISH_OCTOPUS, value: 552, chance: 4.5, rarity: 1.8, artwork: 'octopus', ability: 'octopus', description: 'Oito tentáculos, oito chances de encontrar uma isca especial.' },
  { key: 'tartaruga_marinha', name: 'Tartaruga Marinha', emoji: FISH_TURTLE, value: 648, chance: 3.5, rarity: 2, artwork: 'turtle', ability: 'turtle', description: 'Um casco antigo que ensina a esperar menos pela próxima maré.' },
  { key: 'orca', name: 'Orca da Maré', emoji: FISH_ORCA, value: 1500, chance: 1.5, rarity: 3, artwork: 'orca', ability: 'orca', description: 'Um chamado raro que traz tesouro e coins para o pescador.' },
  { key: 'escama_lendaria', name: 'Escama lendária', emoji: FISH_LEGENDARY, value: 0, chance: 0, rarity: 0, sellable: false, description: 'Uma escama obtida ao derrotar o tubarão raivoso.' },
  // Mantém capturas antigas vendáveis e visíveis após a evolução do sistema.
  { key: 'sardinha', name: 'Sardinha', emoji: FISH_COMMON, value: 240, chance: 0, rarity: 0, artwork: 'common', legacy: true, description: 'Captura antiga.' },
  { key: 'carpa', name: 'Carpa', emoji: FISH_COMMON, value: 420, chance: 0, rarity: 0, artwork: 'common', legacy: true, description: 'Captura antiga.' },
  { key: 'salmao', name: 'Salmão', emoji: FISH_COMMON, value: 720, chance: 0, rarity: 0, artwork: 'common', legacy: true, description: 'Captura antiga.' },
  { key: 'atum', name: 'Atum', emoji: FISH_COMMON, value: 1170, chance: 0, rarity: 0, artwork: 'common', legacy: true, description: 'Captura antiga.' },
  { key: 'dourado', name: 'Dourado', emoji: FISH_COMMON, value: 2100, chance: 0, rarity: 0, artwork: 'common', legacy: true, description: 'Captura antiga.' },
  { key: 'lendario', name: 'Peixe lendário', emoji: FISH_LEGENDARY, value: 5400, chance: 0, rarity: 0, artwork: 'legendary', legacy: true, description: 'Captura antiga.' },
]);

export const RODS = Object.freeze([
  { key: 'bambu', name: 'Vara de bambu', emoji: FISH_ROD, price: 0, luck: 0, description: 'A vara inicial. Faz o trabalho.' },
  { key: 'fibra', name: 'Vara de fibra', emoji: FISH_ROD, price: 2500, luck: 0.12, description: '+12% de chance de peixes raros.' },
  { key: 'carbono', name: 'Vara de carbono', emoji: FISH_ROD, price: 7500, luck: 0.28, description: '+28% de chance de peixes raros.' },
  { key: 'dourada', name: 'Vara dourada', emoji: FISH_ROD, price: 18000, luck: 0.5, description: '+50% de chance de peixes raros.' },
]);

const FISH_BY_KEY = new Map(FISH.map(fish => [fish.key, fish]));
const ROD_BY_KEY = new Map(RODS.map(rod => [rod.key, rod]));

function decorateFishReferences(text) {
  return [
    ['Piranhas Rubras', FISH_PIRANHA],
    ['Piranha Rubra', FISH_PIRANHA],
    ['Carpa Solar', FISH_LEGENDARY],
    ['tubarões comuns', FISH_SHARK],
    ['Tubarão raivoso', FISH_SHARK_ANGRY],
    ['Agulhão Neon', FISH_MARLIN],
    ['Betta de Fogo', FISH_BETTA],
    ['Lagosta Espinhosa', FISH_LOBSTER],
    ['Estrela do Mar', FISH_STARFISH],
    ['Polvo Rosa', FISH_OCTOPUS],
    ['Tartaruga Marinha', FISH_TURTLE],
    ['Orca da Maré', FISH_ORCA],
    ['peixe comum', FISH_COMMON],
  ].reduce((result, [name, emoji]) => result.replaceAll(name, `${emoji()} ${name}`), text);
}

function selectDescription(text, fallback = text) {
  const maxLength = 100;
  if ([...text].length <= maxLength) return text;
  if ([...fallback].length <= maxLength) return fallback;
  return `${[...fallback].slice(0, maxLength - 1).join('')}…`;
}

const FISH_ABILITIES = Object.freeze({
  piranha: {
    label: 'Domar a mordida',
    emoji: '🩸',
    hint: () => `${FISH_PIRANHA()} **Piranha Rubra** ainda está rosnando. Clique no botão para transformar a mordida em uma gorjeta.`,
  },
  betta: {
    label: 'Fazer a dança',
    emoji: '✨',
    hint: () => `${FISH_BETTA()} **Betta de Fogo** está fazendo charme. Clique no botão e ele pode chamar uma maré lendária.`,
  },
  marlin: {
    label: 'Pegar carona',
    emoji: '⚡',
    hint: () => `${FISH_MARLIN()} **Agulhão Neon** quer correr com você. Clique no botão para encurtar a espera da próxima pescaria.`,
  },
  lobster: {
    label: 'Apertar a pinça',
    emoji: '🦞',
    hint: () => `${FISH_LOBSTER()} **Lagosta Espinhosa** ainda está segurando sua linha. Aperte a pinça e transforme a captura em uma gorjeta.`,
  },
  starfish: {
    label: 'Fazer um pedido',
    emoji: '🌟',
    hint: () => `${FISH_STARFISH()} **Estrela do Mar** está brilhando. Faça um pedido para tentar chamar a próxima maré lendária.`,
  },
  octopus: {
    label: 'Usar oito tentáculos',
    emoji: '🐙',
    hint: () => `${FISH_OCTOPUS()} **Polvo Rosa** encontrou algo entre as pedras. Use os oito tentáculos para revelar uma isca especial.`,
  },
  turtle: {
    label: 'Ativar o casco',
    emoji: '🛡️',
    hint: () => `${FISH_TURTLE()} **Tartaruga Marinha** conhece uma corrente secreta. Ative o casco para reduzir a espera da próxima pescaria.`,
  },
  orca: {
    label: 'Chamar a matilha',
    emoji: '🌊',
    hint: () => `${FISH_ORCA()} **Orca da Maré** está chamando outras orcas. Responda ao chamado para receber um tesouro de alto mar.`,
  },
});

const FISHING_SPOTS = Object.freeze([
  {
    key: 'lago',
    name: 'Lago Tranquilo',
    emoji: '🌿',
    description: 'Águas calmas, peixes comuns e uma boa chance de respirar.',
    scene: 'lago',
    fishMultipliers: { peixe_comum: 1.3, betta_fogo: 1.15, tartaruga_marinha: 0.65, estrela_do_mar: 0.5 },
    sharkMultiplier: 0.65,
    treasureMultiplier: 0.9,
  },
  {
    key: 'recife',
    name: 'Recife Colorido',
    emoji: '🪸',
    description: 'Um recife cheio de cores onde peixes habilidosos adoram se esconder.',
    scene: 'recife',
    fishMultipliers: { piranha_rubra: 1.35, betta_fogo: 1.35, lagosta_espinhosa: 1.6, estrela_do_mar: 1.45, polvo_rosa: 1.35 },
    sharkMultiplier: 0.9,
    treasureMultiplier: 1.1,
  },
  {
    key: 'mar_aberto',
    name: 'Mar Aberto',
    emoji: '🌊',
    description: 'Correntes fortes, peixes velozes e encontros que podem render muito.',
    scene: 'mar_aberto',
    fishMultipliers: { tubarao_comum: 1.3, marlin_neon: 1.45, estrela_do_mar: 1.2, polvo_rosa: 1.35, tartaruga_marinha: 1.45, orca: 1.6 },
    sharkMultiplier: 1.25,
    treasureMultiplier: 1.15,
  },
  {
    key: 'abismo',
    name: 'Abismo Azul',
    emoji: '🌀',
    description: 'O lugar mais perigoso: mais raridades, mais tesouros e mais dentes.',
    scene: 'abismo',
    fishMultipliers: { carpa_lendaria: 1.35, marlin_neon: 1.2, polvo_rosa: 1.6, tartaruga_marinha: 1.1, orca: 1.4 },
    sharkMultiplier: 1.45,
    treasureMultiplier: 1.35,
  },
  {key:'baia_perolas',name:'Baía das Pérolas',emoji:'🐚',description:'Canoa necessária. Lagostas, estrelas e tesouros.',scene:'recife',boatLevel:1,fishMultipliers:{lagosta_espinhosa:1.7,estrela_do_mar:1.7,polvo_rosa:1.4},sharkMultiplier:.8,treasureMultiplier:1.35},
  {key:'correntes_norte',name:'Correntes do Norte',emoji:'🌬️',description:'Lancha necessária. Agulhões, tartarugas e orcas.',scene:'mar_aberto',boatLevel:2,fishMultipliers:{marlin_neon:1.8,tartaruga_marinha:1.6,orca:1.7},sharkMultiplier:1.2,treasureMultiplier:1.3},
  {key:'santuario',name:'Santuário Abissal',emoji:'🔱',description:'Navio necessário. Encontros raros e tesouros.',scene:'abismo',boatLevel:3,fishMultipliers:{carpa_lendaria:1.7,orca:1.8,polvo_rosa:1.5},sharkMultiplier:1.5,treasureMultiplier:1.6},
]);

const FISHING_CONDITIONS = Object.freeze([
  {
    key: 'maré_dourada',
    name: 'Maré dourada',
    emoji: '✨',
    description: 'A luz refletida na água atrai peixes lendários.',
    fishMultipliers: { carpa_lendaria: 1.8 },
    treasureMultiplier: 1.1,
  },
  {
    key: 'maré_vermelha',
    name: 'Maré vermelha',
    emoji: '🩸',
    description: 'As Piranhas Rubras estão agitadas e mordendo tudo.',
    fishMultipliers: { piranha_rubra: 1.8 },
    sharkMultiplier: 1.15,
  },
  {
    key: 'tempestade',
    name: 'Tempestade elétrica',
    emoji: '⛈️',
    description: 'O mar ficou perigoso, mas os encontros especiais estão mais próximos.',
    fishMultipliers: { marlin_neon: 1.5 },
    sharkMultiplier: 1.35,
    treasureMultiplier: 1.25,
  },
  {
    key: 'águas_calmas',
    name: 'Águas calmas',
    emoji: '💧',
    description: 'A correnteza descansou e a próxima espera fica mais curta.',
    fishMultipliers: { peixe_comum: 1.2, betta_fogo: 1.2 },
    cooldownMultiplier: 0.75,
  },
  {
    key: 'correnteza_neon',
    name: 'Correnteza neon',
    emoji: '⚡',
    description: 'As águas brilham e o Agulhão Neon aparece com mais frequência.',
    fishMultipliers: { marlin_neon: 2 },
    treasureMultiplier: 1.15,
  },
]);

export const FISHING_BAITS = Object.freeze([
  {
    key: 'minhoca',
    name: 'Minhoca fresca',
    emoji: '🪱',
    price: 180,
    pack: 3,
    description: 'Aumenta a chance de peixe comum e nunca deixa a linha vazia.',
    fishMultipliers: { peixe_comum: 1.45 },
  },
  {
    key: 'brilhante',
    name: 'Isca brilhante',
    emoji: '🌟',
    price: 700,
    pack: 2,
    description: 'Atrai peixes raros e aumenta a chance da Carpa Solar.',
    fishMultipliers: { carpa_lendaria: 1.8, marlin_neon: 1.25, piranha_rubra: 1.15 },
  },
  {
    key: 'carne',
    name: 'Carne fresca',
    emoji: '🥩',
    price: 900,
    pack: 2,
    description: 'O cheiro chama tubarões comuns e o Tubarão raivoso.',
    fishMultipliers: { tubarao_comum: 1.5 },
    sharkMultiplier: 1.8,
  },
  {
    key: 'eletrica',
    name: 'Isca elétrica',
    emoji: '🔋',
    price: 1000,
    pack: 2,
    description: 'Faz o Agulhão Neon cortar a água na sua direção.',
    fishMultipliers: { marlin_neon: 2.1 },
    treasureMultiplier: 1.15,
  },
  {
    key: 'dourada',
    name: 'Isca dourada',
    emoji: '🪙',
    price: 2500,
    pack: 1,
    description: 'Muito rara: aumenta bastante a chance de encontrar a Carpa Solar.',
    fishMultipliers: { carpa_lendaria: 3 },
  },
]);

const FISHING_MISSIONS = Object.freeze([
  { key: 'casts', name: 'Lançador de linha', target: 3, reward: 150, description: 'Faça 3 pescarias.' },
  { key: 'rare', name: 'Olho de pescador', target: 2, reward: 230, description: 'Capture 2 peixes raros.' },
  { key: 'treasure', name: 'Caçador de tesouros', target: 1, reward: 300, description: 'Encontre 1 tesouro.' },
  { key: 'ability', name: 'Peixe de estimação', target: 1, reward: 180, description: 'Use a habilidade de 1 peixe.' },
]);

const FISHING_TREASURES = Object.freeze([
  { key: 'bau_coins', name: 'Baú submerso', emoji: '🧰', kind: 'coins', min: 80, max: 160 },
  { key: 'perola', name: 'Pérola do recife', emoji: '🫧', kind: 'coins', min: 120, max: 250 },
  { key: 'isca_brilhante', name: 'Isca brilhante', emoji: '🌟', kind: 'bait', baitKey: 'brilhante', quantity: 1 },
  { key: 'isca_dourada', name: 'Isca dourada', emoji: '🪙', kind: 'bait', baitKey: 'dourada', quantity: 1 },
]);

function stableHash(value) {
  let hash = 0;
  for (const char of String(value)) hash = ((hash << 5) - hash + char.charCodeAt(0)) | 0;
  return Math.abs(hash);
}

function getFishingSpot(key) {
  return FISHING_SPOTS.find(spot => spot.key === key) ?? FISHING_SPOTS[0];
}

function getFishingCondition(guildId, now = Date.now()) {
  const hour = Math.floor(now / (60 * 60 * 1000));
  return FISHING_CONDITIONS[(stableHash(guildId) + hour) % FISHING_CONDITIONS.length];
}

function getFishingBait(key) {
  return FISHING_BAITS.find(bait => bait.key === key) ?? null;
}

function getMarketSlot(now = Date.now()) {
  return Math.floor(now / MARKET_INTERVAL_MS);
}

function getFishingMarket(guildId, now = Date.now()) {
  const slot = getMarketSlot(now);
  const entries = FISH
    .filter(fish => fish.chance > 0 || fish.legacy)
    .map(fish => {
      const movement = (stableHash(`${guildId}:${slot}:${fish.key}`) % 86) - 35;
      const multiplier = (100 + movement) / 100;
      return {
        fish,
        movement,
        multiplier,
        price: Math.max(1, Math.round(fish.value * multiplier)),
      };
    });

  return {
    slot,
    entries,
    byKey: new Map(entries.map(entry => [entry.fish.key, entry])),
    hot: [...entries].sort((a, b) => b.movement - a.movement)[0],
    cold: [...entries].sort((a, b) => a.movement - b.movement)[0],
  };
}

function marketTimeRemaining(now = Date.now()) {
  return MARKET_INTERVAL_MS - (now % MARKET_INTERVAL_MS);
}

function qualityMultiplier(averageQuality) {
  const rounded = Math.max(1, Math.min(5, Math.round(averageQuality || 3)));
  return QUALITY_MULTIPLIERS[rounded - 1];
}

function qualityStars(averageQuality) {
  const rounded = Math.max(1, Math.min(5, Math.round(averageQuality || 3)));
  return `${'★'.repeat(rounded)}${'☆'.repeat(5 - rounded)} ${QUALITY_NAMES[rounded - 1]}`;
}

function getRowAverageQuality(row) {
  return row.quantity > 0 && row.qualityTotal > 0 ? row.qualityTotal / row.quantity : 3;
}

function getMarketEntry(guildId, fishKey, now = Date.now()) {
  return getFishingMarket(guildId, now).byKey.get(fishKey);
}

function getFishSaleValue(guildId, fish, row, now = Date.now()) {
  const market = getMarketEntry(guildId, fish.key, now);
  const unitPrice = market?.price ?? fish.value;
  return Math.round(unitPrice * qualityMultiplier(getRowAverageQuality(row)) * row.quantity);
}

function getFishingMission(profile, userId, guildId, now = Date.now()) {
  const date = new Date(now).toISOString().slice(0, 10);
  const key = profile.dailyMissionDate === date && profile.dailyMissionKey
    ? profile.dailyMissionKey
    : FISHING_MISSIONS[stableHash(`${userId}:${guildId}:${date}`) % FISHING_MISSIONS.length].key;
  return {
    date,
    mission: FISHING_MISSIONS.find(item => item.key === key) ?? FISHING_MISSIONS[0],
    progress: profile.dailyMissionDate === date ? profile.dailyMissionProgress : 0,
    claimed: profile.dailyMissionDate === date ? profile.dailyMissionClaimed : false,
  };
}

function missionDelta(missionKey, outcome, event = null) {
  if (missionKey === 'casts') return 1;
  if (missionKey === 'rare') {
    return outcome?.type === 'legendary' || (outcome?.type === 'catch' && (outcome.fish?.rarity ?? 0) >= 1) ? 1 : 0;
  }
  if (missionKey === 'treasure') return outcome?.type === 'treasure' ? 1 : 0;
  if (missionKey === 'ability') return event === 'ability' ? 1 : 0;
  return 0;
}

function missionUpdateData(profile, userId, guildId, outcome, now = Date.now(), event = null) {
  const state = getFishingMission(profile, userId, guildId, now);
  const progress = Math.min(state.mission.target, state.progress + missionDelta(state.mission.key, outcome, event));
  return {
    dailyMissionDate: state.date,
    dailyMissionKey: state.mission.key,
    dailyMissionProgress: progress,
    dailyMissionClaimed: state.claimed,
  };
}

function v2(text, { ephemeral = false, components = [] } = {}) {
  const container = new ContainerBuilder()
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(text));
  return {
    components: [container, ...components],
    flags: MessageFlags.IsComponentsV2,
    ...(ephemeral ? { ephemeral: true } : {}),
  };
}

export function fishingError(text) {
  return v2(`${FISH_COMMON()}  ${text}`, { ephemeral: true });
}

function fishingUpdateError(text) {
  return v2(`${FISH_COMMON()}  ${text}`, { components: [buildFishingBackRow()] });
}

function buildFishingRecoveryComponents(userId) {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`fish_recover:${userId}`)
        .setLabel('Liberar linha')
        .setEmoji('🔄')
        .setStyle(ButtonStyle.Secondary),
    ),
  ];
}

function fishingRecoveryError(text, userId) {
  return v2(
    `${FISH_COMMON()}  ${text}\n\nSe a mensagem anterior sumiu ou não responde, use o botão abaixo para liberar a linha e pescar novamente.`,
    {
      ephemeral: true,
      components: buildFishingRecoveryComponents(userId),
    },
  );
}

function fishingPanelRecoveryError(text, userId) {
  return v2(
    `${FISH_COMMON()}  ${text}\n\nSe a mensagem anterior sumiu ou não responde, use o botão abaixo para liberar a linha.`,
    {
      components: [
        ...buildFishingRecoveryComponents(userId),
        buildFishingBackRow(),
      ],
    },
  );
}

async function getFishingProfile(userId, guildId, db = prisma) {
  return db.fishingProfile.upsert({
    where: { userId_guildId: { userId, guildId } },
    create: { userId, guildId },
    update: {},
  });
}

async function releaseFishingEncounter(userId, guildId) {
  const released = await prisma.fishingProfile.updateMany({
    where: {
      userId,
      guildId,
      OR: [
        { sharkBattleHp: { gt: 0 } },
        { legendaryBattleUserId: { not: null } },
      ],
    },
    data: {
      sharkBattleHp: 0,
      sharkBattleReward: 0,
      legendaryBattleUserId: null,
      legendaryBattleRound: 0,
      legendaryBattleChoice: null,
      legendaryBattleExpiresAt: null,
    },
  });
  return released.count > 0;
}

function msToHuman(ms) {
  const minutes = Math.floor(ms / 60000);
  const seconds = Math.floor((ms % 60000) / 1000);
  if (minutes >= 60) return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  return `${minutes}m ${seconds}s`;
}

function fishingCooldownLabel(condition) {
  return msToHuman(Math.floor(FISH_CD * (condition?.cooldownMultiplier ?? 1)));
}

function formatFish(fish, quantity = null, qualityTotal = 0, marketEntry = null) {
  const amount = quantity === null ? '' : ` × **${quantity}**`;
  if (fish.key === 'escama_lendaria') {
    return `${fishEmoji(fish)} **${fish.name}**${amount} — troféu do tubarão raivoso`;
  }
  const averageQuality = quantity ? (qualityTotal > 0 ? qualityTotal / quantity : 3) : 3;
  const marketPrice = marketEntry?.price ?? fish.value;
  return `${fishEmoji(fish)} **${fish.name}**${amount} — ${qualityStars(averageQuality)} · ${marketPrice.toLocaleString('pt-BR')} ${COIN()} base`;
}

function chooseOutcome(luck = 0, sealBlessing = false, spot = FISHING_SPOTS[0], condition = FISHING_CONDITIONS[0], bait = null) {
  if (sealBlessing) {
    return {
      type: 'legendary',
      fish: FISH_BY_KEY.get('carpa_lendaria'),
      blessed: true,
      choice: LEGENDARY_CHOICES[Math.floor(Math.random() * LEGENDARY_CHOICES.length)],
    };
  }

  const weighted = [
    ...FISH.filter(fish => fish.chance > 0).map(fish => ({
      type: fish.key === 'carpa_lendaria' ? 'legendary' : 'catch',
      fish,
      weight: fish.chance *
        (1 + fish.rarity * luck) *
        (spot.fishMultipliers?.[fish.key] ?? 1) *
        (condition.fishMultipliers?.[fish.key] ?? 1) *
        (bait?.fishMultipliers?.[fish.key] ?? 1),
    })),
    { type: 'seal', artwork: 'seal', weight: 3 * (1 + luck * 0.4) },
    {
      type: 'angry_shark',
      artwork: 'angryShark',
      weight: 2.4 *
        (1 + luck * 0.8) *
        (spot.sharkMultiplier ?? 1) *
        (condition.sharkMultiplier ?? 1) *
        (bait?.sharkMultiplier ?? 1),
    },
    {
      type: 'treasure',
      artwork: 'treasure',
      weight: 2 *
        (spot.treasureMultiplier ?? 1) *
        (condition.treasureMultiplier ?? 1) *
        (bait?.treasureMultiplier ?? 1),
    },
  ];
  const total = weighted.reduce((sum, item) => sum + item.weight, 0);
  let roll = Math.random() * total;
  for (const item of weighted) {
    roll -= item.weight;
    if (roll <= 0) return item;
  }
  return weighted[0];
}

function chooseTreasure() {
  const treasure = FISHING_TREASURES[Math.floor(Math.random() * FISHING_TREASURES.length)];
  if (treasure.kind !== 'coins') return treasure;
  return {
    ...treasure,
    amount: Math.floor(treasure.min + Math.random() * (treasure.max - treasure.min + 1)),
  };
}

async function catchFish(userId, guildId, canBypassCooldown = false, requestedSpotKey = null) {
  return economyTransaction(async tx => {
    const profile = await getFishingProfile(userId, guildId, tx);
    const now = Date.now();
    const spot = getFishingSpot(requestedSpotKey ?? profile.selectedSpotKey);
    if(!canReach(profile.boatKey,spot))throw new Error('boat_required');
    const style=technique(profile.techniqueKey);
    const condition = getFishingCondition(guildId, now);
    if (profile.sharkBattleHp > 0) {
      const error = new Error('shark_battle');
      throw error;
    }
    if (profile.legendaryBattleUserId) {
      if (profile.legendaryBattleExpiresAt?.getTime() > now) {
        const error = new Error('legendary_battle');
        throw error;
      }
      await tx.fishingProfile.update({
        where: { userId_guildId: { userId, guildId } },
        data: {
          legendaryBattleUserId: null,
          legendaryBattleRound: 0,
          legendaryBattleChoice: null,
          legendaryBattleExpiresAt: null,
        },
      });
    }
    const elapsed = now - (profile.lastFishing?.getTime() ?? 0);
    const cooldown = lineCooldown(FISH_CD,condition.cooldownMultiplier,profile.lastTechniqueKey,style.key);
    if (!canBypassCooldown && elapsed < cooldown) {
      const error = new Error('cooldown');
      error.remaining = cooldown - elapsed;
      throw error;
    }

    const activeBait = getFishingBait(profile.activeBaitKey);
    const baitRow = activeBait
      ? await tx.fishingItem.findUnique({
        where: { userId_guildId_itemKey: { userId, guildId, itemKey: activeBait.key } },
      })
      : null;
    const bait = activeBait && baitRow?.quantity > 0 ? activeBait : null;
    const rod = ROD_BY_KEY.get(profile.rodKey) ?? RODS[0];
    const outcome = chooseOutcome(rod.luck+style.luck, profile.sealBlessing, spot, condition, bait);
    if (outcome.type === 'catch') {
      const qualityRoll = Math.random();
      const qualityBonus = Math.min(0.2, rod.luck * 0.25);
      outcome.quality = Math.min(5, Math.max(1, Math.ceil((qualityRoll + qualityBonus + style.quality) * 5)));
    }
    if (outcome.type === 'treasure') outcome.treasure = chooseTreasure();
    const updateData = {
      lastFishing: new Date(now),
      lastTechniqueKey:style.key,
      sealBlessing: false,
      selectedSpotKey: spot.key,
      ...missionUpdateData(profile, userId, guildId, outcome, now),
    };

    if (outcome.type === 'seal') {
      updateData.sealBlessing = true;
    }
    if (outcome.type === 'angry_shark') {
      updateData.sharkBattleHp = SHARK_BATTLE_START_HP;
      updateData.sharkBattleReward = Math.floor(
        SHARK_REWARD_MIN + Math.random() * (SHARK_REWARD_MAX - SHARK_REWARD_MIN + 1),
      );
    }
    if (outcome.type === 'catch' && outcome.fish.key !== 'carpa_lendaria') {
      updateData.totalCaught = { increment: 1 };
    }
    if (outcome.type === 'legendary') {
      updateData.legendaryBattleUserId = userId;
      updateData.legendaryBattleRound = 1;
      updateData.legendaryBattleChoice = outcome.choice;
      updateData.legendaryBattleExpiresAt = new Date(now + LEGENDARY_BATTLE_MS);
    }
    if (bait && baitRow.quantity <= 1) updateData.activeBaitKey = null;

    await tx.fishingProfile.update({
      where: { userId_guildId: { userId, guildId } },
      data: updateData,
    });

    if (outcome.type === 'catch') {
      await tx.fishingCatch.upsert({
        where: { userId_guildId_fishKey: { userId, guildId, fishKey: outcome.fish.key } },
        create: {
          userId,
          guildId,
          fishKey: outcome.fish.key,
          quantity: 1,
          qualityTotal: outcome.quality,
        },
        update: {
          quantity: { increment: 1 },
          qualityTotal: { increment: outcome.quality },
        },
      });
    }
    if (bait) {
      await tx.fishingItem.update({
        where: { userId_guildId_itemKey: { userId, guildId, itemKey: bait.key } },
        data: { quantity: { decrement: 1 } },
      });
    }
    if (outcome.type === 'treasure') {
      if (outcome.treasure.kind === 'coins') {
        await tx.economy.upsert({
          where: { userId_guildId: { userId, guildId } },
          create: { userId, guildId, balance: outcome.treasure.amount },
          update: { balance: { increment: outcome.treasure.amount } },
        });
      } else {
        await tx.fishingItem.upsert({
          where: { userId_guildId_itemKey: { userId, guildId, itemKey: outcome.treasure.baitKey } },
          create: { userId, guildId, itemKey: outcome.treasure.baitKey, quantity: outcome.treasure.quantity },
          update: { quantity: { increment: outcome.treasure.quantity } },
        });
      }
    }

    return {
      outcome,
      rod,
      spot,
      condition,
      style,
      bait,
      battleReward: updateData.sharkBattleReward ?? 0,
      coinReward: 0,
    };
  });
}

async function getInventory(userId, guildId) {
  const [profile, catches, items] = await Promise.all([
    getFishingProfile(userId, guildId),
    prisma.fishingCatch.findMany({ where: { userId, guildId, quantity: { gt: 0 } } }),
    prisma.fishingItem.findMany({ where: { userId, guildId, quantity: { gt: 0 } } }),
  ]);
  return { profile, catches, items };
}

function buildInventoryText(userId, guildId, { profile, catches, items = [] }) {
  const rod = ROD_BY_KEY.get(profile.rodKey) ?? RODS[0];
  const spot = getFishingSpot(profile.selectedSpotKey);
  const condition = getFishingCondition(guildId);
  const market = getFishingMarket(guildId);
  const activeBait = items.some(item => item.itemKey === profile.activeBaitKey)
    ? getFishingBait(profile.activeBaitKey)
    : null;
  const lines = catches
    .map(row => {
      const fish = FISH_BY_KEY.get(row.fishKey);
      return fish ? formatFish(fish, row.quantity, row.qualityTotal, market.byKey.get(row.fishKey)) : null;
    })
    .filter(Boolean);
    const estimated = catches.reduce((sum, row) => {
      const fish = FISH_BY_KEY.get(row.fishKey);
      if (!fish || fish.sellable === false) return sum;
      return sum + getFishSaleValue(guildId, fish, row);
    }, 0);
  const baitLines = items
    .map(row => {
      const bait = getFishingBait(row.itemKey);
      return bait ? `${bait.emoji} **${bait.name}** × **${row.quantity}**${bait.key === activeBait?.key ? ' — equipada' : ''}` : null;
    })
    .filter(Boolean);
  const mission = getFishingMission(profile, userId, guildId);

  return (
    `## ${FISH_ROD()} Inventário de pesca\n` +
    `${rodEmoji(rod)} Vara equipada: **${rod.name}**\n` +
    `${spot.emoji} Ponto: **${spot.name}**\n` +
    `${condition.emoji} Maré atual: **${condition.name}**\n` +
    `${activeBait ? `${activeBait.emoji} Isca equipada: **${activeBait.name}**` : '🪱 Isca equipada: **nenhuma**'}\n` +
    `${FISH_COMMON()} Capturas totais: **${profile.totalCaught.toLocaleString('pt-BR')}**\n\n` +
    (lines.length ? lines.join('\n') : '*Seu balde está vazio. Vá pescar para começar.*') +
    `\n\n**Iscas no bolso**\n` +
    (baitLines.length ? baitLines.join('\n') : '*Você ainda não possui iscas. Visite a loja de pesca.*') +
    `\n\n**Missão de hoje**\n${mission.mission.description} — **${mission.progress}/${mission.mission.target}**` +
    `\n\n${COIN()} Valor estimado no mercado: **${estimated.toLocaleString('pt-BR')}** ${COIN()}`
  );
}

function buildCollectionText(catches) {
  const owned = new Map(catches.map(row => [row.fishKey, row.quantity]));
  const lines = FISH
    .filter(fish => !fish.legacy || owned.has(fish.key))
    .map(fish => owned.has(fish.key)
      ? `✅ ${fishEmoji(fish)} **${fish.name}** · ${owned.get(fish.key)>0?'No inventário: '+owned.get(fish.key):'Já descoberto'} — ${decorateFishReferences(fish.description)}`
      : `⬜ ??? **${fish.name}** — ainda não descoberto`);
  const discovered = FISH.filter(fish => owned.has(fish.key)).length;
  const collectionSize=FISH.filter(fish=>!fish.legacy||owned.has(fish.key)).length;
  return (
    `## 📖 Livro de pesca\n` +
    `Você descobriu **${discovered}/${collectionSize}** espécies e troféus.\n\n` +
    lines.join('\n')
  );
}

function buildFishingBackRow() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('fish_panel')
      .setLabel('Voltar')
      .setEmoji('🎣')
      .setStyle(ButtonStyle.Secondary),
  );
}

function buildFishingResultNavigation() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('fish_cast')
      .setLabel('Pescar novamente')
      .setEmoji('🎣')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('fish_panel')
      .setLabel('Voltar')
      .setEmoji('↩️')
      .setStyle(ButtonStyle.Secondary),
  );
}

function marketMovementLabel(movement) {
  return movement >= 0 ? `📈 +${movement}%` : `📉 ${movement}%`;
}

export function buildFishingMarketPayload(guildId) {
  const market = getFishingMarket(guildId);
  const lines = market.entries
    .filter(entry => entry.fish.chance > 0)
    .map(entry =>
      `${fishEmoji(entry.fish)} **${entry.fish.name}** — **${entry.price.toLocaleString('pt-BR')}** ${COIN()} · ${marketMovementLabel(entry.movement)}`);

  return v2(
    `## 📈 Mercado da maré\n` +
    `Os preços são individuais por servidor e mudam a cada **6 horas**.\n` +
    `A qualidade da captura altera o valor final: de **0,7×** a **1,8×**.\n\n` +
    lines.join('\n') +
    `\n\n📌 Alta do momento: ${fishEmoji(market.hot.fish)} **${market.hot.fish.name}** (${marketMovementLabel(market.hot.movement)})\n` +
    `📌 Baixa do momento: ${fishEmoji(market.cold.fish)} **${market.cold.fish.name}** (${marketMovementLabel(market.cold.movement)})\n` +
    `⏱️ Próxima atualização em **${msToHuman(marketTimeRemaining())}**.`,
    { components: [buildFishingBackRow()] },
  );
}

export function buildFishingSpotsPayload(currentSpotKey) {
  const current = getFishingSpot(currentSpotKey);
  const options = FISHING_SPOTS.map(spot => {
    const option = new StringSelectMenuOptionBuilder()
      .setLabel(`${spot.name}${spot.key === current.key ? ' (atual)' : ''}`)
      .setValue(`fish_spot:${spot.key}`)
      .setDescription(decorateFishReferences(spot.description))
      .setEmoji(spot.emoji);
    if (spot.key === current.key) option.setDefault(true);
    return option;
  });
  return v2(
    `## 🧭 Pontos de pesca\n` +
    `Escolha onde sua próxima linha vai cair. O ponto escolhido fica salvo para as próximas pescarias.`,
    {
      components: [
        new ActionRowBuilder().addComponents(
          new StringSelectMenuBuilder()
            .setCustomId('fish_spot_select')
            .setPlaceholder('Escolha um ponto de pesca')
            .addOptions(options),
        ),
        buildFishingBackRow(),
      ],
    },
  );
}

export function buildFishingBaitShopPayload() {
  const options = FISHING_BAITS.map(bait => new StringSelectMenuOptionBuilder()
    .setLabel(`${bait.name} — pacote com ${bait.pack}`)
    .setValue(`fish_buybait:${bait.key}`)
    .setDescription(selectDescription(
      `${bait.price.toLocaleString('pt-BR')} coins · ${decorateFishReferences(bait.description)}`,
      `${bait.price.toLocaleString('pt-BR')} coins · ${bait.description}`,
    ))
    .setEmoji(bait.emoji));
  return v2(
    `## 🪱 Loja de iscas\n` +
    `Cada pescaria consome uma unidade da isca equipada. Sem isca, você continua pescando normalmente.\n\n` +
    FISHING_BAITS.map(bait => `${bait.emoji} **${bait.name}** — ${bait.price.toLocaleString('pt-BR')} coins`).join('\n'),
    {
      components: [
        new ActionRowBuilder().addComponents(
          new StringSelectMenuBuilder()
            .setCustomId('fish_bait_buy_select')
            .setPlaceholder('Escolha um pacote de isca')
            .addOptions(options),
        ),
        new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId('fish_bait_equip')
            .setLabel('Equipar uma isca que já tenho')
            .setEmoji('🎣')
            .setStyle(ButtonStyle.Secondary),
        ),
        buildFishingBackRow(),
      ],
    },
  );
}

export function buildFishingBaitEquipPayload(items, activeBaitKey = null) {
  const options = items
    .map(row => {
      const bait = getFishingBait(row.itemKey);
      if (!bait) return null;
      const option = new StringSelectMenuOptionBuilder()
        .setLabel(`${bait.name} × ${row.quantity}`)
        .setValue(`fish_equipbait:${bait.key}`)
        .setDescription(selectDescription(decorateFishReferences(bait.description), bait.description))
        .setEmoji(bait.emoji);
      if (bait.key === activeBaitKey) option.setDefault(true);
      return option;
    })
    .filter(Boolean);
  options.push(new StringSelectMenuOptionBuilder()
    .setLabel('Pescar sem isca')
    .setValue('fish_equipbait:none')
    .setDescription('Não consome itens e usa as chances normais.')
    .setEmoji('🎣'));
  return v2('## 🪱 Equipar isca\nEscolha a isca que será consumida nas próximas pescarias.', {
    components: [
      new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId('fish_bait_equip_select')
          .setPlaceholder('Escolha sua isca ativa')
          .addOptions(options),
      ),
      buildFishingBackRow(),
    ],
  });
}

function buildDailyMissionPayload(profile, userId, guildId) {
  const state = getFishingMission(profile, userId, guildId);
  const completed = state.progress >= state.mission.target;
  const claimButton = new ButtonBuilder()
    .setCustomId('fish_mission_claim')
    .setLabel(state.claimed ? 'Recompensa resgatada' : 'Resgatar recompensa')
    .setEmoji('🎁')
    .setStyle(ButtonStyle.Secondary)
    .setDisabled(!completed || state.claimed);
  return v2(
    `## 🎯 Missão de pesca\n` +
    `**${state.mission.name}**\n` +
    `${state.mission.description}\n\n` +
    `Progresso: **${state.progress}/${state.mission.target}**\n` +
    `Recompensa: **${state.mission.reward.toLocaleString('pt-BR')}** ${COIN()}`,
    { components: [new ActionRowBuilder().addComponents(claimButton), buildFishingBackRow()] },
  );
}

export async function buildFishingPanelPayload(userId, guildId, notice = '') {
  const { profile, catches, items } = await getInventory(userId, guildId);
  const rod = ROD_BY_KEY.get(profile.rodKey) ?? RODS[0];
  const spot = getFishingSpot(profile.selectedSpotKey);
  const condition = getFishingCondition(guildId);
  const sellableRows = catches.filter(row => FISH_BY_KEY.get(row.fishKey)?.sellable !== false);
  const fishCount = sellableRows.reduce((sum, row) => sum + row.quantity, 0);
  const estimated = sellableRows.reduce((sum, row) => {
    const fish = FISH_BY_KEY.get(row.fishKey);
    return sum + (fish ? getFishSaleValue(guildId, fish, row) : 0);
  }, 0);
  const activeBait = items.find(item => item.itemKey === profile.activeBaitKey);
  const activeBaitData = activeBait ? getFishingBait(activeBait.itemKey) : null;
  const container = new ContainerBuilder()
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(
      `${notice ? `> ${notice}\n\n` : ''}` +
      `## 🎣 Midas Fishing — Porto Central\n` +
      `**${fishingRank(profile.totalCaught).name} · Nível ${fishingRank(profile.totalCaught).level}** · ${profile.totalCaught}/${fishingRank(profile.totalCaught).next} capturas\n` +
      `${BOATS[boatIndex(profile.boatKey)].emoji} ${BOATS[boatIndex(profile.boatKey)].name} · ${technique(profile.techniqueKey).emoji} ${technique(profile.techniqueKey).name}\n` +
      `${rodEmoji(rod)} **${rod.name}** · ${spot.emoji} **${spot.name}**\n` +
      `${condition.emoji} **${condition.name}** · ${activeBaitData ? `${activeBaitData.emoji} **${activeBaitData.name}**` : '🪱 **Sem isca**'}\n\n` +
      `${FISH_COMMON()} **${fishCount}** peixes · ${COIN()} **${estimated.toLocaleString('pt-BR')}**\n\n` +
      `Escolha uma ação.`
    ));

  const buttons = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('fish_cast').setLabel('Lançar linha').setEmoji('🎣').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('fish_market').setLabel('Mercado').setEmoji('📈').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('fish_inventory').setLabel('Inventário').setEmoji('🪣').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('fish_sell').setLabel('Vender peixes').setEmoji(FISH_COMMON()).setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('fish_collection').setLabel('Coleção').setEmoji('📖').setStyle(ButtonStyle.Secondary),
  );
  const secondaryButtons = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('fish_buy').setLabel('Varas').setEmoji(FISH_ROD()).setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('fish_bait_shop').setLabel('Iscas').setEmoji('🪱').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('fish_spots').setLabel('Pontos').setEmoji('🧭').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('fish_missions').setLabel('Missão').setEmoji('🎯').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('fish_panel').setLabel('Atualizar').setEmoji('🔄').setStyle(ButtonStyle.Secondary),
  );
  const expansion=new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('fish_v2:'+userId+':boats').setLabel('Embarcações').setEmoji('🚢').setStyle(ButtonStyle.Secondary),new ButtonBuilder().setCustomId('fish_v2:'+userId+':orders').setLabel('Encomendas').setEmoji('📦').setStyle(ButtonStyle.Secondary),new ButtonBuilder().setCustomId('fish_v2:'+userId+':techniques').setLabel('Técnicas').setEmoji('🎯').setStyle(ButtonStyle.Secondary));
  try{
    const art=await composeFishingScene(spot.scene);
    container.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL('attachment://fishing-port.png')));
    return {components:[container,buttons,secondaryButtons,expansion],files:[new AttachmentBuilder(art,{name:'fishing-port.png'})],attachments:[],flags:MessageFlags.IsComponentsV2};
  }catch(error){console.warn('[FISH PORT ART]',error?.code??error?.name);return {components:[container,buttons,secondaryButtons,expansion],attachments:[],flags:MessageFlags.IsComponentsV2};}
}

export const buildFishingShopPayload = buildFishingPanelPayload;

export function buildRodSelectPayload(currentRodKey) {
  const options = RODS
    .filter(rod => RODS.findIndex(item => item.key === rod.key) >= RODS.findIndex(item => item.key === currentRodKey))
    .map(rod => {
      const owned = rod.key === currentRodKey;
      const option = new StringSelectMenuOptionBuilder()
        .setLabel(`${rod.name}${owned ? ' (equipada)' : ''}`)
        .setValue(`fish_buyrod:${rod.key}`)
        .setDescription(owned ? 'Você já possui esta vara.' : `${rod.price.toLocaleString('pt-BR')} coins · ${rod.description}`)
        .setEmoji(rodEmoji(rod));
      if (owned) option.setDefault(true);
      return option;
    });
  const menu = new StringSelectMenuBuilder()
    .setCustomId('fish_rod_select')
    .setPlaceholder('Escolha uma vara para comprar')
    .addOptions(options);
  return v2(`## ${FISH_ROD()} Escolha sua vara\nVaras melhores aumentam as chances de peixes raros.`, {
    components: [new ActionRowBuilder().addComponents(menu), buildFishingBackRow()],
  });
}

export function buildFishSellSelectPayload(catches, guildId) {
  const options = catches
    .map(row => {
      const fish = FISH_BY_KEY.get(row.fishKey);
      if (!fish || fish.sellable === false) return null;
      return new StringSelectMenuOptionBuilder()
        .setLabel(`${fish.name} × ${row.quantity}`)
        .setValue(`fish_sellfish:${fish.key}`)
        .setDescription(`Vender tudo por ${getFishSaleValue(guildId, fish, row).toLocaleString('pt-BR')} coins`)
        .setEmoji(fishEmoji(fish));
    })
    .filter(Boolean);
  if (options.length) {
    options.push(
      new StringSelectMenuOptionBuilder()
        .setLabel('Vender tudo')
        .setValue('fish_sellfish:all')
        .setDescription('Vende todos os peixes vendáveis do seu balde'),
    );
  }
  if (!options.length) return fishingUpdateError('Você só possui escamas lendárias. Elas são troféus e não podem ser vendidas.');
  const menu = new StringSelectMenuBuilder()
    .setCustomId('fish_sell_select')
    .setPlaceholder('Escolha o que deseja vender')
    .addOptions(options);
  return v2(`## ${COIN()} Venda de peixes\nEscolha uma espécie ou venda todo o conteúdo do seu balde.`, {
    components: [new ActionRowBuilder().addComponents(menu), buildFishingBackRow()],
  });
}

function buildFishAbilityComponents(fish, userId) {
  const ability = FISH_ABILITIES[fish.ability];
  if (!ability) return [];

  const token = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const button = new ButtonBuilder()
    .setCustomId(`fish_ability:${userId}:${fish.key}:${token}`)
    .setLabel(ability.label)
      .setEmoji(fishEmoji(fish))
    .setStyle(ButtonStyle.Secondary);

  return [new ActionRowBuilder().addComponents(button)];
}

async function sellFish(userId, guildId, fishKey = 'all') {
  return economyTransaction(async tx => {
    const now = Date.now();
    const rows = await tx.fishingCatch.findMany({
      where: { userId, guildId, quantity: { gt: 0 }, ...(fishKey === 'all' ? {} : { fishKey }) },
    });
    if (!rows.length) return { amount: 0, count: 0 };

    let amount = 0;
    let count = 0;
    for (const row of rows) {
      const fish = FISH_BY_KEY.get(row.fishKey);
      if (!fish || fish.sellable === false) continue;
      amount += getFishSaleValue(guildId, fish, row, now);
      count += row.quantity;
      await tx.fishingCatch.update({
        where: { userId_guildId_fishKey: { userId, guildId, fishKey: row.fishKey } },
        data: { quantity: 0, qualityTotal: 0 },
      });
    }
    await tx.economy.upsert({
      where: { userId_guildId: { userId, guildId } },
      create: { userId, guildId, balance: amount },
      update: { balance: { increment: amount } },
    });
    return { amount, count };
  });
}

async function claimFishingMission(userId, guildId) {
  return economyTransaction(async tx => {
    const profile = await getFishingProfile(userId, guildId, tx);
    const state = getFishingMission(profile, userId, guildId);
    if (state.claimed) return { status: 'already', mission: state.mission };
    if (state.progress < state.mission.target) {
      return { status: 'incomplete', mission: state.mission, progress: state.progress };
    }
    const claim = await tx.fishingProfile.updateMany({
      where: {
        userId,
        guildId,
        dailyMissionDate: state.date,
        dailyMissionKey: state.mission.key,
        dailyMissionProgress: { gte: state.mission.target },
        dailyMissionClaimed: false,
      },
      data: { dailyMissionClaimed: true },
    });
    if (!claim.count) return { status: 'already', mission: state.mission };
    await tx.economy.upsert({
      where: { userId_guildId: { userId, guildId } },
      create: { userId, guildId, balance: state.mission.reward },
      update: { balance: { increment: state.mission.reward } },
    });
    return { status: 'claimed', mission: state.mission };
  });
}


const expansionId=(user,action,key='')=>'fish_v2:'+user+':'+action+(key?':'+key:'');
const expansionButton=(user,action,label,key='',style=ButtonStyle.Secondary)=>new ButtonBuilder().setCustomId(expansionId(user,action,key)).setLabel(label).setStyle(style);
async function expansionPanel(userId,guildId,page,notice=''){
 const {profile,catches}=await getInventory(userId,guildId),boat=BOATS[boatIndex(profile.boatKey)],prefix=notice?'**'+notice+'**\n\n':'';
 const back=new ActionRowBuilder().addComponents(expansionButton(userId,'home','Voltar ao porto'));
 if(page==='boats'){
  const next=BOATS[boatIndex(profile.boatKey)+1];
  const text='## 🚢 Estaleiro\n'+prefix+'**Embarcação atual:** '+boat.emoji+' '+boat.name+'\n**Capturas:** '+profile.totalCaught+'\n\n'+BOATS.map((b,i)=>b.emoji+' **'+b.name+'** · '+(i<=boatIndex(profile.boatKey)?'Desbloqueado':b.price.toLocaleString('pt-BR')+' coins · '+b.catches+' capturas')+'\n-# '+b.description).join('\n');
  return v2(text,{components:[...(next?[new ActionRowBuilder().addComponents(expansionButton(userId,'boat_confirm','Comprar '+next.name,next.key,ButtonStyle.Primary).setDisabled(profile.totalCaught<next.catches))]:[]),back]});
 }
 if(page==='techniques'){
  const current=technique(profile.techniqueKey);
  return v2('## 🎯 Técnicas de pesca\n'+prefix+'**Equipado:** '+current.name+'\n\n'+TECHNIQUES.map(t=>t.emoji+' **'+t.name+'**\n-# '+t.description).join('\n'),{components:[new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId(expansionId(userId,'technique')).setPlaceholder('Escolher técnica').addOptions(TECHNIQUES.map(t=>({label:t.name,value:t.key,emoji:t.emoji,default:t.key===current.key})))),back]});
 }
 const day=dayKey(),orders=dailyOrders(FISH,day,guildId,userId),done=profile.orderDay===day;
 const lines=orders.map(o=>{const r=catches.find(r=>r.fishKey===o.key),q=orderQuote(r,o.quantity,row=>getFishSaleValue(guildId,o.fish,row));return fishEmoji(o.fish)+' **'+o.fish.name+'** · '+Math.min(r?.quantity??0,o.quantity)+'/'+o.quantity+'\n-# '+(q?'Pagamento estimado: '+q.reward.toLocaleString('pt-BR')+' coins':'Entregue os peixes para receber o valor de mercado +25%');});
 const available=orders.filter(o=>catches.some(r=>r.fishKey===o.key&&r.quantity>=o.quantity));
 return v2('## 📦 Encomendas do porto\n'+prefix+'**'+(done?'Encomenda diária concluída':'Escolha uma entrega hoje')+'** · '+profile.ordersDone+' entregas realizadas\n-# Renova à meia-noite (Brasília). Preço recalculado na entrega.\n\n'+lines.join('\n\n'),{components:[...(!done&&available.length?[new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId(expansionId(userId,'order_select')).setPlaceholder('Escolher encomenda para entregar').addOptions(available.map(o=>({label:o.fish.name+' × '+o.quantity,value:o.key}))))]:[]),back]});
}
async function handleFishingExpansion(i){
 const [,owner,action,key]=i.customId.split(':'),userId=i.user.id,guildId=i.guildId;
 if(!guildId||owner!==userId)return i.reply({content:'Este painel pertence a outro pescador. Abra /pescar para jogar.',flags:MessageFlags.Ephemeral});
 await i.deferUpdate();
 const edit=payload=>i.editReply(payload);
 try{
  if(action==='home')return edit(await buildFishingPanelPayload(userId,guildId));
  if(['boats','orders','techniques'].includes(action))return edit(await expansionPanel(userId,guildId,action));
  if(action==='boat_confirm'){
   const p=await getFishingProfile(userId,guildId),b=BOATS[boatIndex(p.boatKey)+1];
   if(!b||b.key!==key)return edit(await expansionPanel(userId,guildId,'boats','Embarcação indisponível.'));
   return edit(v2('## '+b.emoji+' '+b.name+'\n**Preço:** '+b.price.toLocaleString('pt-BR')+' coins\n**Requisito:** '+b.catches+' capturas\n'+b.description,{components:[new ActionRowBuilder().addComponents(expansionButton(userId,'boat_buy','Confirmar compra',key,ButtonStyle.Success),expansionButton(userId,'boats','Cancelar'))]}));
  }
  if(action==='boat_buy'){
   const result=await economyTransaction(async tx=>{
    const p=await getFishingProfile(userId,guildId,tx),b=BOATS[boatIndex(p.boatKey)+1];
    if(!b||b.key!==key||p.totalCaught<b.catches)return 'Requisitos da embarcação não atingidos.';
    const spent=await spendCoins(tx,{userId,guildId,amount:b.price});if(!spent.ok)return 'Saldo insuficiente.';
    await tx.fishingProfile.update({where:{id:p.id},data:{boatKey:b.key}});return b.name+' adquirida! Novas águas disponíveis.';
   });return edit(await expansionPanel(userId,guildId,'boats',result));
  }
  if(action==='technique'){
   const t=TECHNIQUES.find(t=>t.key===i.values[0]);if(!t)return edit(await expansionPanel(userId,guildId,'techniques','Técnica inválida.'));
   await getFishingProfile(userId,guildId);await prisma.fishingProfile.update({where:{userId_guildId:{userId,guildId}},data:{techniqueKey:t.key}});
   return edit(await expansionPanel(userId,guildId,'techniques','Técnica equipada: '+t.name+'.'));
  }
  if(action==='order_select'){
   const day=dayKey(),o=dailyOrders(FISH,day,guildId,userId).find(o=>o.key===i.values[0]);
   if(!o)return edit(await expansionPanel(userId,guildId,'orders','Encomenda expirada.'));
   return edit(v2('## 📦 Entregar '+o.fish.name+'?\nVocê entregará '+o.quantity+' peixe(s) pelo valor atual do mercado +25%. Apenas uma encomenda por dia.',{components:[new ActionRowBuilder().addComponents(expansionButton(userId,'order_claim','Confirmar entrega',day+':'+o.key,ButtonStyle.Success),expansionButton(userId,'orders','Cancelar'))]}));
  }
  if(action==='order_claim'){
   const fishKey=i.customId.split(':')[4];
   const result=await economyTransaction(async tx=>{
    const now=Date.now(),day=dayKey(now);if(day!==key)return 'Encomenda expirada.';
    const o=dailyOrders(FISH,day,guildId,userId).find(o=>o.key===fishKey),p=await getFishingProfile(userId,guildId,tx);
    if(!o||p.orderDay===day)return 'Encomenda indisponível ou já entregue.';
    const r=await tx.fishingCatch.findUnique({where:{userId_guildId_fishKey:{userId,guildId,fishKey:o.key}}}),q=orderQuote(r,o.quantity,row=>getFishSaleValue(guildId,o.fish,row,now));
    if(!q)return 'Peixes insuficientes.';
    await tx.fishingCatch.update({where:{id:r.id},data:{quantity:{decrement:q.quantity},qualityTotal:{decrement:q.qualityTotal}}});
    await tx.fishingProfile.update({where:{id:p.id},data:{orderDay:day,ordersDone:{increment:1}}});
    await tx.economy.upsert({where:{userId_guildId:{userId,guildId}},create:{userId,guildId,balance:q.reward},update:{balance:{increment:q.reward}}});
    return 'Entrega concluída! +'+q.reward.toLocaleString('pt-BR')+' coins na carteira.';
   });return edit(await expansionPanel(userId,guildId,'orders',result));
  }
  return edit(await buildFishingPanelPayload(userId,guildId));
 }catch(e){console.error('[FISH EXPANSION]',e?.code??e?.name);return edit(fishingUpdateError('Não foi possível concluir a operação. Volte ao porto.'));}
}

export async function handleFishingInteraction(interaction) {
  if(interaction.customId.startsWith('fish_v2:'))return handleFishingExpansion(interaction);
  const { customId } = interaction;
  const userId = interaction.user.id;
  const guildId = interaction.guildId;

  if (customId.startsWith('fish_recover:')) {
    const ownerId = customId.split(':')[1];
    if (ownerId !== userId) {
      return interaction.reply(fishingError('Somente o membro que fisgou o peixe pode liberar esta linha.'));
    }

    const released = await releaseFishingEncounter(userId, guildId);
    return interaction.update(v2(
      released
        ? '## 🎣 Linha liberada!\nO encontro que ficou preso foi encerrado. Você já pode usar **/pescar** novamente.'
        : '## 🎣 Linha já estava livre!\nVocê já pode usar **/pescar** novamente.',
      { components: [buildFishingBackRow()] },
    ));
  }

  if (customId.startsWith('fish_ability:')) {
    return handleFishAbility(interaction);
  }

  if (customId === 'fish_panel' || customId === 'fish_shop') {
    await interaction.deferUpdate();
    return interaction.editReply(await buildFishingPanelPayload(userId, guildId));
  }

  if (customId === 'fish_cast') {
    const canBypassCooldown = await hasConfiguredEconomyBypass({
      guildId,
      member: interaction.member,
    });
    return executeFishing(
      userId,
      guildId,
      canBypassCooldown,
      payload => interaction.update(payload),
      null,
      true,
    );
  }

  if (customId === 'fish_market') {
    return interaction.update(buildFishingMarketPayload(guildId));
  }

  if (customId === 'fish_inventory') {
    const inventory = await getInventory(userId, guildId);
    return interaction.update(v2(buildInventoryText(userId, guildId, inventory), {
      components: [buildFishingBackRow()],
    }));
  }

  if (customId === 'fish_collection') {
    const catches = await prisma.fishingCatch.findMany({ where: { userId, guildId } });
    return interaction.update(v2(buildCollectionText(catches), {
      components: [buildFishingBackRow()],
    }));
  }

  if (customId === 'fish_missions') {
    const profile = await getFishingProfile(userId, guildId);
    return interaction.update(buildDailyMissionPayload(profile, userId, guildId));
  }

  if (customId === 'fish_mission_claim') {
    const result = await claimFishingMission(userId, guildId);
    if (result.status === 'already') return interaction.update(fishingUpdateError('A recompensa de hoje já foi resgatada.'));
    if (result.status === 'incomplete') {
      return interaction.update(fishingUpdateError(`Sua missão ainda está em **${result.progress}/${result.mission.target}**.`));
    }
    if (result.status === 'claimed') {
      return interaction.update(v2(
        `## 🎁 Recompensa resgatada!\n` +
        `Você recebeu **${result.mission.reward.toLocaleString('pt-BR')}** ${COIN()} pela missão **${result.mission.name}**.`,
        { components: [buildFishingBackRow()] },
      ));
    }
  }

  if (customId === 'fish_bait_shop') {
    return interaction.update(buildFishingBaitShopPayload());
  }

  if (customId === 'fish_bait_equip') {
    const { profile, items } = await getInventory(userId, guildId);
    return interaction.update(buildFishingBaitEquipPayload(items, profile.activeBaitKey));
  }

  if (customId === 'fish_spots') {
    const profile = await getFishingProfile(userId, guildId);
    return interaction.update(buildFishingSpotsPayload(profile.selectedSpotKey));
  }

  if (customId === 'fish_buy') {
    const profile = await getFishingProfile(userId, guildId);
    return interaction.update(buildRodSelectPayload(profile.rodKey));
  }

  if (customId === 'fish_sell') {
    const { catches } = await getInventory(userId, guildId);
    if (!catches.some(row => FISH_BY_KEY.get(row.fishKey)?.sellable !== false)) {
      return interaction.update(fishingUpdateError('Você não possui peixes vendáveis. As escamas lendárias ficam como troféu.'));
    }
    return interaction.update(buildFishSellSelectPayload(catches, guildId));
  }

  if (customId === 'fish_shark_attack') {
    return handleSharkAttack(interaction);
  }

  if (customId.startsWith('fish_legendary_choice:')) {
    return handleLegendaryChoice(interaction, customId.split(':')[1]);
  }

  if (customId === 'fish_spot_select') {
    const spotKey = interaction.values[0].replace('fish_spot:', '');
    const spot = FISHING_SPOTS.find(item => item.key === spotKey);
    if (!spot) return interaction.update(fishingUpdateError('Esse ponto de pesca não existe.'));
    if(!canReach((await getFishingProfile(userId,guildId)).boatKey,spot))return interaction.update(fishingUpdateError('Este ponto exige '+BOATS[spot.boatLevel].name+'. Visite Embarcações.'));
    await prisma.fishingProfile.upsert({
      where: { userId_guildId: { userId, guildId } },
      create: { userId, guildId, selectedSpotKey: spot.key },
      update: { selectedSpotKey: spot.key },
    });
    return interaction.update(await fishingArtworkPayload(
      `## ${spot.emoji} Ponto escolhido!\nSua próxima pescaria será no **${spot.name}**.\n\n${decorateFishReferences(spot.description)}\n\nA paisagem deste ponto foi salva para as próximas capturas.`,
      null,
      [buildFishingBackRow()],
      { large: true, scene: spot.scene },
    ));
  }

  if (customId === 'fish_bait_buy_select') {
    const baitKey = interaction.values[0].replace('fish_buybait:', '');
    const bait = getFishingBait(baitKey);
    if (!bait) return interaction.update(fishingUpdateError('Essa isca não existe.'));
    const result = await economyTransaction(async tx => {
      const economy = await tx.economy.upsert({
        where: { userId_guildId: { userId, guildId } },
        create: { userId, guildId },
        update: {},
      });
      const spent = await spendCoins(tx, { userId, guildId, amount: bait.price });
      if (!spent.ok) return { status: 'funds', balance: spent.available };
      await tx.fishingItem.upsert({
        where: { userId_guildId_itemKey: { userId, guildId, itemKey: bait.key } },
        create: { userId, guildId, itemKey: bait.key, quantity: bait.pack },
        update: { quantity: { increment: bait.pack } },
      });
      return { status: 'bought' };
    });
    if (result.status === 'funds') {
      return interaction.update(fishingUpdateError(`Saldo insuficiente. Você tem **${result.balance.toLocaleString('pt-BR')}** ${COIN()}.`));
    }
    return interaction.update(v2(
      `## ${bait.emoji} Isca comprada!\nVocê recebeu **${bait.pack}x ${bait.name}**.\n\n${decorateFishReferences(bait.description)}\n\nUse **Equipar isca** para ativá-la.`,
        { components: [buildFishingBackRow()] },
    ));
  }

  if (customId === 'fish_bait_equip_select') {
    const baitKey = interaction.values[0].replace('fish_equipbait:', '');
    if (baitKey !== 'none') {
      const bait = getFishingBait(baitKey);
      const item = await prisma.fishingItem.findUnique({
        where: { userId_guildId_itemKey: { userId, guildId, itemKey: baitKey } },
      });
      if (!bait || !item?.quantity) return interaction.update(fishingUpdateError('Você não possui essa isca.'));
      await prisma.fishingProfile.upsert({
        where: { userId_guildId: { userId, guildId } },
        create: { userId, guildId, activeBaitKey: baitKey },
        update: { activeBaitKey: baitKey },
      });
      return interaction.update(v2(`## ${bait.emoji} Isca equipada!\nA próxima pescaria consumirá uma unidade de **${bait.name}**.`, {
        components: [buildFishingBackRow()],
      }));
    }
    await prisma.fishingProfile.upsert({
      where: { userId_guildId: { userId, guildId } },
      create: { userId, guildId },
      update: { activeBaitKey: null },
    });
    return interaction.update(v2('## 🎣 Isca removida!\nVocê voltará a pescar usando as chances normais.', {
      components: [buildFishingBackRow()],
    }));
  }

  if (customId === 'fish_rod_select' || customId === 'fish_sell_select') {
    const value = interaction.values[0];
    if (customId === 'fish_rod_select') {
      const rodKey = value.replace('fish_buyrod:', '').replace('buyrod:', '');
      const rod = ROD_BY_KEY.get(rodKey);
      if (!rod) return interaction.update(fishingUpdateError('Essa vara não existe.'));

      const result = await economyTransaction(async tx => {
        const profile = await getFishingProfile(userId, guildId, tx);
        if (profile.rodKey === rod.key) return { status: 'owned' };
        const previousIndex = RODS.findIndex(item => item.key === profile.rodKey);
        const nextIndex = RODS.findIndex(item => item.key === rod.key);
        if (nextIndex <= previousIndex) return { status: 'owned' };
        const economy = await tx.economy.upsert({
          where: { userId_guildId: { userId, guildId } },
          create: { userId, guildId },
          update: {},
        });
        const spent = await spendCoins(tx, { userId, guildId, amount: rod.price });
        if (!spent.ok) return { status: 'funds', balance: spent.available };
        await tx.fishingProfile.update({
          where: { userId_guildId: { userId, guildId } },
          data: { rodKey: rod.key },
        });
        return { status: 'bought' };
      });

      if (result.status === 'owned') return interaction.update(fishingUpdateError('Você já possui essa vara ou uma melhor.'));
      if (result.status === 'funds') return interaction.update(fishingUpdateError(`Saldo insuficiente. Você tem **${result.balance.toLocaleString('pt-BR')}** ${COIN()}.`));
     return interaction.update(v2(`## ${rodEmoji(rod)} Vara comprada\n${rodEmoji(rod)} Você equipou a **${rod.name}**!\n\n${rod.description}`, {
       components: [buildFishingBackRow()],
     }));
    }

    const fishKey = value.replace('fish_sellfish:', '').replace('sellfish:', '');
    const result = await sellFish(userId, guildId, fishKey);
    if (!result.count) return interaction.update(fishingUpdateError('Você não possui esses peixes para vender.'));
    return interaction.update(v2(
      `## ${COIN()} Venda concluída\n${FISH_COMMON()} **${result.count}** peixe(s) vendido(s)\n${COIN()} **+${result.amount.toLocaleString('pt-BR')}** adicionados à sua carteira.`,
       { components: [buildFishingBackRow()] },
    ));
  }
}

function sharkBattlePayload({ hp, reward, defeated = false }) {
  const attackButton = new ButtonBuilder()
    .setCustomId('fish_shark_attack')
    .setLabel('Atacar o tubarão')
    .setEmoji(FISH_SHARK_ANGRY())
    .setStyle(ButtonStyle.Secondary)
    .setDisabled(defeated);

  if (defeated) {
    return {
      text:
        `## ${FISH_SHARK_ANGRY()} Tubarão raivoso derrotado!\n` +
        `Você recebeu **${reward.toLocaleString('pt-BR')}** ${COIN()} e uma ${FISH_LEGENDARY()} **Escama lendária**.\n` +
        `A escama foi guardada no seu inventário como troféu.`,
      artwork: 'angryShark',
      components: [new ActionRowBuilder().addComponents(attackButton)],
    };
  }

  return {
    text:
      `## ${FISH_SHARK_ANGRY()} Tubarão raivoso!\n` +
      `Ele apareceu na sua linha. Ataque até reduzir a vida dele a zero para ganhar uma bolada de coins e uma escama lendária.\n\n` +
      `${FISH_SHARK()} Vida do tubarão: **${hp}/${SHARK_BATTLE_START_HP}**\n` +
      `${COIN()} Recompensa: até **${reward.toLocaleString('pt-BR')}** ${COIN()} + ${FISH_LEGENDARY()} escama lendária`,
    artwork: 'angryShark',
    components: [new ActionRowBuilder().addComponents(attackButton)],
  };
}

function legendaryBattlePayload(round,target=null) {
  const roundText = round > LEGENDARY_ROUNDS
    ? 'A carpa foi fisgada!'
    : `**Rodada ${round}/${LEGENDARY_ROUNDS}** — escolha onde a carpa vai morder:` + (legendaryClue(target,round)?`\n🌊 **Pista:** não há movimento ${ {left:'à esquerda',center:'no centro',right:'à direita'}[legendaryClue(target,round)]}. Observe as duas posições restantes.`:'');
  const choices = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('fish_legendary_choice:left')
      .setLabel('Esquerda')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(round > LEGENDARY_ROUNDS),
    new ButtonBuilder()
      .setCustomId('fish_legendary_choice:center')
      .setLabel('Centro')
        .setStyle(ButtonStyle.Secondary)
      .setDisabled(round > LEGENDARY_ROUNDS),
    new ButtonBuilder()
      .setCustomId('fish_legendary_choice:right')
      .setLabel('Direita')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(round > LEGENDARY_ROUNDS),
  );
  return {
    text:
      `## ${FISH_LEGENDARY()} Carpa lendária apareceu!\n` +
      `A bênção da foca trouxe uma oportunidade única. Acerte as duas rodadas para fisgá-la — se errar, ela escapa.\n\n` +
      `${roundText}`,
    artwork: 'legendary',
    components: [choices],
  };
}

async function fishingArtworkPayload(text, artwork, components = [], { large = false, scene = 'default' } = {}) {
  const artworkBuffer = artwork
    ? await composeFishingArtwork(artwork, scene)
    : await composeFishingScene(scene);
  const file = new AttachmentBuilder(artworkBuffer, {
    name: 'fishing-result.png',
  });
  const container = new ContainerBuilder();
  if (large) {
    container
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(text))
      .addMediaGalleryComponents(
        new MediaGalleryBuilder().addItems(
          new MediaGalleryItemBuilder().setURL('attachment://fishing-result.png'),
        ),
      );
  } else {
    const section = new SectionBuilder()
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(text))
      .setThumbnailAccessory(new ThumbnailBuilder().setURL('attachment://fishing-result.png'));
    container.addSectionComponents(section);
  }
  return {
    components: [container, ...components],
    files: [file],
    flags: MessageFlags.IsComponentsV2,
  };
}

async function handleLegendaryChoice(interaction, choice) {
  if (!LEGENDARY_CHOICES.includes(choice)) {
    return interaction.reply(fishingError('Essa escolha de posição não existe.'));
  }

  const userId = interaction.user.id;
  const guildId = interaction.guildId;
  const result = await economyTransaction(async tx => {
    const profile = await getFishingProfile(userId, guildId, tx);
    const now = Date.now();

    if (!profile.legendaryBattleUserId) return { status: 'missing' };
    if (profile.legendaryBattleExpiresAt?.getTime() <= now) {
      await tx.fishingProfile.update({
        where: { userId_guildId: { userId, guildId } },
        data: {
          legendaryBattleUserId: null,
          legendaryBattleRound: 0,
          legendaryBattleChoice: null,
          legendaryBattleExpiresAt: null,
        },
      });
      return { status: 'expired' };
    }
    if (profile.legendaryBattleUserId !== userId) return { status: 'owner' };

    const target = profile.legendaryBattleChoice ?? LEGENDARY_CHOICES[Math.floor(Math.random() * LEGENDARY_CHOICES.length)];
    if (choice !== target) {
      await tx.fishingProfile.update({
        where: { userId_guildId: { userId, guildId } },
        data: {
          legendaryBattleUserId: null,
          legendaryBattleRound: 0,
          legendaryBattleChoice: null,
          legendaryBattleExpiresAt: null,
        },
      });
      return { status: 'failed', choice, target };
    }

    if (profile.legendaryBattleRound < LEGENDARY_ROUNDS) {
      const nextChoice=LEGENDARY_CHOICES[Math.floor(Math.random()*LEGENDARY_CHOICES.length)];
      await tx.fishingProfile.update({
        where: { userId_guildId: { userId, guildId } },
        data: {
          legendaryBattleRound: { increment: 1 },
          legendaryBattleChoice: nextChoice,
        },
      });
      return { status: 'round', round: profile.legendaryBattleRound + 1,target:nextChoice };
    }

    await tx.fishingProfile.update({
      where: { userId_guildId: { userId, guildId } },
      data: {
        legendaryBattleUserId: null,
        legendaryBattleRound: 0,
        legendaryBattleChoice: null,
        legendaryBattleExpiresAt: null,
        totalCaught: { increment: 1 },
      },
    });
    await tx.fishingCatch.upsert({
      where: { userId_guildId_fishKey: { userId, guildId, fishKey: 'carpa_lendaria' } },
      create: { userId, guildId, fishKey: 'carpa_lendaria', quantity: 1, qualityTotal: 5 },
      update: { quantity: { increment: 1 }, qualityTotal: { increment: 5 } },
    });
    return { status: 'caught' };
  });

  if (result.status === 'missing') {
    return interaction.update(fishingUpdateError('A carpa lendária não está mais na sua linha.'));
  }
  if (result.status === 'owner') {
    return interaction.reply(fishingError('Somente o membro que encontrou a carpa pode jogar esta tentativa.'));
  }
  if (result.status === 'expired') {
    return interaction.update(fishingUpdateError('A carpa lendária escapou porque a tentativa expirou.'));
  }
  if (result.status === 'failed') {
    return interaction.update(await fishingArtworkPayload(
      `## ${FISH_LEGENDARY()} A carpa lendária escapou!\n` +
      `Você escolheu uma posição errada e perdeu esta oportunidade. A bênção da foca foi consumida.\n\n` +
        `${FISH_ROD()} Você poderá pescar novamente em **5 segundos**.`,
      'legendary',
      [buildFishingResultNavigation()],
      { large: true },
    ));
  }
  if (result.status === 'round') {
    const battle = legendaryBattlePayload(result.round,result.target);
    return interaction.update(await fishingArtworkPayload(
      `${battle.text}\n\n${FISH_LEGENDARY()} Boa! A carpa mordeu a isca. Tente a próxima rodada.`,
      battle.artwork,
      battle.components,
      { large: true },
    ));
  }

  return interaction.update(await fishingArtworkPayload(
    `## ${FISH_LEGENDARY()} Carpa lendária fisgada!\n` +
    `Você venceu a tentativa especial e guardou a captura no seu inventário.\n\n` +
    `${COIN()} Valor atual de venda: **${getFishSaleValue(guildId, FISH_BY_KEY.get('carpa_lendaria'), { quantity: 1, qualityTotal: 5 }).toLocaleString('pt-BR')}** ${COIN()} — qualidade perfeita\n` +
       `${FISH_ROD()} Próxima pescaria em **5 segundos**.`,
    'legendary',
    [buildFishingResultNavigation()],
    { large: true },
  ));
}

async function handleSharkAttack(interaction) {
  const userId = interaction.user.id;
  const guildId = interaction.guildId;
  const result = await economyTransaction(async tx => {
    const profile = await getFishingProfile(userId, guildId, tx);
    if (profile.sharkBattleHp <= 0) return { status: 'missing' };

    const damage = Math.floor(Math.random() * 3) + 2;
    const nextHp = Math.max(0, profile.sharkBattleHp - damage);
    if (nextHp > 0) {
      await tx.fishingProfile.update({
        where: { userId_guildId: { userId, guildId } },
        data: { sharkBattleHp: nextHp },
      });
      return { status: 'ongoing', hp: nextHp, reward: profile.sharkBattleReward, damage };
    }

    const reward = profile.sharkBattleReward;
    await tx.fishingProfile.update({
      where: { userId_guildId: { userId, guildId } },
      data: { sharkBattleHp: 0, sharkBattleReward: 0 },
    });
    await tx.economy.upsert({
      where: { userId_guildId: { userId, guildId } },
      create: { userId, guildId, balance: reward },
      update: { balance: { increment: reward } },
    });
    await tx.fishingCatch.upsert({
      where: { userId_guildId_fishKey: { userId, guildId, fishKey: 'escama_lendaria' } },
      create: { userId, guildId, fishKey: 'escama_lendaria', quantity: 1 },
      update: { quantity: { increment: 1 } },
    });
    return { status: 'defeated', reward, damage };
  });

  if (result.status === 'missing') {
    return interaction.update(fishingUpdateError('Esse tubarão já foi derrotado ou não está mais na sua linha.'));
  }
  const battle = result.status === 'defeated'
    ? sharkBattlePayload({ defeated: true, reward: result.reward })
    : sharkBattlePayload({ hp: result.hp, reward: result.reward });
  if (result.status === 'defeated') battle.components.push(buildFishingResultNavigation());
  return interaction.update(await fishingArtworkPayload(
    `${battle.text}\n\n${FISH_SHARK_ANGRY()} Você causou **${result.damage}** de dano.`,
    battle.artwork,
    battle.components,
  ));
}

async function handleFishAbility(interaction) {
  const [, ownerId, fishKey, token] = interaction.customId.split(':');
  if (interaction.user.id !== ownerId) {
    return interaction.reply(fishingError('Essa interação pertence a quem fisgou o peixe.'));
  }

  const fish = FISH_BY_KEY.get(fishKey);
  const ability = fish ? FISH_ABILITIES[fish.ability] : null;
  if (!fish || !ability || !token) {
    return interaction.reply(fishingError('Essa habilidade de pesca não existe mais.'));
  }

  if (fishAbilityClaims.has(token)) {
    return interaction.reply(fishingError('Esse peixe já usou sua habilidade nesta pescaria.'));
  }
  fishAbilityClaims.set(token, Date.now());
  setTimeout(() => fishAbilityClaims.delete(token), 15 * 60 * 1000).unref?.();

  try {
    const result = await economyTransaction(async tx => {
      const profile = await getFishingProfile(ownerId, interaction.guildId, tx);
      const scene = getFishingSpot(profile.selectedSpotKey).scene;
      const caught = await tx.fishingCatch.findUnique({
        where: { userId_guildId_fishKey: { userId: ownerId, guildId: interaction.guildId, fishKey } },
      });
      if (!caught?.quantity) return { status: 'missing', scene };

      if (fish.ability === 'piranha') {
        const bonus = 30;
        await tx.economy.upsert({
          where: { userId_guildId: { userId: ownerId, guildId: interaction.guildId } },
          create: { userId: ownerId, guildId: interaction.guildId, balance: bonus },
          update: { balance: { increment: bonus } },
        });
        await tx.fishingProfile.update({
          where: { userId_guildId: { userId: ownerId, guildId: interaction.guildId } },
          data: missionUpdateData(profile, ownerId, interaction.guildId, null, Date.now(), 'ability'),
        });
        return { status: 'piranha', bonus, scene };
      }

      if (fish.ability === 'betta') {
        if (profile.sealBlessing) return { status: 'already_blessed', scene };
        await tx.fishingProfile.update({
          where: { userId_guildId: { userId: ownerId, guildId: interaction.guildId } },
          data: {
            sealBlessing: true,
            ...missionUpdateData(profile, ownerId, interaction.guildId, null, Date.now(), 'ability'),
          },
        });
        return { status: 'betta', scene };
      }

      if (fish.ability === 'marlin' || fish.ability === 'turtle') {
        const waitMs = fish.ability === 'turtle' ? 1 * 1000 : 2 * 1000;
        const nextFishingAt = new Date(Date.now() - (FISH_CD - waitMs));
        await tx.fishingProfile.update({
          where: { userId_guildId: { userId: ownerId, guildId: interaction.guildId } },
          data: {
            lastFishing: profile.lastFishing && profile.lastFishing < nextFishingAt
              ? profile.lastFishing
              : nextFishingAt,
            ...missionUpdateData(profile, ownerId, interaction.guildId, null, Date.now(), 'ability'),
          },
        });
        return { status: fish.ability, waitMs, scene };
      }

      if (fish.ability === 'lobster') {
        const bonus = 60;
        await tx.economy.upsert({
          where: { userId_guildId: { userId: ownerId, guildId: interaction.guildId } },
          create: { userId: ownerId, guildId: interaction.guildId, balance: bonus },
          update: { balance: { increment: bonus } },
        });
        await tx.fishingProfile.update({
          where: { userId_guildId: { userId: ownerId, guildId: interaction.guildId } },
          data: missionUpdateData(profile, ownerId, interaction.guildId, null, Date.now(), 'ability'),
        });
        return { status: 'lobster', bonus, scene };
      }

      if (fish.ability === 'starfish') {
        if (profile.sealBlessing) return { status: 'already_blessed', scene };
        await tx.fishingProfile.update({
          where: { userId_guildId: { userId: ownerId, guildId: interaction.guildId } },
          data: {
            sealBlessing: true,
            ...missionUpdateData(profile, ownerId, interaction.guildId, null, Date.now(), 'ability'),
          },
        });
        return { status: 'starfish', scene };
      }

      if (fish.ability === 'octopus' || fish.ability === 'orca') {
        const bait = fish.ability === 'octopus'
          ? getFishingBait(['brilhante', 'eletrica'][Math.floor(Math.random() * 2)])
          : getFishingBait('brilhante');
        const bonus = fish.ability === 'orca' ? 200 : 0;
        if (bonus) {
          await tx.economy.upsert({
            where: { userId_guildId: { userId: ownerId, guildId: interaction.guildId } },
            create: { userId: ownerId, guildId: interaction.guildId, balance: bonus },
            update: { balance: { increment: bonus } },
          });
        }
        await tx.fishingItem.upsert({
          where: { userId_guildId_itemKey: { userId: ownerId, guildId: interaction.guildId, itemKey: bait.key } },
          create: { userId: ownerId, guildId: interaction.guildId, itemKey: bait.key, quantity: 1 },
          update: { quantity: { increment: 1 } },
        });
        await tx.fishingProfile.update({
          where: { userId_guildId: { userId: ownerId, guildId: interaction.guildId } },
          data: missionUpdateData(profile, ownerId, interaction.guildId, null, Date.now(), 'ability'),
        });
        return { status: fish.ability, bait, bonus, scene };
      }

      return { status: 'unknown', scene };
    });

    if (result.status === 'missing') {
      return interaction.update(fishingUpdateError('Esse peixe não está mais no seu balde.'));
    }

    const fishLabel = `${fishEmoji(fish)} **${fish.name}**`;
    let text;
    if (result.status === 'piranha') {
      text = `## ${fishEmoji(fish)} Mordida domada!\n${fishLabel} respeitou sua coragem e deixou uma gorjeta de **+${result.bonus.toLocaleString('pt-BR')}** ${COIN()} na sua carteira.\n\nEla continua no seu balde — hoje vocês fizeram as pazes.`;
    } else if (result.status === 'already_blessed') {
      text = `## ${fishEmoji(fish)} ${fishLabel} já estava brilhando!\nA próxima pescaria já tinha uma bênção guardada. O animal fez uma festa extra e ficou todo convencido.`;
    } else if (result.status === 'betta') {
      text = `## ${fishEmoji(fish)} Dança do Betta de Fogo!\nAs nadadeiras de ${fishLabel} chamaram a foca lendária. Sua próxima pescaria terá uma oportunidade garantida de carpa lendária.`;
    } else if (result.status === 'marlin') {
      text = `## ${fishEmoji(fish)} Carona no Agulhão Neon!\n${fishLabel} puxou sua linha pela correnteza. A próxima espera foi reduzida para **15 segundos**.`;
    } else if (result.status === 'turtle') {
      text = `## ${fishEmoji(fish)} Casco protetor ativado!\n${fishLabel} abriu uma corrente tranquila. Sua próxima espera foi reduzida para **20 segundos**.`;
    } else if (result.status === 'lobster') {
      text = `## ${fishEmoji(fish)} Pinça da sorte!\n${fishLabel} respeitou sua coragem e deixou uma gorjeta de **+${result.bonus.toLocaleString('pt-BR')}** ${COIN()} na sua carteira.`;
    } else if (result.status === 'starfish') {
      text = `## ${fishEmoji(fish)} Pedido realizado!\n${fishLabel} brilhou no seu balde. Sua próxima pescaria terá uma oportunidade garantida de carpa lendária.`;
    } else if (result.status === 'octopus') {
      text = `## ${fishEmoji(fish)} Oito tentáculos, uma descoberta!\n${fishLabel} encontrou uma **${result.bait.name}** escondida entre as pedras e guardou a isca no seu bolso.`;
    } else if (result.status === 'orca') {
      text = `## ${fishEmoji(fish)} Chamado da matilha!\n${fishLabel} chamou a maré inteira. Você recebeu **+${result.bonus.toLocaleString('pt-BR')}** ${COIN()} e uma **${result.bait.name}**.`;
    } else {
      text = '## 🌊 A habilidade se perdeu na correnteza!\nO animal escapou antes de completar a interação.';
    }

    return interaction.update(await fishingArtworkPayload(
      text,
      fish.artwork,
      [buildFishingResultNavigation()],
      { large: true, scene: result.scene },
    ));
  } catch (error) {
    fishAbilityClaims.delete(token);
    console.error('[PESCA HABILIDADE]', error);
    return interaction.update(fishingUpdateError('A habilidade escapou junto com a maré. Tente novamente.'));
  }
}

async function executeFishing(userId, guildId, canBypassCooldown, reply, requestedSpotKey = null, panelMode = false) {
  try {
    const result = await catchFish(userId, guildId, canBypassCooldown, requestedSpotKey);
    const { outcome, rod, spot, condition, style, bait } = result;
    const cooldownText=msToHuman(Math.floor(FISH_CD*(condition.cooldownMultiplier??1)*style.cooldown));
    const contextText =
      `${spot.emoji} Ponto: **${spot.name}** · ${condition.emoji} **${condition.name}**\n` +
      `${bait ? `${bait.emoji} Isca usada: **${bait.name}**` : '🎣 Sem isca equipada'} · ${style.emoji} **${style.name}**`;
    if (outcome.type === 'seal') {
      return reply(await fishingArtworkPayload(
        `## ${FISH_SEAL()} Uma foca apareceu!\n` +
        `Ela encontrou você no mar e avisou que um **peixe lendário virá na sua próxima pescaria**.\n\n` +
        `${rodEmoji(rod)} Vara usada: **${rod.name}**\n` +
        `${contextText}\n` +
        `${FISH_ROD()} A bênção da foca está guardada. Próxima pescaria em **${cooldownText}**.`,
        'seal',
        [buildFishingResultNavigation()],
        { large: true, scene: spot.scene },
      ));
    }
    if (outcome.type === 'legendary') {
      const battle = legendaryBattlePayload(1,outcome.choice);
      return reply(await fishingArtworkPayload(`${battle.text}\n\n${contextText}`, battle.artwork, battle.components, { large: true, scene: spot.scene }));
    }
    if (outcome.type === 'angry_shark') {
      const battle = sharkBattlePayload({
        hp: SHARK_BATTLE_START_HP,
        reward: result.battleReward,
      });
      return reply(await fishingArtworkPayload(`${battle.text}\n\n${contextText}`, battle.artwork, battle.components, { large: true, scene: spot.scene }));
    }
    if (outcome.type === 'treasure') {
      const treasure = outcome.treasure;
      const rewardText = treasure.kind === 'coins'
        ? `Você encontrou **${treasure.amount.toLocaleString('pt-BR')}** ${COIN()}`
        : `Você encontrou **${treasure.quantity}x ${getFishingBait(treasure.baitKey)?.name ?? treasure.name}**`;
      return reply(await fishingArtworkPayload(
        `## ${treasure.emoji} Tesouro encontrado!\n` +
        `A linha puxou algo que não era peixe: **${treasure.name}**.\n\n` +
        `${rewardText}.\n${contextText}\n\n` +
        `A maré muda em **1 hora**. Volte para descobrir o próximo evento.`,
        'treasure',
        [buildFishingResultNavigation()],
        { large: true, scene: spot.scene },
      ));
    }

    const fish = outcome.fish;
    const ability = FISH_ABILITIES[fish.ability];
    const marketEntry = getMarketEntry(guildId, fish.key);
    const captureValue = getFishSaleValue(guildId, fish, {
      quantity: 1,
      qualityTotal: outcome.quality,
    });
    const qualityText = outcome.quality
      ? `${qualityStars(outcome.quality)} · ${Math.round(QUALITY_MULTIPLIERS[outcome.quality - 1] * 100) / 100}×`
      : qualityStars(3);
    const saleText = result.coinReward
      ? `\n${COIN()} O tubarão trouxe **${result.coinReward.toLocaleString('pt-BR')}** ${COIN()} direto para sua carteira!`
      : `\n${COIN()} Valor atual de venda: **${captureValue.toLocaleString('pt-BR')}** ${COIN()} · mercado **${marketEntry?.price?.toLocaleString('pt-BR') ?? fish.value.toLocaleString('pt-BR')}** por unidade`;
    return reply(await fishingArtworkPayload(
      `## ${FISH_ROD()} Pescaria concluída!\n` +
      `${fishEmoji(fish)} Você pescou um **${fish.name}**!\n` +
      `✨ Qualidade: **${qualityText}**\n` +
      `${rodEmoji(rod)} Vara usada: **${rod.name}**\n` +
      `${contextText}\n` +
      saleText + `\n\n` +
      `Venda seus peixes pelo painel ou entregue encomendas no porto.\n` +
       `${FISH_ROD()} Próxima pescaria em **${cooldownText}**.` +
       (ability ? `\n\n${ability.hint()}` : ''),
      fish.artwork,
       [...buildFishAbilityComponents(fish, userId), buildFishingResultNavigation()],
       { large: true, scene: spot.scene },
    ));
  } catch (error) {
    if(error?.message==='boat_required')return reply(panelMode?fishingUpdateError('Você precisa de uma embarcação maior para pescar aqui.'):fishingError('Você precisa de uma embarcação maior para pescar aqui.'));
    if (error?.message === 'cooldown') {
      return reply(panelMode
        ? fishingUpdateError(`A maré ainda não virou. Aguarde **${msToHuman(error.remaining)}** para pescar novamente.`)
        : fishingError(`A maré ainda não virou. Aguarde **${msToHuman(error.remaining)}** para pescar novamente.`));
    }
    if (error?.message === 'shark_battle') {
      return reply(panelMode
        ? fishingPanelRecoveryError('O tubarão raivoso ainda está na sua linha. Use o botão de ataque para derrotá-lo ou libere a linha se a mensagem anterior sumiu.', userId)
        : fishingRecoveryError('O tubarão raivoso ainda está na sua linha. Use o botão de ataque para derrotá-lo ou libere a linha se a mensagem anterior sumiu.', userId));
    }
    if (error?.message === 'legendary_battle') {
      return reply(panelMode
        ? fishingPanelRecoveryError('A carpa lendária ainda está na sua linha. Use os botões da tentativa especial ou libere a linha se a mensagem anterior sumiu.', userId)
        : fishingRecoveryError('A carpa lendária ainda está na sua linha. Use os botões da tentativa especial ou libere a linha se a mensagem anterior sumiu.', userId));
    }
    console.error('[PESCA]', error);
    return reply(panelMode
      ? fishingUpdateError('A linha arrebentou. Tente novamente em instantes.')
      : fishingError('A linha arrebentou. Tente novamente em instantes.'));
  }
}

const cmdPescar = {
  data: new SlashCommandBuilder()
    .setName('pescar')
    .setDescription('Abra o painel único da pescaria')
    .addStringOption(option => option
      .setName('ponto')
      .setDescription('Escolha onde jogar a linha')
      .setRequired(false)
      .addChoices(...FISHING_SPOTS.map(spot => ({ name: spot.name, value: spot.key })))),
  name: 'pescar',
  aliases: ['pesca', 'pescaria', 'fishing'],

  async execute(interaction) {
    if(!interaction.guildId)return interaction.reply({content:'Use a pescaria em um servidor.',flags:MessageFlags.Ephemeral});
    const spotKey = interaction.options.getString('ponto');
    await interaction.deferReply({flags:MessageFlags.Ephemeral});
    if (spotKey) {
      if(!canReach((await getFishingProfile(interaction.user.id,interaction.guildId)).boatKey,getFishingSpot(spotKey)))return interaction.editReply(fishingUpdateError('Este ponto exige uma embarcação maior.'));
      await prisma.fishingProfile.upsert({
        where: { userId_guildId: { userId: interaction.user.id, guildId: interaction.guildId } },
        create: { userId: interaction.user.id, guildId: interaction.guildId, selectedSpotKey: spotKey },
        update: { selectedSpotKey: spotKey },
      });
    }
    return interaction.editReply(await buildFishingPanelPayload(
      interaction.user.id,
      interaction.guildId,
      spotKey ? `Ponto salvo: ${getFishingSpot(spotKey).name}. Use "Lançar linha" para pescar.` : '',
    ));
  },

  async executePrefix(message, args) {
    const spotKey = args[0]?.toLowerCase();
    if (FISHING_SPOTS.some(spot => spot.key === spotKey)) {
      if(!canReach((await getFishingProfile(message.author.id,message.guildId)).boatKey,getFishingSpot(spotKey)))return message.reply(fishingError('Este ponto exige uma embarcação maior.'));
      await prisma.fishingProfile.upsert({
        where: { userId_guildId: { userId: message.author.id, guildId: message.guildId } },
        create: { userId: message.author.id, guildId: message.guildId, selectedSpotKey: spotKey },
        update: { selectedSpotKey: spotKey },
      });
    }
    return message.reply(await buildFishingPanelPayload(
      message.author.id,
      message.guildId,
      FISHING_SPOTS.some(spot => spot.key === spotKey)
        ? `Ponto salvo: ${getFishingSpot(spotKey).name}. Use "Lançar linha" para pescar.`
        : '',
    ));
  },
};

const cmdPesca = {
  data: new SlashCommandBuilder()
    .setName('pesca')
    .setDescription('Loja e inventário do sistema de pesca')
    .addSubcommand(s => s.setName('loja').setDescription('Abre a loja de varas'))
    .addSubcommand(s => s.setName('inventario').setDescription('Veja seus peixes e sua vara'))
    .addSubcommand(s => s.setName('vender').setDescription('Venda seus peixes por coins'))
    .addSubcommand(s => s.setName('iscas').setDescription('Compre e equipe iscas'))
    .addSubcommand(s => s.setName('pontos').setDescription('Escolha seu ponto de pesca'))
    .addSubcommand(s => s.setName('colecao').setDescription('Veja seu livro de espécies'))
    .addSubcommand(s => s.setName('missoes').setDescription('Veja e resgate sua missão diária')),
  name: 'pesca',
  aliases: ['lojapesca', 'loja-pesca'],

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();
    if (sub === 'loja') return interaction.reply(await buildFishingPanelPayload(interaction.user.id, interaction.guildId));
    if (sub === 'inventario') {
      const inventory = await getInventory(interaction.user.id, interaction.guildId);
      return interaction.reply(v2(buildInventoryText(interaction.user.id, interaction.guildId, inventory), { ephemeral: true }));
    }
    if (sub === 'iscas') return interaction.reply(buildFishingBaitShopPayload());
    if (sub === 'pontos') {
      const profile = await getFishingProfile(interaction.user.id, interaction.guildId);
      return interaction.reply(buildFishingSpotsPayload(profile.selectedSpotKey));
    }
    if (sub === 'colecao') {
      const catches = await prisma.fishingCatch.findMany({
        where: { userId: interaction.user.id, guildId: interaction.guildId },
      });
      return interaction.reply(v2(buildCollectionText(catches), { ephemeral: true }));
    }
    if (sub === 'missoes') {
      const profile = await getFishingProfile(interaction.user.id, interaction.guildId);
      return interaction.reply(buildDailyMissionPayload(profile, interaction.user.id, interaction.guildId));
    }
    const { catches } = await getInventory(interaction.user.id, interaction.guildId);
    if (!catches.length) return interaction.reply(fishingError('Seu balde está vazio. Pesque algo antes de vender.'));
    return interaction.reply(buildFishSellSelectPayload(catches, interaction.guildId));
  },

  async executePrefix(message, args) {
    const sub = args[1]?.toLowerCase() ?? args[0]?.toLowerCase();
    if (sub === 'vender' || sub === 'venda') {
      const { catches } = await getInventory(message.author.id, message.guildId);
      if (!catches.length) return message.reply(fishingError('Seu balde está vazio. Pesque algo antes de vender.'));
      return message.reply(buildFishSellSelectPayload(catches, message.guildId));
    }
    if (sub === 'inventario' || sub === 'inventário' || sub === 'inv') {
      const inventory = await getInventory(message.author.id, message.guildId);
      return message.reply(v2(buildInventoryText(message.author.id, message.guildId, inventory)));
    }
    if (sub === 'iscas' || sub === 'isca') return message.reply(buildFishingBaitShopPayload());
    if (sub === 'pontos' || sub === 'ponto') {
      const profile = await getFishingProfile(message.author.id, message.guildId);
      return message.reply(buildFishingSpotsPayload(profile.selectedSpotKey));
    }
    if (sub === 'colecao' || sub === 'coleção' || sub === 'livro') {
      const catches = await prisma.fishingCatch.findMany({
        where: { userId: message.author.id, guildId: message.guildId },
      });
      return message.reply(v2(buildCollectionText(catches)));
    }
    if (sub === 'missoes' || sub === 'missão' || sub === 'missao') {
      const profile = await getFishingProfile(message.author.id, message.guildId);
      return message.reply(buildDailyMissionPayload(profile, message.author.id, message.guildId));
    }
    return message.reply(await buildFishingPanelPayload(message.author.id, message.guildId));
  },
};

export default [cmdPescar, cmdPesca];