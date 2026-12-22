import { open } from 'node:fs/promises'
import { connectTo, defaultConfigDir, defaultEndpoint } from '@dck/adapter-node-net'
import { silentLogger } from '@dck/core'
import { signalAgent } from './agent-signal.ts'
import { isDaemonCommand, runDaemonCommand } from './daemon-command.ts'
import { readHookInput } from './hook-input.ts'

const endpoint = process.env.DCK_ENDPOINT ?? defaultEndpoint()
const configDir = process.env.DCK_CONFIG_DIR ?? defaultConfigDir()
const args = process.argv.slice(2)
const [command] = args
const io = {
  endpoint,
  connect: (target: string) => connectTo(target, silentLogger),
  out: (text: string) => process.stdout.write(text),
  err: (text: string) => process.stderr.write(text),
}

// A subagent's meta file is a few hundred bytes; a bigger one is not what it should be
const SMALL_FILE = 16 * 1024

async function readSmallFile(path: string): Promise<string | undefined> {
  try {
    const handle = await open(path, 'r')
    try {
      const buffer = Buffer.alloc(SMALL_FILE)
      const { bytesRead } = await handle.read(buffer, 0, SMALL_FILE, 0)
      return bytesRead < SMALL_FILE ? buffer.toString('utf8', 0, bytesRead) : undefined
    } finally {
      await handle.close()
    }
  } catch {
    // Not written (yet): the subagent shows without its task
    return undefined
  }
}

// The global keys run `dck toggle` and `dck preview` on every press (D30) and coding agents' hooks run
// `dck agent signal` on every event, so only the socket and the protocol load up front: the settings, the
// catalogs, the daemon and the extensions come in by import() when needed
if (isDaemonCommand(command)) {
  process.exitCode = await runDaemonCommand(command, {
    ...io,
    translate: async () => (await import('./full-cli.ts')).translatorForUser(configDir),
  })
} else if (command === 'agent' && args[1] === 'signal') {
  await signalAgent(args.slice(2), {
    ...io,
    env: process.env,
    readInput: () => readHookInput(process.stdin),
    readFile: readSmallFile,
  })
} else if (command === 'daemon') {
  await (await import('./daemon-process.ts')).runDaemonProcess(endpoint)
} else {
  process.exitCode = await (await import('./full-cli.ts')).runFullCli(args, { ...io, configDir })
}
