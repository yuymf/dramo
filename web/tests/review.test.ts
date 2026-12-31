import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { Compiler, CompilerOptions } from "inkjs/full";
import { sample } from "../lib/game/project";
import { auditStory } from "../lib/game/review";
import { routeReport } from "../lib/game/reviewRoutes";
import {
  reviewSections,
  buildRequest,
  endpoint,
  requestReview,
  verifiedNotes,
} from "../lib/game/reviewAI";

test("seeded exploration reaches both endings and reads task and reward values without touching the project", () => {
  const before = JSON.stringify(sample);
  const report = auditStory(sample.source);
  assert.deepEqual(report.notes, []);
  assert.deepEqual(
    report.seen.sort((a, b) => a - b),
    [9, 10, 25, 26],
  );
  assert.deepEqual([...new Set(report.routes.map((r) => r.text))].sort(), [
    "结局 · 出海的人",
    "结局 · 留下的人",
  ]);
  assert.ok(report.routes.some((r) => r.values.includes("铜币 7")));
  assert.ok(report.routes.some((r) => r.values.includes("铜币 8")));
  assert.ok(report.routes.some((r) => r.values.includes("有信 true")));
  assert.deepEqual(auditStory(sample.source), report);
  assert.equal(JSON.stringify(sample), before);
});

test("exported routes replay by seed and choice index, preserving every variable delta", () => {
  const audit = auditStory(sample.source);
  const json = JSON.stringify(routeReport(audit, audit.routes));
  assert.ok(!json.includes("阿灯：邮差"));
  assert.ok(!json.includes(sample.entries[0].description));
  const report: ReturnType<typeof routeReport> = JSON.parse(json);
  assert.deepEqual(report.coverage.seeds, [1, 17, 42]);
  assert.equal(report.coverage.limits.choicesPerRoute, 24);
  assert.equal(report.coverage.partial, false);
  assert.ok(report.routes.some((r) => r.seed === 17));
  for (const route of report.routes) {
    const story = new Compiler(sample.source, new CompilerOptions(null, [], true)).Compile();
    story.state.storySeed = route.seed;
    const snapshot = () => audit.variables.map(({ label }) => String(story.variablesState.$(label)));
    story.ContinueMaximally();
    let ending = "";
    for (const step of route.path) {
      assert.equal(story.currentChoices[step.index].text, step.label);
      assert.ok(sample.source.split("\n")[step.line - 1].includes(step.label));
      const before = snapshot();
      story.ChooseChoiceIndex(step.index);
      ending = story.ContinueMaximally().trim().split("\n").at(-1)!;
      const after = snapshot();
      assert.deepEqual(
        step.changes,
        audit.variables.flatMap(({ label }, i) =>
          after[i] === before[i] ? [] : [{ name: label, before: before[i], after: after[i] }],
        ),
      );
    }
    assert.equal(ending, route.text);
    assert.equal(story.currentChoices.length, 0);
  }
});

test("opening changes and sibling paths stay separate even when the variable returns to its initial value", () => {
  const audit = auditStory("VAR n = 1\n~ n++\n* [离开]\n    ~ n--\n    -> END\n* [等待] -> END");
  const [left, right] = audit.routes;
  assert.deepEqual(left.opening, [{ name: "n", before: "1", after: "2" }]);
  assert.deepEqual(left.path[0].changes, [{ name: "n", before: "2", after: "1" }]);
  assert.deepEqual(right.path[0].changes, []);
  const report = routeReport(audit, [right]);
  assert.equal(report.coverage.totalRoutes, 2);
  assert.deepEqual(report.routes, [right]);
});

test("dead cluster, unused declaration, gated task and increments point to correct lines", () => {
  const report = auditStory(`VAR 有信 = false
VAR 次数 = 0
VAR 未用 = 3
~ 次数++
-> 码头
=== 码头 ===
* {有信} [领取] -> 结束
* [离开] -> END
=== 结束 ===
-> END
=== 旧港 ===
-> 旧桥
=== 旧桥 ===
-> 旧港`);
  assert.deepEqual(
    report.notes.map((n) => n.line).sort((a, b) => a - b),
    [3, 7, 11, 13],
  );
  assert.match(report.notes.find((n) => n.line === 7)!.detail, /第 1 行声明/);
  assert.deepEqual(report.seen, [8]);
});

test("dynamic targets suppress static reachability claims, choice loops stop at a visible bound", () => {
  const dynamic = auditStory("VAR dest = -> home\n-> dest\n=== home ===\n-> END\n=== ghost ===\n-> END");
  assert.ok(dynamic.dynamic);
  assert.deepEqual(dynamic.notes, []);
  const loop = auditStory("-> start\n=== start ===\n+ [重来] -> start");
  assert.equal(loop.partial, true);
  assert.equal(loop.states, 25);
  assert.equal(loop.notes[0].category, "结局");
});

