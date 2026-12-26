// Heights are fractions of a 1200 m vertical range. Discharge is measured in
// rain-weighted cells, so a source threshold is a fraction of the whole tile.
const defaults = { rainfall: 1, threshold: 0.45, width: 1, depth: 1, lakeLevel: 1, lakeMin: 4 }
const clamp = (x, a, b) => Math.min(b, Math.max(a, x))
const outlet = 8
const unknown = 9

// Priority flood from the open boundary. The first path into a depression
// gives its lowest spill elevation. All cells below one spill are visited
// with a FIFO, sharing the topological order array with the dry terrain.
function drainage(h, n, seed, offsets, receiver, filled, order, heap, ocean, sinks = null) {
  let count = 0
  function push(index, level) {
    let hole = count++
    while (hole > 0) {
      const parent = (hole - 1) >> 1
      if (filled[heap[parent]] <= level) break
      heap[hole] = heap[parent]
      hole = parent
    }
    heap[hole] = index
    filled[index] = level
  }
  function pop() {
    const root = heap[0]
    const last = heap[--count]
    let hole = 0
    while (2 * hole + 1 < count) {
      let child = 2 * hole + 1
      if (child + 1 < count && filled[heap[child + 1]] < filled[heap[child]]) child++
      if (filled[last] <= filled[heap[child]]) break
      heap[hole] = heap[child]
      hole = child
    }
    heap[hole] = last
    return root
  }
  function edge(i) {
    receiver[i] = outlet
    push(i, h[i])
  }
  receiver.fill(unknown)
  for (let i = 0; i < n; i++) {
    edge(i)
    edge(h.length - n + i)
    if (i && i < n - 1) {
      edge(i * n)
      edge(i * n + n - 1)
    }
  }
  // An existing ocean is also an open boundary, even away from the tile rim.
  // Interior seafloor elevations must never become inland reservoir candidates.
  let end = 0
  if (ocean) {
    for (let i = 0; i < h.length; i++) {
      if (!ocean[i] || receiver[i] !== unknown) continue
      // Only the coastline participates in routing. Offshore cells can
      // skip the ordered heap entirely, especially useful on island maps.
      let k = 0
      while (k < 8 && ocean[i + offsets[k]]) k++
      if (k < 8) edge(i)
      else {
        receiver[i] = outlet
        filled[i] = h[i]
        order[end++] = i
      }
    }
  }
  // Below the sill, lakes are terminal sinks. A second flood seeded at
  // their waterlines drains exposed shores inward, not uphill to the sill.
  if (sinks)
    for (let i = 0; i < h.length; i++) {
      if (receiver[i] === unknown && sinks[i] > 0 && sinks[i] < filled[i]) {
        receiver[i] = outlet
        push(i, sinks[i])
      }
    }

  let start = end
  while (count) {
    // Equal-height outlets advance together, so the first heap entry cannot
    // monopolize the drainage of an entire floodplain or ocean fringe.
    const front = filled[heap[0]]
    do order[end++] = pop()
    while (count && filled[heap[0]] === front)
    while (start < end) {
      const i = order[start++]
      const level = filled[i]
      const boundary = receiver[i] === outlet
      const x = i % n
      let best = 0
      for (let k = 0; k < 8; k++) {
        const j = i + offsets[k]
        if (boundary && (j < 0 || j >= h.length || Math.abs((j % n) - x) > 1)) continue
        if (receiver[j] === unknown) {
          receiver[j] = k ^ 1
          if (h[j] <= level) {
            filled[j] = level
            order[end++] = j
          } else push(j, h[j])
        } else if (!boundary && filled[j] < level) {
          // A stochastic steepest-descent preference reduces grid-aligned
          // parallel channels. A tie on a flat keeps the FIFO predecessor.
          // Key the preference locally: reshaping a distant catchment must
          // not change this branch by advancing a global random sequence.
          const hash = Math.imul(i, 0x85ebca6b) ^ Math.imul(k, 0x9e3779b9) ^ seed
          const state = Math.imul(hash ^ (hash >>> 16), 0x7feb352d)
          const grade = (level - filled[j]) * (k < 4 ? 1 : Math.SQRT1_2)
          const score = grade * (1 + state * 1.65e-10)
          if (score > best) {
            best = score
            receiver[i] = k
          }
        }
      }
    }
  }
}

