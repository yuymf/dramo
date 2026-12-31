import { readFileSync } from "node:fs";
import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

export default defineConfig({
  base: "./",
  build: { license: { fileName: "THIRD-PARTY.md" } },
  plugins: [
    {
      name: "dramo-licenses",
      generateBundle() {
        // Vite's license report only includes the main bundle. Ink runs in workers.
        const licenses = [
          ["LICENSE", new URL("../../LICENSE", import.meta.url)],
          ["INK-LICENSE.md", new URL("../LICENSE.md", import.meta.resolve("inkjs/full"))],
        ] as const;
        for (const [fileName, url] of licenses) {
          this.emitFile({ type: "asset", fileName, source: readFileSync(url) });
        }
      },
    },
  ],
  oxc: { jsx: { runtime: "automatic" } },
  resolve: { alias: { "@": fileURLToPath(new URL("../", import.meta.url)) } },
  css: { postcss: fileURLToPath(new URL("../", import.meta.url)) },
  worker: { format: "es" },
});