test("remote requests use an explicit allowlist and validate model evidence against the original line", () => {
  for (const url of [
    "http://example.com/",
    "javascript:alert(1)",
    "https://user:pwd@example.com",
    "https://example.com/?key=x",
    "//x",
  ]) {
    assert.throws(() => endpoint(url));
  }
  assert.equal(
    endpoint("https://example.com/v1/chat/completions"),
    "https://example.com/v1/chat/completions",
  );
  const body = JSON.parse(buildRequest(sample, "test", false).messages[1].content);
  assert.deepEqual(Object.keys(body), ["text"]);
  assert.deepEqual(
    JSON.parse(buildRequest(sample, "test", true).messages[1].content).entries,
    sample.entries,
  );
  for (const answer of [
    "",
    "{}",
    '{"issues":[null]}',
    '{"issues":[{"line":7,"quote":"不存在","title":"a","detail":"b"}]}',
  ]) {
    assert.throws(() => verifiedNotes(answer, sample.source));
  }
  assert.deepEqual(verifiedNotes('{"issues":[]}', sample.source), { notes: [], skipped: 0 });
});

test("localhost Chat Completions request accepts verified quotes and rejects redirects", async (t) => {
  const requests: string[] = [];
  const server = createServer(async (req, res) => {
    requests.push(req.url!);
    if (req.url === "/redirect") {
      res.writeHead(302, { location: "/forwarded" });
      res.end();
      return;
    }
    let text = "";
    for await (const chunk of req) text += chunk;
    assert.equal(req.headers.authorization, "Bearer temporary");
    assert.equal(req.headers.cookie, undefined);
    assert.equal(req.headers.referer, undefined);
    assert.deepEqual(JSON.parse(text), buildRequest(sample, "test", false));
    if (req.url === "/unauthorized" || req.url === "/rate" || req.url === "/invalid") {
      res.writeHead(req.url === "/rate" ? 429 : req.url === "/unauthorized" ? 401 : 200);
      res.end("temporary");
      return;
    }
    const note = { line: 7, title: "角色动机", detail: "请核实", quote: "阿灯：邮差" };
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ issues: [note] }) } }] }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const base = "http://127.0.0.1:" + address.port;
  const request = (path: string) =>
    requestReview(
      base + path,
      "temporary",
      buildRequest(sample, "test", false),
      sample.source,
      new AbortController().signal,
    );
  assert.equal((await request("/v1/chat/completions")).notes[0].line, 7);
  await assert.rejects(request("/redirect"));
  assert.deepEqual(requests, ["/v1/chat/completions", "/redirect"]);
  await assert.rejects(
    request("/unauthorized"),
    /^Error: 接口返回 HTTP 401。请检查访问密钥与模型权限。$/,
  );
  await assert.rejects(request("/rate"), /^Error: 接口返回 HTTP 429。请求过于频繁，请稍后重试。$/);
  await assert.rejects(
    request("/invalid"),
    /^Error: 接口没有返回有效文本，请使用 Chat Completions 兼容接口。$/,
  );
});

test("a silent loop does not hide the working ending on another branch", () => {
  const report = auditStory(
    "* [错误] -> loop\n* [正常] -> finish\n=== loop ===\n-> loop\n=== finish ===\n到家。\n-> END",
  );
  assert.equal(report.partial, true);
  assert.equal(report.notes[0].line, 1);
  assert.equal(report.routes[0].text, "到家。");
});

test("只审当前段落时保留原稿行号，排除范围外的全文、笔记和建议", () => {
  const scope = reviewSections(sample.source)[0];
  assert.equal(scope.name, "灯塔");
  const req = buildRequest(sample, "qwen", false, scope, "检查人物动机");
  const { text } = JSON.parse(req.messages[1].content);
  assert.equal(text[0][0], 5);
  assert.equal(text.at(-1)[0], 11);
  assert.ok(!req.messages[1].content.includes("买票，离开雾港"));
  assert.ok(req.messages[0].content.includes("检查人物动机"));
  assert.throws(() =>
    verifiedNotes(
      JSON.stringify({ issues: [{ line: 1, quote: "铜币", title: "数量", detail: "修改" }] }),
      sample.source,
      scope,
    ),
  );
});

test("审查保留可核对建议，行号错位只能用范围内唯一的逐字原文定位", () => {
  const issue = { line: 1, quote: "邮差，最后帮我跑一趟吧。", title: "核对", detail: "原文" };
  const data = JSON.stringify({ issues: [issue, { ...issue, quote: "杜撰的台词" }] });
  const result = verifiedNotes(data, sample.source);
  assert.equal(result.notes[0].line, 7);
  assert.equal(result.skipped, 1);
  assert.throws(() => verifiedNotes(data, sample.source, { start: 9, end: 12 }));
  assert.throws(() => verifiedNotes(data, sample.source + "\n" + issue.quote));
});

test("路线审查只发送实际显示的内容，不能引用同一行隐藏的条件或未走过的路线", () => {
  const doc = { ...sample, source: "你接过一封信。\n{有信:把信交给她|把信留给他}\n你把那封信烧了。" };
  const route: [number, string][] = [
    [1, "你接过一封信。"],
    [2, "把信交给她"],
  ];
  const payload = buildRequest(doc, "qwen", false, route);
  assert.deepEqual(JSON.parse(payload.messages[1].content), { text: route });
  const issue = { title: "交信", detail: "核实去向", line: 2, quote: "把信交给她" };
  const answer = JSON.stringify({
    issues: [issue, { ...issue, quote: "把信留给他" }, { ...issue, line: 3, quote: "你把那封信烧了。" }],
  });
  const { notes, skipped } = verifiedNotes(answer, doc.source, route);
  assert.equal(skipped, 2);
  assert.equal(notes[0].line, 2);
});
