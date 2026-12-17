import { parentPort, workerData } from 'node:worker_threads'
import { listBackendsFromDirectory, listModelsFromDirectory, listTemplatesFromDirectory } from './catalog'
import { loadUsageSessions, migrateLegacyUsageLedger } from './usageSessions'

export type ScanRequest =
  | { kind: 'history'; path: string; ledger: string; marker: string }
  | { kind: 'models' | 'backends' | 'templates'; path: string }

function scan(request: ScanRequest) {
  switch (request.kind) {
    case 'history':
      migrateLegacyUsageLedger(request.ledger, request.path, request.marker)
      return loadUsageSessions(request.path)
    case 'models': return listModelsFromDirectory(request.path)
    case 'backends': return listBackendsFromDirectory(request.path)
    case 'templates': return listTemplatesFromDirectory(request.path)
  }
}

parentPort?.postMessage(scan(workerData))
