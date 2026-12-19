import { join } from 'node:path'

// How the plugin's hooks run the cockpit's own CLI: a Node-capable program and the CLI's script
export interface CockpitCli {
  readonly node: string
  readonly script: string
}

export interface AgentEnvironmentOptions {
  readonly enabled: boolean
  readonly pluginDir: string
  readonly cli: CockpitCli
  // CLAUDE_CODE_PLUGIN_DIRS as the user already set it, kept in front of the cockpit's
  readonly inherited: string | undefined
  readonly delimiter: string
}

// What a cockpit terminal adds to its environment so Claude Code loads the dck plugin by itself (D99)
export function agentEnvironment(options: AgentEnvironmentOptions): Record<string, string> {
  if (!options.enabled) return {}
  const dirs = (options.inherited ?? '').split(options.delimiter).filter((dir) => dir !== '')
  if (!dirs.includes(options.pluginDir)) dirs.push(options.pluginDir)
  return {
    CLAUDE_CODE_PLUGIN_DIRS: dirs.join(options.delimiter),
    DCK_NODE: options.cli.node,
    DCK_CLI: options.cli.script,
  }
}

export interface CockpitCliOptions {
  readonly packaged: boolean
  readonly execPath: string
  readonly resourcesPath: string
  readonly repository: string
}

// Packaged, the app's own Electron runs the bundled CLI; from the repository, the developer's Node runs its source
export function cockpitCli(options: CockpitCliOptions): CockpitCli {
  return options.packaged
    ? { node: options.execPath, script: join(options.resourcesPath, 'dck.mjs') }
    : { node: 'node', script: join(options.repository, 'packages', 'cli', 'src', 'main.ts') }
}
