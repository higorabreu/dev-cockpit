import { saveStep } from '../files/disk-change.ts'
import { type ErrorBody, errorBody } from '../ipc/protocol.ts'
import type {
  Cancel,
  Clipboard,
  Clock,
  Display,
  DockWindow,
  DownloadedFile,
  FileChange,
  FileStamp,
  FileStore,
  InstallOutcome,
  Point,
  PtyExit,
  PtyHost,
  PtyOptions,
  PtySession,
  Rectangle,
  Release,
  ReleaseAsset,
  ReleaseSource,
  Scheduler,
  Screen,
  SecretStore,
  StateFiles,
  TranscriptFiles,
  UpdateInstaller,
} from '../ports/index.ts'
import { silentLogger } from '../ports/logger.ts'
import { fail, ok, type Result } from '../result.ts'
import { createViewsService } from '../views/views-service.ts'

export class FakeClock implements Clock {
  constructor(public time = 0) {}
  now() {
    return this.time
  }
}

export class FakeScheduler implements Scheduler {
  private time = 0
  private tasks: { at: number; task: () => void; cancelled: boolean }[] = []

  after(milliseconds: number, task: () => void): Cancel {
    const entry = { at: this.time + milliseconds, task, cancelled: false }
    this.tasks.push(entry)
    return () => {
      entry.cancelled = true
    }
  }

  advance(milliseconds: number) {
    this.time += milliseconds
    const due = this.tasks.filter((entry) => !entry.cancelled && entry.at <= this.time)
    this.tasks = this.tasks.filter((entry) => !due.includes(entry))
    for (const entry of due) entry.task()
  }
}

export class MemoryClipboard implements Clipboard {
  constructor(public text = '') {}
  async readText() {
    return this.text
  }
  async writeText(text: string) {
    this.text = text
  }
}

export class MemorySecretStore implements SecretStore {
  private readonly entries = new Map<string, string>()
  async get(key: string) {
    return ok(this.entries.get(key))
  }
  async set(key: string, value: string) {
    this.entries.set(key, value)
    return ok(undefined)
  }
  async delete(key: string) {
    this.entries.delete(key)
    return ok(undefined)
  }
}

const contains = (rectangle: Rectangle, point: Point) =>
  point.x >= rectangle.x &&
  point.x < rectangle.x + rectangle.width &&
  point.y >= rectangle.y &&
  point.y < rectangle.y + rectangle.height

const distance = (rectangle: Rectangle, point: Point) =>
  Math.hypot(
    point.x - (rectangle.x + rectangle.width / 2),
    point.y - (rectangle.y + rectangle.height / 2),
  )

export class FakeScreen implements Screen {
  constructor(
    public displays: readonly Display[],
    public cursor: Point,
  ) {}

  cursorPoint() {
    return this.cursor
  }

  displayNearest(point: Point): Display {
    const inside = this.displays.find((display) => contains(display.bounds, point))
    const nearest = [...this.displays].sort(
      (a, b) => distance(a.bounds, point) - distance(b.bounds, point),
    )[0]
    const display = inside ?? nearest
    if (!display) throw new Error('FakeScreen has no displays')
    return display
  }
}

// Mimics the X11 window manager, which ignores the requested position before showing when it is (0,0)
export class FakeDockWindow implements DockWindow {
  private visible = false
  private focused = false
  private current: Rectangle = { x: 0, y: 0, width: 0, height: 0 }
  private pending: Rectangle = { x: 0, y: 0, width: 0, height: 0 }
  // Only the first focus after a show is granted, as Wayland does with an app it does not trust
  refusesFocus = false
  private justShown = false
  readonly calls: string[] = []

  constructor(private readonly ignoresOriginBeforeShow = false) {}

  isVisible() {
    return this.visible
  }
  isFocused() {
    return this.focused
  }
  bounds() {
    return this.current
  }
  setBounds(bounds: Rectangle) {
    this.calls.push('setBounds')
    if (this.visible) this.current = bounds
    else this.pending = bounds
  }
  show() {
    this.calls.push('show')
    this.visible = true
    this.justShown = true
    const lost = this.ignoresOriginBeforeShow && this.pending.x === 0 && this.pending.y === 0
    this.current = lost ? { ...this.pending, x: 3744, y: 32, height: 1080 } : this.pending
  }
  hide() {
    this.calls.push('hide')
    this.visible = false
    this.focused = false
  }
  focus() {
    this.calls.push('focus')
    if (this.visible && (this.justShown || !this.refusesFocus)) this.focused = true
    this.justShown = false
  }
  blur() {
    this.focused = false
  }
}

