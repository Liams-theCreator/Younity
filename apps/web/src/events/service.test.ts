import { describe, expect, it, vi } from 'vitest'
import { emptyEvent, type EventContext } from './model'
import { organizerEventService as service, organizerEventRules } from './service'
import { validateEvent } from './validation'

const id = '00000000-0000-4000-8000-000000000001'
const categoryId = '00000000-0000-4000-8000-000000000002'
const values = {
  ...emptyEvent, title: 'Campus meetup', description: 'Student talks', format: 'ONLINE' as const,
  registrationMode: 'AUTOMATIC' as const, onlineUrl: 'https://example.test/meet',
  startDate: '2027-06-10T14:00', endDate: '2027-06-10T16:00',
  registrationDeadline: '2027-06-09T18:00', capacity: '120', categoryIds: [categoryId],
}
const event = {
  id, title: values.title, description: values.description, format: values.format,
  registrationMode: values.registrationMode, categoryIds: [categoryId],
  startDate: new Date(values.startDate).toISOString(), endDate: new Date(values.endDate).toISOString(),
  registrationDeadline: new Date(values.registrationDeadline).toISOString(),
  capacity: 120, location: null, onlineUrl: values.onlineUrl, imageUrl: null,
  externalRegistrationUrl: null, status: 'DRAFT', updatedAt: '2026-11-26T10:30:00Z',
}
function context(body: unknown = event, status = 200) {
  const request = vi.fn<typeof fetch>().mockImplementation(async () => Response.json(body, { status }))
  return { request, signal: new AbortController().signal } satisfies EventContext
}

