import type { Event, EventRegistration } from '../generated/prisma/client.js';

export function canJoinOnline(
  event: Pick<Event, 'removedAt' | 'status' | 'format' | 'onlineUrl'>,
  status: EventRegistration['status'],
) {
  return (
    status === 'CONFIRMED' &&
    !event.removedAt &&
    (event.status === 'PUBLISHED' || event.status === 'FULL') &&
    (event.format === 'ONLINE' || event.format === 'HYBRID') &&
    Boolean(event.onlineUrl)
  );
}

export function ticketDenial(
  event: Pick<Event, 'removedAt' | 'status' | 'registrationMode'>,
  status: EventRegistration['status'],
) {
  if (event.removedAt) {
    return {
      code: 'EVENT_REMOVED',
      message: 'This event was removed.',
    };
  }
  if (status === 'CANCELLED') {
    return {
      code: 'BOOKING_CANCELLED',
      message: 'This booking was cancelled.',
    };
  }
  if (status !== 'CONFIRMED') {
    return {
      code: 'BOOKING_NOT_CONFIRMED',
      message: 'This booking is awaiting confirmation or was rejected.',
    };
  }
  if (
    event.registrationMode !== 'AUTOMATIC' ||
    (event.status !== 'PUBLISHED' && event.status !== 'FULL')
  ) {
    return {
      code: 'EVENT_INELIGIBLE',
      message: 'Tickets are unavailable for this event.',
    };
  }
}
