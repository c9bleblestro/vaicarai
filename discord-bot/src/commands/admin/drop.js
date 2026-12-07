import {
  SlashCommandBuilder,
  ActionRowBuilder,
  RoleSelectMenuBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  MessageFlags,
} from 'discord.js';
import prisma from '../../database/client.js';
import { BANNERS } from '../../utils/shopData.js';
import { setPending } from '../../utils/dropSessions.js';
import { canConfigureDropRoles, canLaunchDropFor } from '../../utils/economyPermissions.js';
import { isDropRewardRole, validDropImage, publishDrop } from '../../utils/dropHandlers.js';
import { randomUUID } from 'node:crypto';

const DROP_ROLE_OPTIONS = ['cargo1', 'cargo2', 'cargo3', 'cargo4', 'cargo5'];

function addLaunchOptions(subcommand) {
  return subcommand
    .setName('lancar')
    .setDescription('Lança um drop no canal')
    .addStringOption(opt =>
      opt.setName('tipo')
        .setDescription('O que vai cair no drop')
        .setRequired(true)
        .addChoices(
          { name: '💰 Moedas',        value: 'coins'         },
          { name: '🎲 Aleatório',     value: 'aleatorio'     },
          { name: '👤 Cargo',         value: 'cargo'         },
          { name: '🖼️ Banner',        value: 'banner'        },
          { name: '🎀 Personalizado', value: 'personalizado' },
        ),
    )
    .addIntegerOption(opt =>
      opt.setName('quantidade')
        .setDescription('Quantidade de moedas (apenas para tipo Moedas)')
        .setMinValue(1)
        .setMaxValue(1_000_000),
    )
    .addStringOption(opt =>
      opt.setName('descricao')
        .setDescription('Texto extra exibido no drop')
        .setMaxLength(300),
    )
    .addStringOption(opt =>
      opt.setName('titulo')
        .setDescription('Título personalizado (padrão: DROP!)')
        .setMaxLength(80),
    )
    .addStringOption(opt =>
      opt.setName('imagem')
        .setDescription('URL de imagem para exibir no drop'),
    );
}

