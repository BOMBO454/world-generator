import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { specs } from '../src/engine.js'
import {
  evaluateLayers,
  makeNode,
  preset,
  presets,
  validate,
  withOptionalInputs,
  defaultPreset,
  projectLinkBytes,
} from '../src/graph.js'
import { heightPNG } from '../src/textures.js'
import { pack, unpack, removeNode, removeOutlet } from '../src/groups.js'

const server = new McpServer({ name: 'world-generator', version: '1.0.0' })
const outputDir = resolve(
  process.env.TERRAIN_OUTPUT_DIR || fileURLToPath(new URL('../outputs/', import.meta.url)),
)
let active = preset(defaultPreset)
const strokes = z
  .array(
    z.object({
      radius: z.number().min(0.002).max(0.25),
      hardness: z.number().min(0).max(1),
      opacity: z.number().min(0).max(1),
      erase: z.boolean(),
      points: z
        .array(z.number().min(0).max(1))
        .describe('Flat list of normalized x,y coordinates, origin top left.'),
    }),
  )
  .max(256)

const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)
const wire = z.string().regex(/^[A-Za-z0-9_-]{1,64}(:[A-Za-z0-9_-]{1,64})*$/)
const label = z.string().max(48)
const params = z.record(z.number().finite())
const project = z.object({
  version: z.literal(1),
  name: z.string(),
  seed: z.number().int().min(0).max(2147483647),
  output: id,
  view: z.object({ theme: z.number(), az: z.number(), el: z.number(), vertical: z.number() }).optional(),
  nodes: z.array(
    z.object({
      id,
      type: z.string(),
      label: label.optional(),
      x: z.number(),
      y: z.number(),
      inputs: z.array(wire.nullable()),
      params,
      // Members remain first-class nodes in the flat graph. The shared
      // validator checks ownership, ports, results and parameter bindings.
      members: z.array(id).optional(),
      result: id.optional(),
      outputName: label.optional(),
      outlets: z.array(z.object({ id: wire, name: label })).optional(),
      bindings: z.array(z.object({ name: z.string(), id, key: z.string() })).optional(),
      strokes: strokes.optional(),
      image: z.object({ size: z.number().int(), data: z.string() }).optional(),
    }),
  ),
})
const filename = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,64}$/)
  .refine((name) => !/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(name), 'Reserved filename')
  .describe('New file stem only, e.g. ridge-01. No paths, extensions or overwrites.')
const operations = z.discriminatedUnion('op', [
  z
    .object({
      op: z.literal('add'),
      id,
      type: z.string().describe('Primitive type. Use inlet with parent for a named group input.'),
      parent: id.optional(),
      label: label.optional(),
      x: z.number().optional(),
      y: z.number().optional(),
      params: params.optional(),
    })
    .strict(),
  z.object({ op: z.literal('update'), id, params: params.optional(), label: label.optional() }).strict(),
  z.object({ op: z.literal('paint'), id, strokes }).strict(),
  z
    .object({
      op: z.literal('connect'),
      from: wire.nullable().describe('Node ID, groupId:memberId for a named output, or null to unplug'),
      to: id,
      slot: z.number().int().nonnegative(),
    })
    .strict(),
  z.object({ op: z.literal('remove'), id }).strict(),
  z
    .object({ op: z.literal('pack'), members: z.array(id).min(1), result: id, label, parent: id.optional() })
    .strict(),
  z.object({ op: z.literal('unpack'), id }).strict(),
  z.object({ op: z.literal('outlet'), id, from: wire, name: label.nullable() }).strict(),
  z.object({ op: z.literal('output'), id }).strict(),
])

function reply(value) {
  return { content: [{ type: 'text', text: JSON.stringify(value) }] }
}

function inspect(graph) {
  validate(graph)
  // Embedded raster data remains in server memory and saved JSON, never in the prompt.
  return reply({
    ...graph,
    nodes: graph.nodes.map(({ image, ...node }) => (image ? { ...node, imageSize: image.size } : node)),
  })
}

function nodeById(graph, key) {
  const found = graph.nodes.find((n) => n.id === key)
  if (!found) throw new Error('Unknown node: ' + key)
  return found
}

