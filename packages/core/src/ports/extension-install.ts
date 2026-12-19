import type { PackageEntry, PackageFile } from '../extensions/install/package.ts'
import type { ErrorBody } from '../ipc/protocol.ts'
import type { Result } from '../result.ts'

export interface FolderPackage {
  // The folder as the user's system names it, for the summary and the source record
  readonly location: string
  readonly entries: readonly PackageEntry[]
}

// The user's extensions folder and the local folders an extension is installed from
export interface ExtensionFolders {
  // Links are reported, never followed; past the package limits it stops with DCK-EXT-006
  read(folder: string): Promise<Result<FolderPackage, ErrorBody>>
  // Writes into a hidden staging folder, then renames it to `<extensions>/<name>`; the copy in `replacing`
  // leaves first and comes back if anything fails, and the rename into place is always the last change
  install(
    name: string,
    files: readonly PackageFile[],
    replacing?: string,
  ): Promise<Result<string, ErrorBody>>
  // Renames the folder into the hidden staging folder, then deletes it there; one already gone is fine
  remove(location: string): Promise<Result<void, ErrorBody>>
  // Where an installed extension with this name lives
  locationOf(name: string): string
}

// An npm tarball: downloaded within the size limit, its SHA-512 compared with `integrity` before it is
// inflated, and returned as the tar archive inside
export interface TarballDownload {
  download(url: string, integrity: string): Promise<Result<Uint8Array, ErrorBody>>
}

export interface GitSnapshotResult {
  // The tar archive of the commit's tree, with nothing checked out on disk
  readonly archive: Uint8Array
  readonly commit: string
}

// A repository at a branch or a tag, cloned shallow into a temporary folder removed in every case
export interface GitSnapshot {
  snapshot(url: string, ref: string | undefined): Promise<Result<GitSnapshotResult, ErrorBody>>
}
