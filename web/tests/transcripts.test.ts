import { test } from "node:test";
import assert from "node:assert/strict";
import { sample } from "../lib/game/project";
import { auditStory } from "../lib/game/review";
import { routeReport } from "../lib/game/reviewRoutes";

test("transcripts follow play order and isolate selected labels, conditions and dialogue", () => {
  const audit = auditStory(`VAR 有票 = false
-> 门口
=== 出口 ===
{有票:请上车。|请步行。}
天亮了。
-> END
=== 门口 ===
// 作者备忘
售票员：还有最后一张票。 # 音效
* [买票]
    ~ 有票 = true
    你收起车票。
    -> 出口
* [离开] -> 出口
* {有票} [退票] -> END`);
  assert.deepEqual(audit.transcripts, [
    [
      [9, "售票员：还有最后一张票。"],
      [10, "买票"],
      [12, "你收起车票。"],
      [4, "请上车。"],
      [5, "天亮了。"],
    ],
    [
      [9, "售票员：还有最后一张票。"],
      [14, "离开"],
      [4, "请步行。"],
      [5, "天亮了。"],
    ],
  ]);
  const exported = JSON.stringify(routeReport(audit, audit.routes));
  assert.doesNotMatch(exported, /transcripts|售票员|你收起车票|请上车|请步行/);
  assert.equal(JSON.parse(exported).routes.length, 2);
});

test("seeded endings keep the transcript that belongs to each retained route", () => {
  const audit = auditStory(sample.source);
  assert.equal(audit.transcripts.length, audit.routes.length);
  for (const [index, route] of audit.routes.entries()) {
    const rows = audit.transcripts[index];
    assert.ok(rows);
    assert.equal(rows.at(-1)?.[1], route.text);
    const lines = rows.map(([line]) => line);
    assert.deepEqual(
      lines.filter((line) => audit.seen.includes(line)),
      route.path.map((step) => step.line),
    );
    const hasLetter = route.path[0].line === 9;
    const foundCoin = route.values.includes("铜币 8") || route.values.includes("铜币 1");
    assert.equal(lines.includes(16), hasLetter && foundCoin);
    assert.equal(lines.includes(19), hasLetter && !foundCoin);
    assert.equal(lines.includes(38), hasLetter && route.path[1].line === 26);
  }
});

test("rendered interpolation and glued lines retain the right anchors without tags", () => {
  const audit = auditStory(
    "还剩{1+1}张。 # 数量 # 提示\n* [去] 点火。 -> 港\n=== 港 ===\n见面。\n-> END",
  );
  assert.deepEqual(audit.transcripts, [
    [
      [1, "还剩2张。"],
      [2, "去"],
      [2, "点火。"],
      [4, "见面。"],
    ],
  ]);
});

test("empty, unlocatable and oversized transcripts never retain excerpts or invalidate siblings", () => {
  assert.deepEqual(auditStory("-> END").transcripts, [null]);
  const audit = auditStory(`开场。
* [未知]
    # 这不是对白
    {3}
    -> END
* [太长]
    ${"雨".repeat(50_001)}
    -> END
* [可读] -> END`);
  assert.deepEqual(audit.transcripts, [
    null,
    null,
    [
      [1, "开场。"],
      [9, "可读"],
    ],
  ]);
});

test("a runtime interruption preserves source metadata for the next branch", () => {
  const audit = auditStory(
    "* [错误] -> loop\n* [正常] -> finish\n=== loop ===\n-> loop\n=== finish ===\n到家。\n-> END",
  );
  assert.equal(audit.partial, true);
  assert.deepEqual(audit.transcripts, [
    [
      [2, "正常"],
      [6, "到家。"],
    ],
  ]);
});
