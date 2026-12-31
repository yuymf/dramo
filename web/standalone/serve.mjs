// Standalone edition. Serve only the build output and two fixed LM Studio operations.
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";

const host = "127.0.0.1";
const port = 18589;
const studio = "http://127.0.0.1:1234";
const types = { html: "text/html", js: "text/javascript", css: "text/css", md: "text/plain" };
const files = ["/", "/index.html", "/LICENSE", "/INK-LICENSE.md", "/THIRD-PARTY.md"];
const byteLimit = 1024 * 1024;

async function localModels(signal) {
  const upstream = await fetch(studio + "/api/v1/models", { signal, redirect: "error" });
  if (!upstream.ok) throw new Error("LM Studio model list unavailable");
  const { models } = await upstream.json();
  return models
    .filter((m) => m.type === "llm" && ["gguf", "mlx"].includes(m.format) && typeof m.key === "string")
    .map((m) => ({ id: m.key, name: m.display_name, loaded: m.loaded_instances.length > 0 }));
}

export async function handleRequest(req, res) {
  function send(status, data = {}) {
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(data));
  }
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  const authority = `${host}:${req.socket.localPort}`;
  if (req.headers.host !== authority) return send(403);

  const path = req.url.split("?")[0];
  if (req.method === "GET" && (files.includes(path) || /^\/assets\/[\w.-]+\.(js|css)$/.test(path))) {
    const file = path === "/" ? "/index.html" : path;
    try {
      let content = await readFile(new URL("./dist" + file, import.meta.url));
      if (file === "/index.html") {
        content = content
          .toString()
          .replace("<head>", '<head><meta name="dramo-local" content="lmstudio">');
      }
      res.writeHead(200, {
        "Content-Type": (types[file.split(".").pop()] ?? "text/plain") + "; charset=utf-8",
      });
      res.end(content);
    } catch {
      send(404);
    }
    return;
  }

  const starter = req.url === "/local/starter" && req.method === "GET";
  const models = req.url === "/local/models" && req.method === "GET";
  const review = req.url === "/local/review" && req.method === "POST";
  if (!starter && !models && !review) return send(404);
  const origin = req.headers.origin;
  if (
    req.headers["sec-fetch-site"] !== "same-origin" ||
    ((review || origin !== undefined) && origin !== "http://" + authority) ||
    (review && req.headers["content-type"] !== "application/json")
  )
    return send(403);

  // An optional local project seeds an empty browser library. Never accept a path from the page.
  if (starter) {
    try {
      return send(
        200,
        JSON.parse(await readFile(new URL("./start.dramo.json", import.meta.url), "utf8")),
      );
    } catch (error) {
      return error.code === "ENOENT" ? send(200, null) : send(422);
    }
  }

  const cancel = new AbortController();
  res.on("close", () => cancel.abort());
  const signal = AbortSignal.any([cancel.signal, AbortSignal.timeout(models ? 5000 : 180000)]);
  try {
    if (models) return send(200, await localModels(signal));
    const chunks = [];
    let bytes = 0;
    if (Number(req.headers["content-length"]) > byteLimit) return send(413);
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      bytes += chunk.length;
      if (bytes > byteLimit) return send(413);
      chunks.push(chunk);
    }
    let payload;
    try {
      payload = JSON.parse(Buffer.concat(chunks).toString());
    } catch {
      return send(400);
    }
    const { model, messages, response_format } = payload ?? {};
    if (
      typeof model !== "string" ||
      !model ||
      !Array.isArray(messages) ||
      messages.length !== 2 ||
      messages[0]?.role !== "system" ||
      messages[1]?.role !== "user" ||
      !messages.every((m) => typeof m.content === "string" && m.content.trim()) ||
      response_format?.type !== "json_schema" ||
      response_format.json_schema?.name !== "story_review"
    )
      return send(400);

    // Never send a manuscript based only on a model ID cached in an open tab.
    if (!(await localModels(signal)).some((m) => m.id === model)) return send(400);
    const upstream = await fetch(studio + "/v1/chat/completions", {
      method: "POST",
      signal,
      redirect: "error",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        messages: messages.map(({ role, content }) => ({ role, content })),
        response_format,
        temperature: 0,
        max_tokens: 2400,
      }),
    });
    if (!upstream.ok) return send(upstream.status);
    const answer = await upstream.json();
    const content = answer.choices?.[0]?.message?.content;
    if (typeof content !== "string") return send(502);
    send(200, { choices: [{ message: { content } }] });
  } catch {
    if (!res.destroyed) send(503);
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  createServer(handleRequest).listen(port, host, () => console.log(`Dramo · http://${host}:${port}`));
}
