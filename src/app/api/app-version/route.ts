import { NextResponse } from "next/server";

import packageJson from "../../../../package.json";

// 稼働中の版の確認に使う。キャッシュされると旧版を返し続けるため常に無効化する。
export const dynamic = "force-dynamic";

/** 稼働しているコミットのSHA。`deploy.yml`がVPSの`.env`へ渡す`APP_COMMIT_SHA`を返す（未設定ならnull）。 */
export async function GET() {
  return NextResponse.json(
    { version: packageJson.version, sha: process.env.APP_COMMIT_SHA || null },
    { headers: { "Cache-Control": "no-store" } },
  );
}
