import test from 'node:test'
import assert from 'node:assert/strict'
import { landform, landformSpecs, landformInfo, landformLabels } from '../src/landforms.js'

const field = (n, sample) => Float32Array.from({ length: n * n }, (_, i) => sample(i % n, Math.floor(i / n)))
function run(type, input, params = {}, seed = 42) {
  const out = new Float32Array(input.length).fill(NaN)
  assert.equal(landform(type, out, input, Math.sqrt(input.length), params, seed), out)
  return out
}

for (const [type, spec] of Object.entries(landformSpecs)) {
  test(type + ' is deterministic, independent of input storage and bounded at both limits', () => {
    assert.equal(spec.category, 'Modifiers')
    assert.deepEqual(spec.inputs, ['Height', 'Mask'])
    assert.ok(landformInfo[type][0])
    assert.deepEqual(Object.keys(landformLabels[type]).sort(), Object.keys(spec.params).sort())
    const h = field(65, (x, z) => 0.5 + 0.47 * Math.sin(0.1 * x + 0.12 * z)),
      original = h.slice()
    const base = run(type, h)
    assert.deepEqual(run(type, h), base)
    assert.notDeepEqual(base, original)
    for (const limit of ['min', 'max', 'default']) {
      const p = Object.fromEntries(Object.entries(spec.params).map(([k, s]) => [k, s[limit]]))
      const out = run(type, h, p)
      assert.ok(out.every((v) => v >= 0 && v <= 1))
      if (limit === 'default') assert.deepEqual(out, base)
    }
    if (spec.params.offset) {
      assert.deepEqual(run(type, h, { offset: 3 }, 39), base)
      assert.notDeepEqual(run(type, h, { offset: 3 }), base)
    }
    assert.deepEqual(h, original)
    const inplace = h.slice()
    assert.deepEqual(landform(type, inplace, inplace, 65, {}, 42), base)
  })
}

test('dunes have a long stoss, steep slip face, specified spacing and wind orientation', () => {
  const n = 401,
    h = field(n, () => 0.2)
  const p = { spacing: 400, angle: 0, meander: 0, height: 28, asymmetry: 1 }
  const a = run('dunes', h, p),
    b = run('dunes', h, { ...p, angle: 90 })
  let rise = 0,
    fall = 0
  for (let x = 1; x < n; x++) {
    rise = Math.max(rise, a[x] - a[x - 1])
    fall = Math.max(fall, a[x - 1] - a[x])
    assert.ok(Math.abs(a[x] - b[x * n]) < 1e-6)
    if (x >= 40) assert.ok(Math.abs(a[x] - a[x - 40]) < 1e-6)
  }
  assert.ok(fall > 2 * rise && rise > 0)
  assert.ok(a.every((v, i) => v >= h[i] && v <= h[i] + 28 / 1200))
  assert.deepEqual(run('dunes', h, { height: 0 }), h)
})

test('basalt columns preserve the underlying gradient with planar caps, narrow joints and chipped rims', () => {
  const n = 145,
    h = field(n, (x) => 0.2 + (0.2 * x) / (n - 1))
  const p = { width: 230, height: 40, cracks: 0, chips: 0 }
  const cap = run('basalt', h, p)
  const flat = cap.reduce((count, v, i) => count + Number(i % n !== 0 && v === cap[i - 1]), 0)
  assert.ok(flat > cap.length * 0.65)
  assert.ok(new Set(cap).size > 60)
  assert.ok(cap[n - 1] - cap[0] > 0.13)
  const joints = run('basalt', h, { ...p, cracks: 26, gap: 36 })
  const chips = run('basalt', h, { ...p, cracks: 26, gap: 36, chips: 1 })
  const untouched = joints.reduce((count, v, i) => count + Number(v === cap[i]), 0)
  assert.ok(untouched > cap.length * 0.5 && untouched < cap.length * 0.95)
  assert.ok(joints.every((v, i) => v <= cap[i] && v >= cap[i] - 26 / 1200 - 1e-7))
  assert.ok(chips.every((v, i) => v <= joints[i]) && chips.some((v, i) => v < joints[i]))
  const plateau = field(n, () => 0.4)
  assert.deepEqual(run('basalt', plateau, { ...p, height: 0 }), plateau)
})

test('strata selectively erode exposed beds with unequal recession at the same elevation', () => {
  const n = 129,
    h = field(n, (x) => 0.1 + 0.75 * Math.max(0, Math.min(1, (x / (n - 1) - 0.35) / 0.3)))
  const p = { tilt: 6, angle: 90, thickness: 65, ledge: 20, weathering: 1 }
  const b = run('strata', h, p)
  assert.ok(b.every((v, i) => v <= h[i]))
  const losses = Array.from({ length: n }, (_, z) => {
    assert.equal(b[z * n], h[z * n])
    assert.equal(b[z * n + n - 1], h[z * n + n - 1])
    return 1200 * (h[z * n + 64] - b[z * n + 64])
  })
  assert.ok(Math.max(...losses) - Math.min(...losses) > 10)
  assert.deepEqual(run('strata', h, { weathering: 0 }), h)
})

test('beach follows the shoreline in metres, depositing transported material below water only', () => {
  const n = 201,
    h = field(n, (x) => x * 0.005)
  const p = { level: 600, slope: 4, width: 200, transport: 0 }
  const profile = run('beach', h, p)
  const bar = run('beach', h, { ...p, transport: 1 })
  const center = 100 * n + 100
  for (const x of [-2, 0, 2]) {
    const expected = 0.5 + (x * 20 * Math.tan((4 * Math.PI) / 180)) / 1200
    assert.ok(Math.abs(profile[center + x] - expected) < 1e-6)
  }
  assert.equal(profile[center + 12], h[center + 12])
  assert.equal(profile[center - 12], h[center - 12])
  assert.ok(bar[center - 5] > profile[center - 5])
  assert.ok(bar.every((v, i) => (h[i] >= 0.5 ? v === profile[i] : v >= profile[i] && v < 0.5)))
  assert.deepEqual(run('beach', h, { strength: 0 }), h)
  const dry = field(n, (x, z) => 0.65 + 0.1 * Math.sin(x + z))
  assert.deepEqual(run('beach', dry, p), dry)
})
