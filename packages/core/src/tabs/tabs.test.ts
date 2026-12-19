import { describe, expect, it } from 'vitest'
import {
  activateTab,
  activateTabAt,
  closeOtherTabs,
  closeTab,
  duplicateLabel,
  emptyTabs,
  MAX_TAB_NAME,
  openTab,
  paintTab,
  projectTabLabel,
  renameTab,
  reorderTabs,
  stepTab,
  wornHelmets,
} from './tabs.ts'

const tab = (id: string) => ({ id, label: id })

function withTabs(...ids: string[]) {
  return ids.reduce((state, id) => openTab(state, tab(id)), emptyTabs)
}

const ids = (state: ReturnType<typeof withTabs>) => state.tabs.map((entry) => entry.id)

describe('openTab', () => {
  it('should add the tab at the end and activate it when opening a new tab', () => {
    const state = withTabs('a', 'b')

    expect(ids(state)).toEqual(['a', 'b'])
    expect(state.activeId).toBe('b')
  })

  it('should keep the state when a tab with the same id is already open', () => {
    const state = withTabs('a')

    expect(openTab(state, tab('a'))).toBe(state)
  })
})

describe('closeTab', () => {
  it('should activate the most recently used remaining tab when the active tab is closed', () => {
    const state = activateTab(activateTab(withTabs('a', 'b', 'c'), 'a'), 'c')

    const result = closeTab(state, 'c')

    expect(result.activeId).toBe('a')
    expect(ids(result)).toEqual(['a', 'b'])
  })

  it('should keep the active tab when another tab is closed', () => {
    const state = withTabs('a', 'b', 'c')

    const result = closeTab(state, 'a')

    expect(result.activeId).toBe('c')
  })

  it('should keep the last tab when closing it', () => {
    const state = withTabs('a')

    expect(closeTab(state, 'a')).toBe(state)
  })

  it('should keep the state when the tab does not exist', () => {
    const state = withTabs('a', 'b')

    expect(closeTab(state, 'x')).toBe(state)
  })
})

describe('closeOtherTabs', () => {
  it('should keep only the chosen tab and activate it when closing the others', () => {
    const state = withTabs('a', 'b', 'c')

    const result = closeOtherTabs(state, 'b')

    expect(ids(result)).toEqual(['b'])
    expect(result.activeId).toBe('b')
  })
})

describe('stepTab', () => {
  it('should move to the next tab in bar order when stepping forward', () => {
    const state = activateTab(withTabs('a', 'b', 'c'), 'a')

    expect(stepTab(state, 1).activeId).toBe('b')
  })

  it('should wrap to the first tab when stepping forward from the last one', () => {
    const state = withTabs('a', 'b', 'c')

    expect(stepTab(state, 1).activeId).toBe('a')
  })

  it('should wrap to the last tab when stepping back from the first one', () => {
    const state = activateTab(withTabs('a', 'b', 'c'), 'a')

    expect(stepTab(state, -1).activeId).toBe('c')
  })

  it('should follow the bar order and not the usage order when stepping', () => {
    const state = activateTab(activateTab(activateTab(withTabs('a', 'b', 'c'), 'a'), 'c'), 'a')

    expect(stepTab(state, 1).activeId).toBe('b')
  })
})

describe('activateTabAt', () => {
  it('should activate the tab at the position when the position exists', () => {
    expect(activateTabAt(withTabs('a', 'b', 'c'), 1).activeId).toBe('b')
  })

  it('should keep the state when there is no tab at the position', () => {
    const state = withTabs('a')

    expect(activateTabAt(state, 5)).toBe(state)
  })
})

describe('reorderTabs', () => {
  it('should follow the new order when the ids are a permutation of the tabs', () => {
    const state = withTabs('a', 'b', 'c')

    expect(ids(reorderTabs(state, ['c', 'a', 'b']))).toEqual(['c', 'a', 'b'])
  })

  it('should ignore the new order when it loses or invents a tab', () => {
    const state = withTabs('a', 'b')

    expect(reorderTabs(state, ['a'])).toBe(state)
    expect(reorderTabs(state, ['a', 'x'])).toBe(state)
  })

  it('should keep the active tab when reordering', () => {
    const state = withTabs('a', 'b', 'c')

    expect(reorderTabs(state, ['c', 'b', 'a']).activeId).toBe('c')
  })
})

