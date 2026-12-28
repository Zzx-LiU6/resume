export const MAX_PHOTO_BYTES = 10 * 1024 * 1024
const MAX_PIXELS = 40_000_000
const MAX_EDGE = 1200
const KEEP_ORIGINAL_BYTES = 1024 * 1024
const JPEG_QUALITY = 0.88

type Mime = "image/jpeg" | "image/png" | "image/webp"
type Dimensions = { width: number; height: number }
type Metadata = Dimensions & { mime: Mime; alpha: boolean; end?: number }
type PhotoFailure = "read" | "size" | "pixels" | "format" | "animation" | "structure" | "decode" | "encode"

export class PhotoError extends Error {
  constructor(readonly reason: PhotoFailure) {
    super(reason)
  }
}

function matches(bytes: Uint8Array, offset: number, tag: string) {
  for (let index = 0; index < tag.length; index++) {
    if (bytes[offset + index] !== tag.charCodeAt(index)) return false
  }
  return true
}

function jpeg(bytes: Uint8Array, data: DataView): Dimensions & { end: number } {
  let dimensions: Dimensions | undefined
  let offset = 2
  let inScan = false
  let hasScan = false
  while (offset < bytes.length) {
    if (inScan) offset = bytes.indexOf(0xff, offset)
    if (offset < 0 || bytes[offset++] !== 0xff) break
    while (bytes[offset] === 0xff) offset++
    if (offset >= bytes.length) break
    const marker = bytes[offset++]
    // Length-delimited metadata may contain its own JPEG. In a scan, skip stuffed
    // bytes and restart markers so only the primary image's real EOI ends the file.
    if (inScan && (marker === 0 || (marker >= 0xd0 && marker <= 0xd7))) continue
    if (marker === 0x01) continue
    if (marker === 0xd9 && dimensions && hasScan) return { ...dimensions, end: offset }
    if (marker === 0 || (marker >= 0xd0 && marker <= 0xd9) || offset + 2 > bytes.length) break
    const length = data.getUint16(offset)
    if (length < 2 || offset + length > bytes.length) break
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
      if (length < 8 || dimensions) break
      dimensions = { height: data.getUint16(offset + 3), width: data.getUint16(offset + 5) }
    }
    inScan = marker === 0xda
    if (inScan && (!dimensions || length < 6)) break
    hasScan ||= inScan
    offset += length
  }
  throw new PhotoError("structure")
}

function png(bytes: Uint8Array, data: DataView): Metadata {
  if (bytes.length < 33 || data.getUint32(8) !== 13 || !matches(bytes, 12, "IHDR")) throw new PhotoError("structure")
  const width = data.getUint32(16)
  const height = data.getUint32(20)
  let alpha = [4, 6].includes(bytes[25])
  let hasImage = false
  let offset = 33
  while (offset + 12 <= bytes.length) {
    const length = data.getUint32(offset)
    const type = offset + 4
    offset += length + 12
    if (offset > bytes.length) break
    if (matches(bytes, type, "acTL") || matches(bytes, type, "fcTL") || matches(bytes, type, "fdAT")) {
      throw new PhotoError("animation")
    }
    if (matches(bytes, type, "tRNS")) alpha = true
    if (matches(bytes, type, "IDAT")) hasImage = true
    if (matches(bytes, type, "IEND")) {
      if (hasImage && length === 0 && offset === bytes.length) return { mime: "image/png", width, height, alpha }
      break
    }
  }
  throw new PhotoError("structure")
}

function webp(bytes: Uint8Array, data: DataView): Metadata {
  if (data.getUint32(4, true) + 8 !== bytes.length) throw new PhotoError("structure")
  let image: Dimensions | undefined
  let extended: Dimensions | undefined
  let alpha = false
  let offset = 12
  const size24 = (start: number) => 1 + bytes[start] + bytes[start + 1] * 256 + bytes[start + 2] * 65536
  while (offset + 8 <= bytes.length) {
    const type = offset
    const length = data.getUint32(offset + 4, true)
    const payload = offset + 8
    offset = payload + length + (length % 2)
    if (offset > bytes.length) throw new PhotoError("structure")
    if (matches(bytes, type, "ANIM") || matches(bytes, type, "ANMF")) throw new PhotoError("animation")
    if (matches(bytes, type, "VP8X") && length === 10) {
      if (bytes[payload] & 2) throw new PhotoError("animation")
      alpha ||= Boolean(bytes[payload] & 16)
      extended = { width: size24(payload + 4), height: size24(payload + 7) }
    }
    if (matches(bytes, type, "VP8 ") && length >= 10 && matches(bytes, payload + 3, "\x9d\x01\x2a")) {
      if (image) throw new PhotoError("structure")
      image = { width: data.getUint16(payload + 6, true) & 0x3fff, height: data.getUint16(payload + 8, true) & 0x3fff }
    }
    if (matches(bytes, type, "VP8L") && length >= 5 && bytes[payload] === 0x2f) {
      if (image) throw new PhotoError("structure")
      const bits = data.getUint32(payload + 1, true)
      image = { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 }
      alpha ||= Boolean(bits & (1 << 28))
    }
    if (matches(bytes, type, "ALPH")) alpha = true
  }
  if (!image || offset !== bytes.length || (extended && (extended.width !== image.width || extended.height !== image.height))) {
    throw new PhotoError("structure")
  }
  return { mime: "image/webp", ...image, alpha }
}