async function configureDropRoles(interaction) {
  if (!canConfigureDropRoles(interaction)) {
    return interaction.reply({
      content: '❌ Apenas membros com a permissão **Administrador** podem configurar os cargos permitidos para lançar drops.',
      ephemeral: true,
    });
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const clear = interaction.options.getBoolean('limpar') ?? false;
  const roles = DROP_ROLE_OPTIONS
    .map(optionName => interaction.options.getRole(optionName))
    .filter(Boolean);

  if (clear) {
    await prisma.guildConfig.upsert({
      where: { guildId: interaction.guildId },
      create: { guildId: interaction.guildId, dropAllowedRoles: null },
      update: { dropAllowedRoles: null },
    });
    return interaction.editReply({
      content: '✅ Restrição de cargos removida. Administradores e membros com **Gerenciar Servidor** poderão lançar drops, mas todos continuarão respeitando os cooldowns da economia.',
    });
  }

  if (!roles.length) {
    return interaction.editReply({
      content: '❌ Selecione pelo menos um cargo ou use `limpar: Sim` para remover a restrição.',
    });
  }

  const invalidRole = roles.find(role => role.managed || role.id === interaction.guildId);
  if (invalidRole) {
    return interaction.editReply({
      content: '❌ Cargos integrados do Discord e o cargo @everyone não podem ser autorizados.',
    });
  }

  const roleIds = [...new Set(roles.map(role => role.id))];
  await prisma.guildConfig.upsert({
    where: { guildId: interaction.guildId },
    create: { guildId: interaction.guildId, dropAllowedRoles: roleIds.join(',') },
    update: { dropAllowedRoles: roleIds.join(',') },
  });

  return interaction.editReply({
    content: `✅ Administradores e estes cargos podem lançar drops: ${roleIds.map(roleId => `<@&${roleId}>`).join(', ')}.\nMembros com esses cargos também ficam sem cooldown nos comandos de economia e pesca.`,
  });
}

export default {
  data: new SlashCommandBuilder()
    .setName('drop')
    .setDescription('🎁 Cria drops e configura os cargos autorizados')
    .addSubcommand(addLaunchOptions)
    .addSubcommand(sub =>
      sub
        .setName('cargos')
        .setDescription('Escolhe os cargos autorizados a lançar drops')
        .addRoleOption(opt => opt.setName('cargo1').setDescription('Primeiro cargo autorizado'))
        .addRoleOption(opt => opt.setName('cargo2').setDescription('Segundo cargo autorizado'))
        .addRoleOption(opt => opt.setName('cargo3').setDescription('Terceiro cargo autorizado'))
        .addRoleOption(opt => opt.setName('cargo4').setDescription('Quarto cargo autorizado'))
        .addRoleOption(opt => opt.setName('cargo5').setDescription('Quinto cargo autorizado'))
        .addBooleanOption(opt =>
          opt.setName('limpar').setDescription('Remove a restrição e volta a exigir Gerenciar Servidor'),
        ),
    ),
  name: 'drop',

  async execute(interaction) {
    try {
      if (interaction.options.getSubcommand() === 'cargos') return await configureDropRoles(interaction);
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      if (!await canLaunchDropFor(interaction)) {
        return interaction.editReply('❌ Apenas administradores ou membros com os cargos autorizados podem lançar drops.');
      }
      const tipo = interaction.options.getString('tipo');
      const quantidade = interaction.options.getInteger('quantidade');
      const descricao = interaction.options.getString('descricao');
      const titulo = interaction.options.getString('titulo');
      const imagem = interaction.options.getString('imagem')?.trim() || null;
      if (!validDropImage(imagem)) return interaction.editReply('❌ Informe uma URL de imagem válida (http ou https).');
      const base = { guildId: interaction.guildId, channelId: interaction.channelId, tipo, descricao, titulo, imagem };
      if (tipo === 'coins' || tipo === 'aleatorio' || tipo === 'personalizado') {
        if (tipo === 'coins' && (!Number.isInteger(quantidade) || quantidade < 1 || quantidade > 1_000_000)) return interaction.editReply('❌ Informe uma quantidade válida de moedas.');
        if (tipo === 'personalizado' && !descricao?.trim()) return interaction.editReply('❌ Informe a descrição do prêmio.');
        if (tipo === 'aleatorio' && quantidade !== null && (!Number.isInteger(quantidade) || quantidade < 1 || quantidade > 1_000_000)) return interaction.editReply('❌ Informe um limite válido de moedas.');
        await publishDrop(interaction.channel, { ...base, quantidade, quantidadeMax: quantidade ?? 1000 });
        return interaction.editReply('✅ Drop lançado!');
      }
      let choices;
      if (tipo === 'cargo') {
        const roles = await interaction.guild.roles.fetch();
        const botMember = await interaction.guild.members.fetchMe().catch(() => null);
        const eligible = [...roles.values()].filter(r => isDropRewardRole(r, interaction.guild, botMember));
        if (!eligible.length) return interaction.editReply('❌ Nenhum cargo de prêmio disponível. Verifique a hierarquia e a permissão Gerenciar Cargos do bot.');
        const token = randomUUID();
        const menu = new RoleSelectMenuBuilder()
          .setCustomId('drop_role_sel:' + token)
          .setPlaceholder('Pesquisar ou selecionar um cargo…')
          .setMinValues(1)
          .setMaxValues(1);
        setPending(interaction.guildId, interaction.user.id, { ...base, token });
        return interaction.editReply({
          content: '## 🎁 Escolher cargo do DROP\n**' + eligible.length + ' cargos elegíveis** · Pesquise pelo nome na lista.\n-# Cargos administrativos, integrados ou fora da hierarquia do bot não podem ser premiados.',
          components: [new ActionRowBuilder().addComponents(menu)],
        });
      } else if (tipo === 'banner') {
        const custom = await prisma.customBanner.findMany({
          where: { guildId: interaction.guildId, active: true },
          select: { key: true, name: true, description: true },
        });
        choices = [...new Map([...BANNERS, ...custom].map(b => [b.key, b])).values()].slice(0, 25);
      } else return interaction.editReply('❌ Tipo de drop inválido.');
      if (!choices.length) return interaction.editReply(tipo === 'cargo' ? '❌ Nenhum cargo de prêmio disponível. Verifique a hierarquia e a permissão Gerenciar Cargos do bot.' : '❌ Nenhum banner ativo na loja.');
      const token = randomUUID();
      const menu = new StringSelectMenuBuilder()
        .setCustomId('drop_item_sel')
        .setPlaceholder(tipo === 'cargo' ? 'Escolha o cargo do drop…' : 'Escolha o banner do drop…')
        .addOptions(choices.map((item, index) => new StringSelectMenuOptionBuilder()
          .setValue(token + ':' + index)
          .setLabel(String(item.name || 'Prêmio').slice(0, 100))
          .setDescription(String(item.description || (tipo === 'cargo' ? 'Cargo do servidor' : 'Banner')).slice(0, 100))
          .setEmoji(tipo === 'cargo' ? '👤' : '🖼️')));
      setPending(interaction.guildId, interaction.user.id, { ...base, token, choices });
      return interaction.editReply({ content: 'Escolha o item para o drop:', components: [new ActionRowBuilder().addComponents(menu)] });
    } catch (error) {
      console.error('[DROP COMMAND]', error);
      const payload = { content: '❌ Não consegui executar o drop. Verifique as permissões do bot e tente novamente.', components: [] };
      if (interaction.deferred || interaction.replied) return interaction.editReply(payload).catch(() => {});
      return interaction.reply({ ...payload, flags: MessageFlags.Ephemeral }).catch(() => {});
    }
  },

  async executePrefix(message) {
    return message.reply('🎁 Use `/drop lancar` para lançar um drop ou `/drop cargos` para configurar os cargos autorizados.');
  },
};
