import type {
  ComposeAction,
  ComposeContainer,
  ContainerAction,
  ContainerState,
  ProjectAction,
} from '../ports/environment.ts'

// `compose start` refuses a paused container ("try unpause instead"), so paused offers nothing
const BY_STATE: Readonly<Record<ContainerState, readonly ContainerAction[]>> = {
  running: ['restart', 'stop'],
  starting: ['restart', 'stop'],
  stopped: ['start'],
  paused: [],
}

export const containerActions = (state: ContainerState): readonly ContainerAction[] =>
  BY_STATE[state]

// Up while something is left to start (or nothing was ever created), Down while a container exists
export function projectActions(containers: readonly ComposeContainer[]): readonly ProjectAction[] {
  const up = containers.length === 0 || containers.some((c) => c.state === 'stopped')
  return [...(up ? (['up'] as const) : []), ...(containers.length > 0 ? (['down'] as const) : [])]
}

export const isProjectAction = (
  action: ComposeAction,
): action is { readonly kind: ProjectAction } => action.kind === 'up' || action.kind === 'down'

// Only a service the project lists goes to docker as an argument, and never one that reads as a flag
export const isServiceOf = (service: string, containers: readonly ComposeContainer[]): boolean =>
  !service.startsWith('-') && containers.some((container) => container.service === service)

// One action at a time per service; Up and Down run alone on their project
export function createComposeLocks() {
  const held = new Map<string, { project: boolean; services: Set<string> }>()

  return {
    take(file: string, action: ComposeAction): boolean {
      const entry = held.get(file) ?? { project: false, services: new Set<string>() }
      if (entry.project) return false
      if (isProjectAction(action)) {
        if (entry.services.size > 0) return false
        entry.project = true
      } else {
        if (entry.services.has(action.service)) return false
        entry.services.add(action.service)
      }
      held.set(file, entry)
      return true
    },
    release(file: string, action: ComposeAction) {
      const entry = held.get(file)
      if (!entry) return
      if (isProjectAction(action)) entry.project = false
      else entry.services.delete(action.service)
      if (!entry.project && entry.services.size === 0) held.delete(file)
    },
  }
}