describe('S3-01 event adapter from PR 21', () => {
  it('loads the dashboard from the organizer API route', async () => {
    const overview = {
      organizationName: 'Campus Club', organizerName: 'Demo',
      metrics: { activeEvents: 0, confirmedBookings: 0, draftCount: 0, capacityUtilization: null },
      upcomingEvents: [], drafts: [], recentBookings: [],
    }
    const ctx = context(overview)
    await expect(service.dashboard!(ctx)).resolves.toEqual(overview)
    expect(ctx.request).toHaveBeenCalledWith('/api/organizer/dashboard', expect.anything())
  })
  it('creates a draft with ISO dates, numeric capacity, nullable optional fields and no UI-only fields', async () => {
    const ctx = context()
    const saved = await service.saveDraft!({ values: { ...values, room: '101', campus: 'Campus' } }, ctx)
    const [path, options] = ctx.request.mock.calls[0]
    expect(path).toBe('/api/organizer-events')
    expect(options).toMatchObject({ method: 'POST', credentials: 'include', cache: 'no-store', signal: ctx.signal })
    expect(JSON.parse(options!.body as string)).toEqual({
      title: values.title, description: values.description, format: 'ONLINE', registrationMode: 'AUTOMATIC',
      startDate: event.startDate, endDate: event.endDate, registrationDeadline: event.registrationDeadline,
      capacity: 120, categoryIds: [categoryId], location: null, onlineUrl: values.onlineUrl,
      imageUrl: null, externalRegistrationUrl: null,
    })
    expect(saved.values.startDate).toBe(values.startDate)
    expect(saved.values.capacity).toBe('120')
    expect(saved.values.categoryIds).toEqual([categoryId])
  })
  it.each([
    ['2027-06-09', '2027-06-09T23:59:59.999'],
    ['2027-06-10', values.startDate],
  ])('saves a date-only deadline of %s as the intended local cutoff', async (date, cutoff) => {
    const ctx = context()
    await service.saveDraft!({ values: { ...values, registrationDeadline: date, capacity: '1000' } }, ctx)
    expect(JSON.parse(ctx.request.mock.calls[0][1]!.body as string)).toMatchObject({
      capacity: 1000,
      registrationDeadline: new Date(cutoff).toISOString(),
    })
  })
  it('patches the existing identity and explicitly clears nullable fields/categories', async () => {
    const ctx = context({ ...event, categoryIds: [], capacity: null, imageUrl: null })
    await service.saveDraft!({ id, values: { ...values, categoryIds: [], capacity: '', imageUrl: '' } }, ctx)
    expect(ctx.request.mock.calls[0][0]).toBe(`/api/organizer-events/${id}`)
    expect(ctx.request.mock.calls[0][1]?.method).toBe('PATCH')
    expect(JSON.parse(ctx.request.mock.calls[0][1]!.body as string)).toMatchObject({ categoryIds: [], capacity: null, imageUrl: null })
  })
  it('loads draft data and preserves seconds and milliseconds through the local-date mapping', async () => {
    const startDate = '2027-06-10T14:00:25.125Z'
    const ctx = context({ ...event, startDate })
    const saved = await service.draft!(id, ctx)
    expect(new Date(saved.values.startDate).toISOString()).toBe(startDate)
  })
  it('direct-publishes completed new forms and bodylessly publishes saved drafts without a second writer', async () => {
    const ctx = context({ ...event, status: 'PUBLISHED' })
    await expect(service.publish!({ values }, ctx)).resolves.toEqual({ message: 'Event published.', eventId: id })
    expect(ctx.request.mock.calls[0][0]).toBe('/api/organizer-events/publish')
    ctx.request.mockClear()
    await service.publish!({ id, values }, { ...ctx, version: event.updatedAt })
    expect(ctx.request.mock.calls[0][1]?.headers).toMatchObject({ 'If-Match': JSON.stringify(event.updatedAt) })
    expect(ctx.request).toHaveBeenCalledTimes(1)
    expect(ctx.request.mock.calls[0][0]).toBe(`/api/organizer-events/${id}/publish`)
    expect(ctx.request.mock.calls[0][1]).toMatchObject({ method: 'POST' })
    expect(ctx.request.mock.calls[0][1]?.body).toBeUndefined()
  })
  it('rejects incomplete new drafts before any request', async () => {
    const ctx = context()
    await expect(service.saveDraft!({ values: emptyEvent }, ctx)).rejects.toMatchObject({ kind: 'validation', fields: { title: expect.any(String), startDate: expect.any(String) } })
    expect(ctx.request).not.toHaveBeenCalled()
  })
  it('matches publication and storage bounds from the API', () => {
    expect(validateEvent({ ...values, startDate: '2020-01-01T10:00', registrationDeadline: '', capacity: '1001', format: 'HYBRID', location: 'x'.repeat(501), onlineUrl: 'https://example.test/' + 'x'.repeat(500) }, 'publish', organizerEventRules)).toMatchObject({ startDate: expect.any(String), registrationDeadline: expect.any(String), capacity: expect.any(String), location: expect.any(String), onlineUrl: expect.any(String) })
    expect(validateEvent({ ...values, registrationMode: 'EXTERNAL', registrationDeadline: 'invalid' }, 'draft', organizerEventRules)).toHaveProperty('registrationDeadline')
  })
  it.each([[403, 'forbidden'], [404, 'not-found'], [409, 'conflict'], [500, 'unavailable']])('maps HTTP %s and never retries writes', async (status, kind) => {
    const ctx = context({}, status as number)
    await expect(service.saveDraft!({ values }, ctx)).rejects.toMatchObject({ kind })
    expect(ctx.request).toHaveBeenCalledTimes(1)
  })
  it('maps Nest field validation responses', async () => {
    const ctx = context({ message: ['categoryIds contains an unknown category', 'title must be a string'] }, 400)
    await expect(service.saveDraft!({ values }, ctx)).rejects.toMatchObject({ kind: 'validation', fields: { categoryIds: expect.any(String), title: expect.any(String) } })
  })
  it('rejects a malformed successful write and a response with the wrong identity', async () => {
    await expect(service.saveDraft!({ values }, context({}))).rejects.toBeInstanceOf(Error)
    await expect(service.saveDraft!({ id, values }, context({ ...event, id: categoryId }))).rejects.toMatchObject({ kind: 'unavailable' })
  })
  it('loads the verified public catalog contract and rejects malformed IDs', async () => {
    const ctx = context({ categories: [{ id: categoryId, name: 'Technology', slug: 'technology' }] })
    await expect(service.categories!(ctx)).resolves.toEqual([{ id: categoryId, label: 'Technology' }])
    expect(ctx.request.mock.calls[0][0]).toBe('/api/categories')
    const invalid = context({ categories: [{ id: 'invalid', name: 'Technology' }] })
    await expect(service.categories!(invalid)).rejects.toMatchObject({ kind: 'unavailable' })
  })
  it('honors cancellation before a write starts', async () => {
    const ctx = context()
    const controller = new AbortController()
    controller.abort()
    await expect(service.saveDraft!({ values }, { ...ctx, signal: controller.signal })).rejects.toBeInstanceOf(Error)
    expect(ctx.request).not.toHaveBeenCalled()
  })
})

