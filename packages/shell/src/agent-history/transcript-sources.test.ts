import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { transcriptSources } from './transcript-sources.ts'

const HOME = join('/home', 'ana')

describe('transcriptSources', () => {
  it('should look in the agents default folders when no variable moves them', () => {
    // Arrange, Act
    const sources = transcriptSources({}, HOME)

    // Assert
    expect(sources.map((source) => [source.agent, source.root, source.levels])).toEqual([
      ['claude-code', join(HOME, '.claude', 'projects'), 1],
      ['codex', join(HOME, '.codex', 'sessions'), 3],
    ])
  })

  it('should follow the folders the user chose when the variables are set', () => {
    // Arrange
    const env = { CLAUDE_CONFIG_DIR: join('/srv', 'claude'), CODEX_HOME: join('/srv', 'codex') }

    // Act
    const roots = transcriptSources(env, HOME).map((source) => source.root)

    // Assert
    expect(roots).toEqual([join('/srv', 'claude', 'projects'), join('/srv', 'codex', 'sessions')])
  })
})
