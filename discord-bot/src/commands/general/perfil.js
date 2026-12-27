import {outfit} from '../../utils/atelierCatalog.js';
import { showcase } from '../../album/activity.js';
import {
  SlashCommandBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  ButtonBuilder,
  ButtonStyle,
  AttachmentBuilder, MessageFlags,
} from 'discord.js';
import prisma from '../../database/client.js';
import {profileSound} from '../../utils/soundDb.js';
import {configured as soundConfigured} from '../../utils/soundCore.js';
import { getVipVisuals } from '../../utils/vipStoreDb.js';
import { vipBanner } from '../../utils/vipStoreArt.js';
import { getMemberLevel } from '../../utils/chatLevel.js';
import { generateProfileCard }         from '../../utils/profileCard.js';
import { generateAnimatedProfileCard, generateStaticProfileGifCard } from '../../utils/animatedProfileCard.js';
import { resolveBanner }               from '../../utils/shopData.js';
import { normalizeAppearance } from '../../utils/profileStudioArt.js';
import { listInteractionStreaks } from '../../utils/interactionStreak.js';
import { isGifProfileBanner }           from '../../utils/profileBannerFormat.js';
import { getEmoji }                    from '../../utils/emojiManager.js';

const REFRESH = () => getEmoji('refresh_button');

async function getGuildBadgeEmojis(guildId) {
  const overrides = await prisma.guildBadgeEmoji.findMany({ where: { guildId } }).catch(() => []);
  const map = {};
  for (const o of overrides) map[o.badgeKey] = o.emoji;
  return map;
}

async function fetchProfileData(userId, guildId) {
  const [eco, profile, purchases, guildBadgeEmojis, chatLevel] = await Promise.all([
    prisma.economy.findUnique({ where: { userId_guildId: { userId, guildId } } }),
    prisma.userProfile.findUnique({ where: { userId } }),
    prisma.userPurchase.count({ where: { userId } }),
    getGuildBadgeEmojis(guildId),
    getMemberLevel(guildId, userId),
  ]);
  return { eco, profile, purchases, guildBadgeEmojis, chatLevel };
}

export async function renderProfileAttachment(cardParams) {
  const banner = cardParams.atelier?.scene ? {} : cardParams._resolvedBanner ?? await resolveBanner(
    cardParams.activeBanner,
    cardParams.guildId,
    { includeImageData: true },
  );
  const bannerIsGif = isGifProfileBanner(banner);
  const renderParams = { ...cardParams, _resolvedBanner: banner };

  const effect=normalizeAppearance(cardParams.appearance).effect;
  if (effect!=='off'&&(bannerIsGif||effect!=='banner')) {
    try {
      return {
        buf: await generateAnimatedProfileCard(renderParams),
        filename: 'perfil.gif',
      };
    } catch (error) {
      // A tentativa animada precisa terminar antes do renderizador estático:
      // o encoder nativo não pode ser cancelado com segurança.
      console.warn('[perfil] Não foi possível animar; usando fallback:', error?.message ?? error);
      // An optional effect must not masquerade as a working animated GIF.
      // Keep the banner-only historical fallback; for an effect return PNG explicitly.
      if(effect!=='banner')return {buf:await generateProfileCard(renderParams),filename:'perfil.png',animationUnavailable:true};
      return {
        buf: await generateStaticProfileGifCard(renderParams),
        filename: 'perfil.gif',
      };
    }
  }

  return {
    buf: await generateProfileCard(renderParams),
    filename: 'perfil.png',
  };
}

function profileEditMenu() {
  return new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId('profile_menu')
      .setPlaceholder('Personalizar perfil')
      .addOptions([
        { label: 'Ateliê de perfil', description: 'Experimentar, comprar e equipar enfeites', value: 'shop_atelier', emoji: '🦋' },
        { label: 'Estúdio de perfil', description: 'Tema, animação, decoração e assinatura', value: 'profile_studio', emoji: '✨' },
        { label: 'Banner',      value: 'profile_banner_btn',     emoji: '🖼️' },
        { label: 'Argola',      value: 'profile_ring_btn',       emoji: '💠' },
        { label: 'Molduras VIP', value: 'profile_ring_vip',      emoji: '👑' },
        { label: 'Fundo',       value: 'profile_bg_btn',         emoji: '🎨' },
        { label: 'Painel',      value: 'profile_panel_btn',      emoji: '🟦' },
        { label: 'Pet',         value: 'profile_pet_btn',        emoji: '🐾' },
        { label: 'Conquistas', description: 'Veja emblemas e requisitos',  value: 'profile_conquistas_btn', emoji: '🏅' },
      ]),
  );
}

export function profileRefreshRow(userId) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`profile_refresh:${userId}`)
      .setLabel('Atualizar')
      .setEmoji(REFRESH())
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('profile_studio:profileInfo:'+userId).setLabel('Detalhes').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('profile_studio:myWallet').setLabel('Minha carteira').setStyle(ButtonStyle.Primary),
  );
}

