import test from 'node:test'
import assert from 'node:assert/strict'
import { inflateSync } from 'node:zlib'
import { decode, encode } from 'fast-png'
import { fromImage, heightPNG, normalPNG, packImage, raw16, readHeight } from '../src/textures.js'

const samples = Float32Array.of(0, 0x1234 / 65535, 32768 / 65535, 1)

test('height PNG stores big-endian unsigned 16-bit samples, RAW stores little-endian', async () => {
  const png = heightPNG(samples, 2)
  assert.deepEqual([...png.slice(24, 26)], [16, 0])
  const idatLength = new DataView(png.buffer, png.byteOffset).getUint32(33)
  const pixels = inflateSync(png.slice(41, 41 + idatLength))
  assert.deepEqual([...pixels], [0, 0, 0, 0x12, 0x34, 0, 0x80, 0, 255, 255])
  assert.deepEqual([...raw16(samples)], [0, 0, 0x34, 0x12, 0, 0x80, 255, 255])
  for (const [file, name] of [
    [png, 'height.PNG'],
    [raw16(samples).buffer, 'r16'],
    [raw16(samples), '.raw'],
  ]) {
    const image = await readHeight(file, name)
    assert.deepEqual(image, packImage(samples, 2))
    assert.deepEqual(fromImage(image, 2), samples)
  }
})

test('full 16-bit range survives project serialization and PNG reload', async () => {
  const map = Float32Array.from({ length: 65536 }, (_, i) => i / 65535)
  const image = await readHeight(heightPNG(map, 256), 'png')
  assert.deepEqual(fromImage(JSON.parse(JSON.stringify(image)), 256), map)
})

test('normal map uses OpenGL axes and one-sided derivatives at edges', () => {
  const plane = Float32Array.from({ length: 9 }, (_, i) => ((i % 3) + Math.floor(i / 3)) / 4)
  const image = decode(normalPNG(plane, 3, 2))
  assert.equal(image.depth, 8)
  assert.equal(image.channels, 3)
  for (let i = 0; i < 27; i += 3) assert.deepEqual([...image.data.slice(i, i + 3)], [54, 201, 201])
  assert.deepEqual([...decode(normalPNG([0], 1)).data], [128, 128, 255])
})

test('non-square grayscale and RGBA PNGs use bilinear stretching and RGB luminance', async () => {
  const gray = encode({ width: 3, height: 2, data: Uint8Array.of(0, 0, 0, 255, 255, 255), channels: 1 })
  const image = await readHeight(gray, 'PNG')
  assert.equal(image.size, 3)
  const map = fromImage(image, 5)
  for (let i = 0; i < map.length; i++) assert.ok(Math.abs(map[i] - Math.floor(i / 5) / 4) < 0.00001)
  const rgba = encode({ width: 1, height: 1, channels: 4, data: Uint8Array.of(255, 0, 0, 0) })
  assert.ok(Math.abs(fromImage(await readHeight(rgba, 'png'), 1)[0] - 0.2126) < 0.00001)
  const indexed = encode({ width: 1, height: 1, channels: 1, data: Uint8Array.of(0), palette: [[0, 255, 0]] })
  assert.ok(Math.abs(fromImage(await readHeight(indexed, 'png'), 1)[0] - 0.7152) < 0.00001)
})

test('rejects invalid data, unsafe dimensions, partial RAW files and bad CRCs', async () => {
  const png = heightPNG(samples, 2)
  const bad = png.slice()
  bad[bad.length - 1] ^= 1
  await assert.rejects(readHeight(bad, 'png'), /PNG/)
  await assert.rejects(readHeight(png.slice(0, -12), 'png'), /PNG/)
  png[16] = 4
  await assert.rejects(readHeight(png, 'png'), /4096/)
  await assert.rejects(readHeight(new Uint8Array(6), 'raw'), /RAW/)
  assert.throws(() => fromImage({ size: 2, data: '%%%%' }, 2), /Повреждены/)
  assert.throws(() => fromImage({ size: 1, data: 'AABX' }, 2), /Повреждены/)
})

test('rejects oversized JPEG and WebP headers before invoking a browser decoder', async () => {
  const jpeg = Uint8Array.of(255, 216, 255, 224, 0, 2, 255, 192, 0, 17, 8, 0, 1, 16, 1)
  const webp = new Uint8Array(30)
  webp.set(new TextEncoder().encode('RIFF....WEBPVP8X'))
  webp[25] = 16
  await assert.rejects(readHeight(jpeg, 'jpg'), /4096/)
  await assert.rejects(readHeight(webp, 'webp'), /4096/)
})
