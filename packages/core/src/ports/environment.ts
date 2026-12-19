import type { ErrorBody } from '../ipc/protocol.ts'
import type { Result } from '../result.ts'

export type ContainerState = 'running' | 'starting' | 'stopped' | 'paused'

export interface ComposeContainer {
  readonly service: string
  readonly name: string
  readonly state: ContainerState
  readonly health: 'healthy' | 'unhealthy' | undefined
  // Original Docker text, like "Up 17 hours (healthy)", for the tooltip
  readonly status: string
}

export type ComposeStatus =
  | { readonly kind: 'none' }
  | { readonly kind: 'unavailable' }
  | {
      readonly kind: 'ok'
      readonly project: string
      readonly containers: readonly ComposeContainer[]
    }

export interface ComposeInspector {
  // Finds the compose file starting from the directory and reads the state of its containers; `fresh`
  // skips the short cache, right after an action changed the state
  status(cwd: string, fresh?: boolean): Promise<ComposeStatus>
}

export type ContainerAction = 'restart' | 'stop' | 'start'
export type ProjectAction = 'up' | 'down'

export type ComposeAction =
  | { readonly kind: ContainerAction; readonly service: string }
  | { readonly kind: ProjectAction }

// The project the user saw: the tab may have moved to another folder since the list was drawn
export interface ComposeRequest {
  readonly project: string
  readonly action: ComposeAction
}

export interface ComposeControl {
  // Runs the action on the directory's compose project and answers its state read again
  act(cwd: string, request: ComposeRequest): Promise<Result<ComposeStatus, ErrorBody>>
}
