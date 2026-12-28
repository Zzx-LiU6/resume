import { PptxExportError } from "./errors"

const maxEncodedPhoto = 15 * 1024 * 1024

export function validatePhotoSource(source: string) {
  if (source.length > maxEncodedPhoto) throw new PptxExportError("PPTX_RESOURCE_LIMIT")
  // Only local raster data enters the detached preview. AVIF, GIF and WebP
  // are normalized by the browser to the visible frame before ZIP writing.
  if (!/^data:image\/(?:png|jpeg|jpg|gif|webp|avif|bmp|x-ms-bmp|x-icon|vnd\.microsoft\.icon);base64,[A-Za-z0-9+/]+={0,2}$/i.test(source)) {
    throw new PptxExportError("PPTX_PHOTO")
  }
}

function waitForPhoto(photo: HTMLImageElement, signal: AbortSignal) {
  if (photo.complete) return Promise.resolve()
  return new Promise<void>((resolve, reject) => {
    const loaded = () => finish(resolve)
    const failed = () => finish(() => reject(new PptxExportError("PPTX_PHOTO")))
    const aborted = () => finish(() => reject(signal.reason))
    function finish(settle: () => void) {
      photo.removeEventListener("load", loaded)
      photo.removeEventListener("error", failed)
      signal.removeEventListener("abort", aborted)
      settle()
    }
    photo.addEventListener("load", loaded, { once: true })
    photo.addEventListener("error", failed, { once: true })
    signal.addEventListener("abort", aborted, { once: true })
  })
}

export async function decodePhoto(photo: HTMLImageElement, signal: AbortSignal) {
  signal.throwIfAborted()
  const unload = () => photo.removeAttribute("src")
  signal.addEventListener("abort", unload, { once: true })
  try {
    await waitForPhoto(photo, signal)
    signal.throwIfAborted()
    if (!photo.naturalWidth || !photo.naturalHeight) throw new PptxExportError("PPTX_PHOTO")
    if (photo.naturalWidth * photo.naturalHeight > 40_000_000) {
      throw new PptxExportError("PPTX_RESOURCE_LIMIT")
    }
    await photo.decode().catch(() => {
      signal.throwIfAborted()
      throw new PptxExportError("PPTX_PHOTO")
    })
    signal.throwIfAborted()
  } finally {
    signal.removeEventListener("abort", unload)
  }
}

export function paintPhoto(photo: HTMLImageElement, width: number, height: number) {
  const style = getComputedStyle(photo)
  const canvas = document.createElement("canvas")
  canvas.width = Math.ceil(3 * width)
  canvas.height = Math.ceil(3 * height)
  const ctx = canvas.getContext("2d")
  if (!ctx || !width || !height) throw new PptxExportError("PPTX_PHOTO")
  const radius = parseFloat(style.borderRadius) || 0
  const border = parseFloat(style.borderTopWidth) || 0
  const innerWidth = width - border * 2
  const innerHeight = height - border * 2
  const scale = Math.max(innerWidth / photo.naturalWidth, innerHeight / photo.naturalHeight)
  const cropWidth = innerWidth / scale
  const cropHeight = innerHeight / scale

  try {
    ctx.scale(canvas.width / width, canvas.height / height)
    ctx.beginPath()
    ctx.roundRect(0, 0, width, height, radius)
    ctx.fillStyle = style.borderTopColor
    ctx.fill()
    ctx.beginPath()
    ctx.roundRect(border, border, innerWidth, innerHeight, Math.max(radius - border, 0))
    ctx.clip()
    ctx.clearRect(border, border, innerWidth, innerHeight)
    ctx.drawImage(photo, (photo.naturalWidth - cropWidth) / 2, (photo.naturalHeight - cropHeight) / 2,
      cropWidth, cropHeight, border, border, innerWidth, innerHeight)
    return canvas.toDataURL("image/png")
  } catch {
    throw new PptxExportError("PPTX_PHOTO")
  }
}

// The preview's static Lucide primitives are rendered as small local images.
export function paintIcon(icon: SVGElement) {
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = 72
  const ctx = canvas.getContext("2d")!
  ctx.scale(3, 3)
  ctx.strokeStyle = getComputedStyle(icon).color
  ctx.lineWidth = 2
  ctx.lineCap = "round"
  ctx.lineJoin = "round"
  for (const child of icon.children) {
    const n = (attribute: string) => Number(child.getAttribute(attribute))
    const path = new Path2D()
    switch (child.localName) {
      case "path":
        ctx.stroke(new Path2D(child.getAttribute("d") ?? ""))
        continue
      case "circle":
        path.arc(n("cx"), n("cy"), n("r"), 0, 2 * Math.PI)
        break
      case "line":
        path.moveTo(n("x1"), n("y1"))
        path.lineTo(n("x2"), n("y2"))
        break
      case "rect":
        path.roundRect(n("x"), n("y"), n("width"), n("height"), n("rx"))
        break
    }
    ctx.stroke(path)
  }
  return canvas.toDataURL("image/png")
}
