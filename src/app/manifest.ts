import type { MetadataRoute } from "next";

/**
 * PWAのmanifest。新規Webアプリは基本的にPWA対応とする（`guchi-apps/docs` の
 * `standards/tech-stack.md`）。
 *
 * **アイコンは暫定で、テーマカラーは立ち上げ時に選んだ値**（guchi-apps/issue-deck#2254）。`public/icon.svg` は
 * 差し替え前提のプレースホルダで、192/512のPNGと `apple-icon.png` はまだ無い。デザインを
 * 決めたらPNGを足し、`icons` と `theme_color` を更新する。
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "kasane",
    short_name: "kasane",
    description: "3Dプリントの作品・印刷結果・フィラメントを管理し、印刷の進捗確認と開始までできる個人用アプリ",
    start_url: "/",
    display: "standalone",
    background_color: "#0b1120",
    theme_color: "#0f172a",
    lang: "ja",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
  };
}
