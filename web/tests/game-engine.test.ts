import { strict as assert } from "node:assert";
import test from "node:test";
import { auditStory } from "../lib/game/review";
import { Playthrough } from "../lib/game/engine";
import { readFile, sample, empty } from "../lib/game/project";

const { source } = sample;

test("回退恢复随机结果、变量、当前段落和实际走过的路线", () => {
  const run = new Playthrough(source);
  const opening = run.play({ source });
  assert.equal(opening.currentKnot, "灯塔");
  const pier = run.play({ choice: 0 });
  assert.equal(pier.currentKnot, "码头");
  assert.deepEqual(pier.visited, [5, 12, 23]);
  assert.equal(new Map(pier.changes).get("有信"), "false");
  const home = run.play({ choice: 0 });
  assert.equal(home.currentKnot, "回港");
  assert.equal(+new Map(home.variables).get("铜币")!, +new Map(pier.variables).get("铜币")! + 5);
  assert.deepEqual(run.play({ undo: true }), pier);
  assert.equal(run.play({ choice: 1 }).currentKnot, "远航");
  assert.deepEqual(run.play({ undo: true, to: 0 }), opening);
});

test("从码头开始只使用初始变量，不误报走过其他段落", () => {
  const run = new Playthrough(source);
  const frame = run.play({ source, knot: "码头" });
  assert.deepEqual(frame.choices, ["买票，离开雾港"]);
  assert.deepEqual(frame.visited, [23]);
  assert.deepEqual(frame.changes, []);
  assert.throws(() => run.play({ choice: 1 }), /选项已失效/);
  assert.throws(() => run.play({ source, knot: "不存在" }), /找不到该段落/);
});

test("工程备份能完整还原设定关系，源码与运行包不携带创作笔记", () => {
  const draft = { ...sample, cast: "仅给作者看的秘密" };
  assert.deepEqual(readFile("demo.dramo.json", JSON.stringify(draft)), draft);
  assert.deepEqual(readFile("demo.ink", source), { ...empty, title: "demo", source });
  const json = new Playthrough(source).json;
  assert.ok(!json.includes(draft.cast));
  assert.throws(() => readFile("demo.json", json), /运行时 JSON/);
  assert.throws(() => readFile("demo.json", JSON.stringify({ ...sample, entries: null })));
});

test("编译失败时给出原稿行号", () => {
  assert.throws(() => new Playthrough("天亮了。\n-> missing"), /line 2/);
});

test("审查记录按原种子回放，每条路线均可回退至开场", () => {
  const { routes } = auditStory(source);
  assert.equal(routes.length, 5);
  for (const replay of routes) {
    const run = new Playthrough(source);
    const result = run.play({ source, replay });
    assert.ok(result.text.endsWith(replay.text));
    assert.deepEqual(
      result.variables.map((pair) => pair.join(" ")),
      replay.values,
    );
    assert.deepEqual(
      result.path,
      replay.path.map((step) => step.label),
    );
    assert.equal(run.play({ undo: true, to: 0 }).currentKnot, "灯塔");
  }
});
