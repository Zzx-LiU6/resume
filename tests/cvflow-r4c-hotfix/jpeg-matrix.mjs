import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { transform } from 'esbuild'
import runtime from '../cvflow-r0/runtime.cjs'

const baseline = '2d0f4d9c4f7a35a2182341b5325cebcb046e2d99'
const fixtures = join(runtime.output, 'fixtures')
const cases = JSON.parse(await readFile(join(fixtures, 'jpeg-matrix.json'), 'utf8'))
const browser = await runtime.launch()
const page = await browser.newPage()
const results = []
await page.route('**/*', route => route.abort())

async function install(source, globalName) {
  const script = await transform(source, { loader: 'ts', format: 'iife', globalName, target: 'es2022' })
  await page.addScriptTag({ content: script.code })
}

try {
  await install(execFileSync('git', ['show', baseline + ':lib/resume-photo.ts'], { encoding: 'utf8' }), 'Baseline')
  if (!process.env.CV_R4C_BASELINE_ONLY) {
    await install(await readFile('lib/resume-photo.ts', 'utf8'), 'Hotfix')
  }
  for (const sample of cases) {
    const bytes = await readFile(join(fixtures, sample.path))
    const canonical = sample.canonical && await readFile(join(fixtures, sample.canonical))
    const result = await page.evaluate(async ({ sample, bytes, canonical }) => {
      const file = new File([new Uint8Array(bytes)], sample.name, { type: sample.mime })
      const blob = new Blob([file], { type: sample.actual })
      const bitmapDecode = window.createImageBitmap
      const bitmap = await bitmapDecode(blob).then(image => { image.close(); return true }, () => false)
      const url = URL.createObjectURL(blob)
      const element = new Image()
      element.src = url
      let img
      try {
        img = await element.decode().then(() => true, () => false)
      } finally {
        URL.revokeObjectURL(url)
      }

      async function run(module) {
        let called = false
        window.createImageBitmap = (data, options) => {
          called = true
          return bitmapDecode(data, options)
        }
        try {
          const output = await module.processResumePhoto(file, new AbortController().signal)
          const b64 = output.split(',')[1]
          const reference = canonical || bytes
          const payload = atob(b64)
          const same = payload.length === reference.length &&
            reference.every((value, index) => payload.charCodeAt(index) === value)
          const image = new Image()
          image.src = output
          await image.decode()
          const { naturalWidth: width, naturalHeight: height } = image
          let colors
          if (sample.corners) {
            const canvas = document.createElement('canvas')
            canvas.width = canvas.height = 4
            const ctx = canvas.getContext('2d')
            ctx.drawImage(image, 0, 0, 4, 4)
            colors = [[0,0],[3,0],[0,3],[3,3]].map(([x,y]) => {
              const [r,g,b] = ctx.getImageData(x,y,1,1).data
              return r > 180 ? (g > 180 ? 'Y' : 'R') : (g > 180 ? 'G' : b > 180 ? 'B' : '?')
            }).join('')
          }
          return { state: 'saved', same, width, height, colors, mime: output.split(';')[0].slice(5) }
        } catch (error) {
          return { state: error.reason || 'unexpected', reachedBitmap: called }
        } finally {
          window.createImageBitmap = bitmapDecode
        }
      }

      return {
        label: sample.label, native: { bitmap, img },
        baseline: await run(window.Baseline), hotfix: window.Hotfix && await run(window.Hotfix),
      }
    }, { sample, bytes: [...bytes], canonical: canonical && [...canonical] })
    results.push(result)
    console.log(JSON.stringify(result))
  }
} finally {
  await browser.close()
  await writeFile(join(runtime.output, 'jpeg-matrix-results.json'), JSON.stringify(results, null, 2) + '\n')
}

const byLabel = Object.fromEntries(results.map(result => [result.label, result]))
assert.deepEqual(byLabel['jpeg-padded'].baseline, {state:'decode', reachedBitmap:false})
assert.equal(byLabel['jpeg-padded'].native.bitmap, true)
assert.deepEqual(byLabel['broken-png'].native, {bitmap:false, img:true})
for (const sample of cases) {
  const { hotfix } = byLabel[sample.label]
  if (!hotfix) continue
  assert.equal(hotfix.state, sample.expected, sample.label)
  if (sample.expected !== 'saved') continue
  assert.equal(hotfix.same, sample.kept || !!sample.canonical, sample.label)
  assert.equal(hotfix.mime, sample.actual, sample.label)
  if (sample.dimensions) assert.deepEqual([hotfix.width, hotfix.height], sample.dimensions, sample.label)
  if (sample.corners) assert.equal(hotfix.colors, sample.corners, sample.label)
}