function apply(graph, edit) {
  if (edit.op === 'pack') {
    pack(graph, edit.members, edit.result, edit.label, edit.parent)
    return
  }
  if (edit.op === 'unpack' || edit.op === 'outlet') {
    const g = nodeById(graph, edit.id)
    if (g.type !== 'group') throw Error('Expected a group')
    if (edit.op === 'unpack') unpack(graph, g)
    else if (edit.from === g.result) g.outputName = edit.name ?? 'Рельеф'
    else {
      g.outlets ??= []
      const port = g.outlets.find((o) => o.id === edit.from)
      if (edit.name === null) removeOutlet(graph, g, edit.from)
      else if (port) port.name = edit.name
      else g.outlets.push({ id: edit.from, name: edit.name })
    }
    return
  }
  if (edit.op === 'connect') {
    const target = nodeById(graph, edit.to)
    if (edit.from !== null) nodeById(graph, edit.from.split(':')[0])
    if (edit.slot >= target.inputs.length) throw new Error('No such input slot on ' + edit.to)
    target.inputs[edit.slot] = edit.from
    return
  }
  if (edit.op === 'add') {
    if (edit.type === 'group' || (edit.type === 'inlet' && !edit.parent)) {
      throw new Error('Use pack to group nodes. Provide parent to add an inlet.')
    }
    if (!Object.hasOwn(specs, edit.type)) throw new Error('Unknown node type: ' + edit.type)
    if (graph.nodes.some((n) => n.id === edit.id)) throw new Error('Duplicate id: ' + edit.id)
    const right = graph.nodes.reduce((x, n) => Math.max(x, n.x + 230), 0)
    const node = makeNode(edit.type, edit.x ?? right, edit.y ?? 0)
    node.id = edit.id
    if (edit.parent) {
      const g = nodeById(graph, edit.parent)
      if (g.type !== 'group') throw Error('Expected a group')
      g.members.push(node.id)
      if (node.type === 'inlet') g.inputs.push(null)
    }
    graph.nodes.push(node)
  }
  const node = nodeById(graph, edit.id)
  if (edit.op === 'update' && edit.params === undefined && edit.label === undefined) {
    throw new Error('Supply params or label for update.')
  }
  if (edit.label !== undefined) node.label = edit.label
  if (edit.op === 'paint') node.strokes = edit.strokes
  if (edit.op === 'output') graph.output = edit.id
  if (edit.op === 'remove') {
    node.inputs.fill(null)
    removeNode(graph, edit.id)
  }
  for (const [key, value] of Object.entries(edit.params ?? {})) {
    if (!Object.hasOwn(specs[node.type]?.params ?? {}, key)) throw new Error('Unknown parameter: ' + key)
    node.params[key] = value
  }
}

async function save(name, bytes) {
  const path = join(outputDir, name)
  await mkdir(outputDir, { recursive: true })
  await writeFile(path, bytes, { flag: 'wx' })
  return path
}

// Average blocks before taking derivatives to keep fine ridges legible at thumbnail size.
function preview(heights, size, mask = false) {
  const n = Math.min(256, size)
  const step = size / n
  const down = new Float32Array(n * n)
  const shaded = new Float32Array(n * n)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      down[Math.floor(y / step) * n + Math.floor(x / step)] += heights[y * size + x] / (step * step)
    }
  }
  if (mask) {
    let peak = 0
    for (const v of down) peak = Math.max(v, peak)
    if (peak > 0) for (let i = 0; i < down.length; i++) down[i] /= peak
    return { type: 'image', mimeType: 'image/png', data: Buffer.from(heightPNG(down, n)).toString('base64') }
  }
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = y * n + x
      const dx = (down[x < n - 1 ? i + 1 : i] - down[x ? i - 1 : i]) * n * 0.18
      const dy = (down[y < n - 1 ? i + n : i] - down[y ? i - n : i]) * n * 0.18
      const diffuse = Math.max(0, (0.6 * dx + 0.6 * dy + 0.53) / Math.hypot(dx, dy, 1))
      shaded[i] = 0.08 + 0.34 * down[i] + 0.58 * diffuse
    }
  }
  return { type: 'image', mimeType: 'image/png', data: Buffer.from(heightPNG(shaded, n)).toString('base64') }
}

