/**
 * `app_settings` の1行を使った排他。DBテストから直接読めるように、`@/` の別名と `lib/db.ts` は使わない。
 */
import { Prisma, type PrismaClient } from "@prisma/client";

/** デッドロックや書き込みの競合で失敗したトランザクションは、何も書いていないのでやり直せる。 */
async function retryOnConflict<T>(run: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await run();
    } catch (error) {
      const conflict = error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034";
      if (!conflict || attempt >= 5) throw error;
      await new Promise((resolve) => setTimeout(resolve, attempt * 20));
    }
  }
}

/** `key` の行を確保したトランザクションで `run` を行う。同じ `key` どうしは1本ずつになる。 */
export function withRowLock<T>(
  prisma: PrismaClient,
  key: string,
  run: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  return retryOnConflict(async () => {
    // ロックする行を用意する。同時に作っても片方は読み飛ばされる（デッドロックになった側はやり直す）
    await prisma.appSetting.createMany({ data: [{ key, value: "" }], skipDuplicates: true });
    return prisma.$transaction(
      async (tx) => {
        // **最初の文にする。** 先に普通の SELECT をすると、ロック待ちの前の内容を読み続ける
        await tx.$queryRaw`SELECT \`key\` FROM app_settings WHERE \`key\` = ${key} FOR UPDATE`;
        return run(tx);
      },
      { maxWait: 10_000, timeout: 30_000 },
    );
  });
}
