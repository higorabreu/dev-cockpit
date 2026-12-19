export interface Project {
  readonly name: string
  readonly path: string
  // Time of the repository's last activity, to sort what was never opened
  readonly activity?: number
  // Pinned by the user: always goes to the top of the list
  readonly favorite?: boolean
}

// The repositories under a folder, down to `depth` levels of folders, with the submodules each declares
export interface ProjectScanner {
  scan(root: string, depth: number): Promise<readonly Project[]>
}

export interface ProjectCatalog {
  // Already sorted: pinned, then recently opened, then most active
  list(): Promise<readonly Project[]>
  touch(path: string): Promise<void>
  // Pins or unpins the project and returns its new state
  toggleFavorite(path: string): Promise<boolean>
}
