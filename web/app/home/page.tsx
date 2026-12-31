import Link from "next/link";
import { AppSidebar } from "@/components/layout/AppSidebar";
import { CreativeInput } from "@/components/home/CreativeInput";
import { RecentProjects } from "@/components/home/RecentProjects";

export const metadata = {
  title: "主页 - DRAMO",
  description: "写下今天的故事",
};

export default function HomePage() {
  return (
    <div className="min-h-screen flex rice-paper-bg">
      <AppSidebar />

      <main className="flex-1 relative z-10 overflow-y-auto">
        <div className="px-8 lg:px-20 pt-20 pb-12">
          <div className="max-w-5xl mx-auto">
            <CreativeInput />
            <div className="mx-auto mt-6 max-w-2xl">
              <Link href="/game" className="text-sm font-medium text-orange-800 underline underline-offset-4">
                打开游戏剧本工作台（本机保存）
              </Link>
            </div>
          </div>
        </div>

        <div className="max-w-5xl mx-auto px-8 lg:px-20">
          <div className="ink-divider" />
        </div>

        <div className="px-8 lg:px-20 pb-20">
          <div className="max-w-5xl mx-auto">
            <RecentProjects />
          </div>
        </div>
      </main>
    </div>
  );
}
