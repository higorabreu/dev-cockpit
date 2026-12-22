export interface AnswerWatchOptions {
  readonly now: () => number
  readonly onAnswered: () => void
  // An agent back at work redraws many times a second; one still asking goes quiet
  readonly drawingMs?: number
  readonly quietMs?: number
}

export interface AnswerWatch {
  // The tab the card shows changed; `asked` when its agent waits for an answer, which one key can give
  start(asked: boolean): void
  stop(): void
  key(enter: boolean): void
  output(): void
  // The agent said by itself that it went back to work
  working(): void
}

// Tells when the user's answer was taken, for any agent: it says so, or it keeps drawing after the last key.
// A question with a second step goes quiet instead, and the card stays
export function createAnswerWatch(options: AnswerWatchOptions): AnswerWatch {
  const { now, onAnswered, drawingMs = 1200, quietMs = 400 } = options
  let asked = false
  let running = false
  let answered = false
  let drawingSince = 0
  let lastOutput = 0

  function finish() {
    if (!running || !answered) return
    running = false
    onAnswered()
  }

  return {
    start(waits) {
      asked = waits
      running = true
      answered = false
    },
    stop() {
      running = false
    },
    key(enter) {
      // Text typed to an agent at rest or at work is an answer only once it is sent
      answered = asked || enter
      drawingSince = now()
      lastOutput = now()
    },
    output() {
      const at = now()
      if (at - lastOutput > quietMs) drawingSince = at
      lastOutput = at
      if (at - drawingSince >= drawingMs) finish()
    },
    working: finish,
  }
}
