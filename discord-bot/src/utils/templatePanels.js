import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
} from 'discord.js';
import { templateArt } from './templateArt.js';

export const tones = ['red', 'orange', 'yellow'].flatMap((group, i) =>
  [
    [0x781e2d, 0xc54b56, 0xff939e],
    [0xad542c, 0xe78a56, 0xffc591],
    [0xaa862e, 0xe4c659, 0xffefa4],
  ][i].map((color, j) => ({ name: group + ' 00' + (j + 1), color })),
);

export const rulesText = [
  '**no** nsfw/gore',
  'spam/raid',
  'doxxing',
  'unreclaimable slurs',
  'self-**promo**',
  'have common sense',
].join('\n');

export const text = (value) => new TextDisplayBuilder().setContent(value);
const gap = () => new SeparatorBuilder().setDivider(false).setSpacing(SeparatorSpacingSize.Large);
const media = (name, alt) =>
  new MediaGalleryBuilder().addItems(
    new MediaGalleryItemBuilder().setURL('attachment://' + name).setDescription(alt),
  );
const file = (name, attachment) => ({ name, attachment });
const blank = '⠀';
const padding = (n) => blank.repeat(n);
const payload = (components, files) => ({
  flags: MessageFlags.IsComponentsV2,
  allowedMentions: { parse: [] },
  components,
  files,
});

export function rulesPanel({ owner, date, rules }) {
  const art = templateArt();
  const top = new ContainerBuilder().addMediaGalleryComponents(
    media('galaxy.webp', 'Duas mãos de luz, uma azul e outra rosa, sobre um céu estrelado'),
  );
  const byline = [
    padding(4) + '✧' + padding(2) + '**' + owner + '**' + padding(2) + '＿＿＿＿',
    padding(6) + '✰' + padding(3) + '❛' + padding(2) + '`' + date + '`',
    padding(4) + '✧' + padding(2) + 'sfw' + blank + '.' + blank + '__non__-tox',
  ].join('\n');
  const marks = ['☒⠀⠀⠀˖', '⠀˖⠀⠀☄︎', '☒⠀⠀⠀˖', '⠀˖⠀⠀☆', '☒⠀⠀⠀˖', '⠀˖⠀⠀彡'];
  const body = rules
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((line, i) => padding(2) + marks[i % marks.length] + blank + line);
  body.push(padding(8) + '[GL](https://discord.com/guidelines) + [TOS](https://discord.com/terms)');
  const card = new ContainerBuilder().addTextDisplayComponents(text(body.join('\n')));
  return payload(
    [top, text(byline), card, media('stars.png', 'Divisória de estrelas em degradê violeta e azul')],
    [file('galaxy.webp', art.banner), file('stars.png', art.divider)],
  );
}

export function colorsPanel(roles, preview) {
  const components = [media('colors.png', 'Colors • seleção de cores')];
  for (let i = 0; i < tones.length; i += 3) {
    const row = new ActionRowBuilder();
    const lines = tones.slice(i, i + 3).map(({ name }, offset) => {
      const role = roles[i + offset];
      if (!preview && !role) throw new Error('Cargo ausente');
      const id = preview ? 'tpl444:demo:' + (i + offset) : 'tpl444:tone:' + (i + offset) + ':' + role.id;
      row.addComponents(
        new ButtonBuilder()
          .setCustomId(id)
          .setStyle(ButtonStyle.Secondary)
          .setLabel('✦')
          .setDisabled(preview),
      );
      return padding(2) + 'ϑ' + padding(4) + '．' + blank + (role ? '<@&' + role.id + '>' : '@' + name);
    });
    components.push(
      gap(),
      new ContainerBuilder().setAccentColor(0x28282c).addTextDisplayComponents(text(lines.join('\n'))),
      row,
    );
  }
  return payload(components, [file('colors.png', templateArt().title)]);
}