function runoff(order, receiver, offsets, rainfall, mask, q) {
  if (!mask) q.fill(rainfall)
  else for (let i = 0; i < q.length; i++) q[i] = rainfall * clamp(mask[i], 0, 1)
  for (let k = order.length - 1; k >= 0; k--) {
    const i = order[k]
    if (receiver[i] !== outlet) q[i + offsets[receiver[i]]] += q[i]
  }
}

// Resolve a connected depression as one reservoir. The rain captured by
// its catchment and an optional seasonal drawdown set one horizontal plane.
function reservoirs(h, filled, receiver, offsets, q, p, queue, stage, dry = false) {
  const minCells = p.lakeMin > 0 ? Math.max(3, h.length * 0.00005) : 1
  let retained = false
  for (let i = 0; i < h.length; i++) {
    if (filled[i] <= h[i] || stage[i] !== 0) continue
    const spill = filled[i]
    let floor = h[i]
    let incoming = 0
    let end = 1
    queue[0] = i
    stage[i] = -1
    for (let a = 0; a < end; a++) {
      const u = queue[a]
      floor = Math.min(floor, h[u])
      const downstream = u + offsets[receiver[u]]
      if (h[downstream] >= spill || filled[downstream] !== spill) incoming += q[u]
      // Flooded cells are always interior since edges are free outlets.
      for (let k = 0; k < 8; k++) {
        const v = u + offsets[k]
        if (!stage[v] && filled[v] === spill && h[v] < spill) {
          queue[end++] = v
          stage[v] = -1
        }
      }
    }
    if (end < minCells || (spill - floor) * 1200 < p.lakeMin || !incoming) continue
    // A river-only graph has no standing water to bring a deep basin to
    // its sill. Seed the second pass at its bottom and stop there instead.
    if (dry) {
      for (let a = 0; a < end; a++) {
        const u = queue[a]
        if (h[u] === floor) stage[u] = Math.max(1e-12, floor)
      }
      retained = true
      continue
    }
    const fraction = p.lakeLevel * Math.sqrt(Math.min(1, incoming / end))
    const level = floor + fraction * (spill - floor)
    for (let a = 0; a < end; a++) {
      const u = queue[a]
      if (h[u] < level) stage[u] = level
      if (stage[u] > 0 && stage[u] < spill) retained = true
    }
  }
  return retained
}

