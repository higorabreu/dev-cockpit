import type { ExtensionTheme, ThemeFiles, UserThemes } from '@dck/core'

interface Source<T> {
  list(): Promise<T>
  onChange(listener: (value: T) => void): () => void
}

// What the window gets: the user's folder and the extensions' themes, sent whole when either changes
export function combineThemeFiles(
  user: Source<UserThemes>,
  extensions: Source<readonly ExtensionTheme[]>,
) {
  const list = async (): Promise<ThemeFiles> => {
    const [folder, declared] = await Promise.all([user.list(), extensions.list()])
    return { ...folder, extensions: declared }
  }
  return {
    list,
    onChange(listener: (themes: ThemeFiles) => void): () => void {
      const send = () => void list().then(listener)
      const stops = [user.onChange(send), extensions.onChange(send)]
      return () => {
        for (const stop of stops) stop()
      }
    },
  }
}
