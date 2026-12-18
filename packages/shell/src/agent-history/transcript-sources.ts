import { join } from 'node:path'
import type { TranscriptSource } from '@dck/core'

// Where each agent keeps its transcripts, honoring the folder the user moved it to:
// `<claude>/projects/<folder>/<id>.jsonl` and `<codex>/sessions/YYYY/MM/DD/rollout-*.jsonl`
export function transcriptSources(
  env: Readonly<Record<string, string | undefined>>,
  home: string,
): readonly TranscriptSource[] {
  const claude = env.CLAUDE_CONFIG_DIR || join(home, '.claude')
  const codex = env.CODEX_HOME || join(home, '.codex')
  return [
    { agent: 'claude-code', root: join(claude, 'projects'), levels: 1 },
    { agent: 'codex', root: join(codex, 'sessions'), levels: 3 },
  ]
}
