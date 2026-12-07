// Model output parity: browser pipeline vs Python.
//
//   npm run test:models
//   node tests/model-parity.mjs [--models DIR] [--fixtures DIR] [--allow-stale]
//
// For every fixture image in tests/fixtures/expected.json that has "outputs"
// (written by training/make_parity_fixtures.py --models ONNX_DIR), runs the
// TypeScript preprocessing (src/lib/preprocess.ts) and onnxruntime-web (its
// Node.js WebAssembly build, the same engine as in the browser) for every
// model of the manifest, and compares each output element (gate logits,
// fundus logits and grade_logits, OCT logits; heatmaps are not compared)
// with the Python ONNX Runtime values within expected.output_tolerance
// (absolute). Model files are found through the manifest "file" field
// (content-hashed names). Prints the largest difference per model, plus the
// largest difference in calibrated probability, and exits 1 on any mismatch
// or any value that is not a finite number.
//
// Prints SKIPPED and exits 0 when the manifest is a stub (random demo
// models). With trained models, an expected.json without model outputs
// FAILS (the fixtures were not regenerated after make_manifest.py) unless
// --allow-stale is given.
//
// --models DIR    folder with manifest.json and the model files (default public/models)
// --fixtures DIR  folder with expected.json and the PNG fixtures (default tests/fixtures)
// --allow-stale   print SKIPPED instead of failing when expected.json has no model outputs
//
// By Dr. Saad Islam
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PNG } from 'pngjs'
import * as ort from 'onnxruntime-web'
import { preprocess } from '../src/lib/preprocess.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

function parseArgs(argv) {
  const opts = { models: join(root, 'public', 'models'), fixtures: join(root, 'tests', 'fixtures'), allowStale: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--help' || a === '-h') {
      console.log('Usage: node tests/model-parity.mjs [--models DIR] [--fixtures DIR] [--allow-stale]')
      process.exit(0)
    }
    if (a === '--allow-stale') {
      opts.allowStale = true
    } else if ((a === '--models' || a === '--fixtures') && argv[i + 1]) {
      opts[a.slice(2)] = resolve(argv[++i])
    } else {
      console.error(`Unknown or incomplete argument: ${a}`)
      process.exit(2)
    }
  }
  return opts
}

const opts = parseArgs(process.argv.slice(2))
const manifestPath = join(opts.models, 'manifest.json')
const expectedPath = join(opts.fixtures, 'expected.json')
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
const expected = JSON.parse(readFileSync(expectedPath, 'utf8'))

console.log(`manifest ${manifestPath}: version ${manifest.version}, stub ${manifest.stub}`)
console.log(`fixtures ${expectedPath}`)

const images = Object.entries(expected.images ?? {})
const withOutputs = images.filter(([, e]) => e && typeof e.outputs === 'object' && e.outputs !== null)

if (manifest.stub === true) {
  console.log('\nSKIPPED: the manifest is a stub (random demo models), there is nothing to compare.')
  process.exit(0)
}
if (withOutputs.length === 0) {
  const how =
    'expected.json has no model outputs. Generate them with\n' +
    '  python training/make_parity_fixtures.py --models ONNX_DIR web/tests/fixtures <real images>'
  if (opts.allowStale) {
    console.log(`\nSKIPPED (--allow-stale): ${how}`)
    process.exit(0)
  }
  console.log(`\nModel parity FAILED: the manifest has trained models but ${how}\n(--allow-stale skips this check)`)
  process.exit(1)
}

ort.env.wasm.numThreads = 1
ort.env.logLevel = 'error'

let failures = 0
function fail(msg) {
  failures++
  console.log(`  FAIL ${msg}`)
}

if (withOutputs.length !== images.length) {
  const missing = images.filter(([, e]) => !e?.outputs).map(([n]) => n)
  fail(`only ${withOutputs.length} of ${images.length} fixtures have model outputs (missing: ${missing.join(', ')}); regenerate expected.json with --models`)
}

// Real photos must match within output_tolerance (logits). Synthetic fixtures
// (random noise, flat colours) drive activations far outside the training
// range, where the WebAssembly and native kernels round differently, so they
// get synthetic_output_tolerance. Every fixture must also match within
// probability_tolerance after calibration, which is what decides the bands.
const tol = Number.isFinite(expected.output_tolerance) ? expected.output_tolerance : 2e-3
const synthTol = Number.isFinite(expected.synthetic_output_tolerance) ? expected.synthetic_output_tolerance : tol
const probTol = Number.isFinite(expected.probability_tolerance) ? expected.probability_tolerance : 5e-3
const tolOf = (entry) => (entry?.synthetic === true ? synthTol : tol)
console.log(
  `output tolerance ${tol} (real photos), ${synthTol} (synthetic), probability ${probTol}; ${withOutputs.length} fixture image(s)`,
)

function loadPng(name) {
  const png = PNG.sync.read(readFileSync(join(opts.fixtures, name)))
  return { data: new Uint8ClampedArray(png.data.buffer, png.data.byteOffset, png.data.length), width: png.width, height: png.height }
}

const sigmoid = (z) => (z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z)))

