/**
 * Stage the demo pages for the end to end tests.
 *
 * The glimepiride example of the documentation is staged as well (`docs/examples/glimepiride`
 * and the bundle under `assets/`), since it is a page of static files which needs no endpoint:
 * `e2e/example.spec.ts` drives it where the service serves it.
 *
 * The staged directory has the layout of the repository (`demo/`, `dist/`, the
 * icons of `docs/images/brand/` and the reveal.js distribution under
 * `node_modules/`), so a page refers to its script and its icons as it does in
 * the repository, and it is what `python -m sbmlsim.serve
 * --static` mounts, which makes a page and the endpoint one origin and needs no
 * CORS. `demo/docs.md` is built to `docs.html` here by Zensical with the site
 * of `demo/zensical.toml`, so the page the tests drive is the one a
 * documentation site writes, with its theme, its palettes and its handling of
 * raw HTML. Zensical runs through `uvx` at the version sbmlsim builds its own
 * documentation with (`ZENSICAL`).
 */
import { spawnSync } from 'node:child_process'
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { createCompiler } from 'sbmlsim-core/compile'

import { ZENSICAL } from './zensical.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const site = join(root, '.site')

await rm(site, { recursive: true, force: true })
await mkdir(join(site, 'demo'), { recursive: true })
await cp(join(root, 'dist'), join(site, 'dist'), { recursive: true })
await cp(join(root, 'demo'), join(site, 'demo'), { recursive: true })
// the favicons and the app icons the demo pages and their manifest link
await cp(join(root, 'docs/images/brand'), join(site, 'docs/images/brand'), { recursive: true })
await cp(join(root, 'node_modules/reveal.js/dist'), join(site, 'node_modules/reveal.js/dist'), {
  recursive: true,
})
// the renderer of the figures of sbmlsim-core, which the pages of the map panels and of the
// population panel register, the latter with the summaries of a sample (`summary.mjs`), and the
// endpoint inside a page of sbmlsim-core (`panels.mjs`, its pool of workers and their engine),
// which answers the population of `demo/population-local.html` from its bundle: every module of
// the package, so a module which a release adds to the imports of one of them is staged with it,
// and the modules of the runtime the pages load
const core = join(root, 'node_modules/sbmlsim-core')
const modules = (await readdir(core)).filter((file) => file.endsWith('.mjs'))
for (const file of [
  ...modules,
  'runtime/plot.wasm',
  'runtime/engine.wasm',
  'runtime/mathlib.wasm',
]) {
  await cp(join(core, file), join(site, 'node_modules/sbmlsim-core', file), { recursive: true })
}

// the bundle of the population panel of the toy clearance of a dye of sbmlsim
// (`examples/panels/population.py`), which `demo/population-local.html` answers inside the page:
// exported by the service of the checkout of sbmlsim (`SBMLSIM_REPO`, as `scripts/e2e.mjs` and
// the endpoint of the tests read it) into `.site/population/`, and every model of it compiled by
// the compiler of the sbmlsim-core of this checkout (`compile.mjs`, the compiler of
// `sbmlsim-core compile`), whose engine runs it in the page
const repo = resolve(root, process.env.SBMLSIM_REPO ?? '../sbmlsim')
const exported = await mkdtemp(join(tmpdir(), 'sbmlsim-web-population-'))
try {
  const run = spawnSync(
    'uv',
    [
      'run',
      'python',
      '-m',
      'sbmlsim.serve',
      '--model',
      'population=examples.panels.population:PROJECT',
      '--export',
      exported,
    ],
    { cwd: repo, stdio: 'inherit' },
  )
  if (run.status !== 0) {
    throw new Error(`the export of the population failed with ${String(run.status ?? run.signal)}`)
  }
  await cp(join(exported, 'population'), join(site, 'population'), { recursive: true })
} finally {
  await rm(exported, { recursive: true, force: true })
}
const compiler = await createCompiler({
  compiler: await readFile(join(root, 'node_modules/sbmlsim-core/runtime/compiler.wasm')),
})
const models = join(site, 'population/models')
for (const key of await readdir(models)) {
  const { wasm, description } = compiler.compile(
    await readFile(join(models, key, 'model.xml'), 'utf8'),
  )
  await writeFile(join(models, key, 'model.wasm'), wasm)
  await writeFile(join(models, key, 'model.json'), `${JSON.stringify(description, null, 1)}\n`)
}

// the glimepiride example, the page of the documentation which is static files: the example
// itself and the bundle of this checkout, which its page loads as the pages of the site do
await mkdir(join(site, 'examples'), { recursive: true })
await cp(join(root, 'docs/examples/glimepiride'), join(site, 'examples/glimepiride'), {
  recursive: true,
})
await mkdir(join(site, 'assets/sbmlsim-web'), { recursive: true })
for (const file of ['sbmlsim-web.iife.js', 'sbmlsim-web.iife.js.map']) {
  await cp(join(root, 'dist', file), join(site, 'assets/sbmlsim-web', file))
}

// the site of the documentation page is built apart and laid over the demo
const build = await mkdtemp(join(tmpdir(), 'sbmlsim-web-docs-'))
try {
  await mkdir(join(build, 'docs'))
  await cp(join(root, 'demo/zensical.toml'), join(build, 'zensical.toml'))
  await cp(join(root, 'demo/docs.md'), join(build, 'docs/docs.md'))
  await cp(join(root, 'demo/docs.css'), join(build, 'docs/docs.css'))
  const built = spawnSync('uvx', ['--from', ZENSICAL, 'zensical', 'build'], {
    cwd: build,
    stdio: 'inherit',
  })
  if (built.status !== 0) {
    throw new Error(`zensical build failed with ${String(built.status ?? built.signal)}`)
  }
  await cp(join(build, 'site'), join(site, 'demo'), { recursive: true })
} finally {
  await rm(build, { recursive: true, force: true })
}
