import { test } from 'node:test'
import assert from 'node:assert/strict'
import { curve } from '../src/curve.js'

const samples = Float32Array.from({ length: 9 }, (_, i) => i / 8)

function render(params, input = samples) {
  const before = input.slice()
  const out = new Float32Array(9).fill(NaN)
  assert.equal(curve(out, input, 3, params), out)
  assert.deepEqual(input, before)
  assert.ok(out.every((v) => v >= 0 && v <= 1))
  return out
}

test('linear ramp clips the tails and maps both output endpoints', () => {
  assert.deepEqual(render({}), samples)
  const result = render({ low: 0.25, high: 0.75, start: 0.125, end: 0.625, smooth: 0 })
  assert.deepEqual([...result], [0.125, 0.125, 0.125, 0.25, 0.375, 0.5, 0.625, 0.625, 0.625])
})

test('smooth interpolates between linear and cubic smoothstep', () => {
  const full = render({ smooth: 1 })
  const half = render({ smooth: 0.5 })
  assert.equal(full[2], 0.15625)
  assert.equal(full[6], 0.84375)
  assert.equal(half[2], 0.203125)
  assert.equal(half[6], 0.796875)
})

test('input and output spans may be reversed independently', () => {
  const descending = render({ low: 0.75, high: 0.25, smooth: 0.6 })
  assert.deepEqual(descending, render({ low: 0.25, high: 0.75, start: 1, end: 0, smooth: 0.6 }))
  assert.deepEqual(render({ low: 1, high: 0, start: 1, end: 0 }), samples)
  assert.deepEqual(render({ start: 0.5, end: 0.5 }), new Float32Array(9).fill(0.5))
})

test('coincident stops use a hard threshold including values rounded to Float32', () => {
  const input = samples.slice()
  input[5] = 0.7
  const result = render({ low: 0.7, high: 0.7, start: 1, end: 0, smooth: 1 }, input)
  assert.deepEqual([...result], [1, 1, 1, 1, 1, 0, 0, 0, 0])
})
