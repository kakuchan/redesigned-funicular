import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { isTestStage } from "@/lib/stage";
import "./globals.css";

export const metadata: Metadata = {
  title: "持ち物タグ",
  description: "持ち物に付けたタグを拾った人が読むと、持ち主に連絡が届きます。",
  // 試験版は検索に載せない
  robots: isTestStage() ? { index: false, follow: false } : undefined,
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ja">
      <body>
        {isTestStage() && (
          <p className="test-banner" role="note">
            これは試験版です。本物の持ち物には使わないでください。入れた内容は予告なく消えます。
          </p>
        )}
        {children}
        <footer className="site-footer">
          <Link href="/terms">利用規約</Link>
          <Link href="/privacy">プライバシーポリシー</Link>
        </footer>
      </body>
    </html>
  );
}
