import { classifyActivity } from '@dck/core'
import { describe, expect, it } from 'vitest'
import { agentProfiles } from './agent-profiles.ts'

describe('agentProfiles', () => {
  it('should recognize Claude Code by its process when listing the known agents', () => {
    const claude = agentProfiles.find((profile) => profile.id === 'claude-code')

    expect(claude?.name).toBe('Claude Code')
    expect(claude?.processes).toEqual(['claude'])
  })

  it('should recognize Codex by its native process when Codex runs in the foreground', () => {
    // Arrange: the name /proc gives for Codex 0.169.0 started from npm, checked on the real binary
    const foreground = 'codex'

    // Act
    const { activity, agent } = classifyActivity(foreground, agentProfiles)

    // Assert
    expect(activity).toBe('agent')
    expect(agent?.id).toBe('codex')
    expect(agent?.name).toBe('Codex')
  })

  it('should keep Node itself an ordinary command when an older Node runs the Codex launcher', () => {
    expect(classifyActivity('node', agentProfiles)).toEqual({ activity: 'busy' })
  })
})
