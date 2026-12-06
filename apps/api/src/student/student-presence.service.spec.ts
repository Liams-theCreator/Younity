import { afterEach, expect, it, vi } from 'vitest';
import {
  disconnectGraceMs,
  StudentPresenceService,
} from './student-presence.service.js';

afterEach(() => vi.useRealTimers());

it('stays online across tabs and reconnects, then expires after the last tab leaves', () => {
  vi.useFakeTimers();
  const presence = new StudentPresenceService();
  const closeA = presence.connect('student');
  const closeB = presence.connect('student');
  closeA();
  vi.advanceTimersByTime(disconnectGraceMs);
  expect(presence.isOnline('student')).toBe(true);
  closeB();
  vi.advanceTimersByTime(disconnectGraceMs - 1);
  expect(presence.isOnline('student')).toBe(true);
  const closeC = presence.connect('student');
  vi.advanceTimersByTime(1);
  expect(presence.isOnline('student')).toBe(true);
  closeC();
  closeC();
  vi.advanceTimersByTime(disconnectGraceMs);
  expect(presence.isOnline('student')).toBe(false);
});
