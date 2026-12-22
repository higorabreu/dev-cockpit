import type { Settings } from '../settings/settings.ts'

// What `shortcuts.preview` holds once the user turns the key off; null follows the window's key
export const PREVIEW_KEY_OFF = 'off'

export type GlobalShortcutSettings = Pick<Settings['shortcuts'], 'toggleWindow' | 'preview'>

// The window's key with Shift, so there is one key to learn. None when the window's key already holds Shift
function followingKey(toggleWindow: string): string | undefined {
  const parts = toggleWindow.split('+').map((part) => part.trim())
  if (parts.some((part) => part.toLowerCase() === 'shift')) return undefined
  return [...parts.slice(0, -1), 'Shift', ...parts.slice(-1)].join('+')
}

// The key that opens the preview, or undefined when it is off or would be the window's own
export function previewKey({ toggleWindow, preview }: GlobalShortcutSettings): string | undefined {
  if (preview === PREVIEW_KEY_OFF) return undefined
  if (preview === null) return followingKey(toggleWindow)
  return preview.toLowerCase() === toggleWindow.toLowerCase() ? undefined : preview
}
