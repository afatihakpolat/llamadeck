import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { Terminal, Trash2 } from 'lucide-react'
import type { RunningStatus } from '../../../shared/types'
import { useStore } from '../store/useStore'
import {
  INITIAL_LIVE_OUTPUT_FOLLOW_STATE,
  advanceLiveOutputFollow,
  formatLiveOutputTime,
  getLiveOutputEntryKey,
  isLiveOutputAtBottom,
  type LiveOutputEntry,
  type LiveOutputFollowState
} from '../utils/liveOutput'

const STICKY_THRESHOLD_PX = 32

// Stable empty array so renders with no entries for the selected session do
// not manufacture a new `entries` identity on every render.
const EMPTY_ENTRIES: readonly LiveOutputEntry[] = []

interface OutputLineProps {
  entry: LiveOutputEntry
}

// Memoized on the entry object itself: the store preserves entry identity
// across batches and across cap trims, so existing rows skip re-rendering
// when a new batch arrives.
const OutputLine = memo(function OutputLine({ entry }: OutputLineProps) {
  return (
    <div className={`live-output-line ${entry.stream}`}>
      <span className="live-output-time">{formatLiveOutputTime(entry.timestamp)}</span>
      <span className={`live-output-stream ${entry.stream}`}>{entry.stream}</span>
      <span className="live-output-text">{entry.text}</span>
    </div>
  )
})

interface OutputRowsProps {
  entries: readonly LiveOutputEntry[]
}

// Memoized on the entries array: a batch for another session replaces the
// `modelOutput` record but leaves this session's array (and this component)
// untouched.
const OutputRows = memo(function OutputRows({ entries }: OutputRowsProps) {
  return (
    <>
      {entries.map((entry) => (
        <OutputLine key={getLiveOutputEntryKey(entry)} entry={entry} />
      ))}
    </>
  )
})

interface SessionRowProps {
  id: string
  name: string
  status: RunningStatus
  entryCount: number
  serverPort: number
  isSelected: boolean
  onSelect: (id: string) => void
}

const SessionRow = memo(function SessionRow({ id, name, status, entryCount, serverPort, isSelected, onSelect }: SessionRowProps) {
  const handleClick = useCallback(() => onSelect(id), [id, onSelect])

  return (
    <button
      className={`live-output-session ${isSelected ? 'active' : ''}`}
      onClick={handleClick}
    >
      <div className="live-output-session-header">
        <span className="live-output-session-name">{name}</span>
        <span className={`status-dot ${status === 'running' ? 'running' : status === 'error' ? 'error' : 'idle'}`} />
      </div>
      <div className="live-output-session-sub">
        {entryCount} chunk{entryCount === 1 ? '' : 's'}
        {serverPort ? ` • port ${serverPort}` : ''}
      </div>
    </button>
  )
})

