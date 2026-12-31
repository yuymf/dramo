import assert from "node:assert/strict";
import { test } from "node:test";
import { Playthrough } from "../lib/game/engine";
import { readFile } from "../lib/game/project";
import { auditStory } from "../lib/game/review";
import { starters } from "../lib/game/starters";
import { unlistedSpeakers } from "../lib/game/world";

for (const { id, doc } of starters) {
  test(doc.title + "｜工程备份保留笔记、人物和关系，每条审查路线都能从开场复现", () => {
    const saved = readFile(doc.title + ".dramo.json", JSON.stringify(doc));
    assert.deepEqual(saved, doc);
    assert.notEqual(saved.entries, doc.entries);
    assert.ok(saved.outline && saved.world && saved.cast);
    assert.ok(saved.entries.some((entry) => entry.links.length));
    const { source } = saved;
    assert.deepEqual(unlistedSpeakers(saved.entries, source), []);
    const audit = auditStory(source);
    assert.deepEqual(audit.notes, []);
    assert.equal(audit.partial, false);
    assert.equal(audit.randomized, id === "roguelike");
    assert.equal(audit.seen.length, audit.choices.length);
    assert.equal(new Set(audit.routes.map((route) => route.text)).size, 2);
    for (const route of audit.routes) {
      const run = new Playthrough(source);
      assert.deepEqual(run.warnings, []);
      const end = run.play({ source, replay: route });
      assert.deepEqual(end.choices, []);
      assert.equal(end.text.split("\n").at(-1), route.text);
      assert.deepEqual(end.variables.map(([key, value]) => key + " " + value), route.values);
    }
  });
}

function start(id: string, seed = 1) {
  const { source } = starters.find((starter) => starter.id === id)!.doc;
  const run = new Playthrough(source);
  const opening = run.play({ source, replay: { seed, path: [] } });
  assert.equal(opening.choices.length, 2);
  return run;
}

test("暗房｜只有坦白才能约会，回退后可以改选友情结局", () => {
  const run = start("romance");
  assert.match(run.play({ choice: 0 }).choices[0], /约会/);
  assert.match(run.play({ choice: 0 }).text, /结局 · 多洗一张/);
  run.play({ undo: true, to: 0 });
  const options = run.play({ choice: 1 }).choices;
  assert.equal(options.length, 1);
  assert.doesNotMatch(options[0], /约会/);
  assert.match(run.play({ choice: 0 }).text, /结局 · 一年一张/);
});

test("寻钟｜交付扣掉物品和发放全款，代班仅领取介绍费", () => {
  const run = start("quest");
  const found = run.play({ choice: 0 });
  assert.equal(Object.fromEntries(found.variables).持有铜钟, "true");
  assert.equal(found.choices.length, 2);
  assert.deepEqual(Object.fromEntries(run.play({ choice: 0 }).variables), {
    持有铜钟: "false",
    钱袋: "6",
  });
  run.play({ undo: true, to: 0 });
  assert.equal(run.play({ choice: 1 }).choices.length, 1);
  assert.deepEqual(Object.fromEntries(run.play({ choice: 0 }).variables), {
    持有铜钟: "false",
    钱袋: "3",
  });
});

test("鲸腹｜浅水保底，深潜有两种骰运，回退保留掷骰结果，缺氧丢失货袋", () => {
  const safe = start("roguelike");
  safe.play({ choice: 0 });
  assert.deepEqual(Object.fromEntries(safe.play({ choice: 1 }).variables), { 氧气: "0", 珍珠: "3" });
  for (const [seed, reward] of [[1, "0"], [17, "7"]] as const) {
    const run = start("roguelike", seed);
    const dive = run.play({ choice: 1 });
    assert.deepEqual(Object.fromEntries(dive.variables), { 氧气: "1", 珍珠: reward });
    const rescue = run.play({ choice: 1 });
    assert.match(rescue.text, /第十九个结/);
    assert.deepEqual(Object.fromEntries(rescue.variables), { 氧气: "0", 珍珠: "0" });
    assert.equal(run.play({ undo: true }).text, dive.text);
    assert.deepEqual(Object.fromEntries(run.play({ choice: 0 }).variables), { 氧气: "0", 珍珠: reward });
  }
});
