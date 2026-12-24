import { readFile } from "node:fs/promises";
import woff2 from "wawoff2";
import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";
export default defineConfig({
  plugins: [
    {
      name: "distribution-assets",
      apply: "build",
      async buildStart() {
        this.emitFile({
          type: "asset",
          fileName: "LICENSE.txt",
          source: await readFile("LICENSE"),
        });
        for (const [lang, script] of [
          ["kr", "korean"],
          ["jp", "japanese"],
        ]) {
          const name = "noto-sans-" + lang;
          const base = "node_modules/@fontsource/" + name;
          const data = await readFile(
            `${base}/files/${name}-${script}-400-normal.woff2`,
          );
          this.emitFile({
            type: "asset",
            fileName: `fonts/${name}.ttf`,
            source: await woff2.decompress(data),
          });
          this.emitFile({
            type: "asset",
            fileName: `fonts/${name}-LICENSE.txt`,
            source: await readFile(`${base}/LICENSE`),
          });
        }
      },
    },
  ],
  build: { license: { fileName: "third-party-licenses.md" } },
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)) } },
});
