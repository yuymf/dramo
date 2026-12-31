import type { Audit } from "./review";

export const limits = {
  states: 160,
  choicesPerRoute: 24,
  milliseconds: 2400,
  linesPerStep: 1500,
  millisecondsPerContinue: 120,
};

export function routeReport(audit: Audit, routes: Audit["routes"]) {
  return {
    format: "dramo.routes.v1",
    replay:
      "用同一份 Ink 剧本从开场复现。首次 Continue 前设置 story.state.storySeed = seed。每次推进到选项后按 path 顺序调用 ChooseChoiceIndex(index)，索引从 0 开始。line 是从 1 开始的源码行，0 表示未知。",
    coverage: {
      limits,
      seeds: audit.seeds,
      states: audit.states,
      partial: audit.partial,
      dynamic: audit.dynamic,
      totalRoutes: audit.routes.length,
      seenChoiceLines: audit.seen,
      note: "仅记录走到终点的样本。相同记录保留首个种子。变量变化为两次停顿间的 VAR 净变化，未模拟宿主传值。随机结果与动态跳转可能未覆盖。",
    },
    routes,
  };
}
