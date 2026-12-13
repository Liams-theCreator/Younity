import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { apiRequest } from '../api/client'
import {
  baselineRules,
  unavailableEventServices,
  emptyEvent,
  EventUiError,
  type EventDraft,
  type DraftSummary,
  type EventServices,
  type EventValues,
} from './model'
import { safeImageUrl, validateEvent } from './validation'
import { organizerEventService } from './service'

vi.mock('jsqr', () => ({ default: () => ({ data: 'mock-ticket' }) }))
vi.mock('../api/client', () => ({ apiRequest: vi.fn() }))
const request = vi.mocked(apiRequest)
// Frontend fixtures test the callback boundary only, not an agreed API schema.
const values: EventValues = {
  ...emptyEvent,
  title: 'Campus robotics showcase',
  description: 'Meet student makers.',
  categoryIds: ['category-fixture'],
  format: 'IN_PERSON',
  location: 'Engineering hall',
  startDate: '2026-12-10T10:00',
  endDate: '2026-12-10T12:00',
  registrationMode: 'AUTOMATIC',
  registrationDeadline: '2026-12-09T18:00',
  capacity: '120',
}
const draft: EventDraft = { id: 'draft-fixture', values, updatedAt: '2026-11-20T10:00:00Z' }
let session: Record<string, unknown> | null
function services() {
  return {
    registrationMode: 'AUTOMATIC',
    rules: { ...baselineRules, categoryRequired: true },
    categories: vi
      .fn<NonNullable<EventServices['categories']>>()
      .mockResolvedValue([{ id: 'category-fixture', label: 'Robotics' }]),
    draft: vi.fn<NonNullable<EventServices['draft']>>().mockResolvedValue(draft),
    drafts: vi.fn<NonNullable<EventServices['drafts']>>().mockResolvedValue([
      {
        id: draft.id,
        title: values.title,
        updatedAt: draft.updatedAt,
        startDate: values.startDate,
        format: values.format,
      },
    ]),
    saveDraft: vi
      .fn<NonNullable<EventServices['saveDraft']>>()
      .mockImplementation(async (input) => ({
        id: input.id ?? draft.id,
        values: input.values,
        updatedAt: draft.updatedAt,
      })),
    publish: vi
      .fn<NonNullable<EventServices['publish']>>()
      .mockResolvedValue({ message: 'Publication request confirmed.' }),
    bookings: vi
      .fn<NonNullable<EventServices['bookings']>>()
      .mockImplementation(async (selection) => ({
        items: [
          {
            id: 'booking-fixture',
            eventTitle: 'Campus robotics showcase',
            participantName: 'Sara Example',
            email: 'sara@example.test',
            registeredAt: '2026-11-20T10:00:00Z',
            status: selection.status,
            cancellationReason: selection.status === 'CANCELLED' ? 'Unable to attend.' : null,
          },
        ],
        previousPage: null,
        nextPage: 'page-two-fixture',
        label: 'Page 1',
      })),
  } satisfies EventServices
}
function mount(service: EventServices = unavailableEventServices, path = '/organizer/events/new') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App eventServices={service} />
    </MemoryRouter>,
  )
}
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}
async function openDraft(service = services()) {
  mount(service, `/organizer/events/${draft.id}/edit`)
  await screen.findByDisplayValue(values.title)
  return service
}
beforeEach(() => {
  session = {
    id: 'organizer-fixture',
    email: 'organizer@example.test',
    role: 'ORGANIZER',
    status: 'ACTIVE',
    organization: { verificationStatus: 'APPROVED', approvalAcknowledged: true },
    onboarding: { complete: true, nextStep: 'NONE' },
  }
  request.mockReset().mockImplementation(async (input) => {
    if (input === '/api/auth/me')
      return session ? Response.json(session) : new Response(null, { status: 401 })
    if (input === '/api/notifications') return Response.json([])
    if (input === '/api/notifications/unread-count') return Response.json({ count: 0 })
    throw new Error(`No production event API is guessed: ${String(input)}`)
  })
})

describe('organizer event access and unavailable integration', () => {
  it('connects the default adapter to the confirmed/cancelled HTTP contract and shows recorded attendance on refresh', async () => {
    let checkedInAt: string | null = null
    request.mockImplementation(async input => {
      if (input === '/api/auth/me') return Response.json(session)
      const url = new URL(String(input), 'https://example.test')
      if (url.pathname !== '/api/organizer/bookings') throw new Error(`Unexpected request: ${input}`)
      const status = url.searchParams.get('status')
      return Response.json({
        items: [{ id: '11111111-1111-4111-8111-111111111111', eventId: '22222222-2222-4222-8222-222222222222',
          eventTitle: 'Live contract workshop', participantName: 'Sara Contract', email: 'sara@example.test',
          registeredAt: '2027-01-10T10:00:00Z', checkedInAt, status, cancellationReason: null }],
        page: 1, pageSize: 20, total: 1,
      })
    })
    mount(organizerEventService, '/organizer/bookings')
    expect(await screen.findByText('Not checked in')).toBeVisible()
    checkedInAt = '2027-01-11T12:00:00Z'
    await userEvent.click(screen.getByRole('button', { name: 'Refresh bookings' }))
    expect((await screen.findByText(/Checked in ·/)).querySelector('time')).toHaveAttribute('datetime', checkedInAt)
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled()
    await userEvent.click(screen.getByRole('tab', { name: 'Cancelled' }))
    await screen.findByRole('columnheader', { name: 'Cancelled' })
    expect(await screen.findByText('Sara Contract')).toBeVisible()
    const row = screen.getByText('Sara Contract').closest('tr')!
    expect(within(row).getByText('—')).toBeVisible()
    const bookingCalls = request.mock.calls.filter(([path]) => String(path).startsWith('/api/organizer/bookings?'))
    expect(bookingCalls).toHaveLength(3)
    expect(new URL(String(bookingCalls[2][0]), 'https://example.test').searchParams.get('status')).toBe('CANCELLED')
  })
  it('reports an unavailable publish callback without claiming draft saving is unavailable', async () => {
    const service = services()
    mount({ ...service, publish: undefined })
    expect(
      await screen.findByText('Publishing is currently unavailable. You can still save a draft.'),
    ).toBeVisible()
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled()
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }))
    expect(await screen.findByRole('heading', { name: 'My Events' })).toBeVisible()
    expect(await screen.findByText('Draft saved.')).toBeVisible()
    expect(screen.queryByText(/Changes made here have not been saved/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Publish' })).not.toBeInTheDocument()
  })

  it('shows the real empty editor without fake sample data or guessed API requests', async () => {
    mount()
    expect(await screen.findByRole('heading', { name: 'Create Event' })).toBeVisible()
    expect(screen.getByRole('textbox', { name: /Event title/ })).toHaveValue('')
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Publish' })).not.toBeInTheDocument()
    expect(screen.getByText(/Saving and publishing are currently unavailable/)).toBeVisible()
    expect(screen.queryByText('Alex Rivera')).not.toBeInTheDocument()
    expect(request.mock.calls.every(([url]) =>
      ['/api/auth/me', '/api/notifications', '/api/notifications/unread-count'].includes(String(url)),
    )).toBe(true)
  })
  it.each([
    '/organizer/events',
    '/organizer/events/new',
    '/organizer/events/private/edit',
    '/organizer/bookings',
  ])('redirects anonymous visits to %s without reads', async (path) => {
    session = null
    const service = services()
    mount(service, path)
    expect(await screen.findByLabelText('Email Address')).toBeVisible()
    expect(service.categories).not.toHaveBeenCalled()
    expect(service.draft).not.toHaveBeenCalled()
    expect(service.bookings).not.toHaveBeenCalled()
    expect(service.drafts).not.toHaveBeenCalled()
  })
  it.each([
    ['STUDENT', 'ACTIVE', null],
    ['ADMIN', 'ACTIVE', null],
    ['ORGANIZER', 'PENDING', 'PENDING'],
    ['ORGANIZER', 'ACTIVE', 'REJECTED'],
    ['ORGANIZER', 'SUSPENDED', 'APPROVED'],
  ])('blocks %s/%s from event reads', async (role, status, organizationStatus) => {
    session = {
      ...session!,
      role,
      status,
      organization: organizationStatus ? { verificationStatus: organizationStatus } : null,
    }
    const service = services()
    mount(service)
    await waitFor(() =>
      expect(screen.queryByText('Checking your session…')).not.toBeInTheDocument(),
    )
    expect(screen.queryByRole('form', { name: 'Event creation' })).not.toBeInTheDocument()
    expect(service.categories).not.toHaveBeenCalled()
  })
})

