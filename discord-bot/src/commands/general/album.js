import { SlashCommandBuilder, PermissionFlagsBits } from 'discord.js';
import { handleAlbum } from '../../album/ui.js';

export default [
  new SlashCommandBuilder()
    .setName('album')
    .setDescription('Abra seu Álbum Vivo, equipe capas e escolha suas favoritas.'),
  new SlashCommandBuilder()
    .setName('retrospectiva')
    .setDescription('Gere seu cartão mensal ou anual do Substancy.')
    .addStringOption((o) =>
      o
        .setName('periodo')
        .setDescription('Ano ou mês, por exemplo 2026 ou 2026-12. O padrão é o mês atual.')
        .setMaxLength(7),
    ),
  new SlashCommandBuilder()
    .setName('album-registro')
    .setDescription('Confirme uma participação de outro membro no Álbum Vivo.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addUserOption((o) => o.setName('membro').setDescription('Participante').setRequired(true))
    .addStringOption((o) =>
      o
        .setName('tipo')
        .setDescription('Atividade confirmada')
        .setRequired(true)
        .addChoices(
          { name: 'Evento', value: 'events' },
          { name: 'Quiz', value: 'quiz' },
          { name: 'Ajuda à comunidade', value: 'help' },
        ),
    ),
].map((data) => ({
  data: data.setDMPermission(false),
  name: data.name,
  execute: handleAlbum,
  async executePrefix(message) {
    return message.reply({
      content: 'Use `/' + data.name + '` para abrir em modo privado.',
      allowedMentions: { repliedUser: false },
    });
  },
}));
