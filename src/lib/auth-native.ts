/**
 * iOSアプリ（`ios/`）からのログイン。Googleは埋め込みのWebViewでのログインを拒むので、アプリは認証画面だけを
 * iOSの認証シートで開き、独自スキームで戻して、受け取った `code` を自分のWebViewの `/auth/callback` へ渡す。
 */

/** `ios/Sekiso/AppConfig.swift` と、Supabaseの許可リダイレクトURLに揃える */
export const NATIVE_AUTH_REDIRECT = "sekiso://auth-callback";

/** アプリがUser-Agentの末尾へ足す印（`AppConfig.swift` の `userAgentApplicationName`） */
export function isNativeAppRequest(userAgent: string | null): boolean {
  return /\bSekisoIOS\//.test(userAgent ?? "");
}
