import assert from "node:assert/strict";
import { test } from "node:test";
import { Playthrough } from "../lib/game/engine";
import { sample } from "../lib/game/project";
import { arrangeStoryGraph, buildStoryGraph, playedRoute, searchPassages, traceRoute } from "../lib/game/graph";

test("sample map contains all playable knots, conditional choices, transitions and endings", () => {
  const run = new Playthrough(sample.source);
  const map = buildStoryGraph(sample.source, run.jumps);
  assert.deepEqual(
    map.nodes.map((n) => n.name),
    ["灯塔", "送信", "码头", "回港", "远航"],
  );
  assert.deepEqual(
    map.nodes.filter((n) => n.ending).map((n) => n.name),
    ["回港", "远航"],
  );
  assert.deepEqual(
    map.nodes.filter((n) => n.missing || n.detached),
    [],
  );
  assert.deepEqual(
    map.edges.map((e) => [e.line, e.choice, e.condition]),
    [
      [9, "接过信，走上海堤", ""],
      [10, "摇头，直接去码头", ""],
      [21, "", ""],
      [25, "把蓝信交给岚", "有信"],
      [26, "买票，离开雾港", "铜币 >= 2"],
    ],
  );
  run.play({ source: sample.source });
  run.play({ choice: 0 });
  const frame = run.play({ choice: 0 });
  const trace = playedRoute(map, frame.path, frame.visited);
  assert.deepEqual([...trace.nodes], ["p5", "p12", "p23", "p28"]);
  assert.equal(trace.edges.size, 3);
  assert.equal(trace.current, "p28");
  const back = run.play({ undo: true });
  assert.equal(playedRoute(map, back.path, back.visited).current, "p23");
});

test("invalid drafts keep missing targets and disconnected cycles distinct", () => {
  const map = buildStoryGraph(
    "-> Start\n=== Start\n* [run] -> missing\n// -> ignored\n=== Loop\n-> Loop\n/*\n=== ignore\n*/",
  );
  assert.deepEqual(
    map.nodes.filter((n) => n.detached).map((n) => n.name),
    ["Loop"],
  );
  assert.deepEqual(
    map.nodes.filter((n) => n.missing).map((n) => n.name),
    ["missing"],
  );
  assert.equal(map.nodes.length, 3);
  assert.equal(map.edges[0].line, 3);
});

test("multiline options and inline endings work without named knots", () => {
  const map = buildStoryGraph("* [wait]\n    music\n    -> END\n* {gold > 1} [leave] -> END");
  assert.equal(map.nodes.filter((n) => n.ending).length, 2);
  assert.equal(map.edges[0].choice, "wait");
  assert.equal(map.edges[1].condition, "gold > 1");
  assert.equal(traceRoute(map, ["leave"]).current, map.edges[1].to);
});

test("automatic loops terminate, ambiguous options never choose an arbitrary target", () => {
  const loop = buildStoryGraph("-> A\n=== A\n-> B\n=== B\n-> A");
  assert.equal(traceRoute(loop, []).edges.size, 2);
  const ambiguous = buildStoryGraph("* [go] -> A\n* [go] -> B\n=== A\n-> END\n=== B\n-> END");
  assert.equal(traceRoute(ambiguous, ["go"]).edges.size, 0);
  assert.equal(traceRoute(ambiguous, ["go"]).partial, true);
});

test("a successful compile keeps dynamic diverts and function definitions out of the passage graph", () => {
  const source =
    "VAR route = -> dest\n-> route\n=== dest ===\nOK\n-> END\n=== function add(x) ===\n~ return x + 1";
  const run = new Playthrough(source);
  const map = buildStoryGraph(source, run.jumps);
  assert.equal(map.dynamic, true);
  assert.equal(
    map.nodes.some((n) => n.missing || n.name === "function"),
    false,
  );
});

test("the current knot and route follow player choices even when the source order is reversed", () => {
  const source = "-> B\n=== A\n-> END\n=== B\n* [go] -> A";
  const map = buildStoryGraph(source);
  const trace = playedRoute(map, ["go"], [2, 4], "A");
  assert.equal(trace.current, "p2");
  assert.equal(trace.edges.size, 1);
  const fromA = playedRoute(map, [], [2], "A");
  assert.deepEqual([...fromA.nodes], ["p2"]);
  assert.equal(fromA.edges.size, 0);
});

test("2,000 passages stay searchable while layout follows only the selected neighborhood", () => {
  const chapters = Array.from({ length: 2000 }, (_, i) =>
    `=== scene_${i}\n开场对白\n${i === 1637 ? "最后一封信" : "夜色渐深"}\n-> scene_${(i + 1) % 2000}`,
  );
  const map = buildStoryGraph("-> scene_0\n" + chapters.join("\n"));
  const [hit] = searchPassages(map, "最后一封信");
  assert.equal(hit.name, "scene_1637");
  assert.equal(searchPassages(map, " SCENE_1999 ")[0].name, "scene_1999");
  const diagram = arrangeStoryGraph(map, false, hit.id);
  assert.equal(diagram.focused, true);
  assert.deepEqual(diagram.nodes.map((n) => n.name), ["scene_1636", "scene_1637", "scene_1638"]);
  assert.equal(diagram.edges.length, 2);
  assert.equal(traceRoute(map, []).edges.size, 2000);
  const current = playedRoute(map, [], [hit.line], hit.name);
  assert.equal(current.current, hit.id);
  assert.equal(arrangeStoryGraph(map, true, current.current).nodes.length, 3);
});

test("parallel choices are paged even with just two nodes, including the last choice", () => {
  const choices = Array.from({ length: 123 }, (_, i) => `* [选项${i}] -> B`);
  const map = buildStoryGraph("-> A\n=== A\n" + choices.join("\n") + "\n=== B\n-> END");
  const diagram = arrangeStoryGraph(map, false);
  assert.equal(diagram.nodes.length, 2);
  assert.equal(diagram.total, 123);
  assert.equal(diagram.pages, 16);
  const last = arrangeStoryGraph(map, true, map.entry, diagram.pages - 1);
  assert.equal(last.edges.length, 3);
  assert.equal(last.edges[2].choice, "选项122");
  assert.equal(searchPassages(map, "选项122")[0].name, "A");
});

test("blank drafts and self loops have finite layout coordinates", () => {
  for (const source of ["", "-> A\n=== A\n-> A"]) {
    const map = buildStoryGraph(source);
    const diagram = arrangeStoryGraph(map, false);
    assert.equal(diagram.focused, false);
    assert.ok(diagram.width > 0 && diagram.height > 0);
    assert.ok(diagram.nodes.every((n) => Number.isFinite(n.x) && Number.isFinite(n.y)));
    assert.ok(diagram.edges.every((e) => e.points.length > 1));
    assert.equal(traceRoute(map, []).current, map.entry);
  }
});
