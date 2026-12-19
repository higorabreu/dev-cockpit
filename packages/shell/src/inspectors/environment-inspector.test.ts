import {
  type ComposeControl,
  type ComposeRequest,
  type ComposeStatus,
  errorCodeOf,
  ok as success,
} from '@dck/core'
import { describe, expect, it } from 'vitest'
import { createEnvironmentInspector } from './environment-inspector.ts'

const ok: ComposeStatus = { kind: 'ok', project: 'app', containers: [] }
const noControl: ComposeControl = { act: async () => success(ok) }

describe('createEnvironmentInspector', () => {
  it('should read the compose of the directory the session is in when the process exists', async () => {
    const seen: string[] = []
    const inspector = createEnvironmentInspector({
      processes: { inspect: async () => ({ cwd: '/p/app', foreground: 'zsh' }) },
      compose: {
        status: async (cwd) => {
          seen.push(cwd)
          return ok
        },
      },
      control: noControl,
    })

    expect(await inspector.status(1)).toBe(ok)
    expect(seen).toEqual(['/p/app'])
  })

  it('should report none when the process is gone', async () => {
    const inspector = createEnvironmentInspector({
      processes: { inspect: async () => undefined },
      compose: { status: async () => ok },
      control: noControl,
    })

    expect(await inspector.status(1)).toEqual({ kind: 'none' })
  })

  it('should run the action in the directory the session is in when the process exists', async () => {
    const seen: [string, ComposeRequest][] = []
    const inspector = createEnvironmentInspector({
      processes: { inspect: async () => ({ cwd: '/p/app', foreground: 'zsh' }) },
      compose: { status: async () => ok },
      control: {
        act: async (cwd, request) => {
          seen.push([cwd, request])
          return success(ok)
        },
      },
    })
    const request: ComposeRequest = { project: 'app', action: { kind: 'up' } }

    const result = await inspector.act(1, request)

    expect(result).toEqual({ ok: true, value: ok })
    expect(seen).toEqual([['/p/app', request]])
  })

  it('should fail with the project not found when the process is gone and an action is asked', async () => {
    const inspector = createEnvironmentInspector({
      processes: { inspect: async () => undefined },
      compose: { status: async () => ok },
      control: noControl,
    })

    const result = await inspector.act(1, { project: 'app', action: { kind: 'down' } })

    expect(!result.ok && errorCodeOf(result.error)).toBe('DCK-DKR-003')
  })
})
