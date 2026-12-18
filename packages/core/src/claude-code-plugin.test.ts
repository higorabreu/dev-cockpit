import { execFileSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'

const repositoryRoot = join(import.meta.dirname, '..', '..', '..')
const pluginRoot = join(repositoryRoot, 'integrations', 'claude-code')

const readJson = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'))

function filesUnder(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name)
    return statSync(path).isDirectory() ? filesUnder(path) : [relative(pluginRoot, path)]
  })
}

const signalCommand = /^sh "\$\{CLAUDE_PLUGIN_ROOT\}\/bin\/signal" ([a-z-]+)$/

const hooksFileSchema = z.strictObject({
  hooks: z.record(
    z.string(),
    z.array(
      z.strictObject({
        matcher: z.string().optional(),
        hooks: z.array(
          z.strictObject({
            type: z.literal('command'),
            command: z.string().regex(signalCommand),
            async: z.literal(true),
          }),
        ),
      }),
    ),
  ),
})

const pluginManifestSchema = z.object({ name: z.string(), description: z.string() })

const marketplaceSchema = z.object({
  name: z.string(),
  owner: z.object({ name: z.string().min(1) }),
  plugins: z.array(z.object({ name: z.string(), source: z.string().startsWith('./') })),
})

describe('Claude Code plugin', () => {
  it('should map each hook to its attention state when reading hooks.json', () => {
    const file = hooksFileSchema.parse(readJson(join(pluginRoot, 'hooks', 'hooks.json')))

    const mapping = Object.entries(file.hooks).flatMap(([event, groups]) =>
      groups.flatMap((group) =>
        group.hooks.map((hook) => ({
          event,
          matcher: group.matcher ?? '*',
          state: hook.command.match(signalCommand)?.[1],
        })),
      ),
    )

    expect(mapping).toEqual([
      { event: 'SessionStart', matcher: 'startup|resume', state: 'your-turn' },
      { event: 'UserPromptSubmit', matcher: '*', state: 'working' },
      { event: 'PostToolUse', matcher: '*', state: 'working' },
      { event: 'PermissionRequest', matcher: '*', state: 'needs-you' },
      {
        event: 'Notification',
        matcher: 'permission_prompt|elicitation_dialog',
        state: 'needs-you',
      },
      { event: 'Notification', matcher: 'idle_prompt', state: 'your-turn' },
      { event: 'Stop', matcher: '*', state: 'your-turn' },
      // A subagent changes nothing of the agent's own state: the CLI reads which event it was
      { event: 'SubagentStart', matcher: '*', state: 'subagent' },
      { event: 'SubagentStop', matcher: '*', state: 'subagent' },
      { event: 'SessionEnd', matcher: '*', state: 'ended' },
    ])
  })

  it('should list the plugin under its own name when reading the marketplace manifest', () => {
    const marketplace = marketplaceSchema.parse(
      readJson(join(repositoryRoot, '.claude-plugin', 'marketplace.json')),
    )
    const plugin = pluginManifestSchema.parse(
      readJson(join(pluginRoot, '.claude-plugin', 'plugin.json')),
    )

    const entries = marketplace.plugins.map((entry) => ({
      name: entry.name,
      path: join(repositoryRoot, entry.source),
    }))

    expect(marketplace.name).toBe('dev-cockpit')
    expect(entries).toEqual([{ name: plugin.name, path: pluginRoot }])
    expect(plugin.name).toBe('dck')
  })

  it('should hold only the manifest, the hooks and the signal script when listing the plugin files', () => {
    const files = filesUnder(pluginRoot).map((path) => path.split(/[\\/]/).join('/'))

    expect(files.sort()).toEqual(['.claude-plugin/plugin.json', 'bin/signal', 'hooks/hooks.json'])
  })
})

describe('Claude Code plugin, signal script', () => {
  // A stand-in for the cockpit's CLI that writes down how it was called
  function fakeCli() {
    const folder = mkdtempSync(join(tmpdir(), 'dck-signal-'))
    const log = join(folder, 'calls')
    const cli = join(folder, 'cli')
    writeFileSync(
      cli,
      `#!/bin/sh\necho "$ELECTRON_RUN_AS_NODE $*" >> "${log}"\necho "$DCK_AGENT" >> "${log}.agent"\n`,
    )
    chmodSync(cli, 0o755)
    const calls = () => {
      try {
        return readFileSync(log, 'utf8').trimEnd().split('\n')
      } catch {
        // No file: the CLI was never called
        return []
      }
    }
    const agents = () => readFileSync(`${log}.agent`, 'utf8').trimEnd().split('\n')
    return { cli, calls, agents }
  }

  const signal = (state: string, env: Record<string, string>) =>
    execFileSync('sh', [join(pluginRoot, 'bin', 'signal'), state], {
      env: { PATH: '/usr/bin:/bin', ...env },
      encoding: 'utf8',
    })

  it("should run the cockpit's own CLI with the state when inside a cockpit terminal", () => {
    // Arrange
    const { cli, calls } = fakeCli()

    // Act
    const output = signal('needs-you', { DCK_PTY_ID: '3', DCK_NODE: cli, DCK_CLI: '/opt/dck.mjs' })

    // Assert
    expect(output).toBe('')
    expect(calls()).toEqual(['1 /opt/dck.mjs agent signal needs-you'])
  })

  it('should name Claude Code to the CLI when it signals, so the cockpit knows how to resume', () => {
    // Arrange
    const { cli, agents } = fakeCli()

    // Act
    signal('working', { DCK_PTY_ID: '3', DCK_NODE: cli, DCK_CLI: '/opt/dck.mjs' })

    // Assert
    expect(agents()).toEqual(['claude-code'])
  })

  it('should do nothing when the terminal is not a cockpit terminal', () => {
    // Arrange
    const { cli, calls } = fakeCli()

    // Act
    const output = signal('working', { DCK_NODE: cli, DCK_CLI: '/opt/dck.mjs' })

    // Assert
    expect(output).toBe('')
    expect(calls()).toEqual([])
  })

  it('should use dck on PATH when the terminal does not name the CLI', () => {
    // Arrange
    const { cli, calls } = fakeCli()
    const bin = mkdtempSync(join(tmpdir(), 'dck-bin-'))
    writeFileSync(join(bin, 'dck'), `#!/bin/sh\nexec "${cli}" "$@"\n`)
    chmodSync(join(bin, 'dck'), 0o755)

    // Act
    signal('your-turn', { DCK_PTY_ID: '3', PATH: `${bin}:/usr/bin:/bin` })

    // Assert
    expect(calls()).toEqual([' agent signal your-turn'])
  })
})
