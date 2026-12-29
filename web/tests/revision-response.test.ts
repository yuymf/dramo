import assert from "node:assert/strict";
import { test } from "node:test";
import { inspect } from "node:util";
import { api } from "../lib/api/client";

for (const type of ["text/plain", "application/json"]) {
  test(`invalid HTTP 200 (${type}) cannot leak into the UI error`, async t => {
    t.mock.method(globalThis, "fetch", async () =>
      new Response("BODY-CANARY", { headers: { "Content-Type": type } }));
    const warn = t.mock.method(console, "warn", () => {});
    const error = t.mock.method(console, "error", () => {});
    await assert.rejects(api("/api/projects/p/episodes/e/screenplay/revise", {
      method: "POST", body: { instruction: "PROMPT-CANARY" },
    }), failure => {
      assert.doesNotMatch(inspect([failure, warn.mock.calls, error.mock.calls], { depth: null }), /CANARY/);
      return failure instanceof Error && failure.message.includes("200");
    });
  });
}

for (const [label, type, body] of [
  ["short html", "text/html", "<html>BODY-CANARY bad gateway from proxy</html>"],
  ["long text", "text/plain", "BODY-CANARY ".repeat(30)],
  ["malformed json", "application/json", '{"message":"BODY-CANARY",'],
] as const) {
  test(`non-2xx ${label} error keeps only the status, never the body`, async t => {
    t.mock.method(globalThis, "fetch", async () =>
      new Response(body, { status: 502, headers: { "Content-Type": type } }));
    const warn = t.mock.method(console, "warn", () => {});
    const error = t.mock.method(console, "error", () => {});
    await assert.rejects(api("/api/projects/p/episodes/e/screenplay", { noCache: true }), failure => {
      assert.doesNotMatch(inspect([failure, warn.mock.calls, error.mock.calls], { depth: null }), /CANARY/);
      assert.equal((failure as Error & { status?: number }).status, 502);
      return failure instanceof Error && failure.message === "请求失败 (502)";
    });
  });
}

test("structured non-2xx JSON errors keep their server message", async t => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ error: { code: "CONFLICT", message: "剧本已变化，请重新加载", retryable: false } }, { status: 409 }));
  await assert.rejects(api("/api/projects/p/episodes/e/screenplay", { method: "PUT", body: {}, noCache: true }),
    failure => failure instanceof Error &&
      failure.message === "剧本已变化，请重新加载" &&
      (failure as Error & { code?: string }).code === "CONFLICT");
});