function channels(h, n, p, offsets, receiver, bed, q, rivers, lakes, stage) {
  const source = h.length * p.threshold * 0.01
  const pixelScale = (n / 512) * p.width
  const near = new Float64Array(3),
    far = new Float64Array(3)

  // Smooth the centreline through the dominant tributary. At a confluence
  // every incoming segment converges on exactly the same subpixel position.
  function point(i, point) {
    let up = i
    let best = 0
    if (receiver[i] !== outlet) {
      for (let k = 0; k < 8; k++) {
        const j = i + offsets[k]
        if (receiver[j] === (k ^ 1) && q[j] > best) {
          up = j
          best = q[j]
        }
      }
    }
    const down = receiver[i] === outlet ? i : i + offsets[receiver[i]]
    point[0] = 0.5 * (i % n) + 0.25 * ((up % n) + (down % n))
    point[1] = 0.5 * ((i / n) | 0) + 0.25 * (((up / n) | 0) + ((down / n) | 0))
    point[2] = lakes[i] ? stage[i] : h[i] * 0.75 + 0.125 * (h[up] + h[down])
  }

  for (let i = 0; i < h.length; i++) {
    if (q[i] < source || receiver[i] === outlet) continue
    const j = i + offsets[receiver[i]]
    if ((lakes[i] && lakes[j]) || (!h[i] && !h[j])) continue
    point(i, near)
    point(j, far)
    const dx = far[0] - near[0],
      dy = far[1] - near[1]
    const inv = 1 / Math.max(1e-8, dx * dx + dy * dy)
    const discharge = q[i] / (h.length * 0.02)
    const radius = pixelScale * (0.36 + 0.57 * discharge ** 0.45)
    const cut = p.depth * (0.00135 + 0.0034 * discharge ** 0.38)
    const bank = 2 * radius + 0.7
    const alpha = clamp((q[i] / source - 0.9) * 2.5, 0, 1)
    const x0 = Math.max(0, Math.ceil(Math.min(near[0], far[0]) - bank))
    const x1 = Math.min(n - 1, Math.floor(Math.max(near[0], far[0]) + bank))
    const y0 = Math.max(0, Math.ceil(Math.min(near[1], far[1]) - bank))
    const y1 = Math.min(n - 1, Math.floor(Math.max(near[1], far[1]) + bank))
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const k = y * n + x
        if (lakes[k]) continue
        const px = x - near[0],
          py = y - near[1]
        const t = clamp((px * dx + py * dy) * inv, 0, 1)
        const dist = Math.sqrt((px - t * dx) ** 2 + (py - t * dy) ** 2)
        if (dist >= bank) continue
        const water = near[2] + t * (far[2] - near[2]) - 0.28 * cut
        // Smooth a channel into both banks while limiting incision on cliffs.
        const delta = clamp(h[k] - water, -0.5 * cut, 1.35 * cut)
        const profile = Math.max(0, 1 - (dist / (radius + 0.4)) ** 2)
        const incision = (delta + cut * 0.72 * profile) * Math.min(1, (bank - dist) / (radius + 0.35))
        bed[k] = Math.max(0, Math.min(bed[k], h[k] - alpha * incision))
        const coverage = alpha * clamp(radius + 0.56 - dist, 0, 1)
        if (coverage > rivers[k]) {
          rivers[k] = coverage
          stage[k] = Math.max(0, h[k] - alpha * delta)
        }
      }
    }
  }
}

