import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import schema from '../../node_modules/onnxruntime-web/lib/onnxjs/ort-schema/protobuf/onnx.js'

const [output, ...files] = process.argv.slice(2)
assert.equal(files.length, 3, 'Usage: pack-photo.mjs output.onnx optical.onnx compressed.onnx original.onnx')
const { ModelProto, NodeProto } = schema.onnx
const models = await Promise.all(files.map(async f => ModelProto.decode(await readFile(f))))
const nodes = [], params = [], outputs = []
for (const [i, model] of models.entries()) {
  const { graph } = model
  assert.deepEqual(model.opsetImport, models[0].opsetImport)
  assert.deepEqual(graph.input.map(v => v.name), ['tiles'])
  assert.deepEqual(graph.output.map(v => v.name), ['probs'])
  // Mean would silently broadcast a single-class output across all 13 labels.
  for (const [port, width] of [[graph.input[0], 3072], [graph.output[0], 13]]) {
    const { elemType, shape } = port.type.tensorType
    const [batch, columns] = shape.dim
    assert.ok(elemType === 1 && shape.dim.length === 2 && batch.dimParam && Number(columns.dimValue) === width,
      `${files[i]} must declare ${port.name} as float32 [N, ${width}]`)
  }
  assert.equal(graph.valueInfo.length, 0)
  function prefix(name) {
    if (!name || name === 'tiles') return name
    if (i === 0 && name === 'probs') return 'lowResProbs'
    return 'reader' + i + '/' + name
  }
  for (const node of graph.node) {
    node.name = prefix(node.name)
    node.input = node.input.map(prefix)
    node.output = node.output.map(prefix)
    nodes.push(node)
  }
  for (const tensor of graph.initializer) {
    tensor.name = prefix(tensor.name)
    params.push(tensor)
  }
  outputs.push(prefix('probs'))
}
nodes.push(NodeProto.create({ opType: 'Mean', input: outputs, output: ['probs'] }))
const result = models[0]
result.graph.output.push({ ...result.graph.output[0], name: 'lowResProbs' })
Object.assign(result.graph, { name: 'BetterTile Photo', node: nodes, initializer: params })
assert.equal(ModelProto.verify(result), null)
await writeFile(output, ModelProto.encode(result).finish())