export default function LiveOutputView() {
  const {
    cards,
    modelOutput,
    selectedModelOutputId,
    setSelectedModelOutputId,
    clearModelOutput
  } = useStore(useShallow((state) => ({
    cards: state.cards,
    modelOutput: state.modelOutput,
    selectedModelOutputId: state.selectedModelOutputId,
    setSelectedModelOutputId: state.setSelectedModelOutputId,
    clearModelOutput: state.clearModelOutput
  })))
  const viewportRef = useRef<HTMLDivElement>(null)
  const stickyRef = useRef(true)
  const isAtBottomRef = useRef(true)
  const followRef = useRef<LiveOutputFollowState>({ ...INITIAL_LIVE_OUTPUT_FOLLOW_STATE })
  const [isAtBottom, setIsAtBottom] = useState(true)
  const [unreadCount, setUnreadCount] = useState(0)

  const handleSelectSession = useCallback(
    (id: string) => setSelectedModelOutputId(id),
    [setSelectedModelOutputId]
  )

  const sessions = useMemo(() => {
    return cards.filter((card) => (modelOutput[card.template.id]?.length || 0) > 0 || card.status === 'running')
  }, [cards, modelOutput])

  const selectedId = selectedModelOutputId && sessions.some((card) => card.template.id === selectedModelOutputId)
    ? selectedModelOutputId
    : sessions[0]?.template.id ?? null

  useEffect(() => {
    if (selectedId !== selectedModelOutputId) {
      setSelectedModelOutputId(selectedId)
    }
  }, [selectedId, selectedModelOutputId, setSelectedModelOutputId])

  const selectedCard = useMemo(
    () => (selectedId ? cards.find((card) => card.template.id === selectedId) ?? null : null),
    [cards, selectedId]
  )
  const selectedModelFileName = useMemo(
    () => selectedCard?.template.modelPath?.split(/[/\\]/).pop() || 'Waiting for output',
    [selectedCard]
  )
  const entries = (selectedId ? modelOutput[selectedId] : undefined) ?? EMPTY_ENTRIES

  // Switching sessions always snaps to the bottom of the new session.
  useEffect(() => {
    if (!viewportRef.current) return
    viewportRef.current.scrollTop = viewportRef.current.scrollHeight
    stickyRef.current = true
    if (isAtBottomRef.current !== true) {
      isAtBottomRef.current = true
      setIsAtBottom(true)
    }
    setUnreadCount(0)
  }, [selectedId])

  // New entries: scroll to bottom only if the user is still following;
  // otherwise count them. Driven by the entries array identity and entry
  // sequence numbers rather than array length, so following and unread
  // accounting keep working once the capped buffer stops growing, and a
  // multi-entry batch counts every entry it carried.
  useEffect(() => {
    const { state: nextFollow, newEntryCount } = advanceLiveOutputFollow(followRef.current, selectedId, entries)
    followRef.current = nextFollow

    if (entries.length === 0) {
      setUnreadCount(0)
      return
    }
    if (newEntryCount === 0) return

    if (stickyRef.current) {
      if (!viewportRef.current) return
      viewportRef.current.scrollTop = viewportRef.current.scrollHeight
    } else {
      setUnreadCount((current) => current + newEntryCount)
    }
  }, [entries, selectedId])

  const handleScroll = useCallback(() => {
    if (!viewportRef.current) return
    const { scrollTop, scrollHeight, clientHeight } = viewportRef.current
    const atBottom = isLiveOutputAtBottom(scrollTop, scrollHeight, clientHeight, STICKY_THRESHOLD_PX)
    stickyRef.current = atBottom
    if (isAtBottomRef.current !== atBottom) {
      isAtBottomRef.current = atBottom
      setIsAtBottom(atBottom)
    }
    if (atBottom) {
      setUnreadCount((current) => (current === 0 ? current : 0))
    }
  }, [])

  const handleJumpToBottom = useCallback(() => {
    if (!viewportRef.current) return
    viewportRef.current.scrollTop = viewportRef.current.scrollHeight
    stickyRef.current = true
    if (isAtBottomRef.current !== true) {
      isAtBottomRef.current = true
      setIsAtBottom(true)
    }
    setUnreadCount(0)
  }, [])

  return (
    <div className="live-output-page">
      <div className="page-header">
        <div>
          <h1 className="page-title">Live Output</h1>
          <p className="page-subtitle">Live stdout and stderr from running llama.cpp processes. This stays in memory only and is not written to disk.</p>
        </div>
        {selectedId && (
          <div className="page-actions">
            <button className="btn btn-secondary" onClick={() => clearModelOutput(selectedId)}>
              <Trash2 size={15} />
              Clear View
            </button>
          </div>
        )}
      </div>

      {sessions.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon">
            <Terminal size={28} />
          </div>
          <h3>No live output yet</h3>
          <p>Start a model and this page will show its terminal output live.</p>
        </div>
      ) : (
        <div className="live-output-layout">
          <div className="live-output-sidebar">
            {sessions.map((card) => (
              <SessionRow
                key={card.template.id}
                id={card.template.id}
                name={card.template.name}
                status={card.status}
                entryCount={modelOutput[card.template.id]?.length || 0}
                serverPort={card.template.serverPort}
                isSelected={card.template.id === selectedId}
                onSelect={handleSelectSession}
              />
            ))}
          </div>

          <div className="live-output-panel">
            <div className="live-output-toolbar">
              <div>
                <div className="live-output-title">{selectedCard?.template.name || 'No session selected'}</div>
                <div className="live-output-subtitle">{selectedModelFileName}</div>
              </div>
            </div>

            <div className="live-output-viewport" ref={viewportRef} onScroll={handleScroll}>
              {entries.length === 0 ? (
                <div className="live-output-empty">Waiting for process output...</div>
              ) : (
                <OutputRows entries={entries} />
              )}
            </div>
            {!isAtBottom && unreadCount > 0 && (
              <button type="button" className="live-output-jump-bottom" onClick={handleJumpToBottom}>
                {unreadCount} new chunk{unreadCount === 1 ? '' : 's'} &darr;
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
