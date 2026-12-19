// The session mascot's helmet colors, in the order new tabs take them: neighbors stay easy to tell apart
export const helmetColors = [
  'white',
  'lilac',
  'coral',
  'blue',
  'teal',
  'pink',
  'sand',
  'graphite',
] as const

export type HelmetColor = (typeof helmetColors)[number]

export const isHelmetColor = (value: unknown): value is HelmetColor =>
  helmetColors.some((color) => color === value)

// The first color no open tab wears; once all are worn, the first of the least worn
export function nextHelmet(worn: readonly HelmetColor[]): HelmetColor {
  const count = (color: HelmetColor) => worn.filter((each) => each === color).length
  return helmetColors.reduce((best, color) => (count(color) < count(best) ? color : best))
}