export class FakePtySession implements PtySession {
  readonly pid = 1
  readonly written: string[] = []
  size: { cols: number; rows: number }
  readonly env: Readonly<Record<string, string>>
  readonly cwd: string | undefined
  killed = false
  private readonly dataListeners = new Set<(data: string) => void>()
  private readonly exitListeners = new Set<(exit: PtyExit) => void>()

  constructor(options: PtyOptions) {
    this.size = { cols: options.cols, rows: options.rows }
    this.cwd = options.cwd
    this.env = options.env ?? {}
  }

  write(data: string) {
    this.written.push(data)
  }
  resize(cols: number, rows: number) {
    this.size = { cols, rows }
  }
  kill() {
    this.killed = true
  }
  onData(listener: (data: string) => void) {
    this.dataListeners.add(listener)
    return () => this.dataListeners.delete(listener)
  }
  onExit(listener: (exit: PtyExit) => void) {
    this.exitListeners.add(listener)
    return () => this.exitListeners.delete(listener)
  }
  emitData(data: string) {
    for (const listener of this.dataListeners) listener(data)
  }
  emitExit(exit: PtyExit) {
    for (const listener of this.exitListeners) listener(exit)
  }
}

export class FakePtyHost implements PtyHost {
  readonly sessions: FakePtySession[] = []
  spawn(options: PtyOptions) {
    const session = new FakePtySession(options)
    this.sessions.push(session)
    return session
  }
}

// Views service with no network or file: every fetch returns an empty list
export function createFakeViews(views: readonly string[] = ['review', 'mine']) {
  return createViewsService({
    views,
    source: async () => ({ items: async () => ok([]) }),
    cache: { load: async () => undefined, save: async () => undefined },
    clock: { now: () => 1000 },
    logger: silentLogger,
  })
}

// Answers each `latest()` with the next reply; the last one repeats
export class FakeReleaseSource implements ReleaseSource {
  calls = 0
  constructor(public replies: Result<Release | undefined, ErrorBody>[] = [ok(undefined)]) {}
  async latest() {
    const reply = this.replies[Math.min(this.calls, this.replies.length - 1)] ?? ok(undefined)
    this.calls += 1
    return reply
  }
}

// Serves files by address and records what it was asked to do; nothing touches the disk
export class FakeUpdateInstaller implements UpdateInstaller {
  readonly texts = new Map<string, Result<string, ErrorBody>>()
  readonly downloads = new Map<string, Result<DownloadedFile, ErrorBody>>()
  outcome: Result<InstallOutcome, ErrorBody> = ok('installed')
  readonly installed: string[] = []
  readonly discarded: string[] = []
  progress: readonly number[] = []
  async readText(url: string) {
    return this.texts.get(url) ?? fail(errorBody('DCK-UPD-004', url))
  }
  async download(asset: ReleaseAsset, onProgress: (fraction: number) => void) {
    for (const fraction of this.progress) onProgress(fraction)
    return this.downloads.get(asset.url) ?? fail(errorBody('DCK-UPD-004', asset.url))
  }
  async install(file: string) {
    this.installed.push(file)
    return this.outcome
  }
  async discard(file: string) {
    this.discarded.push(file)
  }
}

// FNV-1a: a stand-in for the adapter's SHA-256, distinct enough for a few test files
function fakeHash(bytes: Uint8Array) {
  let hash = 0x811c9dc5
  for (const byte of bytes) hash = Math.imul(hash ^ byte, 0x01000193) >>> 0
  return hash.toString(16)
}

// Files in memory by path, with the calls the code made; `emit` plays a change another program made
export class MemoryFileStore implements FileStore {
  readonly files = new Map<string, { bytes: Uint8Array; mtimeMs: number }>()
  readonly calls: string[] = []
  private readonly listeners = new Map<string, Set<(change: FileChange) => void>>()
  private time = 1000

  put(path: string, content: string | Uint8Array) {
    const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content
    this.files.set(path, { bytes, mtimeMs: this.time++ })
  }
  stampOf(path: string): FileStamp | undefined {
    const file = this.files.get(path)
    return file && { size: file.bytes.length, mtimeMs: file.mtimeMs, hash: fakeHash(file.bytes) }
  }
  emit(path: string, change: FileChange) {
    for (const listener of this.listeners.get(path) ?? []) listener(change)
  }

