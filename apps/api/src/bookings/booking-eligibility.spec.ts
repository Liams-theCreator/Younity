import { canJoinOnline, ticketDenial } from './booking-eligibility.js';

const hybrid = {
  status: 'FULL',
  format: 'HYBRID',
  registrationMode: 'AUTOMATIC',
  onlineUrl: 'https://example.test/meeting',
  removedAt: null,
} as const;

it('applies ticket and join rules independently on a full event', () => {
  expect(ticketDenial(hybrid, 'CONFIRMED')).toBeUndefined();
  expect(canJoinOnline(hybrid, 'CONFIRMED')).toBe(true);
  expect(
    ticketDenial({ ...hybrid, registrationMode: 'EXTERNAL' }, 'CONFIRMED')
      ?.code,
  ).toBe('EVENT_INELIGIBLE');
  expect(canJoinOnline({ ...hybrid, onlineUrl: null }, 'CONFIRMED')).toBe(
    false,
  );
  expect(canJoinOnline({ ...hybrid, format: 'IN_PERSON' }, 'CONFIRMED')).toBe(
    false,
  );
});

it.each(['CANCELLED', 'PENDING', 'REJECTED'] as const)(
  'denies both actions for %s registrations',
  (status) => {
    expect(ticketDenial(hybrid, status)).toBeDefined();
    expect(canJoinOnline(hybrid, status)).toBe(false);
  },
);
