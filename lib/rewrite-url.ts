const defaultEndpoint = "https://rewrite-psi.vercel.app/api/rewrite"

export function resolveRewriteUrl(configured?: string): string | null {
  if (!configured?.trim()) return defaultEndpoint
  try {
    const url = new URL(configured.trim())
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
    if (!(url.protocol === "https:" || (url.protocol === "http:" && local))
      || url.username || url.password || url.search || url.hash || url.pathname === "/") return null
    return url.href
  } catch {
    return null
  }
}
