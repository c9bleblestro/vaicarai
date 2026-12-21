import { fresh, record, customize } from './book.js';
export function albumStore(db) {
  let setup;
  function init() {
    return (setup ??= db
      .$executeRawUnsafe(
        `CREATE TABLE IF NOT EXISTS "LivingAlbumV1" (
      guild TEXT NOT NULL, member TEXT NOT NULL, book JSONB NOT NULL, PRIMARY KEY(guild,member)
    )`,
      )
      .catch((e) => {
        setup = null;
        throw e;
      }));
  }
  async function read(guild, user) {
    await init();
    const [row] =
      await db.$queryRaw`SELECT book FROM "LivingAlbumV1" WHERE guild=${guild} AND member=${user}`;
    return row?.book ?? fresh();
  }
  async function update(guild, user, event) {
    await init();
    return db.$transaction(async (tx) => {
      await tx.$executeRaw`INSERT INTO "LivingAlbumV1" (guild, member, book) VALUES (${guild},${user},${JSON.stringify(fresh())}::jsonb) ON CONFLICT DO NOTHING`;
      const [{ book }] =
        await tx.$queryRaw`SELECT book FROM "LivingAlbumV1" WHERE guild=${guild} AND member=${user} FOR UPDATE`;
      const result = event.choice ? customize(book, event.choice) : record(book, event);
      if (result)
        await tx.$executeRaw`UPDATE "LivingAlbumV1" SET book=${JSON.stringify(book)}::jsonb WHERE guild=${guild} AND member=${user}`;
      return { book, result };
    });
  }
  return { init, read, update };
}
