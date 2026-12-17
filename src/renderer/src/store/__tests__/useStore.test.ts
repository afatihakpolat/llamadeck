import { beforeEach, describe, expect, it } from 'vitest'
import type { ModelOutputEvent, Template } from '../../../../shared/types'
import { MODEL_OUTPUT_LIMIT, useStore } from '../useStore'

const template: Template = {
  id: 'template-a',
  name: 'Template A',
  serverPort: 8080,
  args: {},
  createdAt: '2026-08-30T00:00:00.000Z',
  updatedAt: '2026-08-30T00:00:00.000Z'
}

function outputEvent(index: number, id = template.id): ModelOutputEvent {
  return {
    id,
    stream: 'stdout',
    text: `line-${index}`,
    timestamp: new Date(index).toISOString()
  }
}

describe('renderer store runtime updates', () => {
  beforeEach(() => {
    useStore.setState({
      cards: [],
      modelOutput: {},
      selectedModelOutputId: null
    })
  })

  it('clears a stale pid whenever a template is no longer running', () => {
    useStore.getState().setCards([{
      template,
      status: 'running',
      pid: 1234,
      expanded: false
    }])

    useStore.getState().setCardStatus(template.id, 'idle')

    expect(useStore.getState().cards[0]).toMatchObject({
      status: 'idle',
      pid: undefined
    })
  })

  it('batches output by template and keeps only the newest 400 events', () => {
    const events = Array.from({ length: 425 }, (_, index) => outputEvent(index))
    events.push(outputEvent(1, 'template-b'))

    useStore.getState().appendModelOutputBatch(events)

    const state = useStore.getState()
    expect(state.modelOutput[template.id]).toHaveLength(400)
    expect(state.modelOutput[template.id]?.[0]?.text).toBe('line-25')
    // A single batch larger than the cap is trimmed to its newest entries,
    // sequences included (event index 25 was the 26th appended).
    expect(state.modelOutput[template.id]?.[0]?.seq).toBe(26)
    expect(state.modelOutput[template.id]?.[399]?.seq).toBe(425)
    expect(state.modelOutput['template-b']).toHaveLength(1)
    expect(state.selectedModelOutputId).toBe(template.id)
  })

  it('assigns a stable per-template sequence that continues across batches and the cap', () => {
    useStore.getState().appendModelOutputBatch([outputEvent(0), outputEvent(1)])
    useStore.getState().appendModelOutputBatch([outputEvent(2), outputEvent(3)])
    useStore.getState().appendModelOutputBatch([outputEvent(0, 'template-b')])

    const state = useStore.getState()
    expect(state.modelOutput[template.id]?.map((entry) => entry.seq)).toEqual([1, 2, 3, 4])
    expect(state.modelOutput['template-b']?.map((entry) => entry.seq)).toEqual([1])

    // A batch larger than the remaining room trims from the front; the
    // retained entries keep their sequences (5..404 here).
    const overflowBatch = Array.from({ length: MODEL_OUTPUT_LIMIT }, (_, index) => outputEvent(100 + index))
    useStore.getState().appendModelOutputBatch(overflowBatch)

    const capped = useStore.getState().modelOutput[template.id]
    expect(capped).toHaveLength(MODEL_OUTPUT_LIMIT)
    expect(capped?.[0]?.seq).toBe(5)
    expect(capped?.[capped.length - 1]?.seq).toBe(4 + MODEL_OUTPUT_LIMIT)
  })

  it('preserves the identity of retained entries and untouched templates across batches', () => {
    useStore.getState().appendModelOutputBatch([outputEvent(0), outputEvent(1)])
    useStore.getState().appendModelOutputBatch([outputEvent(0, 'template-b')])

    const before = useStore.getState().modelOutput
    const firstEntry = before[template.id]?.[0]
    const otherTemplateEntries = before['template-b']

    useStore.getState().appendModelOutputBatch([outputEvent(2)])

    const after = useStore.getState().modelOutput
    expect(after[template.id]?.[0]).toBe(firstEntry)
    expect(after['template-b']).toBe(otherTemplateEntries)
    expect(after['template-b']?.[0]?.seq).toBe(1)
  })

  it('keeps retained entries identical when a batch pushes the buffer over the cap', () => {
    const initial = Array.from({ length: MODEL_OUTPUT_LIMIT }, (_, index) => outputEvent(index))
    useStore.getState().appendModelOutputBatch(initial)
    const lastRetainedBeforeTrim = useStore.getState().modelOutput[template.id]?.[MODEL_OUTPUT_LIMIT - 1]

    useStore.getState().appendModelOutputBatch([outputEvent(400), outputEvent(401), outputEvent(402)])

    const capped = useStore.getState().modelOutput[template.id]
    expect(capped).toHaveLength(MODEL_OUTPUT_LIMIT)
    expect(capped?.[0]?.text).toBe('line-3')
    expect(capped?.[0]?.seq).toBe(4)
    expect(capped?.[capped.length - 1]?.seq).toBe(MODEL_OUTPUT_LIMIT + 3)
    // The entry that was last before the trim is still present, unchanged.
    expect(capped?.[MODEL_OUTPUT_LIMIT - 4]).toBe(lastRetainedBeforeTrim)
  })

  it('restarts the sequence after output is cleared', () => {
    useStore.getState().appendModelOutputBatch([outputEvent(0), outputEvent(1)])
    useStore.getState().clearModelOutput(template.id)

    useStore.getState().appendModelOutputBatch([outputEvent(2)])

    expect(useStore.getState().modelOutput[template.id]?.map((entry) => entry.seq)).toEqual([1])
  })

  it('does not publish a store update for an empty output batch', () => {
    const previousState = useStore.getState()

    useStore.getState().appendModelOutputBatch([])

    expect(useStore.getState()).toBe(previousState)
  })
})
