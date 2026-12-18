import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { agentEnvironment, cockpitCli } from './agent-environment.ts'

const cli = { node: '/opt/dev-cockpit/dev-cockpit', script: '/opt/dev-cockpit/resources/dck.mjs' }
const pluginDir = '/opt/dev-cockpit/resources/app/integrations/claude-code'

describe('agent environment', () => {
  it('should load the plugin and name the CLI when agents connect on their own', () => {
    const env = agentEnvironment({
      enabled: true,
      pluginDir,
      cli,
      inherited: undefined,
      delimiter: ':',
    })

    expect(env).toEqual({
      CLAUDE_CODE_PLUGIN_DIRS: pluginDir,
      DCK_NODE: cli.node,
      DCK_CLI: cli.script,
    })
  })

  it('should add nothing when the user turned it off', () => {
    const env = agentEnvironment({
      enabled: false,
      pluginDir,
      cli,
      inherited: '/home/ana/p',
      delimiter: ':',
    })

    expect(env).toEqual({})
  })

  it("should keep the user's own plugin folders first when they already set some", () => {
    const env = agentEnvironment({
      enabled: true,
      pluginDir,
      cli,
      inherited: '/home/ana/plugins/a:/home/ana/plugins/b',
      delimiter: ':',
    })

    expect(env.CLAUDE_CODE_PLUGIN_DIRS).toBe(`/home/ana/plugins/a:/home/ana/plugins/b:${pluginDir}`)
  })

  it('should not repeat the plugin folder when the variable already holds it', () => {
    const env = agentEnvironment({
      enabled: true,
      pluginDir,
      cli,
      inherited: pluginDir,
      delimiter: ':',
    })

    expect(env.CLAUDE_CODE_PLUGIN_DIRS).toBe(pluginDir)
  })

  it("should join the folders with the system's separator when it is not a colon", () => {
    const env = agentEnvironment({
      enabled: true,
      pluginDir: 'C:\\dck\\claude-code',
      cli,
      inherited: 'C:\\ana\\plugins',
      delimiter: ';',
    })

    expect(env.CLAUDE_CODE_PLUGIN_DIRS).toBe('C:\\ana\\plugins;C:\\dck\\claude-code')
  })
})

describe('cockpit CLI', () => {
  it("should run the bundled CLI with the app's own Electron when packaged", () => {
    const found = cockpitCli({
      packaged: true,
      execPath: '/opt/dev-cockpit/dev-cockpit',
      resourcesPath: '/opt/dev-cockpit/resources',
      repository: '/home/ana/dev-cockpit',
    })

    expect(found).toEqual({
      node: '/opt/dev-cockpit/dev-cockpit',
      script: join('/opt/dev-cockpit/resources', 'dck.mjs'),
    })
  })

  it("should run the repository's CLI with Node when started from the repository", () => {
    const found = cockpitCli({
      packaged: false,
      execPath: '/home/ana/dev-cockpit/node_modules/electron/dist/electron',
      resourcesPath: '/home/ana/dev-cockpit/node_modules/electron/dist/resources',
      repository: '/home/ana/dev-cockpit',
    })

    expect(found).toEqual({
      node: 'node',
      script: join('/home/ana/dev-cockpit', 'packages', 'cli', 'src', 'main.ts'),
    })
  })
})
