import type { ModelFileInfo } from '../store/useStore'

function key(path: string): string {
  return path.trim().replace(/\\/g, '/').toLowerCase()
}

export function indexModels(models: ModelFileInfo[]) {
  const paths = new Map<string, string>()
  const names = new Map<string, string | null>()
  for (const { path } of models) {
    const normalized = key(path)
    const name = normalized.split('/').pop()!
    paths.set(normalized, path)
    names.set(name, names.has(name) ? null : path)
  }
  return (path?: string) => {
    if (!path?.trim()) return undefined
    const normalized = key(path)
    if (paths.has(normalized)) return path
    return names.get(normalized.split('/').pop()!) ?? undefined
  }
}
