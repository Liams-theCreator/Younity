import { randomUUID } from 'node:crypto';
import { decodeTicketQr } from '../../test/helpers/ticket-qr.js';
import { renderTicket } from './ticket-pdf.js';
import { TicketToken } from './ticket-token.js';

const bookingId = randomUUID();
const eventId = randomUUID();
const signer = new TicketToken('local-test-secret');

describe('Ticket credentials', () => {
  it('issues a stable credential bound to the booking and event', () => {
    const token = signer.issue(bookingId, eventId);
    expect(signer.issue(bookingId, eventId)).toBe(token);
    expect(signer.verify(token)).toEqual({ bookingId, eventId });
    expect(signer.verify(token.replace(eventId, randomUUID()))).toBeNull();
    expect(signer.verify(token.replace(bookingId, randomUUID()))).toBeNull();
    expect(new TicketToken('another-local-secret').verify(token)).toBeNull();
    expect(signer.verify(bookingId)).toBeNull();
    expect(signer.verify('eyJhbGciOiJIUzI1NiJ9.e30.signature')).toBeNull();
  });
});

const ticketDetails = {
  id: bookingId,
  title: 'ورشة Younity (2027) – École: تَعَلُّم اللغات والتقنيات '.repeat(3),
  organizer: 'École supérieure de technologie — Département d’informatique',
  attendee: 'مُحَمَّد بن علي',
  location: 'القاعة 12 (Bâtiment B) – الطابق الثاني '.repeat(9),
  startDate: new Date('2027-01-10T10:00:00Z'),
  endDate: new Date('2027-01-10T11:00:00Z'),
};

describe('Ticket PDFs', () => {
  it.each(['IN_PERSON', 'HYBRID', 'ONLINE'] as const)(
    'renders a %s ticket',
    async (format) => {
      const token =
        format === 'ONLINE' ? undefined : signer.issue(bookingId, eventId);
      const pdf = await renderTicket({ ...ticketDetails, format }, token);

      expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
      expect(decodeTicketQr(pdf)).toBe(token ?? null);
    },
  );

  it('rejects glyphs outside the bundled font coverage', async () => {
    await expect(
      renderTicket({
        ...ticketDetails,
        title: 'Campus workshop \u{10FFFD}',
        format: 'ONLINE',
      }),
    ).rejects.toMatchObject({ response: { code: 'TICKET_RENDER_FAILED' } });
  });
});
