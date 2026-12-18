import { describe, expect, it } from 'vitest'
import { sameSavedTabs, tabsToSave } from './saved-tabs.ts'
import { activateTab, emptyTabs, openTab, paintTab, renameTab } from './tabs.ts'

const state = () => {
  let tabs = openTab(emptyTabs, { id: 'a', label: 'shell 1' })
  tabs = openTab(tabs, { id: 'b', label: 'acme-api' })
  tabs = openTab(tabs, { id: 'c', label: 'shell 3' })
  return activateTab(renameTab(tabs, 'c', 'deploys'), 'b')
}

const facts = (id: string) =>
  ({
    a: { cwd: '/home/ana', named: false },
    b: { cwd: '/home/ana/acme/api/src', project: '/home/ana/acme/api', named: true },
    c: { cwd: '/home/ana/ops', named: false },
  })[id] ?? { named: false }

describe('tabsToSave', () => {
  it('should keep each tab in order with its folder, its project name and the name the user gave it', () => {
    // Act
    const saved = tabsToSave(state(), facts)

    // Assert
    expect(saved.tabs).toEqual([
      { cwd: '/home/ana' },
      { cwd: '/home/ana/acme/api/src', label: 'acme-api', project: '/home/ana/acme/api' },
      { cwd: '/home/ana/ops', name: 'deploys' },
    ])
  })

  it('should keep the helmet color a tab wears when it has one', () => {
    const saved = tabsToSave(paintTab(state(), 'b', 'sand'), facts)

    expect(saved.tabs.map((tab) => tab.helmet)).toEqual([undefined, 'sand', undefined])
  })

  it('should keep which tab was active', () => {
    expect(tabsToSave(state(), facts).active).toBe(1)
  })

  it('should keep the name a project tab opened with under the name the user gave it', () => {
    const renamed = renameTab(state(), 'b', 'api')

    expect(tabsToSave(renamed, facts).tabs[1]).toEqual({
      cwd: '/home/ana/acme/api/src',
      label: 'acme-api',
      project: '/home/ana/acme/api',
      name: 'api',
    })
  })

  it('should keep the file open over a tab when the tab has one', () => {
    const saved = tabsToSave(state(), (id) =>
      id === 'c'
        ? { named: false, file: '/home/ana/ops/deploy.sh', recent: ['/home/ana/ops/deploy.sh'] }
        : facts(id),
    )

    expect(saved.tabs[2]).toEqual({
      name: 'deploys',
      file: '/home/ana/ops/deploy.sh',
      recent: ['/home/ana/ops/deploy.sh'],
    })
  })

  it('should keep the agent conversation a tab had open when it has one', () => {
    const conversation = {
      agent: 'claude-code',
      id: '3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f',
    } as const
    const saved = tabsToSave(state(), (id) =>
      id === 'a' ? { ...facts(id), conversation } : facts(id),
    )

    expect(saved.tabs.map((tab) => tab.conversation)).toEqual([conversation, undefined, undefined])
  })

  it('should leave the folder out when the watcher has not read the tab yet', () => {
    const saved = tabsToSave(openTab(emptyTabs, { id: 'x', label: 'shell 1' }), () => ({
      named: false,
    }))

    expect(saved).toEqual({ tabs: [{}], active: 0 })
  })
})

describe('sameSavedTabs', () => {
  it('should tell an unchanged set of tabs from a changed one', () => {
    const saved = tabsToSave(state(), facts)

    expect(sameSavedTabs(saved, tabsToSave(state(), facts))).toBe(true)
    expect(sameSavedTabs(saved, { ...saved, active: 0 })).toBe(false)
    expect(sameSavedTabs(undefined, saved)).toBe(false)
  })
})
