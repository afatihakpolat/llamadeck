import { Worker } from 'node:worker_threads'
import workerPath from './scanWorker?modulePath'
import type { ScanRequest } from './scanWorker'
import type { BackendEntry, ModelEntry } from './catalog'
import type { Template } from '../shared/types'
import type { UsagePersistedSession } from './usageSessions'

function runScan<T>(request: ScanRequest): Promise<T[]> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(workerPath, { workerData: request })
    worker.once('message', resolve)
    worker.once('error', reject)
    worker.once('exit', code => reject(new Error(`Scan ended without a result (exit ${code})`)))
  })
}

// Share concurrent reads and short bursts of navigation. Explicit mutations
// invalidate immediately, external changes are picked up on the next fresh scan.
const CATALOG_TTL_MS = 2000
function cachedScan<T>(kind: 'models' | 'backends') {
  let cached: { path: string; result: Promise<T[]>; expires: number } | undefined
  return {
    read(path: string) {
      if (cached?.path === path && Date.now() < cached.expires) return cached.result
      // A mutation may trigger a second scan before the first one finishes.
      // Older callers should then receive the newer result for the same root.
      const result: Promise<T[]> = runScan<T>({ kind, path }).then(rows => {
        if (cached?.path === path && cached.result !== result) return cached.result
        return rows
      })
      const entry = { path, result, expires: Infinity }
      cached = entry
      result.then(
        () => { entry.expires = Date.now() + CATALOG_TTL_MS },
        () => { if (cached === entry) cached = undefined }
      )
      return result
    },
    clear() { cached = undefined }
  }
}

const models = cachedScan<ModelEntry>('models')
const backends = cachedScan<BackendEntry>('backends')
export const scanModels = models.read
export const scanBackends = backends.read
export function invalidateCatalog() {
  models.clear()
  backends.clear()
}

export const scanTemplates = (path: string) => runScan<Template>({ kind: 'templates', path })
export const loadHistory = (ledger: string, path: string, marker: string) =>
  runScan<UsagePersistedSession>({ kind: 'history', ledger, path, marker })