/** The models to compare, in manifest order: [kind, spec, output name -> expected length, tasks or null]. */
function modelPlan() {
  const plan = [['gate', manifest.gate, { [manifest.gate.output ?? 'logits']: manifest.gate.labels?.length }, null]]
  for (const kind of ['fundus', 'oct']) {
    const spec = manifest.models?.[kind]
    if (!spec) {
      fail(`manifest has no models.${kind}`)
      continue
    }
    const outs = { [spec.outputs?.logits ?? 'logits']: spec.tasks?.length }
    if (spec.outputs?.grade) outs[spec.outputs.grade] = spec.grade?.labels?.length
    plan.push([kind, spec, outs, spec.tasks ?? []])
  }
  return plan
}

const rgbaCache = new Map()
function fixtureImage(name) {
  if (!rgbaCache.has(name)) rgbaCache.set(name, loadPng(name))
  return rgbaCache.get(name)
}

for (const [kind, spec, outs, tasks] of modelPlan()) {
  const path = join(opts.models, spec.file)
  console.log(`\n${kind}: ${spec.file}`)
  if (!existsSync(path)) {
    fail(`model file ${path} (manifest "file") does not exist`)
    continue
  }
  const session = await ort.InferenceSession.create(readFileSync(path), { executionProviders: ['wasm'] })
  const failuresBefore = failures
  let maxDiff = 0
  let worst = ''
  let maxDp = 0
  let compared = 0
  for (const [name, entry] of withOutputs) {
    const exp = entry.outputs[kind]
    if (!exp) {
      fail(`${name}: expected.json has no outputs for the ${kind} model`)
      continue
    }
    const pre = preprocess(fixtureImage(name), spec.pipeline ?? kind, { size: spec.size, normalization: manifest.normalization })
    const result = await session.run({ [spec.input ?? 'input']: new ort.Tensor('float32', pre.tensor, pre.dims) })
    for (const [outName, wantLen] of Object.entries(outs)) {
      const want = exp[outName]
      const got = result[outName]
      if (!Array.isArray(want)) {
        fail(`${name}: expected.json has no "${outName}" for the ${kind} model`)
        continue
      }
      if (!got) {
        fail(`${name}: the ${kind} model has no output "${outName}"`)
        continue
      }
      const data = Array.from(got.data, Number)
      if (data.length !== want.length || (wantLen !== undefined && data.length !== wantLen)) {
        fail(
          `${name}: ${kind} ${outName} has ${data.length} values, expected.json ${want.length}, manifest ${wantLen}` +
            ' (were the fixtures made with these models?)',
        )
        continue
      }
      let outMax = 0
      let outIdx = -1
      let notFinite = 0
      for (let i = 0; i < data.length; i++) {
        compared++
        // A NaN or non-numeric value on either side is a failure of its own:
        // it must not be hidden by a later finite difference.
        const d = typeof want[i] === 'number' ? Math.abs(data[i] - want[i]) : Number.NaN
        if (!Number.isFinite(d)) {
          if (notFinite === 0) {
            fail(`${name}: ${kind} ${outName}[${i}] is not a finite number (js ${data[i]}, python ${JSON.stringify(want[i])})`)
            outIdx = i
          }
          notFinite++
          outMax = Infinity
          continue
        }
        if (d > outMax) {
          outMax = d
          outIdx = i
        }
      }
      if (notFinite > 1) fail(`${name}: ${kind} ${outName} has ${notFinite} values that are not finite numbers`)
      if (!(outMax <= maxDiff)) {
        maxDiff = outMax
        worst = `${name} ${outName}[${outIdx}] js ${data[outIdx]?.toFixed(6)} python ${want[outIdx]}`
      }
      const fixtureTol = tolOf(entry)
      if (notFinite === 0 && !(outMax <= fixtureTol)) {
        fail(`${name}: ${kind} ${outName} differs by ${outMax.toExponential(2)} at index ${outIdx} (tolerance ${fixtureTol})`)
      }
      // Calibrated probability difference (what decides the bands on the result screen).
      if (tasks && outName === (spec.outputs?.logits ?? 'logits')) {
        let fixtureDp = 0
        tasks.forEach((t, i) => {
          const a = t.calibration?.a ?? 1
          const b = t.calibration?.b ?? 0
          // Math.max keeps a NaN once it appears; a non-finite result fails below.
          fixtureDp = Math.max(fixtureDp, Math.abs(sigmoid(a * data[i] + b) - sigmoid(a * want[i] + b)))
        })
        if (!(fixtureDp <= probTol)) {
          fail(`${name}: ${kind} calibrated probability differs by ${fixtureDp.toExponential(2)} (tolerance ${probTol})`)
        }
        maxDp = Math.max(maxDp, fixtureDp)
      }
    }
  }
  await session.release()
  if (tasks && !Number.isFinite(maxDp)) fail(`${kind}: the calibrated probability difference is not a finite number (${maxDp})`)
  const pNote = tasks ? `, max probability difference ${maxDp.toExponential(2)}` : ''
  const status = failures === failuresBefore ? 'ok  ' : 'FAIL'
  console.log(`  ${status} max |js - python| = ${maxDiff.toExponential(2)} over ${compared} values${pNote}`)
  if (worst) console.log(`       largest at ${worst}`)
}

if (failures > 0) {
  console.log(
    `\nModel parity FAILED: ${failures} problem(s). If the models changed, regenerate the fixtures with\n` +
      '  python training/make_parity_fixtures.py --models ONNX_DIR web/tests/fixtures <real images>',
  )
  process.exit(1)
}
console.log('\nModel parity passed: the browser pipeline reproduces the Python outputs.')