describe('creation reference design and write handoff', () => {
  it('keeps the live preview distinct from confirmed saves and restores the last saved values on discard', async () => {
    const service = services()
    const response = deferred<EventDraft>()
    service.saveDraft.mockReturnValueOnce(response.promise)
    await openDraft(service)
    const panel = await screen.findByRole('complementary', { name: 'Event preview' })
    const title = screen.getByRole('textbox', { name: /Event title/ })
    await userEvent.clear(title)
    await userEvent.type(title, 'My event')
    expect(within(panel).getByRole('heading', { name: 'My event' })).toBeVisible()
    expect(screen.queryByText('Draft saved.')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }))
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Save draft from action dock' })).toBeDisabled()
    await act(async () =>
      response.resolve({ ...draft, values: { ...values, title: 'Server-confirmed title' } }),
    )
    expect(
      await within(panel).findByRole('heading', { name: 'Server-confirmed title' }),
    ).toBeVisible()
    expect(await screen.findByText('Draft saved.')).toBeVisible()
    await userEvent.type(title, ' edited')
    expect(
      within(panel).getByRole('heading', { name: 'Server-confirmed title edited' }),
    ).toBeVisible()
    expect(screen.getByText(/Unsaved changes/)).toBeVisible()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(true)
    await userEvent.click(screen.getByRole('button', { name: 'Discard' }))
    expect(title).toHaveValue('Server-confirmed title')
    expect(service.saveDraft).toHaveBeenCalledTimes(1)
    confirm.mockRestore()
  })
  it('guides new events through details, venue, registration, and banner in order', async () => {
    const service = services()
    mount(service)
    const title = await screen.findByRole('textbox', { name: /Event title/ })
    const next = () => userEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.queryByRole('heading', { name: 'Format & Venue' })).not.toBeInTheDocument()
    await next()
    expect(await screen.findByRole('alert')).toHaveTextContent('Check the highlighted fields')
    await userEvent.type(title, 'Robotics workshop')
    await userEvent.type(screen.getByRole('textbox', { name: /Description/ }), 'Build a robot.')
    const robotics = await screen.findByRole('checkbox', { name: 'Robotics' })
    robotics.focus()
    await userEvent.keyboard(' ')
    expect(robotics).toBeChecked()
    expect(screen.getByText('1 selected')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Remove Robotics' })).toBeVisible()
    await next()
    expect(screen.getByRole('heading', { name: 'Format & Venue' })).toHaveFocus()
    await next()
    expect(screen.queryByRole('heading', { name: 'Registration & Ticketing' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('radio', { name: 'In person' }))
    await userEvent.type(screen.getByRole('textbox', { name: /Building/ }), 'Engineering hall')
    fireEvent.change(screen.getByLabelText('Start date'), { target: { value: '2035-12-10' } })
    fireEvent.change(screen.getByLabelText('End date'), { target: { value: '2035-12-10' } })
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Back' }))
    await next()
    expect(screen.getByLabelText('End date')).toHaveValue('2035-12-10')
    await userEvent.click(screen.getByRole('button', { name: 'Apply Schedule' }))
    await next()
    expect(screen.getByRole('heading', { name: 'Registration & Ticketing' })).toHaveFocus()
    const externalRegistration = screen.getByRole('checkbox', { name: 'Use an external registration link' })
    expect(externalRegistration).not.toBeChecked()
    expect(screen.queryByRole('textbox', { name: 'External registration link' })).not.toBeInTheDocument()
    await userEvent.click(externalRegistration)
    await userEvent.type(screen.getByRole('textbox', { name: 'External registration link' }), 'https://example.test/register')
    await userEvent.click(externalRegistration)
    expect(externalRegistration).not.toBeChecked()
    expect(screen.queryByRole('textbox', { name: 'External registration link' })).not.toBeInTheDocument()
    await next()
    expect(await screen.findByRole('alert')).toHaveTextContent('Registration deadline is required')
    const deadlinePicker = screen.getByRole('button', { name: /^Registration deadline/ })
    expect(deadlinePicker).toHaveTextContent('Open calendar')
    await userEvent.click(deadlinePicker)
    expect(deadlinePicker).toHaveTextContent('Close calendar')
    expect(screen.getByRole('button', { name: 'Tuesday, 11 December 2035' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Monday, 10 December 2035' })).toHaveFocus()
    await userEvent.keyboard('{ArrowLeft}{Enter}')
    expect(screen.getByRole('button', { name: /^Registration deadline/ })).toHaveFocus()
    expect(deadlinePicker).toHaveTextContent('9 Dec 2035')
    expect(deadlinePicker).toHaveTextContent('Change date')
    await userEvent.click(externalRegistration)
    expect(deadlinePicker).toHaveTextContent('9 Dec 2035')
    await userEvent.click(externalRegistration)
    expect(deadlinePicker).toHaveTextContent('9 Dec 2035')
    await next()
    expect(screen.getByRole('heading', { name: 'Event Banner Image' })).toHaveFocus()
    expect(screen.getByRole('button', { name: 'Publish' })).toBeEnabled()
    await userEvent.click(screen.getByRole('button', { name: 'Back' }))
    await userEvent.click(screen.getByRole('button', { name: 'Back' }))
    await userEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(title).toHaveValue('Robotics workshop')
    expect(service.publish).not.toHaveBeenCalled()
  })

  it('renders the three sections and focuses category and schedule errors', async () => {
    const service = services()
    service.draft.mockResolvedValue({ ...draft, values: { ...emptyEvent, registrationMode: 'AUTOMATIC' } })
    mount(service, `/organizer/events/${draft.id}/edit`)
    expect(await screen.findByRole('heading', { name: 'Event Details' })).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Format & Venue' })).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Registration & Ticketing' })).toBeVisible()
    expect(screen.getByRole('radio', { name: 'Online' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await userEvent.click(screen.getByRole('button', { name: 'Publish' }))
    const summary = await screen.findByRole('alert')
    expect(summary).toHaveFocus()
    await userEvent.click(
      within(summary).getByRole('link', { name: 'Choose at least one category.' }),
    )
    expect(document.getElementById('event-categoryIds')).toHaveFocus()
    const dateLink = within(summary)
      .getAllByRole('link', { name: 'Required before publishing.' })
      .find((link) => link.getAttribute('href') === '#event-startDate')!
    await userEvent.click(dateLink)
    expect(screen.getByLabelText('Start date')).toHaveFocus()
    expect(service.publish).not.toHaveBeenCalled()
  })
  it('offers banner uploads without a URL field and keeps default artwork out of saved values', async () => {
    const service = services()
    service.draft.mockResolvedValue({ ...draft, values: { ...emptyEvent, registrationMode: 'AUTOMATIC' } })
    mount(service, `/organizer/events/${draft.id}/edit`)
    expect(await screen.findByRole('button', { name: 'Choose photo' })).toBeDisabled()
    expect(screen.queryByText('Use image URL')).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/Event banner image URL/)).not.toBeInTheDocument()
    expect(screen.getAllByRole('img', { name: 'Default event cover' })).toHaveLength(2)
    expect(screen.queryByText('Example image', { exact: false })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }))
    await waitFor(() =>
      expect(service.saveDraft).toHaveBeenCalledWith(
        expect.objectContaining({ values: expect.objectContaining({ imageUrl: '' }) }),
        expect.anything(),
      ),
    )
  })
  it('updates conditional format and registration fields without inventing modes', async () => {
    const service = services()
    service.draft.mockResolvedValue({ ...draft, values: { ...emptyEvent, registrationMode: 'AUTOMATIC' } })
    mount(service, `/organizer/events/${draft.id}/edit`)
    await userEvent.type(
      await screen.findByRole('textbox', { name: /Event title/ }),
      'Robotics workshop',
    )
    expect(
      within(screen.getByRole('complementary', { name: 'Event preview' })).getByRole('heading', {
        name: 'Robotics workshop',
      }),
    ).toBeVisible()
    await userEvent.click(screen.getByRole('radio', { name: 'Online' }))
    expect(screen.getByRole('textbox', { name: /Online event link/ })).not.toBeRequired()
    expect(screen.queryByRole('textbox', { name: /Venue/ })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('radio', { name: 'Hybrid' }))
    expect(screen.getByRole('textbox', { name: /Venue/ })).toBeRequired()
    expect(screen.queryByLabelText(/Registration mode/i)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Registration deadline/ })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByLabelText(/Capacity/)).toHaveAttribute('inputmode', 'numeric')
    expect(screen.queryByRole('option', { name: /Approval Required/ })).not.toBeInTheDocument()
  })
  it('round-trips an API-created external draft and clears the URL when switching to Younity registration', async () => {
    const id = '11111111-1111-4111-8111-111111111111'
    const path = `/api/organizer-events/${id}`
    const url = 'https://example.test/register'
    let saved = {
      id,
      status: 'DRAFT',
      updatedAt: draft.updatedAt,
      title: values.title,
      description: values.description,
      format: 'IN_PERSON',
      location: values.location,
      categoryIds: ['22222222-2222-4222-8222-222222222222'],
      startDate: '2035-12-10T10:00:00Z',
      endDate: '2035-12-10T12:00:00Z',
      registrationMode: 'EXTERNAL',
      registrationDeadline: null,
      externalRegistrationUrl: url,
      imageUrl: null,
      onlineUrl: null,
      capacity: null,
    }
    const save = vi.fn((event) => Response.json(saved = { ...saved, ...event }))
    const fallback = request.getMockImplementation()!
    request.mockImplementation(async (input, options) => {
      if (input === path) {
        return options?.method === 'PATCH' ? save(JSON.parse(String(options.body))) : Response.json(saved)
      }
      if (input === '/api/categories') return Response.json({ categories: [] })
      return fallback(input, options)
    })
    mount(organizerEventService, `/organizer/events/${id}/edit`)
    const checkbox = await screen.findByRole('checkbox', { name: 'Use an external registration link' })
    expect(checkbox).toBeChecked()
    expect(screen.getByRole('button', { name: /^Registration deadline/ })).toHaveTextContent('Choose a date')
    expect(screen.getByRole('textbox', { name: 'External registration link' })).toHaveValue(url)
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }))
    await waitFor(() => expect(save).toHaveBeenLastCalledWith(expect.objectContaining({
      registrationMode: 'EXTERNAL', externalRegistrationUrl: url,
    })))
    await userEvent.click(checkbox)
    expect(checkbox).not.toBeChecked()
    expect(screen.queryByRole('textbox', { name: 'External registration link' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Registration deadline/ })).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }))
    await waitFor(() => expect(save).toHaveBeenLastCalledWith(expect.objectContaining({
      registrationMode: 'AUTOMATIC', externalRegistrationUrl: null,
    })))
  })
  it('saves a blank external draft and requires an HTTP(S) link to publish', async () => {
    const service = services()
    await openDraft(service)
    const user = userEvent.setup()
    const checkbox = screen.getByRole('checkbox', { name: 'Use an external registration link' })
    await user.click(checkbox)
    const link = screen.getByRole('textbox', { name: 'External registration link' })
    expect(link).not.toBeRequired()
    await user.click(screen.getByRole('button', { name: 'Save draft' }))
    await waitFor(() => expect(service.saveDraft).toHaveBeenCalledWith(expect.objectContaining({
      values: expect.objectContaining({ registrationMode: 'EXTERNAL', externalRegistrationUrl: '' }),
    }), expect.anything()))
    const publish = screen.getByRole('button', { name: 'Publish' })
    await user.click(publish)
    expect(link).toHaveAccessibleDescription('Enter the external registration link.')
    await user.type(link, 'ftp://example.test/register')
    await user.click(publish)
    expect(link).toHaveAccessibleDescription('Enter a complete http:// or https:// link without credentials.')
    expect(service.publish).not.toHaveBeenCalled()
    await user.clear(link)
    await user.type(link, 'https://example.test/register')
    await user.click(publish)
    await waitFor(() => expect(service.publish).toHaveBeenCalledWith(expect.objectContaining({
      values: expect.objectContaining({
        registrationMode: 'EXTERNAL', externalRegistrationUrl: 'https://example.test/register',
      }),
    }), expect.anything()))
  })
  it.each(['AUTOMATIC', 'EXTERNAL'] as const)('requires a deadline only when publishing in %s mode', async (registrationMode) => {
    const service = services()
    service.draft.mockResolvedValue({
      ...draft,
      values: {
        ...values,
        registrationMode,
        registrationDeadline: '',
        externalRegistrationUrl: registrationMode === 'EXTERNAL' ? 'https://example.test/register' : '',
      },
    })
    await openDraft(service)
    const user = userEvent.setup()
    const deadline = screen.getByRole('button', { name: /^Registration deadline/ })
    expect(deadline).toHaveTextContent('Choose a date')
    await user.click(screen.getByRole('button', { name: 'Save draft' }))
    expect(service.saveDraft).toHaveBeenCalledWith(expect.objectContaining({
      values: expect.objectContaining({ registrationMode, registrationDeadline: '' }),
    }), expect.anything())
    const publish = screen.getByRole('button', { name: 'Publish' })
    await user.click(publish)
    expect(deadline).toHaveAccessibleDescription('Registration deadline is required')
    expect(service.publish).not.toHaveBeenCalled()
    await user.click(deadline)
    await user.keyboard('{ArrowLeft}{Enter}')
    expect(deadline).toHaveTextContent('9 Dec 2026')
    await user.click(publish)
    expect(service.publish).toHaveBeenCalledWith(expect.objectContaining({
      values: expect.objectContaining({ registrationMode, registrationDeadline: '2026-12-09' }),
    }), expect.anything())
  })
  it('allows partial saving but does not guess registration settings for new events', async () => {
    const service = services()
    mount({ ...service, registrationMode: undefined })
    expect(await screen.findByRole('button', { name: 'Continue' })).toBeEnabled()
    expect(screen.queryByLabelText(/Registration mode/i)).not.toBeInTheDocument()
    fireEvent.submit(screen.getByRole('form'))
    expect(service.publish).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }))
    await waitFor(() =>
      expect(service.saveDraft).toHaveBeenCalledWith(
        expect.objectContaining({ values: expect.objectContaining({ registrationMode: '' }) }),
        expect.anything(),
      ),
    )
  })
  it('requires schedule changes to be applied or cancelled before either action can save them', async () => {
    const service = await openDraft()
    fireEvent.change(screen.getByLabelText('Start time'), { target: { value: '17:00' } })
    fireEvent.change(screen.getByLabelText('End time'), { target: { value: '19:30' } })
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Publish event from action dock' })).toBeDisabled()
    fireEvent.submit(screen.getByRole('form'))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Apply or cancel your schedule changes',
    )
    expect(service.publish).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Apply Schedule' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save draft from action dock' }))
    await waitFor(() =>
      expect(service.saveDraft).toHaveBeenCalledWith(
        expect.objectContaining({
          values: expect.objectContaining({
            startDate: '2026-12-10T17:00',
            endDate: '2026-12-10T19:30',
          }),
        }),
        expect.anything(),
      ),
    )
  })
  it('shows a validation error for an end time before the start on the same day', async () => {
    await openDraft()
    expect(screen.getByLabelText('Start time')).toHaveValue('10:00')
    expect(screen.getByLabelText('End time')).toHaveValue('12:00')
    fireEvent.change(screen.getByLabelText('Start time'), { target: { value: '17:00' } })
    await userEvent.click(screen.getByRole('button', { name: 'Apply Schedule' }))
    expect(screen.getByRole('alert')).toHaveTextContent('The end time must be after the start time.')
  })
  it('uses only the supplied banner uploader and blocks writes and duplicate uploads while pending', async () => {
    const service = services()
    const response = deferred<{ url: string }>()
    const uploadBanner = vi
      .fn<NonNullable<EventServices['uploadBanner']>>()
      .mockReturnValue(response.promise)
    mount({ ...service, uploadBanner }, `/organizer/events/${draft.id}/edit`)
    const input = await screen.findByLabelText('Select event banner')
    const file = new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1])], 'banner.png', { type: 'image/png' })
    fireEvent.change(input, { target: { files: [file] } })
    fireEvent.change(input, { target: { files: [file] } })
    fireEvent.submit(screen.getByRole('form'))
    expect(screen.getByRole('progressbar', { name: 'Event cover upload progress' })).toBeVisible()
    await waitFor(() => expect(uploadBanner).toHaveBeenCalledTimes(1))
    expect(uploadBanner).toHaveBeenCalledWith(
      file,
      expect.objectContaining({ request: expect.any(Function), signal: expect.any(AbortSignal) }),
    )
    expect(service.saveDraft).not.toHaveBeenCalled()
    expect(service.publish).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled()
    await act(async () => response.resolve({ url: 'https://example.test/confirmed-banner.png' }))
    expect(screen.getByRole('img', { name: 'Event banner preview' })).toHaveAttribute(
      'src',
      'https://example.test/confirmed-banner.png',
    )
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }))
    await waitFor(() =>
      expect(service.saveDraft).toHaveBeenCalledWith(
        expect.objectContaining({
          values: expect.objectContaining({
            imageUrl: 'https://example.test/confirmed-banner.png',
          }),
        }),
        expect.anything(),
      ),
    )
  })
  it('cleans up a removed unsaved upload and leaves the saved cover for the API to clean up on save', async () => {
    const saved = 'https://example.test/saved.png'
    const staged = 'https://example.test/staged.png'
    const service = services()
    service.draft.mockResolvedValue({ ...draft, values: { ...values, imageUrl: saved } })
    const uploadBanner = vi.fn().mockResolvedValue({ url: staged })
    const removeBannerUpload = vi.fn().mockResolvedValue(undefined)
    mount({ ...service, uploadBanner, removeBannerUpload }, `/organizer/events/${draft.id}/edit`)
    const input = await screen.findByLabelText('Select event banner')
    const file = new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1])], 'banner.png', { type: 'image/png' })
    fireEvent.change(input, { target: { files: [file] } })
    await waitFor(() => expect(screen.getByRole('img', { name: 'Event banner preview' })).toHaveAttribute('src', staged))
    await userEvent.click(screen.getByRole('button', { name: 'Remove banner' }))
    expect(removeBannerUpload).toHaveBeenCalledExactlyOnceWith(staged, expect.anything())
    expect(service.saveDraft).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }))
    expect(service.saveDraft).toHaveBeenCalledWith(
      expect.objectContaining({ values: expect.objectContaining({ imageUrl: '' }) }), expect.anything(),
    )
    expect(removeBannerUpload).not.toHaveBeenCalledWith(saved, expect.anything())
  })

  it('rejects unsupported uploads and aborts the upload callback when leaving the page', async () => {
    const response = deferred<{ url: string }>()
    const uploadBanner = vi
      .fn<NonNullable<EventServices['uploadBanner']>>()
      .mockReturnValue(response.promise)
    const service = services()
    const view = mount({ ...service, uploadBanner }, `/organizer/events/${draft.id}/edit`)
    const input = await screen.findByLabelText('Select event banner')
    fireEvent.change(input, {
      target: { files: [new File(['text'], 'file.txt', { type: 'text/plain' })] },
    })
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Choose a PNG, JPG or WebP image up to 5 MB.',
    )
    expect(uploadBanner).not.toHaveBeenCalled()
    fireEvent.change(input, {
      target: { files: [new File(['bytes'], 'fake.jpg', { type: 'image/jpeg' })] },
    })
    expect(await screen.findByText('The file content must match PNG, JPG or WebP.')).toBeVisible()
    expect(uploadBanner).not.toHaveBeenCalled()
    fireEvent.change(input, {
      target: { files: [new File([new Uint8Array([255, 216, 255, 1])], 'cover.jpg', { type: 'image/jpeg' })] },
    })
    await waitFor(() => expect(uploadBanner).toHaveBeenCalledTimes(1))
    const signal = uploadBanner.mock.calls[0][1].signal
    view.unmount()
    expect(signal.aborted).toBe(true)
    await act(async () => response.resolve({ url: 'https://example.test/late.jpg' }))
  })
  it('validates required publish fields, focuses feedback and links to fields', async () => {
    const service = services()
    service.draft.mockResolvedValue({ ...draft, values: { ...emptyEvent, registrationMode: 'AUTOMATIC' } })
    mount(service, `/organizer/events/${draft.id}/edit`)
    await userEvent.click(await screen.findByRole('button', { name: 'Publish' }))
    const summary = await screen.findByRole('alert')
    expect(summary).toHaveFocus()
    await userEvent.click(
      within(summary).getAllByRole('link', { name: 'Required before publishing.' })[0],
    )
    expect(screen.getByRole('textbox', { name: /Event title/ })).toHaveFocus()
    expect(service.publish).not.toHaveBeenCalled()
  })
  it.each(['Save draft', 'Save draft from action dock'])(
    'opens the Drafts view only after %s succeeds',
    async (buttonName) => {
      const service = services()
      const response = deferred<EventDraft>()
      service.saveDraft.mockReturnValueOnce(response.promise)
      mount(service)
      await userEvent.type(await screen.findByRole('textbox', { name: /Event title/ }), 'Unfinished event')
      await userEvent.click(screen.getByRole('button', { name: buttonName }))
      expect(screen.getByRole('heading', { name: 'Create Event' })).toBeVisible()
      expect(service.saveDraft).toHaveBeenCalledWith(
        expect.objectContaining({
          values: expect.objectContaining({ title: 'Unfinished event', description: '' }),
        }),
        expect.objectContaining({ request: expect.any(Function), signal: expect.any(AbortSignal) }),
      )
      await act(async () => response.resolve(draft))
      expect(await screen.findByRole('heading', { name: 'My Events' })).toBeVisible()
      expect(screen.getByText('Draft saved.')).toBeVisible()
      expect(await screen.findByRole('button', { name: /^Drafts/ })).toHaveAttribute('aria-pressed', 'true')
      expect(await screen.findByRole('link', { name: `Continue editing ${values.title}` })).toBeVisible()
      expect(service.saveDraft).toHaveBeenCalledTimes(1)
      expect(service.publish).not.toHaveBeenCalled()
    },
  )
  it('locks duplicate submit events and displays only the integration-confirmed publication outcome', async () => {
    const service = await openDraft()
    const response = deferred<{ message: string }>()
    service.publish.mockReturnValueOnce(response.promise)
    fireEvent.submit(screen.getByRole('form'))
    fireEvent.submit(screen.getByRole('form'))
    expect(service.publish).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Publishing…' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled()
    await act(async () => response.resolve({ message: 'Event sent for review.' }))
    expect(await screen.findByRole('heading', { name: 'Event submitted' })).toHaveFocus()
    expect(screen.getByText('Event sent for review.')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Publish' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'View live event' })).not.toBeInTheDocument()
  })
  it('shows a focused confirmation with links after the API confirms publication', async () => {
    const user = userEvent.setup()
    const service = await openDraft()
    service.publish.mockResolvedValueOnce({ message: 'Event published.', eventId: draft.id })
    await user.click(screen.getByRole('button', { name: 'Publish' }))
    expect(await screen.findByRole('heading', { name: 'Event published!' })).toHaveFocus()
    expect(screen.getByText(values.title)).toBeVisible()
    expect(screen.getByRole('link', { name: 'View live event' })).toHaveAttribute('href', `/events/${draft.id}`)
    expect(screen.getByRole('link', { name: 'My published events' })).toHaveAttribute('href', '/organizer/events?view=published')
    const url = new URL(`/events/${draft.id}`, window.location.origin).href
    expect(screen.getByRole('textbox', { name: 'Share event link' })).toHaveValue(url)
    await user.click(screen.getByRole('button', { name: 'Copy link' }))
    expect(await navigator.clipboard.readText()).toBe(url)
    expect(await screen.findByText('Link copied.')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'QR code' }))
    expect(await screen.findByRole('img', { name: 'Public event link QR code' })).toBeVisible()
  })
  it('preserves entered values after server validation errors', async () => {
    const service = await openDraft()
    service.publish.mockRejectedValueOnce(
      new EventUiError('validation', { title: 'Choose another title.' }),
    )
    await userEvent.click(screen.getByRole('button', { name: 'Publish' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Check the highlighted information')
    expect(screen.getByRole('textbox', { name: /Event title/ })).toHaveValue(values.title)
    expect(screen.getByText('Choose another title.', { selector: 'p' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Publish' })).toBeEnabled()
  })
  it.each([new Error('lost response'), new EventUiError('conflict')])(
    'requires a reload after uncertain/conflicting writes',
    async (cause) => {
      const service = await openDraft()
      service.publish.mockRejectedValueOnce(cause)
      await userEvent.click(screen.getByRole('button', { name: 'Publish' }))
      expect(await screen.findByRole('alert')).toHaveTextContent(
        cause instanceof EventUiError ? 'draft changed' : 'could not confirm',
      )
      expect(screen.getByRole('textbox', { name: /Event title/ })).toHaveValue(values.title)
      expect(screen.getByRole('button', { name: 'Publish' })).toBeDisabled()
      await userEvent.click(screen.getByRole('button', { name: 'Reload saved draft' }))
      expect(await screen.findByRole('button', { name: 'Publish' })).toBeEnabled()
      expect(service.publish).toHaveBeenCalledTimes(1)
    },
  )
  it('removes event data and controls after backend denial', async () => {
    const service = await openDraft()
    service.publish.mockRejectedValueOnce(new EventUiError('forbidden'))
    await userEvent.click(screen.getByRole('button', { name: 'Publish' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('do not have permission')
    expect(screen.queryByDisplayValue(values.title)).not.toBeInTheDocument()
    expect(screen.queryByRole('form')).not.toBeInTheDocument()
  })
  it('expires the session when the shared authenticated transport receives 401', async () => {
    const service = await openDraft()
    request.mockImplementation(async (input) =>
      input === '/api/auth/me' ? Response.json(session) : new Response(null, { status: 401 }),
    )
    service.publish.mockImplementation(async (_input, context) => {
      await context.request('/test-only/event-publish')
      throw new EventUiError('unavailable')
    })
    await userEvent.click(screen.getByRole('button', { name: 'Publish' }))
    expect(await screen.findByText('Your session expired. Please sign in again.')).toBeVisible()
    expect(screen.queryByRole('form', { name: 'Event creation' })).not.toBeInTheDocument()
  })
})

describe('saved drafts and participant screens', () => {
  it('loads draft information and provides a working continue-editing link', async () => {
    const service = services()
    mount(service, '/organizer/events')
    await userEvent.click(
      await screen.findByRole('link', { name: `Continue editing ${values.title}` }),
    )
    expect(await screen.findByDisplayValue(values.title)).toBeVisible()
    expect(service.draft).toHaveBeenCalledWith(draft.id, expect.anything())
  })
  it('switches between published events, past events and editable drafts', async () => {
    const service = {
      ...services(),
      listedEvents: vi.fn().mockImplementation(async (view) => [{
        id: draft.id, title: view === 'published' ? 'Live campus event' : 'Finished campus event',
        startDate: values.startDate, updatedAt: draft.updatedAt, format: 'ONLINE',
      }]),
    }
    mount(service, '/organizer/events')
    expect(await screen.findByRole('link', { name: /Continue editing/ })).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: 'Published' }))
    expect(await screen.findByRole('heading', { name: 'Live campus event' })).toBeVisible()
    expect(screen.getByRole('list').querySelector('img')).toHaveAttribute('src', '/images/campus-gathering.webp')
    expect(screen.queryByRole('link', { name: /Continue editing/ })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Past' }))
    expect(await screen.findByRole('heading', { name: 'Finished campus event' })).toBeVisible()
    expect(screen.queryByText('Live campus event')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Drafts' }))
    expect(await screen.findByRole('link', { name: /Continue editing/ })).toBeVisible()
  })
  it('shows a genuine empty result only after the draft adapter returns no data', async () => {
    const service = services()
    service.drafts.mockResolvedValue([])
    mount(service, '/organizer/events')
    expect(await screen.findByRole('heading', { name: 'No drafts in progress' })).toBeVisible()
  })
  it('searches actual drafts by title, format and location, clears with focus and sorts without mutating data', async () => {
    const service = services()
    const items: DraftSummary[] = [
      {
        id: 'a',
        title: 'Art workshop',
        format: 'IN_PERSON',
        location: 'Studio',
        startDate: '2026-12-15T10:00',
        updatedAt: '2026-11-10T10:00Z',
      },
      {
        id: 'z',
        title: 'Zoology talk',
        format: 'ONLINE',
        startDate: '2026-12-01T10:00',
        updatedAt: '2026-11-20T10:00Z',
      },
      { id: 'empty', title: '', format: '', startDate: null, updatedAt: 'invalid' },
    ]
    service.drafts.mockResolvedValue(items)
    mount(service, '/organizer/events')
    const list = await screen.findByRole('list')
    const names = () =>
      within(list)
        .getAllByRole('heading')
        .map((heading) => heading.textContent)
    expect(names()).toEqual(['Zoology talk', 'Art workshop', 'Untitled event'])
    expect(screen.getByRole('button', { name: 'Drafts 3' })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Sort drafts' }), 'title')
    expect(names()).toEqual(['Art workshop', 'Untitled event', 'Zoology talk'])
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Sort drafts' }), 'date')
    expect(names()).toEqual(['Zoology talk', 'Art workshop', 'Untitled event'])
    const search = screen.getByRole('searchbox', { name: 'Search saved drafts' })
    await userEvent.type(search, '  STUDIO  ')
    expect(within(list).getAllByRole('heading')).toHaveLength(1)
    expect(screen.getByRole('status')).toHaveTextContent('1 draft matching your search')
    await userEvent.clear(search)
    await userEvent.type(search, 'online')
    expect(within(list).getByRole('heading')).toHaveTextContent('Zoology talk')
    await userEvent.clear(search)
    await userEvent.type(search, 'missing')
    expect(screen.getByRole('heading', { name: 'No matching drafts' })).toBeVisible()
    expect(screen.queryByText('No drafts in progress')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(search).toHaveFocus()
    expect(screen.getByRole('status')).toHaveTextContent('3 drafts available')
    expect(items.map((item) => item.id)).toEqual(['a', 'z', 'empty'])
    expect(service.drafts).toHaveBeenCalledTimes(1)
  })
  it('does not invent event counts, draft samples or unsupported actions when reads are unavailable', async () => {
    mount(undefined, '/organizer/events')
    expect(await screen.findByRole('alert')).toHaveTextContent('temporarily unavailable')
    expect(screen.getByRole('button', { name: 'Published' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Past' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Drafts' })).toHaveTextContent(/^Drafts$/)
    expect(screen.queryByRole('button', { name: /Delete|More draft/ })).not.toBeInTheDocument()
    expect(
      screen.queryByText(/No drafts in progress|Alex Rivera|Resiliency Patterns/),
    ).not.toBeInTheDocument()
    expect(request.mock.calls.every(([url]) =>
      ['/api/auth/me', '/api/notifications', '/api/notifications/unread-count'].includes(String(url)),
    )).toBe(true)
  })
  it('only displays the genuine empty state after loading completes', async () => {
    const service = services()
    const response = deferred<DraftSummary[]>()
    service.drafts.mockReturnValueOnce(response.promise)
    mount(service, '/organizer/events')
    expect(await screen.findByText('Loading…')).toBeVisible()
    expect(screen.queryByText('No drafts in progress')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Refresh drafts' })).toBeDisabled()
    await act(async () => response.resolve([]))
    expect(await screen.findByRole('heading', { name: 'No drafts in progress' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Drafts 0' })).toBeVisible()
    expect(screen.getByRole('link', { name: 'Create your first event' })).toHaveAttribute(
      'href',
      '/organizer/events/new',
    )
  })
  it('retries failed reads and removes stale drafts immediately when a refresh is denied', async () => {
    const service = services()
    service.drafts.mockRejectedValueOnce(new EventUiError('unavailable'))
    mount(service, '/organizer/events')
    await userEvent.click(await screen.findByRole('button', { name: 'Retry connection' }))
    expect(await screen.findByRole('heading', { name: values.title })).toBeVisible()
    const response = deferred<DraftSummary[]>()
    service.drafts.mockReturnValueOnce(response.promise)
    await userEvent.click(screen.getByRole('button', { name: 'Refresh drafts' }))
    expect(screen.queryByRole('heading', { name: values.title })).not.toBeInTheDocument()
    await act(async () => response.resolve([]))
    expect(await screen.findByRole('heading', { name: 'No drafts in progress' })).toBeVisible()
    service.drafts.mockRejectedValueOnce(new EventUiError('forbidden'))
    await userEvent.click(screen.getByRole('button', { name: 'Refresh drafts' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('do not have permission')
    expect(screen.queryByText('No drafts in progress')).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Continue editing/ })).not.toBeInTheDocument()
  })
  it('uses safe artwork with a fallback, incomplete metadata and encoded draft navigation', async () => {
    const service = services()
    service.drafts.mockResolvedValue([
      {
        id: 'id/with space',
        title: ' ',
        format: '',
        startDate: 'invalid',
        updatedAt: 'invalid',
        imageUrl: 'javascript:alert(1)',
      },
      {
        id: 'image',
        title: 'Artwork test',
        format: 'ONLINE',
        startDate: null,
        updatedAt: draft.updatedAt,
        imageUrl: 'https://example.test/banner.png',
      },
    ])
    mount(service, '/organizer/events')
    const link = await screen.findByRole('link', { name: 'Continue editing Untitled event' })
    expect(link).toHaveAttribute('href', '/organizer/events/id%2Fwith%20space/edit')
    expect(screen.getByText('No artwork')).toBeVisible()
    expect(screen.getByText('Update time unavailable')).toBeVisible()
    expect(screen.getByText('Format not set')).toBeVisible()
    const drafts = screen.getByRole('list')
    const image = drafts.querySelector('img')!
    expect(image).toHaveAttribute('src', 'https://example.test/banner.png')
    fireEvent.error(image)
    expect(await screen.findByText('Artwork unavailable')).toBeVisible()
    expect(drafts.querySelector('img')).toBeNull()
  })
  it('shows loading and error/retry without inventing drafts', async () => {
    const service = services()
    const response = deferred<EventDraft>()
    service.draft.mockReturnValueOnce(response.promise)
    const view = mount(service, '/organizer/events/draft-fixture/edit')
    expect(await screen.findByText('Loading…')).toBeVisible()
    view.unmount()
    expect(service.draft.mock.calls[0][1].signal.aborted).toBe(true)
    service.draft.mockRejectedValueOnce(new EventUiError('not-found'))
    mount(service, '/organizer/events/missing/edit')
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be found')
    expect(screen.queryByRole('form')).not.toBeInTheDocument()
  })
  it('shows confirmed/cancelled bookings, searches the page and passes pagination selection', async () => {
    const service = services()
    mount(service, '/organizer/bookings')
    await screen.findByText('Sara Example')
    await userEvent.type(screen.getByRole('searchbox'), 'missing')
    expect(await screen.findByRole('heading', { name: 'No matching bookings' })).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: 'Clear search' }))
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }))
    await waitFor(() =>
      expect(service.bookings).toHaveBeenLastCalledWith(
        { status: 'CONFIRMED', page: 'page-two-fixture' },
        expect.anything(),
      ),
    )
    await userEvent.click(screen.getByRole('tab', { name: 'Cancelled' }))
    expect(await screen.findByText('Unable to attend.')).toBeVisible()
    expect(service.bookings).toHaveBeenLastCalledWith(
      { status: 'CANCELLED', page: null },
      expect.anything(),
    )
    expect(screen.queryByRole('button', { name: /Cancel booking/ })).not.toBeInTheDocument()
  })
  it('removes participants when a refreshed request is denied', async () => {
    const service = services()
    mount(service, '/organizer/bookings')
    await screen.findByText('Sara Example')
    service.bookings.mockRejectedValueOnce(new EventUiError('forbidden'))
    await userEvent.click(screen.getByRole('button', { name: 'Refresh bookings' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('do not have permission')
    expect(screen.queryByText('Sara Example')).not.toBeInTheDocument()
  })
  it('supports keyboard booking tabs and shows attendance/cancellation data only when supplied', async () => {
    const service = services()
    service.bookings.mockImplementation(async (selection) => ({
      items: [
        {
          id: 'ticket-fixture',
          eventTitle: 'Robotics',
          participantName: 'Sara Example',
          email: 'sara@example.test',
          registeredAt: '2026-11-20T10:00:00Z',
          status: selection.status,
          cancellationReason: selection.status === 'CANCELLED' ? 'Unable to attend.' : null,
          checkedInAt: '2026-11-20T12:00:00Z',
          cancelledAt: selection.status === 'CANCELLED' ? '2026-11-21T10:00:00Z' : null,
        },
      ],
      previousPage: null,
      nextPage: null,
      label: 'Page 1',
    }))
    mount(service, '/organizer/bookings')
    expect(await screen.findByText(/Checked in ·/)).toBeVisible()
    expect(screen.getByRole('columnheader', { name: 'Check-in' })).toBeVisible()
    expect(screen.getByRole('columnheader', { name: 'Email' })).toBeVisible()
    const confirmed = screen.getByRole('tab', { name: /Confirmed/ })
    confirmed.focus()
    await userEvent.keyboard('{ArrowRight}')
    expect(await screen.findByText('Unable to attend.')).toBeVisible()
    const cancelled = screen.getByRole('tab', { name: /Cancelled/ })
    expect(cancelled).toHaveFocus()
    expect(cancelled).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'bookings-cancelled')
    expect(screen.getByRole('columnheader', { name: 'Cancelled' })).toBeVisible()
    expect(service.bookings).toHaveBeenLastCalledWith(
      { status: 'CANCELLED', page: null },
      expect.anything(),
    )
    await userEvent.keyboard('{Home}')
    expect(confirmed).toHaveFocus()
    await screen.findByText(/Checked in ·/)
    expect(screen.queryByRole('columnheader', { name: 'Cancelled' })).not.toBeInTheDocument()
  })
})

describe('frontend field rules pending S3-01 confirmation', () => {
  it('accepts partial drafts while requiring complete publication fields', () => {
    expect(validateEvent(emptyEvent, 'draft')).toEqual({})
    expect(validateEvent(emptyEvent, 'publish')).toHaveProperty('title')
    expect(validateEvent(values, 'publish')).toEqual({})
  })
  it('validates date order, supported links and positive capacity', () => {
    expect(
      validateEvent(
        { ...values, endDate: values.startDate, capacity: '0', imageUrl: 'javascript:alert(1)' },
        'publish',
      ),
    ).toMatchObject({
      endDate: expect.any(String),
      capacity: expect.any(String),
      imageUrl: expect.any(String),
    })
    expect(safeImageUrl('https://user:password@example.test/image.png')).toBeNull()
  })
  it('requires the deadline independently of category policy and validates supplied external deadlines', () => {
    expect(
      validateEvent({ ...values, registrationDeadline: '', categoryIds: [] }, 'publish', {
        ...baselineRules,
        categoryRequired: true,
      }),
    ).toMatchObject({ registrationDeadline: 'Registration deadline is required', categoryIds: expect.any(String) })
    expect(
      validateEvent(
        {
          ...values,
          registrationMode: 'EXTERNAL',
          registrationDeadline: 'invalid-date',
          externalRegistrationUrl: 'https://example.test/register',
        },
        'publish',
      ),
    ).toEqual({ registrationDeadline: 'Enter a valid date.' })
  })
})

describe('event integration response safeguards', () => {
  it('hides the editor and write actions when category access is denied', async () => {
    const service = services()
    service.categories.mockRejectedValueOnce(new EventUiError('forbidden'))
    mount(service)
    expect(await screen.findByRole('alert')).toHaveTextContent('do not have permission')
    expect(screen.queryByRole('form', { name: 'Event creation' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save draft' })).not.toBeInTheDocument()
    expect(service.saveDraft).not.toHaveBeenCalled()
  })

  it('preserves entered values and locks writes when save returns another draft identity', async () => {
    const service = await openDraft()
    service.saveDraft.mockResolvedValueOnce({ ...draft, id: 'different-draft' })
    await userEvent.type(screen.getByLabelText(/Event title/), ' updated')
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('could not confirm')
    expect(screen.getByLabelText(/Event title/)).toHaveValue(`${values.title} updated`)
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Publish' })).toBeDisabled()
    expect(screen.queryByText('Draft saved.')).not.toBeInTheDocument()
  })

  it('uses a readable fallback for an invalid booking timestamp', async () => {
    const service = services()
    service.bookings.mockResolvedValueOnce({
      items: [
        {
          id: 'invalid-time',
          eventTitle: 'Robotics',
          participantName: 'Sara Example',
          email: 'sara@example.test',
          registeredAt: 'invalid',
          status: 'CONFIRMED',
          cancellationReason: null,
        },
      ],
      previousPage: null,
      nextPage: null,
      label: 'Page 1',
    })
    mount(service, '/organizer/bookings')
    expect(await screen.findByText('Booking time unavailable')).toBeVisible()
    expect(screen.queryByText('Invalid Date')).not.toBeInTheDocument()
  })
})

it('requires an explicit save before publishing an edited persisted draft', async () => {
  const service = services()
  mount({ ...service, publishSavedOnly: true }, `/organizer/events/${draft.id}/edit`)
  await screen.findByDisplayValue(values.title)
  await userEvent.type(screen.getByRole('textbox', { name: 'Event title' }), ' updated')
  expect(screen.getByRole('button', { name: 'Publish' })).toBeDisabled()
  expect(service.publish).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole('button', { name: 'Save draft' }))
  expect(await screen.findByText('Draft saved.', { exact: true })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Publish' })).toBeEnabled()
  await userEvent.click(screen.getByRole('button', { name: 'Publish' }))
  await waitFor(() => expect(service.publish).toHaveBeenCalledTimes(1))
  expect(service.saveDraft).toHaveBeenCalledTimes(1)
})

describe('organizer event controls', () => {
  beforeEach(() => {
    // jsdom does not implement the native modal methods.
    Object.defineProperties(HTMLDialogElement.prototype, {
      showModal: { configurable: true, value(this: HTMLDialogElement) { this.open = true } },
      close: { configurable: true, value(this: HTMLDialogElement) { this.open = false } },
    })
    return () => {
      Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
      Reflect.deleteProperty(HTMLDialogElement.prototype, 'close')
    }
  })
  it('confirms a draft deletion, removes it on reload, and returns focus to the workspace', async () => {
    const user = userEvent.setup()
    const service = { ...services(), deleteEvent: vi.fn().mockResolvedValue(undefined) }
    const items = await service.drafts({ request, signal: new AbortController().signal })
    service.drafts.mockResolvedValueOnce(items).mockResolvedValueOnce([])
    mount(service, '/organizer/events')
    await user.click(await screen.findByRole('button', { name: `Delete event: ${values.title}` }))
    let dialog = await screen.findByRole('dialog', { name: 'Delete event?' })
    expect(dialog).toHaveTextContent('This permanently deletes the draft.')
    await user.click(within(dialog).getByRole('button', { name: 'Keep event' }))
    expect(service.deleteEvent).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: `Delete event: ${values.title}` }))
    dialog = await screen.findByRole('dialog', { name: 'Delete event?' })
    await user.click(within(dialog).getByRole('button', { name: 'Delete draft' }))
    expect(service.deleteEvent).toHaveBeenCalledWith(draft.id, expect.anything())
    expect(await screen.findByText('No drafts in progress')).toBeInTheDocument()
    const confirmation = screen.getByText('Draft deleted', { exact: true })
    expect(confirmation).toBeInTheDocument()
    expect(screen.getByText(`“${values.title}” was removed from My Events.`)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'My Events' })).toHaveFocus()
    await user.click(screen.getByRole('button', { name: 'Dismiss deletion confirmation' }))
    expect(confirmation).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'My Events' })).toHaveFocus()
  })

  it('only offers editing for upcoming published events and reserves deletion for drafts', async () => {
    const service = {
      ...services(),
      loadEditableEvent: vi.fn(),
      deleteEvent: vi.fn(),
      checkIn: vi.fn(),
      listedEvents: vi.fn().mockResolvedValue([
        { id: 'upcoming', title: 'Upcoming workshop', startDate: '2099-01-01T10:00:00Z', format: 'IN_PERSON', status: 'PUBLISHED', updatedAt: draft.updatedAt },
        { id: 'full', title: 'Full workshop', startDate: '2099-01-01T10:00:00Z', format: 'IN_PERSON', status: 'FULL', updatedAt: draft.updatedAt },
        { id: 'live', title: 'Live workshop', startDate: '2020-01-01T10:00:00Z', format: 'IN_PERSON', updatedAt: draft.updatedAt },
      ]),
    }
    mount(service, '/organizer/events?view=published')
    expect(await screen.findByRole('link', { name: 'Edit Upcoming workshop' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Full workshop' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Edit Full workshop' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Edit Live workshop' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Delete/ })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Scan tickets for Upcoming workshop' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /^Past/ }))
    await screen.findByRole('heading', { name: 'Live workshop' })
    expect(screen.queryByRole('button', { name: /^Scan tickets/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /^Edit/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Delete/ })).not.toBeInTheDocument()
  })

  it('keeps a stale draft visible when deletion returns a published-event conflict', async () => {
    const service = {
      ...services(),
      deleteEvent: vi.fn().mockRejectedValue(new EventUiError('conflict', {}, 'Only draft events can be deleted')),
    }
    mount(service, '/organizer/events')
    await userEvent.click(await screen.findByRole('button', { name: `Delete event: ${values.title}` }))
    const dialog = await screen.findByRole('dialog', { name: 'Delete event?' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete draft' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Only draft events can be deleted')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Keep event' }))
    expect(screen.getByRole('link', { name: `Continue editing ${values.title}` })).toBeInTheDocument()
    expect(screen.queryByText('Draft deleted', { exact: true })).not.toBeInTheDocument()
  })

  it('edits a published event and displays the API snapshot without a publish action', async () => {
    const published = { ...draft, status: 'PUBLISHED' as const }
    const service = {
      ...services(),
      loadEditableEvent: vi.fn().mockResolvedValue(published),
      savePublished: vi.fn().mockResolvedValue({ ...published, values: { ...values, title: 'Server title' } }),
    }
    mount(service, `/organizer/events/${draft.id}/edit`)
    const title = await screen.findByDisplayValue(values.title)
    expect(screen.getByText(/Confirmed attendees are emailed/)).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Use an external registration link' })).toBeDisabled()
    expect(screen.getByRole('textbox', { name: /Capacity/ })).toHaveAccessibleDescription('Capacity is locked while the event has confirmed bookings.')
    expect(screen.queryByRole('button', { name: /^Publish/ })).not.toBeInTheDocument()
    fireEvent.change(title, { target: { value: 'Edited title' } })
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByDisplayValue('Server title')).toBeInTheDocument()
    const confirmation = screen.getByText('Event updated', { exact: true })
    expect(confirmation).toBeInTheDocument()
    expect(screen.getByText('Changes to “Server title” were saved.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss update confirmation' }))
    expect(confirmation).not.toBeInTheDocument()
  })

  it('blocks invalid capacity text and accepts a blank capacity', async () => {
    const user = userEvent.setup()
    const published = { ...draft, status: 'PUBLISHED' as const }
    const service = {
      ...services(),
      loadEditableEvent: vi.fn().mockResolvedValue(published),
      savePublished: vi.fn().mockResolvedValue({ ...published, values: { ...values, capacity: '' } }),
    }
    mount(service, `/organizer/events/${draft.id}/edit`)
    const capacity = await screen.findByRole('textbox', { name: /Capacity/ })
    await user.clear(capacity)
    await user.type(capacity, 'e')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(capacity).toHaveValue('e')
    expect(capacity).toHaveAccessibleDescription('Enter a positive whole number, or leave capacity blank.')
    expect(service.savePublished).not.toHaveBeenCalled()
    await user.clear(capacity)
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(service.savePublished).toHaveBeenCalledWith(
      expect.objectContaining({ values: expect.objectContaining({ capacity: '' }) }),
      expect.anything(),
    )
  })

  it('shows camera permission denial and lets the organizer retry', async () => {
    const previous = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices')
    const getUserMedia = vi.fn().mockRejectedValue(new DOMException('Denied', 'NotAllowedError'))
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } })
    try {
      const service = {
        ...services(),
        listedEvents: vi.fn().mockResolvedValue(await services().drafts({ request, signal: new AbortController().signal })),
        checkIn: vi.fn(),
      }
      mount(service, '/organizer/events?view=published')
      await userEvent.click(await screen.findByRole('button', { name: `Scan tickets for ${values.title}` }))
      const dialog = await screen.findByRole('dialog', { name: 'Scan tickets' })
      await userEvent.click(within(dialog).getByRole('button', { name: 'Start camera' }))
      expect(await within(dialog).findByRole('alert')).toHaveTextContent('Camera permission denied')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Retry camera' }))
      expect(getUserMedia).toHaveBeenCalledTimes(2)
      expect(service.checkIn).not.toHaveBeenCalled()
    } finally {
      if (previous) Object.defineProperty(navigator, 'mediaDevices', previous)
      else Reflect.deleteProperty(navigator, 'mediaDevices')
    }
  })

  it.each([
    ['CHECKED_IN', 'Ticket accepted.'],
    ['ALREADY_CHECKED_IN', 'Already checked in.'],
    ['invalid-ticket', 'Invalid ticket.'],
    ['unavailable', 'Retry check-in'],
  ] as const)('renders %s after reading a camera frame', async (result, label) => {
    const previous = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices')
    const stop = vi.fn()
    const stream = { getTracks: () => [{ stop }], getVideoTracks: () => [] }
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true, value: { getUserMedia: vi.fn().mockResolvedValue(stream) },
    })
    const preview = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
    const canvas = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage: vi.fn(),
      getImageData: () => ({ width: 1, height: 1, data: new Uint8ClampedArray(4) }),
    } as unknown as CanvasRenderingContext2D)
    try {
      const valid = result === 'CHECKED_IN' || result === 'ALREADY_CHECKED_IN'
      const checkIn = vi.fn().mockImplementationOnce(async () => {
        if (!valid) throw new EventUiError(result)
        return { result, checkedInAt: '2027-01-10T10:00:00.000Z' }
      }).mockResolvedValue({ result: 'ALREADY_CHECKED_IN', checkedInAt: '2027-01-10T10:00:00.000Z' })
      mount({ ...services(), listedEvents: vi.fn().mockResolvedValue(await services().drafts({ request, signal: new AbortController().signal })), checkIn },
        '/organizer/events?view=published')
      await userEvent.click(await screen.findByRole('button', { name: `Scan tickets for ${values.title}` }))
      const dialog = await screen.findByRole('dialog', { name: 'Scan tickets' })
      const video = dialog.querySelector('video')!
      Object.defineProperties(video, {
        readyState: { value: 2 },
        videoWidth: { value: 640 },
        videoHeight: { value: 480 },
      })
      await userEvent.click(within(dialog).getByRole('button', { name: 'Start camera' }))
      expect(await within(dialog).findByText(label)).toBeInTheDocument()
      const tone = result === 'CHECKED_IN' ? 'accepted' : result === 'ALREADY_CHECKED_IN' ? 'duplicate' : 'error'
      const feedback = within(dialog).getByRole(valid ? 'status' : 'alert')
      expect(feedback.closest('[data-tone]') ?? feedback.querySelector('[data-tone]')).toHaveAttribute('data-tone', tone)
      expect(checkIn).toHaveBeenCalledWith(draft.id, 'mock-ticket', expect.anything())
      expect(stop).toHaveBeenCalled()
      if (result === 'unavailable') {
        await userEvent.click(within(dialog).getByRole('button', { name: label }))
        expect(await within(dialog).findByText('Already checked in.')).toBeInTheDocument()
        expect(checkIn).toHaveBeenCalledTimes(2)
      }
    } finally {
      preview.mockRestore()
      canvas.mockRestore()
      if (previous) Object.defineProperty(navigator, 'mediaDevices', previous)
      else Reflect.deleteProperty(navigator, 'mediaDevices')
    }
  })
})
