import { createInterface } from 'node:readline/promises'

export interface PromptStreams {
  readonly input: NodeJS.ReadableStream & { readonly isTTY?: boolean }
  readonly output: NodeJS.WritableStream
}

// Asks on the terminal; Ctrl+C or an input closed before the answer (Ctrl+D) reads as no
export function createPrompt(streams: PromptStreams) {
  return {
    interactive: streams.input.isTTY === true,
    async ask(question: string): Promise<string> {
      // The terminal mode is what turns Ctrl+C into an event; it follows stdin even when stderr is piped
      const prompt = createInterface({
        input: streams.input,
        output: streams.output,
        terminal: streams.input.isTTY === true,
      })
      const closed = new Promise<string>((resolve) => prompt.once('close', () => resolve('')))
      // Without a listener readline only pauses on Ctrl+C and the command would wait forever
      prompt.once('SIGINT', () => prompt.close())
      try {
        // A question cut short by the close rejects; the close already answered no
        const answered = prompt.question(question).catch(() => '')
        return await Promise.race([answered, closed])
      } finally {
        prompt.close()
      }
    },
  }
}
