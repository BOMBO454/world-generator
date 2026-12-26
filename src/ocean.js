// Mean sea level is fixed in world units. The seed belongs to the terrain
// upstream; changing it here must not change the flood on the same input.
export function ocean(height, n, params = {}, seed = 0, source = null) {
  const count = n * n
  if (!Number.isInteger(n) || n < 1 || height.length !== count) throw Error('Invalid terrain size')
  const metres = Number.isFinite(params.level) ? params.level : 160
  const level = Math.fround(Math.min(1200, Math.max(0, metres)) / 1200)
  const sea = new Float32Array(count)
  const depth = new Float32Array(count)
  const result = { bed: height.slice(), ocean: sea, depth }

  // Incoming graph fields can be shared by several consumers. Copy water
  // channels before replacing their submerged portions at a river mouth.
  for (const key of ['rivers', 'lakes', 'flow']) {
    if (source?.[key]) result[key] = new Float32Array(source[key])
  }
  if (source?.depth) {
    depth.set(source.depth)
    if (source.ocean) {
      for (let i = 0; i < count; i++) if (source.ocean[i]) depth[i] = 0
    }
  }
  if (level === 0) return result

  const pending = new Uint32Array(count)
  let length = 0
  function admit(i) {
    if (sea[i] || height[i] >= level) return
    sea[i] = 1
    depth[i] = level - height[i]
    if (result.rivers) result.rivers[i] = 0
    if (result.lakes) result.lakes[i] = 0
    if (result.flow) result.flow[i] = 0
    pending[length++] = i
  }

  // All four edges are open. Cross faces only: a pair of dry cells touching
  // at a corner forms a barrier, even if the diagonal basin lies below sea level.
  for (let i = 0; i < n; i++) {
    admit(i)
    admit(count - n + i)
    admit(i * n)
    admit(i * n + n - 1)
  }
  while (length) {
    const i = pending[--length]
    const x = i % n
    if (x > 0) admit(i - 1)
    if (x < n - 1) admit(i + 1)
    if (i >= n) admit(i - n)
    if (i < count - n) admit(i + n)
  }
  return result
}
