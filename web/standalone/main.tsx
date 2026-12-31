import { createRoot } from "react-dom/client";
import "../app/globals.css";
import "../app/game/game.css";
import { GameStudio } from "../components/game/GameStudio";

createRoot(document.getElementById("root")!).render(
  <GameStudio home="https://github.com/yuymf/dramo" />,
);
