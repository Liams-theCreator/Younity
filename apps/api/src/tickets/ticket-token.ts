import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';

const purpose = 'younity:attendance:v1';
const uuid = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const ticketTokenPattern = new RegExp(
  `^yt1\\.(${uuid})\\.(${uuid})\\.([A-Za-z0-9_-]{43})$`,
);

export class TicketToken {
  private readonly key: ArrayBuffer;

  constructor(sessionSecret: string) {
    this.key = hkdfSync('sha256', sessionSecret, '', purpose, 32);
  }

  issue(bookingId: string, eventId: string): string {
    const payload = `yt1.${bookingId}.${eventId}`;
    return `${payload}.${this.sign(payload)}`;
  }

  verify(token: string) {
    const match = ticketTokenPattern.exec(token);
    if (!match) return null;
    const [, bookingId, eventId] = match;
    const expected = this.issue(bookingId, eventId);
    if (
      token.length !== expected.length ||
      !timingSafeEqual(Buffer.from(token), Buffer.from(expected))
    )
      return null;
    return { bookingId, eventId };
  }

  private sign(payload: string): string {
    return createHmac('sha256', Buffer.from(this.key))
      .update(payload)
      .digest('base64url');
  }
}