export async function buildProfilePayload({ userId, guildId, guild, target, includeCustomization = false, vipPreview = null, atelierPreview = null, previewOnly = false }) {
  const [member,data] = await Promise.all([
    guild.members.fetch(userId).catch(() => null),fetchProfileData(userId,guildId)
  ]);
  const { eco, profile, purchases, guildBadgeEmojis, chatLevel } = data;

  let activePetEmoji = null;
  if (profile?.activePet) {
    const pet = await prisma.pet.findUnique({ where: { id: profile.activePet } }).catch(() => null);
    activePetEmoji = pet?.emoji ?? null;
  }

  const streaks=profile?.marriedTo||profile?.bestFriendId?await listInteractionStreaks(guildId,userId).catch(()=>[]):[];
  // VIP cosmetics are an independent overlay; old profile fields are never overwritten.
  const vipVisual = await getVipVisuals(guildId,userId,vipPreview).catch(error=>{if(vipPreview)throw error;console.warn('[VIP PROFILE]',error?.code??error?.name);return {};});
  const appearance=normalizeAppearance({theme:profile?.profileTheme,effect:vipVisual.effect?.motion??profile?.profileEffect,decor:profile?.profileDecor,signature:profile?.profileSignature});
  const atelier=outfit(profile,atelierPreview);
  const cardParams = {
    atelier,
    appearance,
    vipVisual,
    ...(!atelier.scene&&vipVisual.banner?{_resolvedBanner:{name:vipVisual.banner.name,imageBuffer:await vipBanner(vipVisual.banner),gradient:vipVisual.banner.palette?.slice(0,2)}}:{}),
    marriedStreak: streaks.find(s=>s.partnerId===profile?.marriedTo)?.days??0,
    friendStreak: streaks.find(s=>s.partnerId===profile?.bestFriendId)?.days??0,
    username:        member?.displayName ?? target.username,
    avatarUrl:       target.displayAvatarURL({ extension: 'png', size: 256 }),
    balance:         eco?.balance          ?? 0,
    bank:            eco?.bank             ?? 0,
    xp:              chatLevel.xp, // 1 XP por mensagem válida
    chatLevel, // usa o mesmo snapshot de nível e progresso que /nivel
    activeBanner:    profile?.activeBanner  ?? null,
    activeRing:      profile?.activeRing    ?? null,
    ringBorderColor: profile?.ringBorderColor ?? null,
    activePet:       activePetEmoji,
    marriedToName:   profile?.marriedToName  ?? null,
    bestFriendName:  profile?.bestFriendName ?? null,
    reps:            profile?.reps           ?? 0,
    bio:             profile?.bio            ?? null,
    cardBg1:         profile?.cardBg1        ?? null,
    cardBg2:         profile?.cardBg2        ?? null,
    cardPanelColor:  profile?.cardPanelColor ?? null,
    purchases,
    guildBadgeEmojis,
    guildId,
  };

  if(previewOnly){
    // The fitting room is static, so browsing does not encode a GIF on every click.
    const banner=atelier.scene?{}:cardParams._resolvedBanner??await resolveBanner(cardParams.activeBanner,guildId,{includeImageData:true});
    return generateProfileCard({...cardParams,_resolvedBanner:banner});
  }
  const [{buf,filename,animationUnavailable},sound,album]=await Promise.all([
    renderProfileAttachment(cardParams),
    soundConfigured()&&guild?profileSound(guild,userId).catch(()=>null):null,
    showcase(guildId,userId).catch(()=>null)
  ]);
  const soundText=sound?'🎧 **Nicotine Sound** · '+String(sound.artist).replace(/[*_~`@\\|<>]/g,'').slice(0,100)+' · '+sound.crowns+' coroas (ranking sincronizado)':null;
  const components = [];
  if (includeCustomization) components.push(profileEditMenu());
  components.push(profileRefreshRow(userId));

  return {
    files: [new AttachmentBuilder(buf, { name: filename }).setDescription(('Perfil de '+cardParams.username+'. Nível '+chatLevel.level+', '+chatLevel.current+' de '+chatLevel.required+' XP. Reputação '+cardParams.reps+'. '+(cardParams.bio||'')).slice(0,1000))],
    components,
    content: [soundText,album,animationUnavailable?'Não consegui renderizar a animação agora. Use Atualizar para tentar novamente.':null].filter(Boolean).join('\n')||null,
    allowedMentions: {parse:[],repliedUser:false},
  };
}

export default {
  data: new SlashCommandBuilder()
    .setName('perfil')
    .setDescription('Abra seu perfil ou veja o card de outro membro')
    .addUserOption(o=>o.setName('membro').setDescription('Membro do servidor que você quer conhecer')),
  name: 'perfil',
  aliases: ['profile', 'card'],

  async execute(interaction) {
    if(!interaction.guild)return interaction.reply({content:'Use o perfil no servidor.',flags:MessageFlags.Ephemeral});
    await interaction.deferReply();

    try {
      // A renderização pode envolver download e composição de imagens. Atualiza
      // primeiro para o Discord não ficar preso mostrando apenas "pensando...".
      await interaction.editReply({ content: '⏳ Gerando seu perfil…' });

      const target=interaction.options?.getUser?.('membro')??interaction.user;
      if(target.id!==interaction.user.id&&!await interaction.guild.members.fetch(target.id).catch(()=>null)){
        return interaction.editReply({content:'Esse membro não está disponível no servidor.'});
      }
      return interaction.editReply(await buildProfilePayload({
        userId: target.id,
        guildId: interaction.guildId,
        guild: interaction.guild,
        target,
        includeCustomization: target.id===interaction.user.id,
      }));
    } catch (error) {
      console.error('[perfil] Falha ao responder slash:', error?.stack ?? error);
      return interaction.editReply({
        content: '❌ Não consegui carregar seu perfil agora. Tente novamente em alguns segundos.',
        components: [],
      }).catch(() => {});
    }
  },

  async executePrefix(message) {
    // Se mencionar alguém, mostra o perfil dessa pessoa
    const target = message.mentions.users.first() ?? message.author;
    return message.reply(await buildProfilePayload({
      userId: target.id,
      guildId: message.guildId,
      guild: message.guild,
      target,
      includeCustomization: target.id===message.author.id,
    }));
  },
};
