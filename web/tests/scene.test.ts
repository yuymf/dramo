import assert from "node:assert/strict";
import { test } from "node:test";
import { Playthrough } from "../lib/game/engine";
import { auditStory } from "../lib/game/review";
import { sceneExits, sceneName, writeScene, type Scene } from "../lib/game/scene";

const scene: Scene = {
  name: "渡船",
  speaker: "雁秋",
  opening: "船就要开了。你还等他吗？",
  branches: [
    { label: "再等一会儿", result: "汽笛响过第三声，雾里终于出现了那把红伞。" },
    { label: "现在登船", result: "你攥紧了口袋里的第二张票。" },
  ],
};

test("空白稿自动接入场景，开场和两条结局都可直接试玩、回退和审查", () => {
  const source = writeScene("  \n", scene);
  assert.ok(source.startsWith("-> 渡船\n\n=== 渡船 ==="));
  const player = new Playthrough(source);
  const frame = player.play({ source });
  assert.equal(frame.text, "雁秋：船就要开了。你还等他吗？");
  assert.deepEqual(
    frame.choices,
    scene.branches.map((b) => b.label),
  );
  for (const [choice, branch] of scene.branches.entries()) {
    const end = player.play({ choice });
    assert.equal(end.text, branch.result);
    assert.equal(end.choices.length, 0);
    assert.equal(end.currentKnot, "渡船_结局" + (choice + 1));
    assert.deepEqual(end.visited, [
      3,
      source.split("\n").indexOf("=== " + end.currentKnot + " ===") + 1,
    ]);
    assert.deepEqual(player.play({ undo: true }), frame);
  }
  const audit = auditStory(source);
  assert.equal(audit.routes.length, 2);
  assert.deepEqual(audit.notes, []);
});

test("多行场景切到单句结局时，剧情树定位最后显示的段落", () => {
  const source = [
    "-> 站台",
    "=== 站台 ===",
    "车已经开走了。",
    "* [追上去] -> 街角",
    "=== 街角 ===",
    "他拐进巷子。",
    "你追了过去。",
    "-> 门前",
    "=== 门前 ===",
    "他在门前等你。",
    "-> END",
  ].join("\n");
  const player = new Playthrough(source);
  const opening = player.play({ source });
  const end = player.play({ choice: 0 });
  assert.equal(end.currentKnot, "门前");
  assert.deepEqual(end.visited, [2, 5, 9]);
  assert.equal(end.text, "他拐进巷子。\n你追了过去。\n他在门前等你。");
  assert.deepEqual(player.play({ undo: true }), opening);
});

test("保留提前写好的跳转，追加后能接通新场景", () => {
  const before = "她望着渡船。\n* [同行] -> 渡船\n* [分开] -> END";
  const text = writeScene(before, scene);
  assert.ok(text.startsWith("=== 渡船 ==="));
  const source = before + "\n\n" + text;
  const player = new Playthrough(source);
  assert.deepEqual(player.play({ source }).choices, ["同行", "分开"]);
  assert.equal(player.play({ choice: 0 }).currentKnot, "渡船");
  assert.equal(auditStory(source).routes.length, 3);
});

test("场景和结局一起避开已有段落和变量，不重复发明开场", () => {
  const before =
    "VAR 渡船 = 2\n-> 渡船_2\n=== 渡船_2 ===\n-> 渡船_3_结局2\n=== 渡船_3_结局2 ===\n老地方。\n-> END";
  const text = writeScene(before, scene);
  assert.ok(text.startsWith("=== 渡船_4 ==="));
  const source = before + "\n\n" + text;
  assert.equal(new Playthrough(source).play({ source }).text, "老地方。");
  const appended = new Playthrough(source);
  assert.equal(appended.play({ source, knot: "渡船_4" }).choices.length, 2);
  assert.equal(appended.play({ choice: 1 }).currentKnot, "渡船_4_结局2");
  assert.equal(sceneName("LIST 船 = 渡船,车", "渡船", 2), "渡船_2");
  assert.equal(sceneName("=== function 渡船() ===", "渡船", 2), "渡船_2");
  assert.equal(sceneName("// === 渡船 ===\n渡船。", "渡船", 2), "渡船");
});

test("ASCII 标题和带标点的标题生成合法段落，旁白可含字面 Ink 符号和多行文字", () => {
  const opening = "~ 金币 = 0\n-> END\n[候船] {锁} // 海风\nVAR 灯 = true\n=== 堤岸 ===";
  const branches = [
    { label: "[拿走] +5 / -5", result: "/* 票 */ # 暗号" },
    { label: "{真心} -> END", result: "* [逃走] -> 船舱\nINCLUDE missing.ink" },
    { label: "~ 走", result: "<> \\ END" },
    { label: "A | B", result: "TODO: 灯灭了" },
  ];
  for (const name of ["123", "END", "第 3 场 · 渡口！"]) {
    const source = writeScene("", { name, speaker: "", opening, branches });
    const player = new Playthrough(source);
    const frame = player.play({ source });
    assert.equal(frame.text, opening);
    assert.deepEqual(
      frame.choices,
      branches.map((b) => b.label),
    );
    assert.equal(auditStory(source).routes.length, 4);
    for (const [choice, branch] of branches.entries()) {
      assert.equal(player.play({ choice }).text, branch.result);
      player.play({ undo: true });
    }
  }
});

test("拦截空白、重复选项和无效分支数，错误指出具体位置", () => {
  const check = (patch: Partial<Scene>, message: RegExp) =>
    assert.throws(() => writeScene("", { ...scene, ...patch }), message);
  check({ name: "!?" }, /场景名/);
  check({ opening: " " }, /开场/);
  check({ speaker: "阿\n灯" }, /说话人/);
  check({ branches: [] }, /2 至 4/);
  check({ branches: Array(5).fill(scene.branches[0]) }, /2 至 4/);
  check({ branches: [scene.branches[0], { label: " 再等一会儿 ", result: "没动" }] }, /选项 2.*重复/);
  check({ branches: [scene.branches[0], { label: "去\n留", result: "" }] }, /选项 2/);
  check({ branches: [scene.branches[0], { label: "走", result: " " }] }, /选项 2.*结果/);
});

test("续写仅连接真实独立结局，排除注释、行内和嵌套跳转", () => {
  const source = "-> 海边\n=== 海边 ===\n/*\n-> END\n*/\n* [跳过] -> END\n    -> END\n-> END";
  assert.deepEqual(sceneExits(source), [{ name: "海边", line: 8 }]);
});
