import type { ErrorBody } from '../ipc/protocol.ts'
import type { Result } from '../result.ts'

export interface StateWriteOptions {
  // Only the user may read the file and the folder it creates
  readonly private?: boolean
}

// The small files the app keeps for itself (settings, open tabs, caches, themes), read and written whole
// as text. Never logs a file's content
export interface StateFiles {
  // Undefined when there is no file, or no folder for it
  read(path: string): Promise<Result<string | undefined, ErrorBody>>
  // Creates the folder, writes beside the file and renames over it, so no reader sees half a file
  write(path: string, text: string, options?: StateWriteOptions): Promise<Result<void, ErrorBody>>
  // The names of the files in a folder, sub folders left out; empty when the folder is missing
  list(folder: string): Promise<Result<readonly string[], ErrorBody>>
  // In bytes; undefined when there is no file
  size(path: string): Promise<Result<number | undefined, ErrorBody>>
}
