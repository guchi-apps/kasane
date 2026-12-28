import type { MetadataRoute } from "next";

/**
 * PWAのmanifest。新規Webアプリは基本的にPWA対応とする（`guchi-apps/docs` の
 * `standards/tech-stack.md`）。
 *
 * **アイコンは暫定で、テーマカラーは立ち上げ時に選んだ値**（guchi-apps/issue-deck#2254）。`public/icon.svg` は
 * 差し替え前提のプレースホルダで、PNG（`icon-192`・`icon-512`・`apple-icon`）もそこから
 * 書き出したもの。デザインを決めたらすべて差し替え、`theme_color` も更新する。
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "sekiso",
    short_name: "sekiso",
    description: "3Dプリントの作品・印刷結果・フィラメントを管理し、印刷の進捗確認と開始までできる個人用アプリ",
    start_url: "/",
    display: "standalone",
    background_color: "#0b1120",
    theme_color: "#0f172a",
    lang: "ja",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    ],
  };
}
