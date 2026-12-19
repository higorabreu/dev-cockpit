import {
  type ComposeControl,
  type ComposeInspector,
  type ComposeRequest,
  type ComposeStatus,
  errorBody,
  fail,
  type ProcessInspector,
} from '@dck/core'

export interface EnvironmentInspectorDeps {
  readonly processes: ProcessInspector
  readonly compose: ComposeInspector
  readonly control: ComposeControl
}

export function createEnvironmentInspector({
  processes,
  compose,
  control,
}: EnvironmentInspectorDeps) {
  return {
    // The compose is the one in the directory the tab is in right now
    async status(pid: number): Promise<ComposeStatus> {
      const info = await processes.inspect(pid)
      return info ? compose.status(info.cwd) : { kind: 'none' }
    },
    async act(pid: number, request: ComposeRequest) {
      const info = await processes.inspect(pid)
      return info ? control.act(info.cwd, request) : fail(errorBody('DCK-DKR-003', 'no process'))
    },
  }
}
