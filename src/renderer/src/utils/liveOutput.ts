import type { StoredModelOutputEvent } from '../store/useStore'

export type LiveOutputEntry = StoredModelOutputEvent

const INVALID_TIME_LABEL = '--:--:--'
const TIME_FORMAT_CACHE_LIMIT = 1024

// One shared formatter instead of paying `toLocaleTimeString` setup (and
// `new Date`) for every row on every render; results are cached per
// timestamp. The fields mirror `toLocaleTimeString([], { hour12: false })`,
// which is what the view used before.
const timeFormatter = new Intl.DateTimeFormat(undefined, {
  hour: 'numeric',
  minute: 'numeric',
  second: 'numeric',
  hour12: false
})
const formattedTimeByTimestamp = new Map<string, string>()

export function formatLiveOutputTime(timestamp: string): string {
  const cached = formattedTimeByTimestamp.get(timestamp)
  if (cached !== undefined) return cached

  const date = new Date(timestamp)
  const formatted = Number.isNaN(date.getTime()) ? INVALID_TIME_LABEL : timeFormatter.format(date)

  if (formattedTimeByTimestamp.size >= TIME_FORMAT_CACHE_LIMIT) {
    const oldest = formattedTimeByTimestamp.keys().next().value
    if (oldest !== undefined) formattedTimeByTimestamp.delete(oldest)
  }
  formattedTimeByTimestamp.set(timestamp, formatted)
  return formatted
}

export function getLiveOutputEntryKey(entry: LiveOutputEntry): string {
  return `${entry.id}:${entry.seq}`
}

export interface LiveOutputFollowState {
  sessionId: string | null
  lastSeq: number
}

export const INITIAL_LIVE_OUTPUT_FOLLOW_STATE: LiveOutputFollowState = {
  sessionId: null,
  lastSeq: 0
}

export interface LiveOutputFollowUpdate {
  state: LiveOutputFollowState
  newEntryCount: number
}

/**
 * Advances follow tracking for the selected session and reports how many
 * entries arrived since the previous call.
 *
 * The count is derived from sequence numbers, not array length, so it stays
 * correct when the buffer is at its cap (length frozen while entries still
 * arrive) and when one batch carries several entries (previously counted
 * as a single chunk). Switching sessions and clearing the buffer report
 * zero new entries and simply resync the tracked sequence.
 */
export function advanceLiveOutputFollow(
  previous: LiveOutputFollowState,
  sessionId: string | null,
  entries: readonly LiveOutputEntry[]
): LiveOutputFollowUpdate {
  if (sessionId === null) {
    return { state: { sessionId: null, lastSeq: 0 }, newEntryCount: 0 }
  }

  const lastSeq = entries.length > 0 ? entries[entries.length - 1].seq : 0

  // Session switch (including first mount): resync without counting the
  // new session's existing entries as unread.
  if (previous.sessionId !== sessionId) {
    return { state: { sessionId, lastSeq }, newEntryCount: 0 }
  }

  // Buffer cleared for this session: forget the old sequence so entries
  // appended afterwards are counted from the restarted sequence.
  if (entries.length === 0) {
    return { state: { sessionId, lastSeq: 0 }, newEntryCount: 0 }
  }

  // `lastSeq < previous.lastSeq` means the sequence restarted (buffer was
  // cleared and refilled between renders); every entry up to `lastSeq`
  // arrived since the clear.
  const newEntryCount =
    lastSeq > previous.lastSeq ? lastSeq - previous.lastSeq : lastSeq < previous.lastSeq ? lastSeq : 0

  return { state: { sessionId, lastSeq }, newEntryCount }
}

export function isLiveOutputAtBottom(
  scrollTop: number,
  scrollHeight: number,
  clientHeight: number,
  thresholdPx: number
): boolean {
  return scrollTop + clientHeight >= scrollHeight - thresholdPx
}
