import { afterEach, expect, it, vi } from 'vitest'
import { emptyEvent } from '../events/model'
import { DraftRecovery } from './draftRecovery'

afterEach(() => { vi.useRealTimers() })

it('retains only an expired edit, scoped to the account, event and tab', () => {
  vi.useFakeTimers()
  const tab = new DraftRecovery()
  const edit = { owner: 'a', event: 'first', version: 'v1', values: emptyEvent, uncertain: false }
  const leave = tab.track(edit)
  expect(tab.read('a')).toBeUndefined()
  tab.expire()
  leave()
  expect(tab.read('b')).toBeUndefined()
  expect(new DraftRecovery().read('a')).toBeUndefined()
  expect(tab.read('a')).toEqual(edit)
  vi.advanceTimersByTime(15 * 60_000)
  expect(tab.read('a')).toBeUndefined()
})

it('forgets abandoned edits and clears interrupted saves on logout', () => {
  const tab = new DraftRecovery()
  const edit = { owner: 'a', values: emptyEvent, uncertain: true }
  tab.track(edit)()
  tab.expire()
  expect(tab.read('a')).toBeUndefined()
  tab.track(edit)
  tab.expire()
  expect(tab.read('a')?.uncertain).toBe(true)
  tab.clear()
  expect(tab.read('a')).toBeUndefined()
})

it('discards the previous account even if it signs back in', () => {
  const tab = new DraftRecovery()
  tab.track({ owner: 'a', event: 'first', values: emptyEvent, uncertain: false })
  tab.expire()
  tab.restrictTo('b')
  tab.restrictTo('a')
  expect(tab.read('a')).toBeUndefined()
})

it('does not restart the retention window on repeated expiry checks', () => {
  vi.useFakeTimers()
  const tab = new DraftRecovery()
  tab.track({ owner: 'a', values: emptyEvent, uncertain: false })
  tab.expire()
  vi.advanceTimersByTime(14 * 60_000)
  tab.expire()
  vi.advanceTimersByTime(60_000)
  expect(tab.read('a')).toBeUndefined()
})
