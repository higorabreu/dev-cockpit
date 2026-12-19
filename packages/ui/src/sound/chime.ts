import type { Chime } from '@dck/core'

// The few Web Audio calls a tone needs, so a test can stand in for the browser's engine
export interface ToneParam {
  setValueAtTime(value: number, time: number): unknown
  linearRampToValueAtTime(value: number, time: number): unknown
  setTargetAtTime(target: number, time: number, timeConstant: number): unknown
}

export interface ToneNode {
  connect(destination: unknown): unknown
}

export interface ToneOscillator extends ToneNode {
  readonly frequency: ToneParam
  start(time: number): void
  stop(time: number): void
  addEventListener(type: 'ended', listener: () => void): void
}

export interface ToneContext {
  readonly currentTime: number
  readonly destination: unknown
  createOscillator(): ToneOscillator
  createGain(): ToneNode & { readonly gain: ToneParam }
  createDelay(maxDelayTime: number): ToneNode & { readonly delayTime: ToneParam }
  resume(): Promise<void>
  close(): Promise<void>
}

interface Note {
  // Seconds after the tone starts
  readonly at: number
  readonly hz: number
}

const E5 = 659.25
const A5 = 880

// Two notes a fourth apart: rising asks, like a question; falling closes, like an answer (D107)
export const CHIMES: Record<Chime, readonly Note[]> = {
  ask: [
    { at: 0, hz: E5 },
    { at: 0.12, hz: A5 },
  ],
  done: [
    { at: 0, hz: A5 },
    { at: 0.12, hz: E5 },
  ],
}

// A struck wooden bar: the fundamental with the fourth and tenth partials, the higher ones fading first.
// `fade` is the time constant in seconds: a partial is near silent after five of them
const WOOD = [
  { ratio: 1, level: 1, fade: 0.22 },
  { ratio: 4, level: 0.35, fade: 0.05 },
  { ratio: 10, level: 0.12, fade: 0.015 },
] as const
// A small room: a few quiet, later copies, so the note does not sound dry
const ROOM = [
  { delay: 0.031, level: 0.22 },
  { delay: 0.047, level: 0.16 },
  { delay: 0.071, level: 0.11 },
  { delay: 0.113, level: 0.07 },
] as const
// The room's last copy still sounds after the note stops
const TAIL = Math.max(...ROOM.map((tap) => tap.delay))
const PEAK = 0.18
const ATTACK = 0.003

// Builds the tone when it plays and closes the engine after it, so nothing is held between notices
export function createChimePlayer(createContext: () => ToneContext | undefined) {
  return {
    play(chime: Chime): void {
      const context = createContext()
      if (!context) return
      const start = context.currentTime
      const bus = context.createGain()
      bus.connect(context.destination)
      for (const tap of ROOM) {
        const delay = context.createDelay(1)
        const level = context.createGain()
        delay.delayTime.setValueAtTime(tap.delay, start)
        level.gain.setValueAtTime(tap.level, start)
        bus.connect(delay)
        delay.connect(level)
        level.connect(context.destination)
      }
      let playing = 0
      const ended = () => {
        playing -= 1
        // Closing ends the engine's audio thread; a failure there leaves nothing to undo
        if (playing === 0) void context.close().catch(() => undefined)
      }
      for (const note of CHIMES[chime]) {
        for (const partial of WOOD) {
          const oscillator = context.createOscillator()
          const gain = context.createGain()
          const at = start + note.at
          oscillator.frequency.setValueAtTime(note.hz * partial.ratio, at)
          gain.gain.setValueAtTime(0, at)
          gain.gain.linearRampToValueAtTime(PEAK * partial.level, at + ATTACK)
          gain.gain.setTargetAtTime(0, at + ATTACK, partial.fade)
          oscillator.connect(gain)
          gain.connect(bus)
          oscillator.addEventListener('ended', ended)
          playing += 1
          oscillator.start(at)
          oscillator.stop(at + ATTACK + partial.fade * 6 + TAIL)
        }
      }
      // A window opened without a click may start its engine paused; if it stays so, the notice is silent
      void context.resume().catch(() => undefined)
    },
  }
}
