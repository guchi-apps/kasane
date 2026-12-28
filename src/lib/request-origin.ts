/**
 * リクエストの公開オリジン（例: `https://kasane.gucchii.com`）を返す。
 *
 * Next.js 16の `request.url` は待受アドレス（`http://localhost:<PORT>`）を返し、ブラウザが送った
 * `Host` を反映しない。リバースプロキシ配下の本番でこれを使うと、OAuthの戻り先が実在しないURLに
 * なるため、Apacheが渡す `Host` と `X-Forwarded-Proto` から組み立てる。
 */
export function getRequestOrigin(request: Request): string {
  const host = request.headers.get("host");
  if (!host) {
    return new URL(request.url).origin;
  }
  // 複数のプロキシを経由すると `https, http` のように積まれる。最初の値がブラウザに一番近い。
  const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  return `${proto || "http"}://${host}`;
}

/**
 * ログイン後の戻り先として安全なパスだけを通す（オープンリダイレクト対策）。
 *
 * `//evil.example` や `/\evil.example` に加え、`/<タブ>/evil.example` もブラウザは別オリジンと
 * 解釈する（タブ・改行を取り除いてから読むため）。文字列の先頭だけを見ず、URLとして解決して判定する。
 */
export function safeNextPath(value: string | null, fallback = "/"): string {
  if (!value || !value.startsWith("/")) {
    return fallback;
  }
  const base = "http://kasane.invalid";
  try {
    const url = new URL(value, base);
    // `/..//evil.example` は同一オリジンに解決されるが、パスは `//evil.example` になり、
    // 単独でリダイレクト先に使うと別オリジンへ出る。解決した後のパスも確かめる。
    if (url.origin !== base || url.pathname.startsWith("//")) return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}
