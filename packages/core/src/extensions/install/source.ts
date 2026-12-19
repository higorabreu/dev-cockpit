// Where `dck ext install` reads an extension from, told apart by the shape of the argument
export type InstallSource = { readonly kind: 'folder'; readonly path: string }

// As npm does, a folder is written as a path, so a bare word is never one
const FOLDER = /^(\.|\/|~|\\|[A-Za-z]:[\\/])/

export function parseInstallSource(text: string): InstallSource | undefined {
  if (FOLDER.test(text)) return { kind: 'folder', path: text }
  return undefined
}

// What the install writes beside the extension, so a later update knows where it came from
export type SourceRecord = { readonly kind: 'folder'; readonly path: string }
