import { describe, expect, it } from 'vitest'
import { createMascotIcons, ICON_SIZE } from './mascot-icon.ts'

function setup(results: (string | undefined)[]) {
  const drawn: string[] = []
  const icons = createMascotIcons(async (markup, size) => {
    drawn.push(markup)
    expect(size).toBe(ICON_SIZE)
    return results.shift()
  })
  return { icons, drawn }
}

describe('createMascotIcons', () => {
  it('should draw each face and helmet once when asked again', async () => {
    const { icons, drawn } = setup(['data:image/png;base64,AAA=', 'data:image/png;base64,BBB='])

    const first = await icons.icon('needs-you', 'teal')
    const again = await icons.icon('needs-you', 'teal')
    const other = await icons.icon('done', 'teal')

    expect([first, again, other]).toEqual([
      'data:image/png;base64,AAA=',
      'data:image/png;base64,AAA=',
      'data:image/png;base64,BBB=',
    ])
    expect(drawn).toHaveLength(2)
  })

  it('should draw an edge around the figure when drawing for a notification', async () => {
    const { icons, drawn } = setup(['data:image/png;base64,AAA='])

    await icons.icon('done', 'white')

    expect(drawn[0]).toMatch(/class="medge"[^>]* stroke="#/)
  })

  it('should try again when a drawing failed', async () => {
    const { icons, drawn } = setup([undefined, 'data:image/png;base64,AAA='])

    const failed = await icons.icon('done', 'sand')
    const retried = await icons.icon('done', 'sand')

    expect(failed).toBeUndefined()
    expect(retried).toBe('data:image/png;base64,AAA=')
    expect(drawn).toHaveLength(2)
  })
})
