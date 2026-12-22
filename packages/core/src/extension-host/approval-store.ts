import type { ErrorBody } from '../ipc/protocol.ts'
import type { Logger } from '../ports/logger.ts'
import type { StateFiles } from '../ports/state-files.ts'
import type { Result } from '../result.ts'
import { type Approvals, parseApprovals, serializeApprovals } from './approval.ts'

export interface ApprovalStore {
  // Empty when there is no file; an unreadable or invalid file approves nothing and is logged
  read(): Promise<Approvals>
  write(approvals: Approvals): Promise<Result<void, ErrorBody>>
}

export interface ApprovalStoreOptions {
  readonly files: StateFiles
  // The approvals file in the app's config directory
  readonly path: string
  readonly logger: Logger
}

export function createApprovalStore(options: ApprovalStoreOptions): ApprovalStore {
  const { files, path: file, logger } = options
  return {
    async read() {
      const read = await files.read(file)
      if (!read.ok) {
        logger.warn('extension approvals unreadable', { file, error: read.error.message })
        return {}
      }
      const parsed = parseApprovals(read.value)
      if (parsed.kind === 'read') return parsed.approvals
      logger.warn('extension approvals invalid, nothing approved', { file })
      return {}
    },
    write: (approvals) => files.write(file, serializeApprovals(approvals)),
  }
}
