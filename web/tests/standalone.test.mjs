import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, request } from "node:http";
import test from "node:test";
import { handleRequest } from "../standalone/serve.mjs";

const model = {
  type: "llm",
  key: "local",
  display_name: "Local model",
  format: "gguf",
  loaded_instances: [{}],
};
const models = [
  model,
  { ...model, key: "remote", format: "cloud" },
  { ...model, key: "vector", type: "embedding" },
];
const review = {
  model: "local",
  messages: [
    { role: "system", content: "检查前后矛盾" },
    { role: "user", content: "测试稿" },
  ],
  response_format: {
    type: "json_schema",
    json_schema: { name: "story_review", schema: { type: "object" } },
  },
};

// Only the browser side uses TCP, on a fresh loopback port. No live model or build is needed.
async function setup(t, completion) {
  const server = createServer(handleRequest).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const port = server.address().port;
  const origin = `http://127.0.0.1:${port}`;
  const upstream = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(options.redirect, "error");
    if (url === "http://127.0.0.1:1234/api/v1/models") return Response.json({ models });
    assert.equal(url, "http://127.0.0.1:1234/v1/chat/completions");
    return completion(options);
  });
  function call(path, { headers, body, signal, method = body ? "POST" : "GET" } = {}) {
    return new Promise((resolve, reject) => {
      const req = request(
        origin + path,
        {
          method,
          signal,
          headers: {
            "sec-fetch-site": "same-origin",
            ...(method === "POST" && { origin, "content-type": "application/json" }),
            ...headers,
          },
        },
        async (res) => {
          let text = "";
          for await (const chunk of res) text += chunk;
          resolve({ status: res.statusCode, headers: res.headers, text });
        },
      );
      req.on("error", reject);
      if (Array.isArray(body)) {
        for (const chunk of body) req.write(chunk);
        req.end();
      } else req.end(typeof body === "string" ? body : JSON.stringify(body));
    });
  }
  return { call, upstream };
}

test("只接受同源浏览器的固定操作，拒绝跨站、主机伪装和路径穿越", async (t) => {
  const { call, upstream } = await setup(t);
  for (const headers of [
    { host: "example.org" },
    { "sec-fetch-site": "cross-site" },
    { origin: "null" },
  ]) {
    assert.equal((await call("/local/models", { headers })).status, 403);
    assert.equal((await call("/local/starter", { headers })).status, 403);
  }
  for (const headers of [{ origin: "https://example.org" }, { "content-type": "text/plain" }]) {
    assert.equal((await call("/local/review", { headers, body: review })).status, 403);
  }
  for (const path of [
    "/serve.mjs",
    "/start.dramo.json",
    "/local/starter?file=foo",
    "/assets/../serve.mjs",
    "/local/models?url=other",
    "/local/review",
  ]) {
    assert.equal((await call(path)).status, 404);
  }
  assert.equal(upstream.mock.callCount(), 0);
});

test("拒绝无效消息、超过 1 MiB 的请求体和分块输入", async (t) => {
  const { call, upstream } = await setup(t);
  for (const body of ["null", "{", { ...review, messages: [null, null] }, { ...review, messages: [] }]) {
    assert.equal((await call("/local/review", { body })).status, 400);
  }
  const size = 1024 * 1024;
  for (const body of ["x".repeat(size + 1), ["x".repeat(size), "x"]]) {
    assert.equal((await call("/local/review", { body })).status, 413);
  }
  assert.equal(upstream.mock.callCount(), 0);
});

test("仅列出本机对话模型，每次发稿前重新检查模型清单", async (t) => {
  const { call, upstream } = await setup(t);
  const list = await call("/local/models");
  assert.equal(list.status, 200);
  assert.equal(list.headers["cache-control"], "no-store");
  assert.deepEqual(JSON.parse(list.text), [{ id: "local", name: "Local model", loaded: true }]);
  for (const model of ["remote", "vector", "unknown"]) {
    assert.equal((await call("/local/review", { body: { ...review, model } })).status, 400);
  }
  assert.equal(upstream.mock.callCount(), 4);
  for (const {
    arguments: [url, options],
  } of upstream.mock.calls) {
    assert.equal(url, "http://127.0.0.1:1234/api/v1/models");
    assert.equal(options.body, undefined);
  }
});

test("不转发浏览器凭据和额外参数，只返回模型正文", async (t) => {
  const { call } = await setup(t, (options) => {
    assert.deepEqual(options.headers, { "Content-Type": "application/json" });
    assert.deepEqual(JSON.parse(options.body), { ...review, temperature: 0, max_tokens: 2400 });
    return Response.json({ choices: [{ message: { content: "ok", other: "测试稿" } }] });
  });
  const result = await call("/local/review", {
    body: { ...review, tools: [{}], temperature: 1 },
    headers: { authorization: "Bearer secret", cookie: "demo=123" },
  });
  assert.equal(result.status, 200);
  assert.deepEqual(JSON.parse(result.text), { choices: [{ message: { content: "ok" } }] });
});

test("上游错误不回显稿件", async (t) => {
  const { call } = await setup(t, () => new Response("测试稿", { status: 400 }));
  const result = await call("/local/review", { body: review });
  assert.equal(result.status, 400);
  assert.equal(result.text, "{}");
});

test("取消审查时中断本机推理请求", { timeout: 5000 }, async (t) => {
  const controller = new AbortController();
  let notify;
  const cancelled = new Promise((resolve) => {
    notify = resolve;
  });
  const { call } = await setup(
    t,
    ({ signal }) =>
      new Promise((_, reject) => {
        signal.addEventListener(
          "abort",
          () => {
            notify();
            reject(signal.reason);
          },
          { once: true },
        );
        controller.abort();
      }),
  );
  await assert.rejects(call("/local/review", { body: review, signal: controller.signal }), {
    name: "AbortError",
  });
  await cancelled;
});