it('uploads a banner as multipart form data through the protected transport', async () => {
  const ctx = context({ url: 'https://localhost:8443/api/organizer-event-images/banner.png' })
  const file = new File(['image'], 'banner.png', { type: 'image/png' })
  await expect(service.uploadBanner!(file, ctx)).resolves.toEqual({ url: 'https://localhost:8443/api/organizer-event-images/banner.png' })
  const [path, options] = ctx.request.mock.calls[0]
  expect(path).toBe('/api/organizer-event-images')
  expect(options).toMatchObject({ method: 'POST', credentials: 'include', signal: ctx.signal })
  expect(options?.headers).toBeUndefined()
  expect(options?.body).toBeInstanceOf(FormData)
  expect((options?.body as FormData).get('file')).toBe(file)
})

describe('S4 event controls and check-in contracts', () => {
  it('PATCHes changed published fields only and uses the saved snapshot', async () => {
    const previous = await service.loadEditableEvent!(id, context({ ...event, status: 'PUBLISHED' }))
    const ctx = context({ ...event, status: 'PUBLISHED', title: 'Saved title' })
    const saved = await service.savePublished!({ previous, values: { ...previous.values, title: 'New title' } }, ctx)
    expect(ctx.request).toHaveBeenCalledWith(`/api/organizer-events/${id}`, expect.objectContaining({
      method: 'PATCH', body: JSON.stringify({ title: 'New title' }),
    }))
    expect(saved).toMatchObject({ values: { title: 'Saved title' }, status: 'PUBLISHED' })
  })

  it('exposes edit restrictions and ownership failures', async () => {
    const previous = await service.loadEditableEvent!(id, context({ ...event, status: 'PUBLISHED' }))
    const ctx = context({ message: 'Event changed; reload it before saving again' }, 409)
    await expect(service.savePublished!({ previous, values: { ...previous.values, capacity: '100' } }, ctx))
      .rejects.toMatchObject({ kind: 'conflict', message: 'Event changed; reload it before saving again' })
    const message = 'Capacity is locked while the event has confirmed bookings.'
    const locked = context({ code: 'CAPACITY_LOCKED', message }, 409)
    await expect(service.savePublished!({ previous, values: { ...previous.values, capacity: '100' } }, locked))
      .rejects.toMatchObject({ kind: 'validation', fields: { capacity: message }, message })
    const invalid = context({ message: ['location is required for in-person and hybrid events'] }, 400)
    await expect(service.savePublished!({ previous, values: { ...previous.values, capacity: '100' } }, invalid))
      .rejects.toMatchObject({ kind: 'validation', fields: { location: expect.stringContaining('location is required') } })
    await expect(service.loadEditableEvent!(id, context({ message: 'Event not found' }, 404)))
      .rejects.toMatchObject({ kind: 'not-found', message: 'Event not found' })
  })

  it('accepts a bodyless 204 deletion and surfaces the published deletion restriction', async () => {
    const ctx = context()
    ctx.request.mockResolvedValueOnce(new Response(null, { status: 204 }))
    await expect(service.deleteEvent!(id, ctx)).resolves.toBeUndefined()
    expect(ctx.request).toHaveBeenCalledWith(`/api/organizer-events/${id}`, expect.objectContaining({ method: 'DELETE' }))
    await expect(service.deleteEvent!(id, context({ message: 'Only draft events can be deleted' }, 409)))
      .rejects.toMatchObject({ kind: 'conflict', message: 'Only draft events can be deleted' })
  })

  it.each(['CHECKED_IN', 'ALREADY_CHECKED_IN'] as const)('reads the %s result and posts the exact QR value', async result => {
    const checkedInAt = '2027-01-10T10:00:00.000Z'
    const ctx = context({ result, attendance: { eventId: id, checkedInAt } })
    await expect(service.checkIn!(id, 'opaque-token', ctx)).resolves.toEqual({ result, checkedInAt })
    expect(ctx.request).toHaveBeenCalledWith(`/api/organizer/events/${id}/check-ins`, expect.objectContaining({
      method: 'POST', body: JSON.stringify({ ticketToken: 'opaque-token' }),
    }))
  })

  it.each([
    [400, 'INVALID_TICKET', 'invalid-ticket'],
    [409, 'CHECK_IN_NOT_OPEN', 'check-in-unavailable'],
    [404, 'EVENT_NOT_FOUND', 'not-found'],
    [503, undefined, 'unavailable'],
  ])('classifies HTTP %s %s', async (status, code, kind) => {
    await expect(service.checkIn!(id, 'opaque-token', context({ code, message: 'API error' }, status)))
      .rejects.toMatchObject({ kind })
  })
})
