import { createServer } from 'node:http'
import { createReadStream } from 'node:fs'
import { appendFile, readFile, stat } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'

const directory = resolve(process.env.CV_STATIC_OUT || 'out')
const headers = await readFile(resolve(directory, '_headers'), 'utf8')
const rules = [...headers.matchAll(/^(\/\S+)\n +Cache-Control: ([^\n]+)$/gm)]
const port = Number(process.env.CV_STATIC_PORT || 3153)
const types = {
  '.html':'text/html; charset=utf-8', '.js':'text/javascript', '.mjs':'text/javascript', '.css':'text/css',
  '.json':'application/json', '.txt':'text/plain', '.svg':'image/svg+xml', '.png':'image/png',
  '.woff':'font/woff', '.woff2':'font/woff2',
}

createServer(async (request, response) => {
  try {
    if (!['GET','HEAD'].includes(request.method)) {
      response.writeHead(405).end()
      return
    }
    const { pathname } = new URL(request.url, 'http://127.0.0.1')
    const file = resolve(directory, '.' + decodeURIComponent(pathname === '/' ? '/index.html' : pathname))
    if (!file.startsWith(directory + sep)) throw new Error('Outside output')
    const info = await stat(file)
    if (!info.isFile()) throw new Error('Not a file')
    const cacheValue = rules.find(([, rule]) =>
      rule.endsWith('*') ? pathname.startsWith(rule.slice(0, -1)) : pathname === rule)?.[2] ?? 'no-cache'
    const etag = '"' + info.size.toString(16) + '-' + Math.trunc(info.mtimeMs).toString(16) + '"'
    const status = request.headers['if-none-match'] === etag ? 304 : 200
    const size = status === 200 && request.method === 'GET' ? info.size : 0
    if (process.env.CV_STATIC_LOG) {
      await appendFile(process.env.CV_STATIC_LOG, JSON.stringify({time:Date.now(),path:pathname,status,size,cache:cacheValue}) + '\n')
    }
    response.writeHead(status, { 'Content-Type':types[extname(file)] ?? 'application/octet-stream', 'Cache-Control':cacheValue, ETag:etag,
      ...(status === 200 && { 'Content-Length':info.size }) })
    if (size) createReadStream(file).pipe(response)
    else response.end()
  } catch {
    if (!response.headersSent) response.writeHead(404)
    response.end()
  }
}).listen(port, '127.0.0.1', () => console.log(`Static output on http://127.0.0.1:${port}`))
