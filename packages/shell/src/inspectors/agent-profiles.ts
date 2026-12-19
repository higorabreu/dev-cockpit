import type { AgentProfile } from '@dck/core'

// The agents the cockpit recognizes in a tab, by the process in its foreground
export const agentProfiles: readonly AgentProfile[] = [
  {
    id: 'claude-code',
    name: 'Claude Code',
    processes: ['claude'],
    // Connected by the terminal itself: every cockpit terminal loads the dck plugin (D99)
  },
  {
    id: 'codex',
    name: 'Codex',
    // The npm launcher hands its process to the native `codex` binary with execve, so this is the name
    processes: ['codex'],
    // Its TUI reports its own state to the terminal (OSC 7501) since 0.163.0
  },
]
