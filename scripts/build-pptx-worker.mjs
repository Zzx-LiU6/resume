import { build } from "esbuild"

const result = await build({
  entryPoints: { "pptx-worker": "lib/pptx/worker.ts", "pptx-writer": "lib/pptx/writer.ts" },
  outdir: "public",
  bundle: true,
  platform: "browser",
  format: "esm",
  target: "es2022",
  minify: true,
  legalComments: "eof",
  metafile: true,
})

// PptxGenJS's Node-only metadata declares an image parser. The local PNG
// path and the browser build must not acquire it as an executable dependency.
if (Object.keys(result.metafile.inputs).some((file) => file.includes("/image-size/"))) {
  throw new Error("Unexpected image-size code in the browser PPTX worker")
}