  async stat(path: string) {
    this.calls.push(`stat ${path}`)
    const file = this.files.get(path)
    return file
      ? ok({ size: file.bytes.length, mtimeMs: file.mtimeMs })
      : fail(errorBody('DCK-FIL-001', path))
  }
  async head(path: string, length: number) {
    this.calls.push(`head ${path}`)
    const file = this.files.get(path)
    return file ? ok(file.bytes.subarray(0, length)) : fail(errorBody('DCK-FIL-001', path))
  }
  async read(path: string) {
    this.calls.push(`read ${path}`)
    const file = this.files.get(path)
    const stamp = this.stampOf(path)
    return file && stamp ? ok({ bytes: file.bytes, stamp }) : fail(errorBody('DCK-FIL-001', path))
  }
  async write(path: string, bytes: Uint8Array, expected: FileStamp | null) {
    this.calls.push(`write ${path}`)
    const disk = this.stampOf(path)
    if (saveStep(expected, disk) === 'conflict') return ok({ kind: 'changed' as const, disk })
    this.put(path, bytes)
    return ok({ kind: 'written' as const, stamp: this.stampOf(path) as FileStamp })
  }
  watch(path: string, _since: FileStamp | undefined, listener: (change: FileChange) => void) {
    this.calls.push(`watch ${path}`)
    const listeners = this.listeners.get(path) ?? new Set()
    listeners.add(listener)
    this.listeners.set(path, listeners)
    return ok(() => {
      listeners.delete(listener)
    })
  }
}

// Transcript files in memory by path, with every slice the code read
export class MemoryTranscriptFiles implements TranscriptFiles {
  readonly files = new Map<string, { bytes: Uint8Array; mtimeMs: number }>()
  readonly slices: string[] = []

  put(path: string, content: string, mtimeMs: number) {
    this.files.set(path, { bytes: new TextEncoder().encode(content), mtimeMs })
  }

  async list(root: string, levels: number) {
    const below = (path: string) =>
      path.startsWith(`${root}/`) && path.slice(root.length + 1).split('/').length === levels + 1
    return [...this.files]
      .filter(([path]) => below(path) && path.endsWith('.jsonl'))
      .map(([path, file]) => ({ path, size: file.bytes.length, mtimeMs: file.mtimeMs }))
  }

  async slice(path: string, start: number, length: number) {
    this.slices.push(`${path}@${start}`)
    return this.files.get(path)?.bytes.slice(start, start + length)
  }

  async size(path: string) {
    return this.files.get(path)?.bytes.length
  }

  // Appends to a file and tells its watchers, as the agent writing a line would
  append(path: string, content: string) {
    const added = new TextEncoder().encode(content)
    const before = this.files.get(path)?.bytes ?? new Uint8Array()
    const bytes = new Uint8Array(before.length + added.length)
    bytes.set(before)
    bytes.set(added, before.length)
    this.files.set(path, { bytes, mtimeMs: this.files.get(path)?.mtimeMs ?? 0 })
    this.changed(path)
  }

  changed(path: string) {
    for (const listener of this.watchers.get(path) ?? []) listener()
  }

  watching(path: string): number {
    return this.watchers.get(path)?.size ?? 0
  }

  watch(path: string, onChange: () => void) {
    const listeners = this.watchers.get(path) ?? new Set()
    listeners.add(onChange)
    this.watchers.set(path, listeners)
    return () => {
      listeners.delete(onChange)
    }
  }

  private readonly watchers = new Map<string, Set<() => void>>()
}

// State files in memory by path; a path in `unreadable` fails as a disk error would
export class MemoryStateFiles implements StateFiles {
  readonly files = new Map<string, string>()
  readonly unreadable = new Set<string>()

  async read(path: string) {
    if (this.unreadable.has(path)) return fail(errorBody('DCK-FIL-001', path))
    return ok(this.files.get(path))
  }
  async write(path: string, text: string) {
    this.files.set(path, text)
    return ok(undefined)
  }
  async list(folder: string) {
    const prefix = `${folder}/`
    return ok(
      [...this.files.keys()]
        .filter((path) => path.startsWith(prefix) && !path.slice(prefix.length).includes('/'))
        .map((path) => path.slice(prefix.length)),
    )
  }
  async size(path: string) {
    const text = this.files.get(path)
    return ok(text === undefined ? undefined : new TextEncoder().encode(text).length)
  }
}
