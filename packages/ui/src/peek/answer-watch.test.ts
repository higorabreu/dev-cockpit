import { describe, expect, it } from 'vitest'
import { createAnswerWatch } from './answer-watch.ts'

function setup(asked: boolean) {
  let time = 1000
  let answers = 0
  const watch = createAnswerWatch({
    now: () => time,
    onAnswered() {
      answers += 1
    },
  })
  watch.start(asked)
  const draw = (ms: number) => {
    for (let passed = 0; passed < ms; passed += 100) {
      time += 100
      watch.output()
    }
  }
  const rest = (ms: number) => {
    time += ms
  }
  return { watch, draw, rest, answers: () => answers }
}

describe('createAnswerWatch', () => {
  it('should report the answer when the agent keeps drawing after one key', () => {
    const { watch, draw, answers } = setup(true)

    watch.key(false)
    draw(1500)

    expect(answers()).toBe(1)
  })

  it('should wait when the agent goes quiet on a second question', () => {
    const { watch, draw, rest, answers } = setup(true)

    watch.key(false)
    draw(300)
    rest(5000)
    draw(300)

    expect(answers()).toBe(0)
  })

  it('should wait for Enter when the agent asked nothing', () => {
    const { watch, draw, answers } = setup(false)

    watch.key(false)
    draw(3000)
    expect(answers()).toBe(0)
    watch.key(true)
    draw(1500)

    expect(answers()).toBe(1)
  })

  it('should report at once when the agent says it is back at work', () => {
    const { watch, answers } = setup(false)
    watch.key(true)

    watch.working()

    expect(answers()).toBe(1)
  })

  it('should report nothing when the user typed nothing', () => {
    const { watch, draw, answers } = setup(true)

    draw(3000)
    watch.working()

    expect(answers()).toBe(0)
  })
})
