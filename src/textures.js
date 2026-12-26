import { convertIndexedToRgb, decode, encode } from 'fast-png'
import { Unzlib } from 'fflate'

const maxSide = 4096
const maxFile = 64 * 1024 * 1024

function checkSize(width, height = width) {
  if (![width, height].every((v) => Number.isInteger(v) && v > 0 && v <= maxSide)) {
    throw new Error('Допустимый размер текстуры от 1 до 4096 пикселей по каждой стороне.')
  }
}

function checkMap(map, size) {
  checkSize(size)
  if (map.length !== size * size) throw new Error('Размер карты не совпадает с разрешением.')
}

function quantize(h) {
  return Math.round(Math.max(0, Math.min(1, h)) * 65535)
}

export function heightPNG(map, size) {
  checkMap(map, size)
  const data = new Uint16Array(map.length)
  for (let i = 0; i < map.length; i++) data[i] = quantize(map[i])
  return encode({ width: size, height: size, depth: 16, channels: 1, data })
}

// Texture rows increase downwards. In OpenGL tangent space +Y points up the image.
export function normalPNG(map, size, scale = 0.3) {
  checkMap(map, size)
  const data = new Uint8Array(map.length * 3)
  const slope = scale * (size - 1)
  for (let y = 0; y < size; y++) {
    const top = y > 0 ? size : 0
    const bottom = y + 1 < size ? size : 0
    const sy = y > 0 && y + 1 < size ? slope / 2 : slope
    for (let x = 0; x < size; x++) {
      const i = y * size + x
      const left = x > 0 ? i - 1 : i
      const right = x + 1 < size ? i + 1 : i
      const nx = ((map[left] - map[right]) * slope) / Math.max(1, right - left)
      const ny = (map[i + bottom] - map[i - top]) * sy
      const nz = 127.5 / Math.sqrt(1 + nx * nx + ny * ny)
      data[i * 3] = Math.round(127.5 + nx * nz)
      data[i * 3 + 1] = Math.round(127.5 + ny * nz)
      data[i * 3 + 2] = Math.round(127.5 + nz)
    }
  }
  return encode({ width: size, height: size, depth: 8, channels: 3, data })
}

export function raw16(map) {
  const bytes = new Uint8Array(2 * map.length)
  for (let i = 0; i < map.length; i++) {
    const value = quantize(map[i])
    bytes[2 * i] = value & 255
    bytes[2 * i + 1] = value >> 8
  }
  return bytes
}

// Encode in multiples of three bytes to avoid padding between chunks.
function serialize(bytes, size) {
  const parts = []
  for (let i = 0; i < bytes.length; i += 24576) {
    parts.push(btoa(String.fromCharCode(...bytes.subarray(i, i + 24576))))
  }
  return { size, data: parts.join('') }
}

export function packImage(map, size) {
  checkMap(map, size)
  return serialize(raw16(map), size)
}

export function fromImage(image, size) {
  checkSize(size)
  checkSize(image?.size)
  const count = image.size ** 2
  const { data } = image
  const invalid = 'Повреждены данные текстуры в проекте.'
  if (typeof data !== 'string' || data.length !== Math.ceil((count * 2) / 3) * 4) {
    throw new Error(invalid)
  }
  const map = new Float32Array(count)
  let pos = 0
  for (let offset = 0; offset < data.length; offset += 32768) {
    let bytes
    try {
      bytes = atob(data.slice(offset, offset + 32768))
    } catch {
      throw new Error(invalid)
    }
    if (bytes.length % 2 !== 0) throw new Error(invalid)
    for (let i = 0; i < bytes.length; i += 2) {
      map[pos++] = (bytes.charCodeAt(i) + 256 * bytes.charCodeAt(i + 1)) / 65535
    }
  }
  if (pos !== map.length) throw new Error(invalid)
  return resize(map, image.size, image.size, size)
}

// Preserve the boundary samples so adjacent tiles keep matching edges.
function resize(source, width, height, size) {
  if (width === size && height === size) return source
  const output = new Float32Array(size * size)
  const steps = Math.max(1, size - 1)
  for (let y = 0; y < size; y++) {
    const v = (y * (height - 1)) / steps
    const a = Math.floor(v) * width
    const b = Math.min(a + width, (height - 1) * width)
    const fy = v - Math.floor(v)
    for (let x = 0; x < size; x++) {
      const u = (x * (width - 1)) / steps
      const l = Math.floor(u)
      const r = Math.min(l + 1, width - 1)
      const fx = u - l
      const top = source[a + l] * (1 - fx) + source[a + r] * fx
      const bottom = source[b + l] * (1 - fx) + source[b + r] * fx
      output[y * size + x] = top * (1 - fy) + bottom * fy
    }
  }
  return output
}

function toHeight({ width, height, data, depth, channels }) {
  const map = new Float32Array(width * height)
  const max = 2 ** depth - 1
  for (let i = 0, j = 0; i < map.length; i++, j += channels) {
    // Ignore alpha. Height values are data, so do not apply a gamma correction.
    const h = channels < 3 ? data[j] : 0.2126 * data[j] + 0.7152 * data[j + 1] + 0.0722 * data[j + 2]
    map[i] = h / max
  }
  const size = Math.max(width, height)
  return packImage(resize(map, width, height, size), size)
}

