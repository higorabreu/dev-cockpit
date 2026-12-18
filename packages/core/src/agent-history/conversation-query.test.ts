import { describe, expect, it } from 'vitest'
import type { PastConversation } from '../ports/agent-history.ts'
import { isWithin, matchesConversation, resumeCommand } from './conversation-query.ts'

const ID = '0b6c2a52-6f2e-4c55-9f3a-2d6f9d1c7e10'
const conversation: PastConversation = {
  agent: 'claude-code',
  id: ID,
  title: 'Corrigir a migração de faturas',
  cwd: '/home/ana/acme/backend',
  branch: 'fix/invoices',
  updatedAt: 1,
}

describe('isWithin', () => {
  it('should accept the folder itself and a folder below it when the paths match', () => {
    // Arrange, Act, Assert
    expect(isWithin('/home/ana/acme', '/home/ana/acme/')).toBe(true)
    expect(isWithin('/home/ana/acme/backend/src', '/home/ana/acme')).toBe(true)
  })

  it('should refuse a sibling when it only starts with the same name', () => {
    // Arrange, Act, Assert
    expect(isWithin('/home/ana/acme-web', '/home/ana/acme')).toBe(false)
  })

  it('should ignore the case of the letters when the path is a Windows one', () => {
    // Arrange, Act, Assert
    expect(isWithin('C:\\Users\\Ana\\acme\\web', 'c:\\users\\ana\\acme')).toBe(true)
  })
})

describe('matchesConversation', () => {
  const query = { search: '', limit: 20 }

  it('should keep a conversation of the folder and drop one of another when a folder is given', () => {
    // Arrange, Act, Assert
    expect(matchesConversation(conversation, '', { ...query, within: '/home/ana/acme' })).toBe(true)
    expect(matchesConversation(conversation, '', { ...query, within: '/home/ana/other' })).toBe(
      false,
    )
  })

  it('should find every word in the title, the request, the folder or the branch when searching', () => {
    // Arrange
    const search = { ...query, search: 'MIGRACAO backend invoices' }

    // Act
    const found = matchesConversation(conversation, 'the first request', search)

    // Assert
    expect(found).toBe(true)
  })

  it('should search the first request too when the title does not hold the word', () => {
    // Arrange, Act, Assert
    expect(
      matchesConversation(conversation, 'cobrança atrasada', { ...query, search: 'cobranca' }),
    ).toBe(true)
    expect(
      matchesConversation(conversation, 'cobrança atrasada', { ...query, search: 'redis' }),
    ).toBe(false)
  })
})

describe('resumeCommand', () => {
  it('should give each agent its own command when the id is a UUID', () => {
    // Arrange, Act, Assert
    expect(resumeCommand(conversation)).toBe(`claude --resume ${ID}`)
    expect(resumeCommand({ ...conversation, agent: 'codex' })).toBe(`codex resume ${ID}`)
  })

  it('should give nothing when the id could carry more than an id', () => {
    // Arrange, Act, Assert
    expect(resumeCommand({ ...conversation, id: `${ID}; rm -rf ~` })).toBeUndefined()
  })
})
