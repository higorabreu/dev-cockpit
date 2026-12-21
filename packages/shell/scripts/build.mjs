import {
  cpSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { rebuild } from '@electron/rebuild'
import { build } from 'esbuild'
import { ensureSpawnHelperExecutable } from '../../adapters/node-pty/src/spawn-helper.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dist = join(root, 'dist')
const require = createRequire(import.meta.url)

rmSync(dist, { recursive: true, force: true })
mkdirSync(dist, { recursive: true })

const common = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  sourcemap: true,
  logLevel: 'info',
  external: ['electron', 'node-pty'],
  // Its UMD build loads its parts with a require the bundler cannot follow; the ESM build bundles whole
  alias: {
    'jsonc-parser': join(
      root,
      '..',
      'adapters',
      'jsonc',
      'node_modules',
      'jsonc-parser',
      'lib',
      'esm',
      'main.js',
    ),
  },
}
await build({
  ...common,
  entryPoints: [join(root, 'src/main.ts')],
  outfile: join(dist, 'main.cjs'),
})
await build({
  ...common,
  entryPoints: [join(root, 'src/preload.ts')],
  outfile: join(dist, 'preload.cjs'),
})
await build({
  ...common,
  entryPoints: [join(root, '..', 'daemon', 'src', 'main.ts')],
  outfile: join(dist, 'daemon.cjs'),
})
// The daemon starts it only for an installed extension with code (D112)
await build({
  ...common,
  entryPoints: [join(root, '..', 'extension-host', 'src', 'main.ts')],
  outfile: join(dist, 'extension-host.cjs'),
})

cpSync(join(root, '..', 'ui', 'dist'), join(dist, 'ui'), { recursive: true })
cpSync(join(root, 'assets'), join(dist, 'assets'), { recursive: true })
// Claude Code loads it from here in every cockpit terminal (D99), so it ships beside the app
cpSync(
  join(root, '..', '..', 'integrations', 'claude-code'),
  join(dist, 'integrations', 'claude-code'),
  {
    recursive: true,
  },
)

// Node's node-pty (used by tests) and Electron's have different ABIs: the shell's is a rebuilt copy
const source = realpathSync(dirname(require.resolve('node-pty/package.json')))
// node-pty's dependencies (like node-addon-api) sit next to it in the pnpm folder
for (const name of readdirSync(dirname(source))) {
  cpSync(join(dirname(source), name), join(dist, 'node_modules', name), {
    recursive: true,
    dereference: true,
  })
}
writeFileSync(
  join(dist, 'package.json'),
  JSON.stringify({ name: 'dck-shell-runtime', dependencies: { 'node-pty': '*' } }),
)
const electronVersion = JSON.parse(
  readFileSync(require.resolve('electron/package.json'), 'utf8'),
).version
await rebuild({ buildPath: dist, electronVersion, onlyModules: ['node-pty'], force: true })
await ensureSpawnHelperExecutable(join(dist, 'node_modules', 'node-pty'))
console.log(`shell built in ${dist} for Electron ${electronVersion}`)