server.registerTool(
  'terrain_catalog',
  {
    description:
      'List preset indices, node types, ordered inputs and numeric parameter ranges. Options use zero-based indices.',
    inputSchema: { type: z.string().optional().describe('Return only this type for a shorter response.') },
  },
  ({ type }) => {
    if (type !== undefined && !Object.hasOwn(specs, type)) throw new Error('Unknown node type: ' + type)
    return reply({
      presets: presets.map((p) => p.name),
      specs: type === undefined ? specs : { [type]: specs[type] },
    })
  },
)

server.registerTool(
  'terrain_open',
  {
    description: `Replace the in-memory graph with a preset (default ${defaultPreset}) or an entire web project JSON object. Groups reference members, result and bindings by node ID in the same flat nodes array. Unsaved edits are discarded.`,
    inputSchema: {
      index: z
        .number()
        .int()
        .min(0)
        .max(presets.length - 1)
        .optional(),
      project: project.optional(),
    },
  },
  ({ index, project }) => {
    if (index !== undefined && project) throw new Error('Supply either index or project.')
    const next = project ? withOptionalInputs(project) : preset(index ?? defaultPreset)
    const result = inspect(next)
    active = next
    return result
  },
)

server.registerTool(
  'terrain_inspect',
  {
    description:
      'Validate and show the active graph, or check a supplied project without activating it. Embedded images are summarized.',
    inputSchema: { project: project.optional() },
  },
  ({ project }) => inspect(project ?? active),
)

server.registerTool(
  'terrain_edit',
  {
    description:
      'Atomically edit the active graph. Use update with label to rename a node. Edit a group parameter via update on its binding id and key, not the group itself. Slots are zero-based. Use connect with from:null to unplug. Operation paint replaces all strokes on a paint node. If deleting the output, set a new output in the same batch.',
    inputSchema: {
      name: z.string().min(1).max(80).optional(),
      seed: project.shape.seed.optional(),
      edits: z.array(operations).max(128).optional(),
    },
  },
  ({ name, seed, edits }) => {
    const next = structuredClone(active)
    next.name = name ?? next.name
    next.seed = seed ?? next.seed
    for (const edit of edits ?? []) apply(next, edit)
    const result = inspect(next)
    active = next
    return result
  },
)

server.registerTool(
  'terrain_render',
  {
    description:
      'Render the active graph or one node. Returns a small shaded preview and normalized min/max. Set filename to also save the full 16-bit grayscale PNG heightmap.',
    inputSchema: {
      targetId: wire.optional(),
      field: z
        .enum(['bed', 'wear', 'deposits', 'flow', 'rivers', 'lakes', 'depth', 'sediment', 'ocean'])
        .optional()
        .describe(
          'bed by default. Use evolution for wear/deposits, sediment for thickness, rivers, lakes or ocean for water coverage and depth. For thickness and depth, 1 = 1200 metres.',
        ),
      filename: filename.optional(),
      size: z.union([z.literal(256), z.literal(512), z.literal(1024), z.literal(2048)]).optional(),
    },
  },
  async ({ targetId = active.output, field = 'bed', size = 512, filename }) => {
    nodeById(active, targetId.split(':')[0])
    const heights = evaluateLayers(active, size, targetId)[field]
    if (!heights) throw Error('Selected field is not available on this node.')
    let min = Infinity,
      max = -Infinity
    for (const h of heights) {
      if (h < min) min = h
      if (h > max) max = h
    }
    const path = filename && (await save(filename + '.png', heightPNG(heights, size)))
    const result = reply({ targetId, field, size, min, max, path })
    result.content.push(preview(heights, size, field !== 'bed'))
    return result
  },
)

server.registerTool(
  'terrain_save',
  {
    description:
      'Save the active graph to a new local JSON file. Also return a browser link embedding the graph for small projects without imported images.',
    inputSchema: { filename },
  },
  async ({ filename }) => {
    const json = JSON.stringify(active)
    let url
    if (!active.nodes.some((node) => node.image) && Buffer.byteLength(json) <= projectLinkBytes) {
      url = 'http://127.0.0.1:4183/#project=' + Buffer.from(json).toString('base64url')
    }
    return reply({ path: await save(filename + '.json', json), url })
  },
)

await server.connect(new StdioServerTransport())
