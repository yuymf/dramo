import { readFile } from "node:fs/promises";
import { build } from "esbuild";
import { createServer } from "node:http";

const bundle = await build({
  entryPoints: ["web/tests/save.browser.tsx"],
  bundle: true, write: false, loader: { ".css": "empty" }, jsx: "automatic", tsconfig: "web/tsconfig.json",
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [{
    name: "fake-route",
    setup(api) {
      api.onResolve({ filter: /^next\/navigation$/ }, () => ({ path: "params", namespace: "fixture" }));
      api.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
        contents: "export const useParams = () => ({ id: location.hash.slice(1) }); export const useRouter = () => ({ push: (href) => { window.__routerPush = href; } });",
      }));
    },
  }],
});
// Test the real editor stylesheet without loading any remote fonts.
const css = (await readFile("web/components/screenplay/screenplay.css", "utf8")).replace(/^@import.*$/gm, "");
const server = createServer((req, res) => {
  res.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'");
  res.setHeader("Cache-Control", "no-store");
  if (req.url === "/test.js") {
    res.setHeader("Content-Type", "text/javascript");
    return res.end(bundle.outputFiles[0].contents);
  }
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.end(`<!doctype html><title>Dramo · 保存回归</title>
  <style>${css}
  body{max-width:980px;margin:3vh auto;padding:0 20px;font:15px system-ui;color:#22334b}
  pre{background:#eff4f7;padding:16px;line-height:1.55;white-space:pre-wrap}
  header,header>div,li>div{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
  input,button,select,textarea:not(.sp-node-input){padding:6px;margin:3px}svg{width:16px;height:16px}li{list-style:none}</style>
  <h2>Dramo · 保存回归 · 本地模拟接口</h2><pre></pre><main></main><script src="/test.js"></script>`);
});
server.listen(0, "127.0.0.1", () => console.log("http://127.0.0.1:" + server.address().port));
