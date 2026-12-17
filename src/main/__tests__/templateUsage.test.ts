import { expect, it } from 'vitest'
import { summarizeTemplateUsage } from '../usageSessions'

it('returns only ranking fields and keeps the latest request across launches', () => {
  const sessions = [
    { templateId: 'a', requestCount: 3, lastRequestAt: '2026-05-10', launchId: 'first' },
    { templateId: 'a', requestCount: 5, lastRequestAt: '2026-05-01', launchId: 'second' },
    { templateId: 'b', requestCount: 0 },
    { templateId: 'c', requestCount: 2 }
  ]
  expect(summarizeTemplateUsage(sessions.values())).toEqual([
    { templateId: 'a', requestCount: 8, lastRequestAt: '2026-05-10' },
    { templateId: 'c', requestCount: 2 }
  ])
})
