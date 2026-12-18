export type ContainerState = 'running' | 'starting' | 'stopped' | 'paused'

export interface PublishedPort {
  readonly port: number
  readonly protocol: 'tcp' | 'udp'
  // The address it is bound to when it is a single one (127.0.0.1); undefined for every interface
  readonly host: string | undefined
}

export interface ComposeContainer {
  readonly service: string
  readonly name: string
  readonly state: ContainerState
  readonly health: 'healthy' | 'unhealthy' | undefined
  // Original Docker text, like "Up 17 hours (healthy)", for the tooltip
  readonly status: string
  // Published to the host, one per port and protocol, in ascending order
  readonly ports: readonly PublishedPort[]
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
  // Finds the compose file starting from the directory and reads the state of its containers
  status(cwd: string): Promise<ComposeStatus>
}
