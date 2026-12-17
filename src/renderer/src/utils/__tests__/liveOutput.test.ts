import { describe, expect, it } from 'vitest'
import type { ModelOutputEvent } from '../../../../shared/types'
import {
  advanceLiveOutputFollow,
  formatLiveOutputTime,
  getLiveOutputEntryKey,
  isLiveOutputAtBottom,
  type LiveOutputEntry
} from '../liveOutput'

function sequencedEntry(seq: number, overrides: Partial<ModelOutputEvent> = {}): LiveOutputEntry {
  return {
    id: 'template-a',
    stream: 'stdout',
    text: `line-${seq}`,
    // Same timestamp for every entry: keys must not depend on it alone.
    timestamp: '2026-08-30T12:00:00.000Z',
    seq,
    ...overrides
  }
}

function sequencedRange(fromSeq: number, toSeq: number): LiveOutputEntry[] {
  const entries: LiveOutputEntry[] = []
  for (let seq = fromSeq; seq <= toSeq; seq += 1) entries.push(sequencedEntry(seq))
  return entries
}

describe('formatLiveOutputTime', () => {
  it('formats a valid timestamp the same way toLocaleTimeString did', () => {
    const timestamp = '2026-08-30T13:45:06.000Z'
    expect(formatLiveOutputTime(timestamp)).toBe(new Date(timestamp).toLocaleTimeString([], { hour12: false }))
  })

  it('returns the placeholder for an invalid timestamp', () => {
    expect(formatLiveOutputTime('not-a-date')).toBe('--:--:--')
  })

  it('returns a stable cached result on repeated calls', () => {
    const timestamp = '2026-08-30T01:02:03.000Z'
    expect(formatLiveOutputTime(timestamp)).toBe(formatLiveOutputTime(timestamp))
  })
})

describe('entry identity', () => {
  it('uses the store-assigned sequence for the key', () => {
    expect(getLiveOutputEntryKey(sequencedEntry(42))).toBe('template-a:42')
  })

  it('keeps the same key for a retained entry after the cap drops earlier entries', () => {
    const retained = sequencedEntry(7)
    const beforeTrim = [sequencedEntry(6), retained, sequencedEntry(8)]
    const afterTrim = beforeTrim.slice(1)

    expect(afterTrim[0]).toBe(retained)
    expect(getLiveOutputEntryKey(retained)).toBe(getLiveOutputEntryKey(beforeTrim[1]))
    // The old timestamp+index key would have changed here (index 1 -> 0).
    expect(getLiveOutputEntryKey(retained)).toBe('template-a:7')
  })

  it('distinguishes entries that share a timestamp', () => {
    expect(getLiveOutputEntryKey(sequencedEntry(1))).not.toBe(getLiveOutputEntryKey(sequencedEntry(2)))
  })
})

describe('advanceLiveOutputFollow', () => {
  it('counts every entry in a multi-entry batch, not one per batch', () => {
    const previous = { sessionId: 'template-a', lastSeq: 3 }
    const update = advanceLiveOutputFollow(previous, 'template-a', sequencedRange(1, 8))

    expect(update.newEntryCount).toBe(5)
    expect(update.state).toEqual({ sessionId: 'template-a', lastSeq: 8 })
  })

  it('keeps counting at the cap, where the array length no longer changes', () => {
    // Buffer holds the newest 400 entries (seq 101..500) after a batch of 5.
    const previous = { sessionId: 'template-a', lastSeq: 495 }
    const update = advanceLiveOutputFollow(previous, 'template-a', sequencedRange(101, 500))

    expect(update.newEntryCount).toBe(5)
    expect(update.state.lastSeq).toBe(500)
  })

  it('reports zero when nothing new arrived', () => {
    const entries = sequencedRange(1, 3)
    const update = advanceLiveOutputFollow({ sessionId: 'template-a', lastSeq: 3 }, 'template-a', entries)

    expect(update.newEntryCount).toBe(0)
  })

  it('resyncs without unread on a session switch, including first mount', () => {
    const switched = advanceLiveOutputFollow({ sessionId: 'template-a', lastSeq: 9 }, 'template-b', sequencedRange(1, 4))

    expect(switched.newEntryCount).toBe(0)
    expect(switched.state).toEqual({ sessionId: 'template-b', lastSeq: 4 })

    const firstMount = advanceLiveOutputFollow({ sessionId: null, lastSeq: 0 }, 'template-a', sequencedRange(1, 4))
    expect(firstMount.newEntryCount).toBe(0)
    expect(firstMount.state).toEqual({ sessionId: 'template-a', lastSeq: 4 })
  })

  it('counts arrivals after the buffer was cleared and the sequence restarted', () => {
    const cleared = advanceLiveOutputFollow({ sessionId: 'template-a', lastSeq: 9 }, 'template-a', [])
    expect(cleared).toEqual({ state: { sessionId: 'template-a', lastSeq: 0 }, newEntryCount: 0 })

    const afterClear = advanceLiveOutputFollow(cleared.state, 'template-a', sequencedRange(1, 3))
    expect(afterClear.newEntryCount).toBe(3)
  })

  it('treats a regressed sequence as a restart when no empty render intervened', () => {
    const update = advanceLiveOutputFollow({ sessionId: 'template-a', lastSeq: 400 }, 'template-a', sequencedRange(1, 2))

    expect(update.newEntryCount).toBe(2)
    expect(update.state.lastSeq).toBe(2)
  })

  it('resets tracking when no session is selected', () => {
    const update = advanceLiveOutputFollow({ sessionId: 'template-a', lastSeq: 9 }, null, sequencedRange(1, 2))

    expect(update).toEqual({ state: { sessionId: null, lastSeq: 0 }, newEntryCount: 0 })
  })
})

describe('isLiveOutputAtBottom', () => {
  it('treats positions within the threshold of the bottom as at bottom', () => {
    expect(isLiveOutputAtBottom(900, 1000, 100, 32)).toBe(true)
    expect(isLiveOutputAtBottom(868, 1000, 100, 32)).toBe(true)
    expect(isLiveOutputAtBottom(867, 1000, 100, 32)).toBe(false)
    expect(isLiveOutputAtBottom(0, 1000, 100, 32)).toBe(false)
  })
})
