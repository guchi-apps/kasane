import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "sekiso",
  description:
    "3Dプリントの作品・印刷結果・フィラメントを管理し、印刷の進捗確認と開始までできる個人用アプリ",
  applicationName: "sekiso",
  appleWebApp: { capable: true, title: "sekiso", statusBarStyle: "default" },
  icons: {
    icon: [
      { url: "/sekiso-icon.svg", type: "image/svg+xml" },
      { url: "/sekiso-icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/sekiso-apple-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = { themeColor: "#0f172a", viewportFit: "cover" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ja">
      <body className="min-h-dvh bg-slate-50 text-slate-900 antialiased">{children}</body>
    </html>
  );
}
