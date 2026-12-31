import assert from "node:assert/strict";
import { test } from "node:test";
import { sample, readFile } from "../lib/game/project";
import {
  sampleEntries,
  parseEntries,
  removeEntry,
  entryReferences,
  entriesForLine,
  worldKinds,
  unlistedSpeakers,
} from "../lib/game/world";

const keeper = sampleEntries.find((entry) => entry.id === "keeper")!;
const captain = sampleEntries.find((entry) => entry.id === "captain")!;

test("雾港工程含五类档案，导入保存双向关系且不共享可变对象", () => {
  const parsed = readFile("雾港.dramo.json", JSON.stringify(sample));
  assert.deepEqual(parsed.entries, sampleEntries);
  assert.deepEqual(new Set(parsed.entries.map((e) => e.kind)), new Set(worldKinds));
  const clean = parseEntries(sampleEntries);
  clean[0].links[0].label = "改稿";
  clean[0].aliases.push("小灯");
  assert.equal(keeper.links[0].label, "姐姐");
  assert.deepEqual(keeper.aliases, ["守灯员"]);
  assert.deepEqual(readFile("新稿.ink", sample.source).entries, []);
});

test("删条目时移除出入关系，保留其余条目与原始关系", () => {
  const edited = removeEntry(sampleEntries, captain.id);
  assert.equal(edited.length, sampleEntries.length - 1);
  assert.equal(
    edited.some((e) => e.links.some((link) => link.targetId === captain.id)),
    false,
  );
  assert.equal(
    keeper.links.some((link) => link.targetId === captain.id),
    true,
  );
  assert.deepEqual(parseEntries(edited), edited);
});

test("拒绝不完整的备份、重复名称、重复标识、悬空或损坏的关系", () => {
  const single = { ...keeper, links: [] };
  for (const input of [
    null,
    {},
    [undefined],
    [{ ...single, name: "  " }],
    [{ ...single, kind: "空白" }],
    [{ ...single, aliases: [3] }],
    [single, { ...single, name: "新名字" }],
    [single, { ...single, id: "副本" }],
    [keeper],
    [{ ...single, links: [{ targetId: single.id, label: "自己" }] }],
    [{ ...single, links: [null] }],
    [{ ...keeper, links: [...keeper.links, keeper.links[0]] }, ...sampleEntries.slice(1)],
  ])
    assert.throws(() => parseEntries(input));
  assert.deepEqual(parseEntries([]), []);
  assert.equal(parseEntries([single, { ...single, id: "else", kind: "地点" }]).length, 2);
});

test("引用可按原始行号、段落与别名定位，忽略注释和重复提及", () => {
  const source =
    "=== 开始 ===\n// 阿灯\n/*守灯员\n阿灯*/\n守灯员：我是阿灯。\n=== 结束 ===\n岚和阿灯走了。";
  const refs = entryReferences(keeper, source);
  assert.deepEqual(
    refs.map((r) => [r.line, r.scene, r.text.slice(r.start, r.end)]),
    [
      [5, "开始", "守灯员"],
      [7, "结束", "阿灯"],
    ],
  );
  assert.deepEqual(entriesForLine(sampleEntries, "岚和阿灯走了。"), [keeper, captain]);
  assert.deepEqual(
    entryReferences(captain, sample.source).map((r) => r.line),
    [24, 25, 31],
  );
});

test("英文别名匹配独立单词，标点按字面，支持歧义名称", () => {
  const visitor = { ...keeper, name: "Ann", aliases: ["[灯]", "A+B"] };
  assert.deepEqual(entriesForLine([visitor], "joanne"), []);
  for (const text of ["你好，ANN。", "[灯]", "a+b"]) {
    assert.deepEqual(entriesForLine([visitor], text), [visitor]);
  }
  assert.deepEqual(
    entriesForLine([keeper, { ...captain, aliases: ["阿灯"] }], "阿灯").map((e) => e.id),
    ["keeper", "captain"],
  );
});

test("说话人建议只列出尚未建档的人物，忽略注释、网址、条件和已知别名", () => {
  const text = [
    "// 隐藏：别提我",
    "阿灯：急吗？",
    "船长：不急。",
    "水手（低声）：出发！",
    "水手：小心！",
    "{有信:海水打湿了信。}",
    "https://example.com/",
    "琴 子 : Hi",
    "  陈一：说。",
    "铜币：我也能说话。",
  ].join("\n");
  assert.deepEqual(unlistedSpeakers(sampleEntries, text), [
    { name: "水手", line: 4 },
    { name: "琴 子", line: 8 },
    { name: "陈一", line: 9 },
    { name: "铜币", line: 10 },
  ]);
  assert.deepEqual(unlistedSpeakers(sampleEntries, sample.source), []);
});

test("识别缩进对白，但不把 Ink 指令、分支、叙述标签和空对白当作角色", () => {
  const text = [
    "TODO: 补充一位新角色",
    "INCLUDE chapter:one.ink",
    "=== 转场 ===",
    "VAR 船票 = false",
    "/*",
    "看守：你来了。",
    "*/",
    "* [码头：等船] -> 码头",
    "- else: -> 退潮",
    "结局：乘风",
    "旁白：雨停了。",
    "角色：在这里写一句对白。",
    "灯匠： // 待补",
    "水手： # 预留",
    "旅人： -> 退潮",
    "    渔夫(挥手): 船来了！",
    "渔夫：快点！",
  ].join("\r\n");
  assert.deepEqual(unlistedSpeakers([], text), [{ name: "渔夫", line: 16 }]);
});

test("改名后保留旧名为别名，原有对白和引用仍指向同一份档案", () => {
  const text = "阿灯：开船！\n守灯员：还有客人吗？\n小灯：走吧。";
  const renamed = { ...keeper, name: "小灯", links: [] };
  assert.deepEqual(unlistedSpeakers([renamed], text), [{ name: "阿灯", line: 1 }]);
  const [saved] = parseEntries([{ ...renamed, aliases: [...keeper.aliases, keeper.name] }]);
  assert.deepEqual(unlistedSpeakers([saved], text), []);
  assert.deepEqual(entryReferences(saved, text).map((ref) => ref.line), [1, 2, 3]);
});