function readPng(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const invalid = 'Не удалось прочитать PNG. Проверьте целостность файла.'
  if (bytes.length < 33 || view.getUint32(12) !== 0x49484452) throw new Error(invalid)
  const width = view.getUint32(16)
  const height = view.getUint32(20)
  checkSize(width, height)
  if (![8, 16].includes(bytes[24]) && bytes[25] !== 3) {
    throw new Error('Для карты высот нужен PNG с глубиной 8 или 16 бит на канал.')
  }
  try {
    // Check decompressed size before the PNG decoder allocates its full buffer.
    // Skip ancillary chunks, including arbitrary compressed color profiles.
    const clean = new Uint8Array(bytes.length)
    clean.set(bytes.subarray(0, 33))
    if (view.getUint32(8) !== 13) throw new Error(invalid)
    let end = 33
    let remaining = 8 * width * height + 8 * height
    const stream = new Unzlib((part) => {
      remaining -= part.length
      if (remaining < 0) throw new Error(invalid)
    })
    for (let i = 33; i < bytes.length;) {
      const length = view.getUint32(i)
      const type = String.fromCharCode(...bytes.subarray(i + 4, i + 8))
      const next = i + 12 + length
      if (next > bytes.length) throw new Error(invalid)
      if (type === 'IDAT') {
        for (let j = i + 8; j < next - 4; j += 8192) {
          stream.push(bytes.subarray(j, Math.min(next - 4, j + 8192)))
        }
      } else if (type === 'PLTE') {
        if (length > 768) throw new Error(invalid)
      } else if (type !== 'IEND' && !(bytes[i + 4] & 32)) {
        throw new Error(invalid)
      }
      if (type === 'IDAT' || type === 'IEND' || type === 'PLTE') {
        clean.set(bytes.subarray(i, next), end)
        end += next - i
      }
      if (type === 'IEND') break
      i = next
    }
    stream.push(new Uint8Array(), true)
    const png = decode(clean.subarray(0, end), { checkCrc: true })
    if (bytes[25] === 3) {
      return toHeight({ width, height, data: convertIndexedToRgb(png), depth: 8, channels: 3 })
    }
    return toHeight(png)
  } catch {
    throw new Error(invalid)
  }
}

// Check dimensions before asking the browser to allocate the decoded bitmap.
function checkPhotoSize(bytes, ext) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (ext === 'webp') {
    if (bytes.length >= 30 && view.getUint32(0) === 0x52494646 && view.getUint32(8) === 0x57454250) {
      const kind = String.fromCharCode(...bytes.subarray(12, 16))
      if (kind === 'VP8 ') {
        return checkSize(view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff)
      }
      if (kind === 'VP8L') {
        const bits = view.getUint32(21, true)
        return checkSize((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1)
      }
      if (kind === 'VP8X') {
        const side = (i) => view.getUint16(i, true) + bytes[i + 2] * 65536 + 1
        return checkSize(side(24), side(27))
      }
    }
  } else if (bytes[0] === 255 && bytes[1] === 216) {
    // JPEG stores the dimensions in the first Start of Frame segment.
    for (let i = 2; i + 8 < bytes.length && bytes[i] === 255;) {
      while (bytes[i] === 255) i++
      const marker = bytes[i++]
      if (i + 7 > bytes.length || marker === 0xda || marker === 0xd9) break
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return checkSize(view.getUint16(i + 5), view.getUint16(i + 3))
      }
      const length = view.getUint16(i)
      if (length < 2) break
      i += length
    }
  }
  throw new Error('Не удалось прочитать размеры изображения. Проверьте формат файла.')
}

async function readPhoto(bytes, ext) {
  checkPhotoSize(bytes, ext)
  if (typeof createImageBitmap !== 'function') throw new Error('Импорт JPEG и WebP доступен в браузере.')
  const type = ext === 'webp' ? 'image/webp' : 'image/jpeg'
  let bitmap
  try {
    bitmap = await createImageBitmap(new Blob([bytes], { type }))
  } catch {
    throw new Error('Не удалось прочитать изображение. Проверьте формат и целостность файла.')
  }
  try {
    const { width, height } = bitmap
    checkSize(width, height)
    const canvas =
      typeof OffscreenCanvas === 'function'
        ? new OffscreenCanvas(width, height)
        : Object.assign(document.createElement('canvas'), { width, height })
    const ctx = canvas.getContext('2d')
    ctx.drawImage(bitmap, 0, 0)
    const { data } = ctx.getImageData(0, 0, width, height)
    return toHeight({ data, width, height, depth: 8, channels: 4 })
  } finally {
    bitmap.close()
  }
}

export async function readHeight(bytes, extension) {
  if (bytes instanceof ArrayBuffer) bytes = new Uint8Array(bytes)
  if (!(bytes instanceof Uint8Array) || !bytes.length) throw new Error('Пустой файл текстуры.')
  if (bytes.length > maxFile) throw new Error('Максимальный размер файла текстуры — 64 МБ.')
  const ext = extension.toLowerCase().split('.').pop()
  if (ext === 'png') return readPng(bytes)
  if (['jpg', 'jpeg', 'webp'].includes(ext)) return readPhoto(bytes, ext)
  if (ext === 'raw' || ext === 'r16') {
    const size = Math.sqrt(bytes.length / 2)
    if (!Number.isInteger(size))
      throw new Error('Нужна квадратная карта RAW/R16, 16 бит, little-endian, без заголовка.')
    checkSize(size)
    return serialize(bytes, size)
  }
  throw new Error('Поддерживаются PNG, JPEG, WebP и RAW/R16.')
}
