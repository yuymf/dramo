import type { Metadata } from "next";
import "@fontsource-variable/noto-sans-sc";
import "./globals.css";
import { AppProviders } from "./providers";

export const metadata: Metadata = {
  title: "DRAMO",
  description: "写作和试玩分支游戏剧本，导出 Ink 源码与运行包。也支持影视剧本和分镜。",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body className="antialiased" suppressHydrationWarning>
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
