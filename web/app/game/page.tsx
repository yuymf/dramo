import { GameStudio } from "@/components/game/GameStudio";
import "./game.css";

export const metadata = {
  title: "游戏剧本 · Dramo",
  description: "无需登录，写下分支对白、设计任务与随机事件，在浏览器试玩并导出 Ink。",
};

export default function GamePage() {
  return <GameStudio />;
}