describe('renameTab', () => {
  it('should show the typed name and keep the automatic one when the tab is renamed', () => {
    // Arrange
    const state = withTabs('a', 'b')

    // Act
    const next = renameTab(state, 'b', 'api billing')

    // Assert
    expect(next.tabs[1]).toEqual({ id: 'b', label: 'api billing', autoLabel: 'b' })
    expect(next.activeId).toBe(state.activeId)
  })

  it('should bring the automatic name back when the name is cleared', () => {
    const named = renameTab(withTabs('a'), 'a', 'api')

    expect(renameTab(named, 'a', '   ').tabs[0]).toEqual({ id: 'a', label: 'a' })
  })

  it('should keep the first automatic name when the tab is renamed twice', () => {
    const twice = renameTab(renameTab(withTabs('a'), 'a', 'api'), 'a', 'web')

    expect(twice.tabs[0]).toEqual({ id: 'a', label: 'web', autoLabel: 'a' })
  })

  it('should drop the typed name when it is the automatic name itself', () => {
    const back = renameTab(renameTab(withTabs('a'), 'a', 'api'), 'a', 'a')

    expect(back.tabs[0]).toEqual({ id: 'a', label: 'a' })
  })

  it('should trim, join the spaces and cut a long name', () => {
    const next = renameTab(withTabs('a'), 'a', `  api \t  billing ${'x'.repeat(100)}`)

    expect(next.tabs[0]?.label.startsWith('api billing x')).toBe(true)
    expect(next.tabs[0]?.label).toHaveLength(MAX_TAB_NAME)
  })

  it('should return the same state when nothing changes or the tab does not exist', () => {
    const state = withTabs('a')

    expect(renameTab(state, 'a', 'a')).toBe(state)
    expect(renameTab(state, 'missing', 'x')).toBe(state)
  })
})

describe('duplicateLabel', () => {
  it('should add the index 2 when duplicating a tab for the first time', () => {
    const labels = ['dev-cockpit']

    expect(duplicateLabel(labels, 'dev-cockpit')).toBe('dev-cockpit(2)')
  })

  it('should use the smallest free index when other duplicates exist', () => {
    const labels = ['dev-cockpit', 'dev-cockpit(2)', 'dev-cockpit(4)']

    expect(duplicateLabel(labels, 'dev-cockpit')).toBe('dev-cockpit(3)')
  })

  it('should keep the base name when duplicating a duplicate', () => {
    const labels = ['dev-cockpit', 'dev-cockpit(2)']

    expect(duplicateLabel(labels, 'dev-cockpit(2)')).toBe('dev-cockpit(3)')
  })
})

describe('paintTab', () => {
  it("should change only that tab's helmet when the user picks a color", () => {
    const state = withTabs('a', 'b')

    const next = paintTab(state, 'b', 'teal')

    expect(next.tabs.map((entry) => entry.helmet)).toEqual([undefined, 'teal'])
    expect(wornHelmets(next)).toEqual(['teal'])
  })

  it('should keep the helmet when the tab is renamed', () => {
    const painted = paintTab(withTabs('a'), 'a', 'coral')

    const renamed = renameTab(painted, 'a', 'api')

    expect(renamed.tabs[0]).toEqual({ id: 'a', label: 'api', autoLabel: 'a', helmet: 'coral' })
  })

  it('should leave the state alone when the color does not change', () => {
    const painted = paintTab(withTabs('a'), 'a', 'coral')

    expect(paintTab(painted, 'a', 'coral')).toBe(painted)
    expect(paintTab(painted, 'missing', 'blue')).toBe(painted)
  })
})

describe('projectTabLabel', () => {
  it('should keep the project name when the project has no tab yet', () => {
    const labels = ['notes']

    const label = projectTabLabel(labels, 'acme-api', false)

    expect(label).toBe('acme-api')
  })

  it('should number the new tab when the project is already open', () => {
    const labels = ['acme-api', 'notes']

    const label = projectTabLabel(labels, 'acme-api', true)

    expect(label).toBe('acme-api(2)')
  })

  it('should take the next free number when the project is open in several tabs', () => {
    const labels = ['acme-api', 'acme-api(2)']

    const label = projectTabLabel(labels, 'acme-api', true)

    expect(label).toBe('acme-api(3)')
  })
})
