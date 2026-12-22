import { describe, expect, it } from 'vitest'
import { PREVIEW_KEY_OFF, previewKey } from './preview-key.ts'

describe('previewKey', () => {
  it('should add Shift to the window key when the user chose none', () => {
    expect(previewKey({ toggleWindow: 'F12', preview: null })).toBe('Shift+F12')
    expect(previewKey({ toggleWindow: 'Ctrl+Space', preview: null })).toBe('Ctrl+Shift+Space')
  })

  it('should give no key when the window key already holds Shift', () => {
    expect(previewKey({ toggleWindow: 'Shift+F12', preview: null })).toBeUndefined()
  })

  it('should give the key the user chose when there is one', () => {
    expect(previewKey({ toggleWindow: 'Shift+F12', preview: 'F8' })).toBe('F8')
  })

  it('should give no key when it is off or is the window key itself', () => {
    expect(previewKey({ toggleWindow: 'F12', preview: PREVIEW_KEY_OFF })).toBeUndefined()
    expect(previewKey({ toggleWindow: 'F12', preview: 'f12' })).toBeUndefined()
  })
})
