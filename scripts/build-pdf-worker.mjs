import { createHash } from "node:crypto"
import { readFile, readdir } from "node:fs/promises"
import { build } from "esbuild"

const directory = new URL("../public/pdf-fonts/", import.meta.url)
const manifest = JSON.parse(await readFile(new URL("manifest.json", directory), "utf8"))
const expected = new Set()
const sha256 = (value) => createHash("sha256").update(value).digest("hex")

for (const font of Object.values(manifest)) {
  const parts = font.parts.length ? font.parts : [font.file]
  const chunks = await Promise.all(parts.map(async (name) => {
    if (!/^[a-zA-Z0-9-]+\.[a-f0-9]{16}\.(woff2?|part)$/.test(name)) throw new Error(`Invalid PDF font name: ${name}`)
    expected.add(name)
    const data = await readFile(new URL("assets/" + name, directory))
    if (data.length > 768 * 1024 || sha256(data).slice(0, 16) !== name.split(".")[1]) {
      throw new Error(`PDF font part checksum or size mismatch: ${name}`)
    }
    return data
  }))
  const data = Buffer.concat(chunks)
  if (data.length !== font.bytes || sha256(data) !== font.sha256) {
    throw new Error(`PDF font checksum or size mismatch: ${font.file}`)
  }
}
const assets = await readdir(new URL("assets/", directory))
if (assets.length !== expected.size || assets.some((asset) => !expected.has(asset))) {
  throw new Error("Unexpected files in the PDF font asset cache")
}

// Next's static export copies public files into out. Keeping the Worker in a
// separate browser bundle also keeps PDFKit out of the initial Next.js graph.
await build({
  entryPoints: ["lib/pdf/worker.ts"],
  outfile: "public/pdf-worker.js",
  bundle: true,
  platform: "browser",
  format: "esm",
  target: "es2022",
  minify: true,
  legalComments: "eof",
})
