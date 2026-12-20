import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

const packagesRoot = join(import.meta.dirname, '..', '..')

function filesUnder(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name)
    if (name === 'node_modules' || name === 'dist') return []
    if (statSync(path).isDirectory()) return filesUnder(path)
    return path.endsWith('.ts') ? [path] : []
  })
}

const all = filesUnder(packagesRoot).map((path) => ({
  path: relative(packagesRoot, path),
  text: readFileSync(path, 'utf8'),
}))
const isTest = (path: string) => path.endsWith('.test.ts')
const sources = all.filter((file) => !isTest(file.path))
const tests = all.filter((file) => isTest(file.path))

const offenders = (
  files: readonly { path: string; text: string }[],
  pattern: RegExp,
  skip: (path: string) => boolean = () => false,
) => files.filter((file) => !skip(file.path) && pattern.test(file.text)).map((file) => file.path)

// Each test here is the checkable version of an AGENTS.md rule that was already broken or could be
describe('project conventions', () => {
  it('should return ErrorBody as the failure of every Result when listing the sources', () => {
    const found = offenders(sources, /Result<[^;]{0,200}?,\s*(ErrorCode|string|Error)\s*>/)

    expect(found).toEqual([])
  })

  it('should build the failure with errorBody when calling fail with an error code', () => {
    const found = offenders(all, /\bfail\(\s*['"`]DCK-/)

    expect(found).toEqual([])
  })

  it('should not silence an exception with an empty catch when listing all files', () => {
    const found = offenders(all, /catch\s*(\([^)]*\))?\s*\{\s*\}/)

    expect(found).toEqual([])
  })

  // zod validates at the edges (AGENTS.md), so it is the one package the core may import
  it('should keep the core free of every package but zod and of node modules when listing its sources', () => {
    const imported = (text: string) =>
      [...text.matchAll(/^\s*(?:import|export)\b[^'"]*?\bfrom\s+['"]([^'"]+)['"]/gm)].map(
        (match) => match[1] ?? '',
      )
    const found = sources
      .filter(
        (file) => file.path.startsWith('core/src/') && !file.path.startsWith('core/src/testing/'),
      )
      .filter((file) =>
        imported(file.text).some(
          (name) => !name.startsWith('.') && name !== 'zod' && name !== 'zod/mini',
        ),
      )
      .map((file) => file.path)

    expect(found).toEqual([])
  })

  it('should import only the core and the design system from the workspace when listing the ui sources', () => {
    const found = offenders(
      sources,
      /from\s+['"](@dck\/(?!core['"/]|design['"/])|node:)/,
      (path) => !path.startsWith('ui/src/'),
    )

    expect(found).toEqual([])
  })

  it('should touch the file system and processes only in adapters, platform folders and entry points when listing the sources', () => {
    const allowed = (path: string) =>
      path.startsWith('adapters/') ||
      path.includes('/platform/') ||
      path.endsWith('/src/main.ts') ||
      path.startsWith('install/') ||
      path.startsWith('core/src/testing/') ||
      path === 'design/src/build.ts'
    const system = /from\s+['"]node:(fs|fs\/promises|child_process|os)['"]/

    const found = offenders(sources, system, allowed)

    expect(found).toEqual([])
  })

  // D46: the daemon's secret store picks the system's store, shared with the window
  it('should branch on the operating system only in adapters, platform folders and entry points when listing the sources', () => {
    const found = offenders(
      sources,
      /process\.platform/,
      (path) =>
        path.startsWith('adapters/') ||
        path.includes('/platform/') ||
        path.endsWith('/src/main.ts') ||
        path.startsWith('install/') ||
        path === 'daemon/src/secret-store.ts',
    )

    expect(found).toEqual([])
  })

  // `@dck/core` declares `sideEffects: false`, so a bundler drops a module imported only for what it runs
  it('should import no core module only for its side effects when listing the core sources', () => {
    const found = offenders(sources, /^import\s+['"]/m, (path) => !path.startsWith('core/src/'))

    expect(found).toEqual([])
  })

  it('should keep adapters independent from each other when listing their sources', () => {
    const found = offenders(
      sources,
      /from\s+['"]@dck\/adapter-/,
      (path) => !path.startsWith('adapters/'),
    )

    expect(found).toEqual([])
  })

  // D46: the window shares the daemon's secret store chooser and nothing else of the daemon
  it('should import the daemon only through its secret-store subpath when listing the shell sources', () => {
    const found = offenders(
      sources,
      /from\s+['"]@dck\/daemon(?!\/secret-store['"])/,
      (path) => !path.startsWith('shell/'),
    )

    expect(found).toEqual([])
  })

  // D112: connector code runs only in the daemon; the window and `dck ext` read the declarations alone
  it('should import the connector registry only through its declarations when listing the window and dck ext sources', () => {
    const runsNoConnector = (path: string) => /^(shell\/src|cli\/src\/ext)\//.test(path)

    const found = offenders(
      sources,
      /from\s+['"]@dck\/connectors(?!\/declarations['"])/,
      (path) => !runsNoConnector(path),
    )

    expect(found).toEqual([])
  })

  // D112: an extension imports the API for its types alone, so the package has no code or dependency to load
  it('should import no module in the extension API when listing its sources', () => {
    const found = offenders(
      sources,
      /^\s*(?:import|export)\b[^;]*?\bfrom\s+['"]|\bimport\(|\brequire\(/m,
      (path) => !path.startsWith('extension-api/'),
    )

    expect(found).toEqual([])
  })

  // D109: a connector is wired once, in `@dck/connectors`; the processes derive everything from that list
  it('should name no built-in connector in the daemon, window, interface or CLI when listing their sources', () => {
    const connectorWiring = new RegExp(
      [
        // Their declarations, extensions and other constants from the core
        String.raw`\b(GITHUB|GITLAB|JIRA)_[A-Z_]+\b`,
        // Their clients from the adapters
        String.raw`\bcreate(GitHub|GitLab|Jira)Client\b`,
        // Their own rules from the core
        String.raw`\bparse(GitHub|Jira)\w*|\bjira[A-Z]\w*`,
        // A lookup by connector id
        String.raw`(['"\x60])(github|gitlab|jira)\4`,
      ].join('|'),
    )
    const wiring = (path: string) => /^(daemon|shell|ui|cli)\/src\//.test(path)

    const found = offenders(sources, connectorWiring, (path) => !wiring(path))

    expect(found).toEqual([])
  })

  it('should start every test title with should when listing the test files', () => {
    const titles = tests.flatMap((file) =>
      [...file.text.matchAll(/\b(?:it|test)(?:\.each\([^)]*\))?\(\s*(['"`])(.+?)\1/g)].map(
        (match) => ({ path: file.path, title: match[2] ?? '' }),
      ),
    )

    const wrong = titles.filter(({ title }) => !title.startsWith('should '))

    expect(wrong).toEqual([])
  })

  // Every team names its branches its own way, so no code may treat one name as the base
  it('should fade nothing with a partial opacity when reading the interface styles', () => {
    // Text and icons fade with a solid color token (accessibility rule); 0 and 1 only show and hide
    const styles = join(packagesRoot, 'ui', 'src', 'styles')
    const partial = readdirSync(styles)
      .filter((name) => name.endsWith('.css'))
      .filter((name) => /opacity:\s*0?\.\d/.test(readFileSync(join(styles, name), 'utf8')))

    expect(partial).toEqual([])
  })

  it('should name no branch in the code when listing the sources outside tests and catalogs', () => {
    // Not branch names: the page's `<main>` element and the `main` field of an extension's manifest
    const notBranches: Record<string, string> = {
      'ui/src/main.ts': "element('main')",
      'core/src/extensions/manifest.ts': "'run', 'main',",
    }
    const code = sources
      .filter((file) => /^(adapters\/[^/]+|[^/]+)\/src\//.test(file.path))
      .filter((file) => !file.path.includes('/i18n/'))
      .map((file) => ({
        path: file.path,
        text: file.text.replaceAll(notBranches[file.path] ?? '\0', ''),
      }))

    const found = offenders(code, /(['"`])(develop|main|master|trunk)\1/)

    expect(found).toEqual([])
  })
})

const repositoryRoot = join(packagesRoot, '..')
const commentedExtensions = ['.ts', '.tsx', '.mjs', '.cjs', '.js', '.css', '.sh', '.html', '.yml']

function commentedFilesUnder(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name)
    if (['node_modules', 'dist', 'release', 'local'].includes(name)) return []
    if (statSync(path).isDirectory()) return commentedFilesUnder(path)
    return commentedExtensions.some((extension) => path.endsWith(extension)) ? [path] : []
  })
}

// String literals go first, so test data may carry Portuguese; only what a comment says is checked
const withoutStrings = (line: string) => line.replace(/(['"`])(?:\\.|(?!\1).)*\1/g, "''")
const commentText = (line: string): string | undefined =>
  withoutStrings(line).match(/(?:^|\s)(?:\/\/+|\/\*+|\*|#|<!--)\s*(.*)$/)?.[1]

// Letters English never uses, or common words only Portuguese has, since many sentences carry no accent
const portuguese = new RegExp(
  '[ãõçáéíóúâêôà]|(?<![\\p{L}\\p{N}_./-])(' +
    [
      'não|também|para|que|uma|com|dos|das|isso|isto|quando|porque|segredos|de|da|em|um|ou',
      'ao|aos|pelo|pela|por|entre|desde|como|cada|ainda|sempre|nunca|depois|antes|aqui|esse',
      'essa|este|esta|seu|sua|deve|pode|tem|sem|mas|nome|novo|nova|estado|chave|pasta',
      'projeto|projetos|arquivo|lista|caminho|formato|esperado|roda|rola|barra|na|nas',
    ].join('|') +
    ')(?![\\p{L}\\p{N}_-])',
  'iu',
)
const isPortugueseComment = (line: string) => {
  const text = commentText(line)
  return text !== undefined && portuguese.test(text)
}
// The interface translation is the one place Portuguese belongs
const isCatalog = (path: string) => path.endsWith(join('core', 'src', 'i18n', 'pt-BR.ts'))

describe('project language', () => {
  it.each([
    ['// Busca de projetos: digitar filtra, setas escolhem', true],
    ['  readonly time: number // Segundos desde 1970', true],
    ['/* Pasta não encontrada */', true],
    ['# guarda a lista por caminho', true],
    ['<!-- Painel de projetos -->', true],
    ['// Keep the folder the user chose, as their own tools record it', false],
    ["expect(label).toBe('Escolher a pasta de projetos')", false],
    ["const cwd = '/Users/ana/ação com espaço' // a path with accents", false],
  ])(
    'should tell a Portuguese comment from Portuguese test data when reading %s',
    (line, flagged) => {
      expect(isPortugueseComment(line)).toBe(flagged)
    },
  )

  it('should keep every comment in English when listing the source and script files', () => {
    const files = [
      ...commentedFilesUnder(packagesRoot),
      ...commentedFilesUnder(join(repositoryRoot, 'scripts')),
      ...commentedFilesUnder(join(repositoryRoot, 'integrations')),
      ...commentedFilesUnder(join(repositoryRoot, '.github')),
      join(repositoryRoot, '.gitignore'),
    ].filter((path) => !isCatalog(path))

    const found = files.flatMap((path) =>
      readFileSync(path, 'utf8')
        .split('\n')
        .flatMap((line, index) =>
          isPortugueseComment(line) ? [`${relative(repositoryRoot, path)}:${index + 1}`] : [],
        ),
    )

    expect(found).toEqual([])
  })
})

function directoriesUnder(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name)
    if (name === 'node_modules' || name === 'dist' || !statSync(path).isDirectory()) return []
    return [path, ...directoriesUnder(path)]
  })
}

const MAX_SOURCES_PER_FOLDER = 12

// One file per port is the layout of the core's ports folder, so its size follows the number of ports
const exemptFromSize = (directory: string) =>
  directory === join(packagesRoot, 'core', 'src', 'ports')

describe('project structure', () => {
  it('should keep every source folder small when listing the files of every package', () => {
    const crowded = directoriesUnder(packagesRoot)
      .filter((directory) => !exemptFromSize(directory))
      .flatMap((directory) => {
        const sources = readdirSync(directory).filter(
          (file) => /\.tsx?$/.test(file) && !file.endsWith('.test.ts') && !file.endsWith('.d.ts'),
        )
        return sources.length > MAX_SOURCES_PER_FOLDER ? [relative(repositoryRoot, directory)] : []
      })

    expect(crowded).toEqual([])
  })

  it('should name every source file in lowercase kebab case when listing the packages', () => {
    const misnamed = [...all.map((file) => file.path), ...commentedFilesUnder(packagesRoot)]
      .map((path) => path.split(/[\\/]/).pop() ?? path)
      // pt-BR is a locale tag, so its catalog keeps the standard casing
      .filter((file) => file !== 'pt-BR.ts')
      .filter(
        (file) =>
          !/^[a-z0-9]+(-[a-z0-9]+)*(\.[a-z0-9]+)*\.(ts|tsx|css|mjs|cjs|js|sh|html|yml)$/.test(file),
      )

    expect([...new Set(misnamed)]).toEqual([])
  })
})

describe('agent instructions', () => {
  const rulesDirectory = join(repositoryRoot, '.claude', 'rules')
  const instructionFiles = [
    join(repositoryRoot, 'AGENTS.md'),
    join(repositoryRoot, 'CLAUDE.md'),
    ...readdirSync(rulesDirectory).map((file) => join(rulesDirectory, file)),
  ]

  // Longer instruction files cost context on every request and lower how well they are followed
  it('should keep every instruction file under 200 lines when listing them', () => {
    const long = instructionFiles.filter(
      (path) => readFileSync(path, 'utf8').split('\n').length > 200,
    )

    expect(long.map((path) => relative(repositoryRoot, path))).toEqual([])
  })

  it('should scope every area rule with a paths header when listing the rules', () => {
    const unscoped = readdirSync(rulesDirectory).filter(
      (file) => !readFileSync(join(rulesDirectory, file), 'utf8').startsWith('---\npaths:\n'),
    )

    expect(unscoped).toEqual([])
  })
})

describe('release', () => {
  const readJson = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'))
  const versionOf = (path: string) => (readJson(path) as { version?: string }).version
  // The extension API is versioned by its own contract: its major is the manifest's apiVersion (D112)
  const ownVersion = ['packages/extension-api/package.json']
  const manifests = directoriesUnder(packagesRoot)
    .filter((directory) => readdirSync(directory).includes('package.json'))
    .map((directory) => relative(repositoryRoot, join(directory, 'package.json')))
    .map((path) => path.split(sep).join('/'))
    .filter((path) => !ownVersion.includes(path))
  const config = readJson(join(repositoryRoot, 'release-please-config.json')) as {
    packages: Record<string, { 'extra-files'?: { path: string }[] }>
  }
  const bumped = (config.packages['.']?.['extra-files'] ?? []).map((file) => file.path)

  // release-please only bumps the files it is told about, so a package left out keeps an old version
  it('should list every workspace package in the extra files when reading the release config', () => {
    const missing = manifests.filter((path) => !bumped.includes(path))

    expect(missing).toEqual([])
  })

  it('should give every workspace package the root version when reading the manifests', () => {
    const rootVersion = versionOf(join(repositoryRoot, 'package.json'))

    const stale = manifests.filter((path) => versionOf(join(repositoryRoot, path)) !== rootVersion)

    expect(stale).toEqual([])
  })
})
