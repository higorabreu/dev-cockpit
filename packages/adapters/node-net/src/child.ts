import { type ChildProcess, fork } from 'node:child_process'
import {
  type ChildChannel,
  type ChildChannelOptions,
  type Logger,
  type Message,
  parseMessage,
  type Transport,
} from '@dck/core'

// Messages arrive already parsed over a Node IPC channel; they are still checked as JSON-RPC
function receive(raw: unknown, listener: (message: Message) => void, logger: Logger) {
  const parsed = parseMessage(raw)
  if (parsed.ok) listener(parsed.value)
  else logger.warn('ipc message ignored', { reason: parsed.error.message })
}

function transportOfChild(child: ChildProcess, logger: Logger): Transport {
  const closeListeners = new Set<() => void>()
  let closed = false
  const closeOnce = () => {
    if (closed) return
    closed = true
    for (const listener of closeListeners) listener()
  }
  child.once('disconnect', closeOnce)
  child.once('exit', closeOnce)
  child.once('error', closeOnce)
  return {
    send(message) {
      if (!child.connected) return
      child.send(message, (error) => {
        if (error) logger.warn('ipc message not sent', { error: String(error) })
      })
    },
    onMessage(listener) {
      const handle = (raw: unknown) => receive(raw, listener, logger)
      child.on('message', handle)
      return () => child.off('message', handle)
    },
    onClose(listener) {
      closeListeners.add(listener)
      return () => closeListeners.delete(listener)
    },
    close() {
      if (child.connected) child.disconnect()
    },
  }
}

// Runs `script` with this process's own binary (Electron as Node in the packaged app) and a Node IPC
// channel. Its output goes to this process's stderr, the daemon's log, so a stray `console.log` cannot
// reach the channel
export function spawnChildChannel(options: ChildChannelOptions, logger: Logger): ChildChannel {
  const child = fork(options.script, [...options.args], {
    env: { ...options.env },
    // Not the parent's flags, such as an inspector port
    execArgv: [],
    stdio: ['ignore', 2, 2, 'ipc'],
    serialization: 'json',
  })
  // A child that cannot start emits `error`, and may also emit `exit`; listeners hear one end
  const exitListeners = new Set<() => void>()
  let exited = false
  const exitOnce = () => {
    if (exited) return
    exited = true
    for (const listener of exitListeners) listener()
  }
  child.once('exit', exitOnce)
  child.on('error', (error) => {
    logger.warn('child process error', { error: String(error) })
    exitOnce()
  })
  return {
    transport: transportOfChild(child, logger),
    kill() {
      if (!exited) child.kill('SIGKILL')
    },
    onExit(listener) {
      exitListeners.add(listener)
      return () => exitListeners.delete(listener)
    },
  }
}

// The child's side of the channel; undefined when the process was not started with one
export function parentChannel(logger: Logger): Transport | undefined {
  const send = process.send?.bind(process)
  if (send === undefined) return undefined
  return {
    send(message) {
      if (process.connected) send(message)
    },
    onMessage(listener) {
      const handle = (raw: unknown) => receive(raw, listener, logger)
      process.on('message', handle)
      return () => process.off('message', handle)
    },
    onClose(listener) {
      process.on('disconnect', listener)
      return () => process.off('disconnect', listener)
    },
    close() {
      if (process.connected) process.disconnect()
    },
  }
}
