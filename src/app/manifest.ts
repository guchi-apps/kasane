import type { MetadataRoute } from "next";

/**
 * PWAのmanifest。新規Webアプリは基本的にPWA対応とする（`guchi-apps/docs` の
 * `standards/tech-stack.md`）。
 *
 * アイコンは `public/sekiso-icon.svg` が元で、PNGはそこから書き出す（READMEの「アイコン」）。
 * 差し替えるときはファイル名も変える（インストール済みのアプリはURLの変化で更新に気付く）。
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "sekiso",
    short_name: "sekiso",
    description: "3Dプリントの作品・印刷結果・フィラメントを管理し、印刷の進捗確認と開始までできる個人用アプリ",
    start_url: "/",
    display: "standalone",
    background_color: "#eef1f5",
    theme_color: "#eef1f5",
    lang: "ja",
    icons: [
      { src: "/sekiso-icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/sekiso-icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/sekiso-icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    ],
  };
}
