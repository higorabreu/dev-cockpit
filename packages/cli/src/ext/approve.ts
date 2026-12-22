import {
  type ApprovalGrowth,
  type ApprovalRequest,
  approvalGrowth,
  approve,
  isCovered,
  type LoadReport,
  type PermissionLine,
  permissionLines,
  requestOf,
  type Translate,
} from '@dck/core'
import { EXIT } from '../exit-codes.ts'
import type { ExtDeps } from './commands.ts'
import { describeFailure, printable } from './text.ts'

interface Io {
  out(text: string): void
  err(text: string): void
  readonly t: Translate
}

const YES_FLAGS = new Set(['--yes', '-y'])
// Both languages' words are accepted in both, so a habit from one never reads as a refusal
export const AFFIRMATIVE = new Set(['y', 'yes', 's', 'sim'])

function permissionText(line: PermissionLine, t: Translate): string {
  if (line.kind === 'code') return t('cli.ext.permission.code')
  if (line.kind === 'connection') return t('cli.ext.permission.connection')
  return t('cli.ext.permission.host', { host: line.host })
}

// Every permission under one label, aligned after it as the other fields of the summary are
export function permissionRows(request: ApprovalRequest, field: string, t: Translate): string[] {
  const texts = permissionLines(request).map((line) => permissionText(line, t))
  const indent = ' '.repeat(field.length)
  return texts.map((text, index) => (index === 0 ? `${field}${text}` : `${indent}${text}`))
}

// What an earlier approval did not cover; nothing when there was no earlier approval
export function growthLines(growth: ApprovalGrowth, t: Translate): string[] {
  return [
    ...(growth.source ? [t('cli.ext.approve.growth.source')] : []),
    ...growth.network.map((entry) =>
      entry === 'connection'
        ? t('cli.ext.permission.connection')
        : t('cli.ext.permission.host', { host: entry }),
    ),
  ]
}

export async function runApprove(
  args: readonly string[],
  report: LoadReport,
  io: Io,
  deps: ExtDeps,
): Promise<number> {
  const { t } = io
  const yes = args.some((arg) => YES_FLAGS.has(arg))
  const [id, ...extra] = args.filter((arg) => !YES_FLAGS.has(arg))
  if (id === undefined || extra.length > 0) {
    io.err(`${t('cli.ext.usage')}\n`)
    return EXIT.usage
  }
  const extension = [...report.active, ...report.disabled].find(
    (candidate) => candidate.source === 'installed' && candidate.manifest.id === id,
  )
  if (extension === undefined) {
    io.err(`${printable(t('cli.ext.remove.notInstalled', { id }))}\n`)
    return EXIT.usage
  }
  const request = requestOf(extension)
  if (request === undefined) {
    io.out(`${printable(t('cli.ext.approve.noCode', { id }))}\n`)
    return EXIT.ok
  }
  const approvals = await deps.approvals.read()
  const earlier = approvals[id]
  const growth = approvalGrowth(earlier, request)
  if (isCovered(growth)) {
    io.out(`${printable(t('cli.ext.approve.already', { id }))}\n`)
    return EXIT.ok
  }
  if (!yes && !deps.interactive) {
    io.err(`${t('cli.ext.approve.needsYes')}\n`)
    return EXIT.usage
  }

  const { manifest } = extension
  const field = `  ${t('cli.ext.install.label.permissions')}  `
  const grown = earlier === undefined ? [] : growthLines(growth, t)
  const lines = [
    `${manifest.id} ${manifest.version}  ${manifest.name}`,
    ...permissionRows(request, field, t),
    ...(grown.length === 0
      ? []
      : [t('cli.ext.approve.growth'), ...grown.map((line) => `  ${line}`)]),
  ]
  io.out(`${lines.map(printable).join('\n')}\n`)
  if (!yes) {
    const answer = await deps.ask(printable(t('cli.ext.approve.ask', { id })))
    if (!AFFIRMATIVE.has(answer.trim().toLowerCase())) {
      io.out(`${t('cli.ext.approve.declined')}\n`)
      return EXIT.failed
    }
  }
  const written = await deps.approvals.write(approve(approvals, id, request, deps.now()))
  if (!written.ok) {
    io.err(`${describeFailure(written.error, t)}\n`)
    return EXIT.failed
  }
  io.out(`${printable(t('cli.ext.approve.done', { id }))}\n`)
  return EXIT.ok
}
