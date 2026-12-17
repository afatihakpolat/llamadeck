import { EventEmitter } from 'node:events'
import { afterEach, expect, it, vi } from 'vitest'
import { invalidateCatalog, scanBackends, scanModels } from '../backgroundScans'

const workers = vi.hoisted(() => [] as EventEmitter[])
vi.mock('../scanWorker?modulePath', () => ({ default: 'worker.js' }))
vi.mock('node:worker_threads', () => ({
  Worker: class extends EventEmitter {
    constructor() {
      super()
      workers.push(this)
    }
  }
}))

afterEach(() => {
  invalidateCatalog()
  workers.length = 0
  vi.useRealTimers()
})

it('shares pending scans, separates roots and expires cached results', async () => {
  vi.useFakeTimers()
  const first = scanModels('one')
  expect(scanModels('one')).toBe(first)
  workers[0].emit('message', [])
  await first
  expect(scanModels('one')).toBe(first)
  vi.advanceTimersByTime(3000)
  const fresh = scanModels('one')
  expect(fresh).not.toBe(first)
  const other = scanModels('two')
  expect(other).not.toBe(fresh)
  workers[1].emit('message', [])
  workers[2].emit('message', [])
  await Promise.all([fresh, other])
})

it('retries after worker errors and invalidates on catalog mutations', async () => {
  const failed = scanBackends('backend')
  workers[0].emit('error', new Error('scan failed'))
  await expect(failed).rejects.toThrow('scan failed')
  const retry = scanBackends('backend')
  workers[1].emit('message', [])
  await retry
  invalidateCatalog()
  const fresh = scanBackends('backend')
  expect(fresh).not.toBe(retry)
  workers[2].emit('exit', 1)
  await expect(fresh).rejects.toThrow('without a result')
})

it('does not let a late scan overwrite newer results after deletion', async () => {
  const old = scanModels('models')
  invalidateCatalog()
  const fresh = scanModels('models')
  workers[1].emit('message', [])
  await fresh
  workers[0].emit('message', [{ name: 'deleted.gguf' }])
  await expect(old).resolves.toEqual([])
})
