import { createApprovalStore, type ExtensionCandidate, silentLogger } from '@dck/core'
import { MemoryStateFiles } from '@dck/core/testing'
import { describe, expect, it } from 'vitest'
import { createInstalledExtensions } from './installed-extensions.ts'

const APPROVALS = '/home/ana/.config/dev-cockpit/extension-approvals.json'

const candidate: ExtensionCandidate = {
  source: 'installed',
  location: '/home/ana/.config/dev-cockpit/extensions/acme.tracker',
  manifest: { id: 'acme.tracker' },
}

function setup(options: { daemon?: () => Promise<unknown> } = {}) {
  const files = new MemoryStateFiles()
  const steps: string[] = []
  let found: readonly ExtensionCandidate[] = []
  const installed = createInstalledExtensions({
    finder: {
      async find() {
        steps.push('find')
        return found
      },
    },
    approvals: createApprovalStore({ files, path: APPROVALS, logger: silentLogger }),
    reloadDaemon:
      options.daemon ??
      (async () => {
        steps.push('daemon')
      }),
  })
  return {
    installed,
    files,
    steps,
    place: (next: readonly ExtensionCandidate[]) => {
      found = next
    },
  }
}

describe('createInstalledExtensions', () => {
  it('should start with nothing installed and nothing approved when it was not read yet', () => {
    const { installed } = setup()

    expect(installed.current()).toEqual({ installed: [], approvals: {} })
  })

  it('should hold what was found and approved after the daemon read them too when it reads', async () => {
    const { installed, files, steps, place } = setup()
    place([candidate])
    files.files.set(
      APPROVALS,
      JSON.stringify({
        version: 1,
        extensions: {
          'acme.tracker': {
            version: '1.0.0',
            main: true,
            permissions: { network: [] },
            provenance: { kind: 'linked', location: candidate.location },
            approvedAt: '2026-12-01T10:00:00.000Z',
          },
        },
      }),
    )

    await installed.read()

    expect(installed.current().installed).toEqual([candidate])
    expect(Object.keys(installed.current().approvals)).toEqual(['acme.tracker'])
    expect(steps).toEqual(['find', 'daemon'])
  })

  it('should read one at a time when a second read is asked during the first', async () => {
    const { installed, steps } = setup()

    await Promise.all([installed.read(), installed.read()])

    expect(steps).toEqual(['find', 'daemon', 'find', 'daemon'])
  })

  it('should still read again when a former read failed', async () => {
    let calls = 0
    const { installed, place } = setup({
      daemon: async () => {
        calls += 1
        if (calls === 1) throw new Error('daemon gone')
      },
    })

    await expect(installed.read()).rejects.toThrow('daemon gone')
    place([candidate])
    await installed.read()

    expect(installed.current().installed).toEqual([candidate])
  })
})
