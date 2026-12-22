import type { HelmetColor, MascotState } from '@dck/core'
import { tokens } from '@dck/design'
import { mascotDocument } from './mascot-art.ts'

// A square PNG for the system notification, drawn once per face and helmet
export const ICON_SIZE = 256

export type DrawPng = (markup: string, size: number) => Promise<string | undefined>

export function createMascotIcons(draw: DrawPng) {
  const drawn = new Map<string, Promise<string | undefined>>()
  return {
    icon(state: MascotState, helmet: HelmetColor): Promise<string | undefined> {
      const key = `${state}:${helmet}`
      const cached = drawn.get(key)
      if (cached) return cached
      // The notification's surface may be light or dark: the light theme's control border goes around the figure
      const markup = mascotDocument(state, helmet, ICON_SIZE, tokens.themes.light.color.controlLine)
      const next = draw(markup, ICON_SIZE).then((png) => {
        // A failed drawing is tried again next time instead of being kept
        if (png === undefined) drawn.delete(key)
        return png
      })
      drawn.set(key, next)
      return next
    },
  }
}

// The markup as an image on a square canvas, centered, as a PNG data URL; undefined when it cannot draw
export async function drawPng(markup: string, size: number): Promise<string | undefined> {
  const image = new Image()
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`
  try {
    await image.decode()
  } catch {
    // An image the browser cannot decode leaves the notification with the app's own icon
    return undefined
  }
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const context = canvas.getContext('2d')
  if (!context) return undefined
  context.drawImage(image, 0, (size - image.height) / 2, image.width, image.height)
  return canvas.toDataURL('image/png')
}
