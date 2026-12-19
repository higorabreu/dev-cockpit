import { describe, expect, it } from 'vitest'
import type { ComposeContainer, ContainerState } from '../ports/environment.ts'
import {
  containerActions,
  createComposeLocks,
  isServiceOf,
  projectActions,
} from './compose-actions.ts'

const container = (service: string, state: ContainerState): ComposeContainer => ({
  service,
  name: `acme-${service}-1`,
  state,
  health: undefined,
  ports: [],
  status: '',
})

const FILE = '/home/ana/acme/compose.yaml'

describe('containerActions', () => {
  it.each([
    ['running', ['restart', 'stop']],
    ['starting', ['restart', 'stop']],
    ['stopped', ['start']],
    ['paused', []],
  ] as const)('should offer the actions that apply when the container is %s', (state, actions) => {
    expect(containerActions(state)).toEqual(actions)
  })
})

describe('projectActions', () => {
  it('should offer only Up when the project has no container yet', () => {
    expect(projectActions([])).toEqual(['up'])
  })

  it('should offer only Down when every container runs', () => {
    const containers = [container('api', 'running'), container('db', 'starting')]

    expect(projectActions(containers)).toEqual(['down'])
  })

  it('should offer Up and Down when a container is stopped', () => {
    const containers = [container('api', 'running'), container('db', 'stopped')]

    expect(projectActions(containers)).toEqual(['up', 'down'])
  })
})

describe('isServiceOf', () => {
  const containers = [container('api', 'running')]

  it('should accept a service when the project lists it', () => {
    expect(isServiceOf('api', containers)).toBe(true)
  })

  it('should refuse a service when the project does not list it', () => {
    expect(isServiceOf('web', containers)).toBe(false)
  })

  it('should refuse a name when it starts with a dash, even if listed', () => {
    expect(isServiceOf('-v', [container('-v', 'running')])).toBe(false)
  })
})

describe('createComposeLocks', () => {
  it('should refuse a second action on the same service when the first still runs', () => {
    const locks = createComposeLocks()
    locks.take(FILE, { kind: 'restart', service: 'api' })

    const second = locks.take(FILE, { kind: 'stop', service: 'api' })

    expect(second).toBe(false)
  })

  it('should allow actions on two services of the project when they run at once', () => {
    const locks = createComposeLocks()
    locks.take(FILE, { kind: 'restart', service: 'api' })

    expect(locks.take(FILE, { kind: 'restart', service: 'db' })).toBe(true)
  })

  it('should refuse Up or Down when another action runs on the project', () => {
    const locks = createComposeLocks()
    locks.take(FILE, { kind: 'up' })

    expect(locks.take(FILE, { kind: 'down' })).toBe(false)
    expect(locks.take(FILE, { kind: 'start', service: 'api' })).toBe(false)
  })

  it('should refuse Up when a service action runs on the project', () => {
    const locks = createComposeLocks()
    locks.take(FILE, { kind: 'stop', service: 'api' })

    expect(locks.take(FILE, { kind: 'up' })).toBe(false)
  })

  it('should allow the action again when the previous one was released', () => {
    const locks = createComposeLocks()
    locks.take(FILE, { kind: 'down' })
    locks.release(FILE, { kind: 'down' })

    expect(locks.take(FILE, { kind: 'up' })).toBe(true)
  })

  it('should keep projects apart when two compose files run actions', () => {
    const locks = createComposeLocks()
    locks.take(FILE, { kind: 'up' })

    expect(locks.take('/home/ana/shop/compose.yaml', { kind: 'up' })).toBe(true)
  })
})
