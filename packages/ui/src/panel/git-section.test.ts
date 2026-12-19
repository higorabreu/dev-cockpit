// @vitest-environment happy-dom
import {
  createTranslator,
  type GitStatus,
  JIRA_CONNECTOR,
  type SessionSnapshot,
  ticketLink,
} from '@dck/core'
import { describe, expect, it } from 'vitest'
import { createGitSection } from './git-section.ts'

const git = (branch: string, extra: Partial<GitStatus> = {}): GitStatus => ({
  root: '/home/ana/acme',
  branch,
  upstream: `origin/${branch}`,
  changed: 0,
  staged: [],
  changes: [],
  ahead: 0,
  behind: 0,
  outgoing: [],
  incoming: [],
  submodules: [],
  submodulesClean: 0,
  ...extra,
})

// What the window holds: a Jira site when an account is connected and the projects of its loaded tasks
function draw(
  branch: string,
  jira?: { site: string; projects: readonly string[] },
  extra: Partial<GitStatus> = {},
) {
  const opened: string[] = []
  const modules: string[] = []
  const files: string[] = []
  let reviews = 0
  const snapshot: SessionSnapshot = {
    cwd: '/home/ana/acme',
    process: 'zsh',
    activity: 'idle',
    git: git(branch, extra),
  }
  const section = createGitSection(
    {
      snapshot: () => snapshot,
      requestRender: () => undefined,
      ticket: (name) =>
        ticketLink([JIRA_CONNECTOR], name, {
          site: () => jira?.site,
          projects: () => new Set(jira?.projects ?? []),
        }),
      openTicket: (url) => void opened.push(url),
      openModule: (path) => void modules.push(path),
      openFile: (path) => void files.push(path),
      openReview: () => {
        reviews += 1
      },
    },
    createTranslator('en'),
  )
  const body = section.body()
  document.body.replaceChildren(body)
  return { body, opened, modules, files, reviews: () => reviews }
}

describe('git section ticket', () => {
  const jira = { site: 'https://acme.atlassian.net', projects: ['ACME'] }

  it('should underline the key inside the branch name as a link to the Jira issue when its project is one of the user tasks', () => {
    // Arrange
    const { body, opened, reviews } = draw('feature/ACME-42-login', jira)
    const key = body.querySelector<HTMLButtonElement>('.branch button.ticket')

    // Act
    key?.click()

    // Assert
    expect(body.querySelector('.branch')?.textContent).toBe('feature/ACME-42-login')
    expect(key?.textContent).toBe('ACME-42')
    expect(key?.dataset.tip).toBe(`Open ACME-42 in ${JIRA_CONNECTOR.name}`)
    expect(key?.getAttribute('aria-label')).toBe(`Open ACME-42 in ${JIRA_CONNECTOR.name}`)
    expect(key?.hasAttribute('title')).toBe(false)
    expect(opened).toEqual(['https://acme.atlassian.net/browse/ACME-42'])
    expect(reviews()).toBe(0)
  })

  it('should keep the ticket out of the upstream line when the branch has an issue', () => {
    // Arrange
    const { body } = draw('ACME-42-login', jira, { upstream: 'origin/ACME-42-login' })

    // Act
    const line = body.querySelectorAll('.lrow > *')

    // Assert
    expect(line).toHaveLength(1)
    expect(line[0]?.className).toBe('upstream')
  })

  it('should show no ticket when Jira is not connected even if the branch looks like one', () => {
    // Arrange
    const { body } = draw('feature/ACME-42-login')

    // Act
    const key = body.querySelector('.ticket')

    // Assert
    expect(key).toBeNull()
    expect(body.querySelector('.branch')?.textContent).toBe('feature/ACME-42-login')
  })

  it('should show no ticket when the key is from a project the user has no task in', () => {
    // Arrange
    const { body } = draw('feature/NTF-400-api', jira)

    // Act
    const key = body.querySelector('.ticket')

    // Assert
    expect(key).toBeNull()
  })
})

describe('git section remote', () => {
  it('should name the remote branch Git records when there are commits to push', () => {
    const { body } = draw('feature/login', undefined, {
      upstream: 'fork/feature/login',
      ahead: 1,
      outgoing: [{ hash: 'abc1234', subject: 'Add login', time: 1 }],
    })

    const head = body.querySelector<HTMLElement>('[data-focus="git-outgoing"]')

    expect(head?.dataset.tip).toBe('Local commits not pushed to fork/feature/login yet')
  })
})

describe('git section submodules', () => {
  it('should open the review on a submodule when its row is clicked', () => {
    // Arrange
    const { body, modules } = draw('main', undefined, {
      submodules: [{ path: 'libs/lib', changed: 2, ahead: 1, behind: 0 }],
    })
    const row = body.querySelector<HTMLButtonElement>('[data-focus="git-module-libs/lib"]')

    // Act
    row?.click()

    // Assert
    expect(modules).toEqual(['libs/lib'])
    // The row shows it opens on hover; a tooltip under it covered the next group's title
    expect(row?.dataset.tip).toBeUndefined()
    expect(row?.getAttribute('aria-label')).toBe('Review changes in libs/lib, 2 changes')
    expect(row?.dataset.focus).toBe('git-module-libs/lib')
  })
})

describe('git section opens the review', () => {
  it('should open the review on a changed file when its row is clicked', () => {
    // Arrange
    const { body, files } = draw('main', undefined, {
      changed: 2,
      staged: [{ status: 'A', path: 'src/new.ts' }],
      changes: [{ status: 'M', path: 'src/app.ts' }],
    })
    const changed = body.querySelector<HTMLButtonElement>('[data-focus="git-file-src/app.ts"]')

    // Act
    changed?.click()
    body.querySelector<HTMLButtonElement>('[data-focus="git-file-src/new.ts"]')?.click()

    // Assert
    expect(files).toEqual(['src/app.ts', 'src/new.ts'])
    expect(changed?.getAttribute('aria-label')).toBe('Review the changes in src/app.ts')
  })

  it('should open the review where it was when the branch line is clicked', () => {
    // Arrange
    const { body, reviews } = draw('main')
    const branch = body.querySelector<HTMLButtonElement>('[data-focus="git-branch"]')

    // Act
    branch?.click()

    // Assert
    expect(reviews()).toBe(1)
    expect(branch?.dataset.tip).toBeUndefined()
    expect(branch?.getAttribute('aria-label')).toBe('Review changes in main')
  })
})
