import { createRoot } from "react-dom/client";
import "../app/globals.css";
import "../app/game/game.css";
import { GameStudio } from "../components/game/GameStudio";
import { activeKey, readFile, type Manuscript } from "../lib/game/project";

async function start() {
  let initial: Manuscript | undefined;
  let notice = "";
  if (document.querySelector('meta[name="dramo-local"]')) {
    try {
      if (!localStorage.getItem(activeKey)) {
        const response = await fetch("/local/starter", { credentials: "omit", redirect: "error" });
        if (!response.ok) throw new Error();
        const raw = await response.text();
        if (raw !== "null") initial = readFile("start.dramo.json", raw);
      }
    } catch {
      notice = "无法读取本机起始工程，请用「导入」手动打开工程备份。";
    }
  }
  createRoot(document.getElementById("root")!).render(
    <GameStudio home="https://github.com/yuymf/dramo" initial={initial} initialNotice={notice} />,
  );
}
void start();
