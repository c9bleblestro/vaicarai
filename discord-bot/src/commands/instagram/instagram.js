import { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder } from 'discord.js';
import { buildInstaPost } from '../../utils/instaFeed.js';
import { configureInstaAwardRole, previewInstaAward } from '../../utils/instaAwards.js';
import prisma from '../../database/client.js';
import { successEmbed, errorEmbed, baseEmbed, Colors } from '../../utils/embed.js';

export default {
  data: new SlashCommandBuilder()
    .setName('instagram')
    .setDescription('Configura o módulo de feed automático do Instagram')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand(sub =>
      sub.setName('testar')
        .setDescription('Simula a premiação e o verificado sem alterar resultados')
        .addUserOption(o => o.setName('usuario').setDescription('Membro para simular (padrão: líder atual ou você)'))
        .addIntegerOption(o => o.setName('vitorias').setDescription('Vitórias simuladas (padrão: 3)').setMinValue(1).setMaxValue(3))
    )
    .addSubcommand(sub =>
      sub.setName('destaque')
        .setDescription('Seleciona o cargo de destaque semanal do Instagram')
        .addRoleOption(o => o.setName('cargo').setDescription('Cargo exclusivo que o vencedor receberá').setRequired(true))
    )
    .addSubcommand(sub =>
      sub.setName('ativar')
        .setDescription('Define este canal como feed do Instagram')
        .addChannelOption(o => o.setName('canal').setDescription('Canal do feed (padrão: atual)'))
    )
    .addSubcommand(sub =>
      sub.setName('desativar')
        .setDescription('Desativa o feed do Instagram neste servidor')
    )
    .addSubcommand(sub =>
      sub.setName('cor')
        .setDescription('Altera a cor da barra lateral dos posts')
        .addStringOption(o => o.setName('hex').setDescription('Cor hex, ex: E1306C ou #833AB4').setRequired(true))
    )
    .addSubcommand(sub =>
      sub.setName('sem-cor')
        .setDescription('Remove a barra lateral de cor dos posts')
    )
    .addSubcommand(sub =>
      sub.setName('emoji')
        .setDescription('Altera o emoji do botão de curtir')
        .addStringOption(o => o.setName('emoji').setDescription('Emoji para curtir (ex: ❤️ 🔥 👍)').setRequired(true))
    )
    .addSubcommand(sub =>
      sub.setName('handle')
        .setDescription('Define o @ do Instagram do servidor (exibe botão de link nos posts)')
        .addStringOption(o => o.setName('arroba').setDescription('@ do Instagram, ex: savage.angels ou @savage.angels').setRequired(false))
    )
    .addSubcommand(sub =>
      sub.setName('perfil')
        .setDescription('Exibe o perfil de um usuário no estilo Instagram')
        .addUserOption(o => o.setName('usuario').setDescription('Usuário para ver o perfil (padrão: você)'))
    ),
  name: 'instagram',
  aliases: ['ig', 'insta'],

  async execute(interaction) {
    const sub   = interaction.options.getSubcommand();
    const canal = interaction.options.getChannel('canal') ?? interaction.channel;

    if (sub === 'testar') {
      if (!interaction.guild || !interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) return interaction.reply({content:'Apenas administradores podem testar o sistema.',ephemeral:true});
      await interaction.deferReply({ephemeral:true});
      try {
        const user=interaction.options.getUser('usuario');
        if(user?.bot) return interaction.editReply({content:'Escolha um membro humano.'});
        const {payload,target,verified,likes}=await previewInstaAward(interaction.guild,interaction.user,{user,wins:interaction.options.getInteger('vitorias')});
        await interaction.editReply(payload);
        const preview=buildInstaPost({postId:'simulacao_'+interaction.id,authorId:target.id,content:'Prévia privada • publicação de teste',imageUrl:target.displayAvatarURL({extension:'png',size:256,forceStatic:true}),likes,verified});
        // Use actual feed layout, but disable every action. No test votes or posts can be persisted.
        const disable=c=>{const d=typeof c.toJSON==='function'?c.toJSON():{...c};if(d.type===2)d.disabled=true;if(d.components)d.components=d.components.map(disable);return d;};
        await interaction.followUp({...preview,components:preview.components.map(disable),flags:preview.flags|64});
      }catch(error){
        console.warn('[INSTA AWARD TEST]',error?.message??error);
        if(interaction.replied)return interaction.followUp({content:'Não foi possível concluir a prévia do feed.',ephemeral:true});
        return interaction.editReply({embeds:[errorEmbed('Não foi possível simular: '+String(error?.message??error).slice(0,500))]});
      }
      return;
    }

    if (sub === 'destaque') {
      if (!interaction.guild || !interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) return interaction.reply({content:'Apenas administradores podem configurar o destaque.',ephemeral:true});
      await interaction.deferReply({ephemeral:true});
      try {
        const role = await configureInstaAwardRole(interaction.guild, interaction.options.getRole('cargo',true));
        return interaction.editReply({embeds:[successEmbed('Destaque configurado',`Cargo selecionado: ${role}. O bot vai usar este cargo para o vencedor semanal e sincronizar o vencedor atual na próxima verificação.`)],allowedMentions:{parse:[]}});
      } catch(error) {
        console.warn('[INSTA AWARD CONFIG]',error?.message??error);
        return interaction.editReply({embeds:[errorEmbed(error?.message??'Não foi possível configurar o cargo.')],allowedMentions:{parse:[]}});
      }
    }

    if (sub === 'ativar') {
      await prisma.guildConfig.upsert({
        where:  { guildId: interaction.guildId },
        create: { guildId: interaction.guildId, instaChannel: canal.id },
        update: { instaChannel: canal.id },
      });
      return interaction.reply({
        embeds: [successEmbed('Instagram Ativado', `📸 Feed ativado em ${canal}.\nToda imagem ou vídeo enviado lá será transformado em post automaticamente.`)],
        ephemeral: true,
      });
    }

    if (sub === 'desativar') {
      await prisma.guildConfig.upsert({
        where:  { guildId: interaction.guildId },
        create: { guildId: interaction.guildId },
        update: { instaChannel: null },
      });
      return interaction.reply({ embeds: [successEmbed('Instagram Desativado', 'O feed automático foi removido.')], ephemeral: true });
    }

    if (sub === 'cor') {
      const hex = interaction.options.getString('hex');
      const m   = /^#?([0-9A-Fa-f]{6})$/.exec(hex);
      if (!m) return interaction.reply({ embeds: [errorEmbed('Cor inválida. Use formato hex, ex: `E1306C` ou `#833AB4`.')], ephemeral: true });
      await prisma.guildConfig.upsert({
        where:  { guildId: interaction.guildId },
        create: { guildId: interaction.guildId, instaColor: m[1].toUpperCase() },
        update: { instaColor: m[1].toUpperCase() },
      });
      return interaction.reply({ embeds: [successEmbed('Cor Atualizada', `A cor dos posts foi alterada para **#${m[1].toUpperCase()}**.`)], ephemeral: true });
    }

    if (sub === 'sem-cor') {
      await prisma.guildConfig.upsert({
        where:  { guildId: interaction.guildId },
        create: { guildId: interaction.guildId, instaColor: null },
        update: { instaColor: null },
      });
      return interaction.reply({ embeds: [successEmbed('Lateral Removida', 'Os posts não terão mais barra lateral de cor.')], ephemeral: true });
    }

    if (sub === 'handle') {
      const raw    = interaction.options.getString('arroba')?.trim() ?? null;
      const handle = raw ? raw.replace(/^@/, '') : null;
      await prisma.guildConfig.upsert({
        where:  { guildId: interaction.guildId },
        create: { guildId: interaction.guildId, instaHandle: handle },
        update: { instaHandle: handle },
      });
      if (handle) {
        return interaction.reply({ embeds: [successEmbed('Handle Configurado', `Os posts terão um botão de link para **instagram.com/${handle}**.`)], ephemeral: true });
      }
      return interaction.reply({ embeds: [successEmbed('Handle Removido', 'O botão de link do Instagram foi removido dos posts.')], ephemeral: true });
    }

    if (sub === 'emoji') {
      const emoji = interaction.options.getString('emoji').trim();
      await prisma.guildConfig.upsert({
        where:  { guildId: interaction.guildId },
        create: { guildId: interaction.guildId, instaEmoji: emoji },
        update: { instaEmoji: emoji },
      });
      return interaction.reply({ embeds: [successEmbed('Emoji Atualizado', `O botão de curtir agora usa **${emoji}**.`)], ephemeral: true });
    }

    if (sub === 'perfil') {
      await interaction.deferReply();

      const targetUser   = interaction.options.getUser('usuario') ?? interaction.user;
      const targetMember = await interaction.guild.members.fetch(targetUser.id).catch(() => null);
      const displayName  = targetMember?.displayName ?? targetUser.username;
      const joinedAt     = targetMember?.joinedAt;
      const createdAt    = targetUser.createdAt;
      const roles        = targetMember?.roles.cache
        .filter(r => r.id !== interaction.guildId)
        .sort((a, b) => b.position - a.position)
        .first(3)
        .map(r => `${r}`)
        .join(' ') || '*(nenhum)*';

      const cfg      = await prisma.guildConfig.findUnique({ where: { guildId: interaction.guildId } });
      const color    = parseInt(cfg?.instaColor ?? '833AB4', 16);
      const avatarUrl = targetUser.displayAvatarURL({ extension: 'png', size: 256 });

      const embed = new EmbedBuilder()
        .setColor(color)
        .setAuthor({ name: `@${targetUser.username}`, iconURL: avatarUrl })
        .setThumbnail(avatarUrl)
        .setTitle(`📸 ${displayName}`)
        .addFields(
          { name: '🆔 ID',             value: `\`${targetUser.id}\``,                                inline: true },
          { name: '📅 Conta criada',   value: `<t:${Math.floor(createdAt.getTime() / 1000)}:R>`,    inline: true },
          { name: '📥 Entrou no servidor', value: joinedAt ? `<t:${Math.floor(joinedAt.getTime() / 1000)}:R>` : '*(desconhecido)*', inline: true },
          { name: '🏷️ Cargos',         value: roles,                                                inline: false },
        )
        .setFooter({ text: `Savage Bot · Instagram • ${displayName}` })
        .setTimestamp();

      return interaction.editReply({ embeds: [embed] });
    }
  },

  async executePrefix(message, args) {
    const sub = args[0]?.toLowerCase();
    if (sub === 'ativar') {
      await prisma.guildConfig.upsert({
        where:  { guildId: message.guildId },
        create: { guildId: message.guildId, instaChannel: message.channelId },
        update: { instaChannel: message.channelId },
      });
      return message.reply({ embeds: [successEmbed('Instagram Ativado', `📸 Feed ativado neste canal.`)] });
    }
    if (sub === 'perfil') {
      const targetUser   = message.mentions.users.first() ?? message.author;
      const targetMember = await message.guild.members.fetch(targetUser.id).catch(() => null);
      const displayName  = targetMember?.displayName ?? targetUser.username;
      const joinedAt     = targetMember?.joinedAt;
      const createdAt    = targetUser.createdAt;
      const roles        = targetMember?.roles.cache
        .filter(r => r.id !== message.guildId)
        .sort((a, b) => b.position - a.position)
        .first(3)
        .map(r => `${r}`)
        .join(' ') || '*(nenhum)*';

      const cfg      = await prisma.guildConfig.findUnique({ where: { guildId: message.guildId } });
      const color    = parseInt(cfg?.instaColor ?? '833AB4', 16);
      const avatarUrl = targetUser.displayAvatarURL({ extension: 'png', size: 256 });

      const embed = new EmbedBuilder()
        .setColor(color)
        .setAuthor({ name: `@${targetUser.username}`, iconURL: avatarUrl })
        .setThumbnail(avatarUrl)
        .setTitle(`📸 ${displayName}`)
        .addFields(
          { name: '🆔 ID',             value: `\`${targetUser.id}\``,                                inline: true },
          { name: '📅 Conta criada',   value: `<t:${Math.floor(createdAt.getTime() / 1000)}:R>`,    inline: true },
          { name: '📥 Entrou no servidor', value: joinedAt ? `<t:${Math.floor(joinedAt.getTime() / 1000)}:R>` : '*(desconhecido)*', inline: true },
          { name: '🏷️ Cargos',         value: roles,                                                inline: false },
        )
        .setFooter({ text: `Savage Bot · Instagram • ${displayName}` })
        .setTimestamp();

      return message.reply({ embeds: [embed] });
    }
    return message.reply({ embeds: [errorEmbed('Use: `savage instagram ativar`, `savage instagram desativar` ou `savage instagram perfil [@user]`')] });
  },
};
