import { describe, expect, it } from 'vitest'
import { mascotState } from './mascot.ts'

describe('mascotState', () => {
  it('should ask for the user when an agent needs them, whatever it last signalled', () => {
    const state = mascotState({ activity: 'agent', agent: 'working', attention: 'needs-you' })

    expect(state).toBe('needs-you')
  })

  it('should show done when something finished out of sight', () => {
    expect(mascotState({ activity: 'agent', agent: 'your-turn', attention: 'finished' })).toBe(
      'done',
    )
    expect(mascotState({ activity: 'idle', attention: 'finished' })).toBe('done')
  })

  it('should follow the agent signal when an agent runs in the foreground', () => {
    expect(mascotState({ activity: 'agent', agent: 'working' })).toBe('working')
    expect(mascotState({ activity: 'agent', agent: 'needs-you' })).toBe('needs-you')
    expect(mascotState({ activity: 'agent', agent: 'your-turn' })).toBe('your-turn')
  })

  it('should be quiet when an agent runs without sending signals', () => {
    expect(mascotState({ activity: 'agent' })).toBe('quiet')
    expect(mascotState({ activity: 'agent', agent: 'ended' })).toBe('quiet')
  })

  it('should show the shell face when no agent runs', () => {
    expect(mascotState({ activity: 'busy' })).toBe('command')
    expect(mascotState({ activity: 'idle' })).toBe('shell')
    expect(mascotState({})).toBe('shell')
  })
})
