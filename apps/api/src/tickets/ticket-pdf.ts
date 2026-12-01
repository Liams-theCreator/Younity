import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  InternalServerErrorException,
  ServiceUnavailableException,
} from '@nestjs/common';
import QRCode from 'qrcode';
import type { EventFormat } from '../generated/prisma/enums.js';

export interface TicketDetails {
  id: string;
  title: string;
  organizer: string;
  attendee: string;
  format: EventFormat;
  startDate: Date;
  endDate: Date;
  location: string | null;
}

const formats: Record<EventFormat, string> = {
  IN_PERSON: 'In person',
  HYBRID: 'Hybrid',
  ONLINE: 'Online',
};

const helper = fileURLToPath(
  new URL('../../scripts/ticket-renderer/render.py', import.meta.url),
);
const maxActiveRenders = 4;
let activeRenders = 0;

function singleLine(value: string) {
  return value.normalize('NFC').replace(/\s+/gu, ' ').trim();
}

export async function renderTicket(details: TicketDetails, token?: string) {
  if (activeRenders >= maxActiveRenders) {
    throw new ServiceUnavailableException({
      code: 'TICKET_RENDER_BUSY',
      message: 'Ticket rendering is busy. Please retry.',
    });
  }

  const failed = () =>
    new InternalServerErrorException({
      code: 'TICKET_RENDER_FAILED',
      message: 'Could not generate this ticket PDF.',
    });

  activeRenders++;
  try {
    const fields = [
      ['Organizer', singleLine(details.organizer)],
      ['Attendee', singleLine(details.attendee)],
      ['Format', formats[details.format]],
      ['Starts', details.startDate.toISOString()],
      ['Ends', details.endDate.toISOString()],
    ];
    if (details.format !== 'ONLINE' && details.location) {
      fields.push(['Location', singleLine(details.location)]);
    }
    fields.push(['Booking reference', details.id]);

    let qr: number[][] | undefined;
    if (details.format !== 'ONLINE' && token) {
      const { data, size } = QRCode.create(token).modules;
      qr = Array.from({ length: size }, (_, row) =>
        Array.from(data.subarray(row * size, (row + 1) * size)),
      );
    }

    const input = JSON.stringify({
      title: singleLine(details.title),
      fields,
      qr,
    });
    if (Buffer.byteLength(input) > 32768) throw failed();

    return await new Promise<Buffer>((resolve, reject) => {
      const child = execFile(
        '/usr/bin/python3',
        [helper],
        {
          encoding: 'buffer',
          maxBuffer: 2 * 1024 * 1024,
          timeout: 5000,
          killSignal: 'SIGKILL',
        },
        (error, pdf) => {
          if (error || pdf.subarray(0, 5).toString() !== '%PDF-') {
            reject(failed());
            return;
          }
          resolve(pdf);
        },
      );
      // A helper that exits early may close stdin before Node finishes writing.
      child.stdin?.on('error', () => child.kill('SIGKILL'));
      child.stdin?.end(input);
    });
  } finally {
    activeRenders--;
  }
}