function metadata(buffer: ArrayBuffer): Metadata {
  const bytes = new Uint8Array(buffer)
  const data = new DataView(buffer)
  if (matches(bytes, 0, "\xff\xd8\xff")) return { mime: "image/jpeg", ...jpeg(bytes, data), alpha: false }
  if (matches(bytes, 0, "\x89PNG\r\n\x1a\n")) return png(bytes, data)
  if (matches(bytes, 0, "RIFF") && matches(bytes, 8, "WEBP")) return webp(bytes, data)
  throw new PhotoError("format")
}

function validateDimensions({ width, height }: Dimensions, invalid: "structure" | "decode") {
  if (!width || !height) throw new PhotoError(invalid)
  if (width * height > MAX_PIXELS) throw new PhotoError("pixels")
}

async function encode(image: ImageBitmap, possibleAlpha: boolean) {
  const ratio = Math.min(1, MAX_EDGE / Math.max(image.width, image.height))
  const canvas = document.createElement("canvas")
  canvas.width = Math.max(1, Math.round(image.width * ratio))
  canvas.height = Math.max(1, Math.round(image.height * ratio))
  try {
    const ctx = canvas.getContext("2d")
    if (!ctx) throw new PhotoError("encode")
    ctx.imageSmoothingQuality = "high"
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    const alpha = possibleAlpha && ctx.getImageData(0, 0, canvas.width, canvas.height).data
      .some((value, index) => index % 4 === 3 && value < 255)
    const type = alpha ? "image/png" : "image/jpeg"
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, JPEG_QUALITY))
    if (!blob?.size || blob.type !== type || blob.size > MAX_PHOTO_BYTES) throw new PhotoError("encode")
    return blob
  } catch {
    throw new PhotoError("encode")
  } finally {
    canvas.width = canvas.height = 0
  }
}

function dataUrl(blob: Blob, signal: AbortSignal) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    const abort = () => reader.abort()
    signal.addEventListener("abort", abort, { once: true })
    reader.onloadend = () => {
      signal.removeEventListener("abort", abort)
      if (signal.aborted) reject(signal.reason)
      else if (typeof reader.result === "string" && reader.result.startsWith(`data:${blob.type};base64,`)) resolve(reader.result)
      else reject(new PhotoError("encode"))
    }
    try {
      reader.readAsDataURL(blob)
    } catch {
      signal.removeEventListener("abort", abort)
      reject(new PhotoError("encode"))
    }
  })
}

export async function processResumePhoto(file: File, signal: AbortSignal) {
  if (file.size > MAX_PHOTO_BYTES) throw new PhotoError("size")
  let bytes: ArrayBuffer
  try {
    bytes = await file.arrayBuffer()
  } catch {
    signal.throwIfAborted()
    throw new PhotoError("read")
  }
  signal.throwIfAborted()
  const info = metadata(bytes)
  validateDimensions(info, "structure")
  // Use the detected type and retain only the complete JPEG image, without trailing data.
  const input = new Blob([new Uint8Array(bytes, 0, info.end ?? bytes.byteLength)], { type: info.mime })
  let image: ImageBitmap
  try {
    image = await createImageBitmap(input, { imageOrientation: "from-image" })
  } catch {
    signal.throwIfAborted()
    throw new PhotoError("decode")
  }
  let output: Blob
  try {
    signal.throwIfAborted()
    validateDimensions(image, "decode")
    const small = input.size <= KEEP_ORIGINAL_BYTES && Math.max(image.width, image.height) <= MAX_EDGE
    output = small ? input : await encode(image, info.alpha)
  } finally {
    image.close()
  }
  signal.throwIfAborted()
  return dataUrl(output, signal)
}