function simulate(height, size, params, seed, rainfallMask, source, makeRivers, makeLakes) {
  const ocean = source?.ocean
  if (
    !Number.isInteger(size) ||
    size < 2 ||
    height.length !== size * size ||
    [rainfallMask, source?.depth, source?.rivers, source?.lakes, source?.flow, ocean].some(
      (map) => map && map.length !== height.length,
    )
  )
    throw new Error('Invalid hydrology dimensions')
  const p = { ...defaults, ...params }
  const n = height.length
  const bed = new Float32Array(n)
  const rivers = new Float32Array(n)
  const lakes = new Float32Array(n)
  const depth = new Float32Array(n)
  const flow = new Float32Array(n)
  const result = { bed, depth }
  if (ocean) result.ocean = ocean
  if (makeRivers) {
    result.rivers = rivers
    result.flow = flow
  } else {
    if (source?.rivers) result.rivers = rivers
    if (source?.flow) result.flow = source.flow
  }
  if (makeLakes) result.lakes = lakes
  else if (source?.lakes) result.lakes = source.lakes
  let variation = false
  for (let i = 1; i < n; i++)
    if (height[i] !== height[0]) {
      variation = true
      break
    }
  if (!p.rainfall || !variation || (!makeRivers && !p.lakeLevel)) {
    bed.set(height)
    for (const key of ['rivers', 'lakes', 'depth', 'flow']) if (source?.[key]) result[key] = source[key]
    return result
  }

  // Reuse the output buffers during routing. At 4K the receiver takes just
  // one additional byte per cell. No working arrays survive the calculation.
  const offsets = [-1, 1, -size, size, -size - 1, size + 1, -size + 1, size - 1]
  const receiver = new Uint8Array(n)
  const queue = new Int32Array(bed.buffer)
  const order = new Int32Array(lakes.buffer)
  drainage(height, size, seed, offsets, receiver, depth, order, queue, ocean)
  runoff(order, receiver, offsets, p.rainfall, rainfallMask, flow)
  let retained = false
  if (makeLakes && p.lakeLevel)
    retained = reservoirs(height, depth, receiver, offsets, flow, p, queue, rivers)
  if (!makeLakes && !source?.lakes?.some(Boolean))
    retained = reservoirs(height, depth, receiver, offsets, flow, defaults, queue, rivers, true)
  if (makeRivers && source?.lakes && source.depth) {
    for (let i = 0; i < n; i++) {
      if (!source.lakes[i]) continue
      // Round-off from subtracting the lake bottom must not close a full spillway.
      const stage = height[i] + source.depth[i]
      if (stage < depth[i] - 1e-6) {
        rivers[i] = stage
        retained = true
      }
    }
  }
  if (makeRivers && retained) {
    drainage(height, size, seed, offsets, receiver, depth, order, queue, ocean, rivers)
    runoff(order, receiver, offsets, p.rainfall, rainfallMask, flow)
  }
  bed.set(height)
  if (!makeRivers) {
    // A lake fills the existing bed, including any earlier river cuts. Its
    // level supersedes the river surface only in the newly submerged area.
    for (let i = 0; i < n; i++) {
      const wet = !ocean?.[i] && rivers[i] > 0
      lakes[i] = wet ? 1 : (source?.lakes?.[i] ?? 0)
      depth[i] = wet ? Math.max(0, rivers[i] - height[i]) : (source?.depth?.[i] ?? 0)
      if (source?.rivers) rivers[i] = wet || ocean?.[i] ? 0 : source.rivers[i]
    }
    return result
  }
  for (let i = 0; i < n; i++) {
    const water = ocean?.[i] || source?.lakes?.[i]
    depth[i] = water ? height[i] + (source?.depth?.[i] ?? 0) : makeLakes ? Math.max(0, rivers[i]) : 0
    // In river-only mode this scratch array holds all protected water cells.
    lakes[i] = water || depth[i] > 0 ? 1 : 0
    if (ocean?.[i]) flow[i] = 0
  }
  rivers.fill(0)
  channels(height, size, p, offsets, receiver, bed, flow, rivers, lakes, depth)
  let peak = 1
  for (let i = 0; i < n; i++) peak = Math.max(peak, flow[i])
  const norm = peak > 1 ? 1 / Math.log(peak) : 0
  for (let i = 0; i < n; i++) {
    depth[i] =
      ocean?.[i] || source?.lakes?.[i]
        ? (source?.depth?.[i] ?? 0)
        : Math.max(0, Math.min(1, depth[i]) - bed[i])
    flow[i] = Math.log(Math.max(1, flow[i])) * norm
    // Separate masked catchments may feed the same destination in succession.
    if (source?.rivers?.[i] && !lakes[i]) {
      rivers[i] = Math.max(rivers[i], source.rivers[i])
      depth[i] = Math.max(depth[i], height[i] + (source.depth?.[i] ?? 0) - bed[i])
    }
    if (source?.flow && !ocean?.[i]) flow[i] = Math.max(flow[i], source.flow[i])
  }
  return result
}

export function rivers(height, size, params = {}, seed = 0, rainfallMask = null, source = null) {
  return simulate(height, size, params, seed, rainfallMask, source, true, false)
}

export function lakes(height, size, params = {}, seed = 0, rainfallMask = null, source = null) {
  return simulate(height, size, params, seed, rainfallMask, source, false, true)
}

// Keep the original combined node for existing projects and MCP clients.
export function hydrology(height, size, params = {}, seed = 0, rainfallMask = null) {
  return simulate(height, size, params, seed, rainfallMask, null, true, true)
}
