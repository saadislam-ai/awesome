// Smoke test of the ONNX models in public/models against manifest.json.
// Loads every model with onnxruntime-web (its Node.js WebAssembly build, no
// native binaries needed), checks input/output names and shapes against the
// manifest, and runs one inference on a real fixture image preprocessed with
// src/lib/preprocess.ts. Model files are found through the manifest "file"
// field (content-hashed names for trained models).
// Run: npm run smoke-ort [-- --models DIR] (default public/models).
// Output parity with Python is checked by tests/model-parity.mjs
// (npm run test:models). By Dr. Saad Islam.
import { readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as ort from 'onnxruntime-web'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const argv = process.argv.slice(2)
const modelsArg = argv.indexOf('--models')
const modelsDir = modelsArg >= 0 && argv[modelsArg + 1] ? resolve(argv[modelsArg + 1]) : join(root, 'public', 'models')
const manifest = JSON.parse(readFileSync(join(modelsDir, 'manifest.json'), 'utf8'))

ort.env.wasm.numThreads = 1
ort.env.logLevel = 'error'

let failures = 0
function check(cond, msg) {
  if (cond) console.log(`  ok   ${msg}`)
  else {
    failures++
    console.log(`  FAIL ${msg}`)
  }
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// Optional: real preprocessing through the TypeScript port (Node >= 22.18 strips types).
let preprocess = null
let loadFixture = null
try {
  ;({ preprocess } = await import('../src/lib/preprocess.ts'))
  const { PNG } = await import('pngjs')
  loadFixture = (name) => {
    const png = PNG.sync.read(readFileSync(join(root, 'tests', 'fixtures', name)))
    return { data: new Uint8ClampedArray(png.data), width: png.width, height: png.height }
  }
} catch (e) {
  console.log(`(TypeScript preprocessing unavailable in this Node version, using zero inputs: ${e.message})`)
}

function inputFor(pipeline, size) {
  if (preprocess && loadFixture) {
    const name = pipeline === 'oct' ? 'oct_kermany_test250_DME.png' : 'fundus_idrid_test39_grade2.png'
    const r = preprocess(loadFixture(name), pipeline, { size, normalization: manifest.normalization })
    return new ort.Tensor('float32', r.tensor, r.dims)
  }
  return new ort.Tensor('float32', new Float32Array(3 * size * size), [1, 3, size, size])
}

async function testModel(label, spec, expectedOutputs) {
  console.log(`\n${label}: ${spec.file}`)
  const path = join(modelsDir, spec.file)
  const size = statSync(path).size
  check(!spec.bytes || spec.bytes === size, `manifest bytes ${spec.bytes} == file size ${size}`)
  const session = await ort.InferenceSession.create(readFileSync(path), { executionProviders: ['wasm'] })
  check(same(session.inputNames, [spec.input]), `input names ${JSON.stringify(session.inputNames)}`)
  const outNames = Object.keys(expectedOutputs)
  check(
    outNames.every((n) => session.outputNames.includes(n)),
    `output names ${JSON.stringify(session.outputNames)} include ${JSON.stringify(outNames)}`,
  )
  const t0 = performance.now()
  const out = await session.run({ [spec.input]: inputFor(spec.pipeline, spec.size) })
  const ms = performance.now() - t0
  for (const [name, dims] of Object.entries(expectedOutputs)) {
    const t = out[name]
    check(!!t && same(t.dims.map(Number), dims), `output ${name} dims ${t ? JSON.stringify(t.dims) : 'missing'} == ${JSON.stringify(dims)}`)
    if (t) check(Array.from(t.data).every(Number.isFinite), `output ${name} values are finite`)
  }
  console.log(`  inference ${ms.toFixed(0)} ms (1 thread)`)
  await session.release()
  return out
}

console.log(`manifest version ${manifest.version}, stub ${manifest.stub}`)
await testModel('gate', manifest.gate, { [manifest.gate.output]: [1, manifest.gate.labels.length] })
for (const kind of ['fundus', 'oct']) {
  const spec = manifest.models[kind]
  const T = spec.tasks.length
  const outs = {
    [spec.outputs.logits]: [1, T],
    [spec.outputs.cam]: [1, T, spec.cam_size, spec.cam_size],
  }
  if (spec.outputs.grade) outs[spec.outputs.grade] = [1, spec.grade.labels.length]
  const keys = spec.tasks.map((t) => t.key)
  check(new Set(keys).size === keys.length, `${kind} task keys are unique`)
  check(keys.includes('abnormal'), `${kind} has an "abnormal" summary task`)
  await testModel(kind, spec, outs)
}

console.log(failures === 0 ? '\nAll ONNX smoke checks passed.' : `\n${failures} check(s) FAILED.`)
process.exit(failures === 0 ? 0 : 1)
