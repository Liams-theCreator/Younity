import { describe, expect, it, vi } from 'vitest'
import { productionStudentBookings as service, type StudentBooking } from './studentBookings'

const booking: StudentBooking = {
  id: 'booking', eventId: 'event', status: 'CONFIRMED', title: 'Workshop',
  organizerName: 'Campus club', startDate: '2030-05-01T12:00:00Z', format: 'ONLINE',
  eventRemoved: false, canDownloadTicket: true, canJoinOnline: true,
}

function context(response: Response) {
  return { request: vi.fn<typeof fetch>().mockResolvedValue(response), signal: new AbortController().signal }
}

describe('student bookings API', () => {
  it.each([{ status: ['CONFIRMED'] }, { startDate: 'invalid' }, { canDownloadTicket: 1 }])(
    'rejects malformed list entries %o', async override => {
      await expect(service.list(context(Response.json({ items: [{ ...booking, ...override }] }))))
        .rejects.toMatchObject({ kind: 'invalid' })
    },
  )
  it('downloads the PDF by booking ID through the protected request', async () => {
    const ctx = context(new Response('%PDF-test', { headers: { 'Content-Type': 'application/pdf' } }))
    const ticket = await service.downloadTicket(booking, ctx)
    expect(ctx.request).toHaveBeenCalledWith('/api/student/bookings/booking/ticket', expect.objectContaining({ signal: ctx.signal }))
    expect(ticket.filename).toBe('younity-ticket-booking.pdf')
    expect(await ticket.file.text()).toBe('%PDF-test')
  })
  it('obtains the joining URL by event ID', async () => {
    const ctx = context(Response.json({ onlineUrl: 'https://example.test/meet' }))
    expect(await service.joinOnline(booking, ctx)).toEqual({ url: 'https://example.test/meet' })
    expect(ctx.request).toHaveBeenCalledWith('/api/events/event/my-booking/join', expect.objectContaining({ signal: ctx.signal }))
  })
  it.each([[401, 'session'], [403, 'forbidden']] as const)('maps HTTP %i', async (status, kind) => {
    await expect(service.list(context(new Response(null, { status })))).rejects.toMatchObject({ kind })
  })
})
