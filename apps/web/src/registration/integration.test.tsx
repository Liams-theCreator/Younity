import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useEffect } from 'react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation, type Location as RouterLocation } from 'react-router'
import { beforeEach, onTestFinished, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { apiRequest } from '../api/client'

vi.mock('../api/client', () => ({ apiRequest: vi.fn() }))
const request = vi.mocked(apiRequest)
let kind: 'student' | 'organizer'
let session: object | null
let registrationError: { status: number; message: string[] } | null
let mailFails: boolean
let delayRegistration: Promise<void> | null
const email = 'sara@example.test'
const password = 'Abcdefg1!'
let currentLocation: RouterLocation | undefined
let verificationStates: Map<string, { verified: boolean; unavailable: boolean; expiresAt: string | null }>

function Location() {
  const location = useLocation()
  useEffect(() => { currentLocation = location }, [location])
  return <output aria-label="Current route">{location.pathname}</output>
}
function mount(account: 'student' | 'organizer') {
  kind = account
  return render(<MemoryRouter initialEntries={[`/register/${account}`]}><App /><Location /></MemoryRouter>)
}
function posts(path: string) {
  return request.mock.calls.filter(([input, options]) => input === path && options?.method === 'POST')
}
function edit(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label, { exact: true }), { target: { value } })
}
async function fill(account: 'student' | 'organizer') {
  if (account === 'student') {
    edit('First Name', 'Sara'); edit('Last Name', 'Test')
    fireEvent.change(screen.getByLabelText('University / Academic Institution'), { target: { value: 'Other' } })
    edit('Custom University / Academic Institution', 'Test Institute')
  } else {
    edit('Organization / University Entity Name', 'Campus Club')
    edit('Representative Full Name', 'Sara Test')
    edit('Title / Academic Position', 'Coordinator')
    edit('Direct Contact Phone', '0612345678')
    fireEvent.change(screen.getByLabelText('Entity Category'), { target: { value: 'STUDENT_CLUB' } })
  }
  edit('Email Address', email)
  edit('Account Password', password)
  edit('Confirm password', password)
  await userEvent.click(screen.getByRole('checkbox'))
}
function submitButton(account: 'student' | 'organizer') {
  return screen.getByRole('button', { name: account === 'student' ? 'Create student account' : 'Submit Organization for Verification' })
}

async function submitRegistration(account: 'student' | 'organizer') {
  await userEvent.click(submitButton(account))
}

beforeEach(() => {
  sessionStorage.clear()
  currentLocation = undefined
  verificationStates = new Map()
  session = null; registrationError = null; mailFails = false; delayRegistration = null
  request.mockReset().mockImplementation(async (input, options) => {
    if (input === '/api/auth/me') return session ? Response.json(session) : new Response(null, { status: 401 })
    if (String(input).startsWith('/api/auth/register/')) {
      if (delayRegistration) await delayRegistration
      if (registrationError) return Response.json({ message: registrationError.message }, { status: registrationError.status })
      const address = options?.body instanceof FormData ? options.body.get('email') : JSON.parse(String(options?.body)).email
      const recoveryToken = `registration-${verificationStates.size}-${address}`
      const expiresAt = mailFails ? null : new Date(Date.now() + 540000).toISOString()
      verificationStates.set(recoveryToken, { verified: false, unavailable: false, expiresAt })
      return Response.json({ id: 'registered-user', email: address, verificationEmailSent: !mailFails, verificationExpiresAt: expiresAt, verificationRecoveryToken: recoveryToken }, { status: 201 })
    }
    if (input === '/api/email-verification/recovery-status') return Response.json(verificationStates.get(JSON.parse(String(options?.body)).recoveryToken))
    if (input === '/api/email-verification/retry') {
      const state = verificationStates.get(JSON.parse(String(options?.body)).recoveryToken)!
      state.expiresAt = new Date(Date.now() + 600000).toISOString()
      return Response.json({ ...state, deliveryFailed: false })
    }
    if (input === '/api/auth/resend-verification') return Response.json({ message: 'If this address belongs to an account awaiting verification, check your inbox.' })
    if (input === '/api/auth/login') {
      expect(JSON.parse(String(options?.body))).toEqual({ email, password })
      session = { id: 'registered-user', email, role: kind === 'student' ? 'STUDENT' : 'ORGANIZER', status: kind === 'student' ? 'ACTIVE' : 'PENDING', organization: kind === 'student' ? null : { verificationStatus: 'PENDING' } }
      return Response.json({})
    }
    throw new Error(`Unexpected request: ${String(input)}`)
  })
})

describe('registration handoff to email verification', () => {
  it.each(['student', 'organizer'] as const)('retries failed delivery for the saved %s registration and preserves success after refresh', async (account) => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
    onTestFinished(() => { vi.useRealTimers() })
    mailFails = true
    const view = mount(account); await fill(account); await submitRegistration(account)
    expect(await screen.findByText(/Your account was created, but we could not send/)).toBeVisible()
    expect(screen.queryByLabelText('Registration email')).not.toBeInTheDocument()
    const recoveryToken = JSON.parse(sessionStorage.getItem('younity.emailVerification')!).recoveryToken
    // The waiting page can render before Location's effect records the handoff.
    await waitFor(() => expect(currentLocation).toMatchObject({
      pathname: '/verify-email',
      state: { verification: { recoveryToken, deliveryFailed: true, resendAvailableAt: expect.any(Number) } },
    }))
    const originalHandoff = currentLocation!
    expect(screen.getByRole('button', { name: /Resend code in/ })).toBeDisabled()
    act(() => { vi.advanceTimersByTime(60_000) })
    await userEvent.click(await screen.findByRole('button', { name: 'Resend code' }))
    expect(screen.queryByText(/Your account was created, but we could not send/)).not.toBeInTheDocument()
    expect(posts(`/api/auth/register/${account}`)).toHaveLength(1)
    expect(JSON.parse(String(posts('/api/email-verification/retry')[0][1]?.body))).toEqual({ recoveryToken })
    view.unmount()
    render(<MemoryRouter initialEntries={[originalHandoff]}><App /><Location /></MemoryRouter>)
    expect(await screen.findByRole('heading', { name: 'Enter verification code' })).toBeVisible()
    await waitFor(() => expect(screen.queryByText(/Your account was created, but we could not send/)).not.toBeInTheDocument())
    expect(screen.getByRole('button', { name: /Resend code in/ })).toBeDisabled()
    expect(screen.queryByRole('heading', { name: 'Email verified' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to sign in' })).toBeVisible()
    expect(screen.queryByRole('button', { name: /edit.*email/i })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Registration email')).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /edit.*email|request a verification email/i })).not.toBeInTheDocument()
  })
  it('submits student registration directly to email verification with no preferences selected', async () => {
    mount('student'); await fill('student')
    expect(screen.queryByRole('button', { name: 'Continue to preferences' })).not.toBeInTheDocument()
    expect(screen.queryByText(/You can optionally choose your preferences/)).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /^Sign In$/i })).not.toBeInTheDocument()
    expect(screen.queryByText('Already have an account?')).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Register as organizer/ })).not.toBeInTheDocument()
    await submitRegistration('student')
    expect(await screen.findByRole('heading', { name: 'Enter verification code' })).toBeVisible()
    const payload = JSON.parse(String(posts('/api/auth/register/student')[0][1]?.body))
    expect(payload).toEqual({ firstName: 'Sara', lastName: 'Test', email, password, university: 'Test Institute', interests: [] })
    expect(posts('/api/auth/login')).toHaveLength(0)
    expect(screen.getByLabelText('Current route')).toHaveTextContent('/verify-email')
  })

  it('uploads the organizer’s proof with registration and waits for email verification', async () => {
    mount('organizer'); await fill('organizer')
    await userEvent.upload(screen.getByLabelText('Affiliation or authorization document'), new File(['%PDF-1.4 proof'], 'proof.pdf', { type: 'application/pdf' }))
    await submitRegistration('organizer')
    expect(await screen.findByRole('heading', { name: 'Enter verification code' })).toBeVisible()
    const form = posts('/api/auth/register/organizer')[0][1]?.body as FormData
    expect(form.get('proof')).toMatchObject({ name: 'proof.pdf', type: 'application/pdf' })
    form.delete('proof')
    const payload = Object.fromEntries(form)
    expect(payload).toEqual({ firstName: 'Sara', lastName: 'Test', email, password, organizationName: 'Campus Club', type: 'STUDENT_CLUB', representativeFullName: 'Sara Test', academicPosition: 'Coordinator', phoneNumber: '+212612345678' })
    expect(screen.getByLabelText('Current route')).toHaveTextContent('/verify-email')
    expect(screen.queryByText(/YNT-ORG-2025/)).not.toBeInTheDocument()
  })

  it('shows duplicate-email errors without signing in, then supports correction', async () => {
    registrationError = { status: 409, message: ['Email already registered'] }
    mount('student'); await fill('student'); await submitRegistration('student')
    expect(await screen.findByRole('alert')).toHaveTextContent('This email is already registered')
    expect(screen.getByLabelText('Email Address')).toHaveAttribute('aria-invalid', 'true')
    expect(posts('/api/auth/login')).toHaveLength(0)
    registrationError = null
    edit('Email Address', email)
    await submitRegistration('student')
    expect(await screen.findByRole('heading', { name: 'Enter verification code' })).toBeVisible()
  })

  it('shows backend validation messages on the relevant organizer fields', async () => {
    registrationError = { status: 400, message: ['phoneNumber must be a valid phone number', 'lastName should not be empty'] }
    mount('organizer'); await fill('organizer'); await submitRegistration('organizer')
    expect(await screen.findByRole('alert')).toHaveTextContent('phoneNumber must be a valid phone number')
    expect(screen.getByLabelText('Direct Contact Phone')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByLabelText('Representative Full Name')).toHaveAttribute('aria-invalid', 'true')
    expect(posts('/api/auth/login')).toHaveLength(0)
  })

  it.each(['student', 'organizer'] as const)('shows the saved %s registration address without edit controls and returns to sign in', async (account) => {
    mount(account); await fill(account); await submitRegistration(account)
    expect(await screen.findByRole('heading', { name: 'Enter verification code' })).toBeVisible()
    expect(screen.getByText('s***@example.test')).toBeVisible()
    expect(screen.queryByRole('button', { name: /edit.*email/i })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Registration email')).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /edit.*email|request a verification email/i })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Resend code in/ })).toBeDisabled()
    const context = JSON.parse(sessionStorage.getItem('younity.emailVerification')!)
    expect(context.email).toBe(email)
    expect(context.deliveryFailed).toBe(false)
    expect(context.resendAvailableAt).toBeLessThanOrEqual(Date.now() + 60_000)
    expect(JSON.stringify(context)).not.toContain(password)
    expect(posts('/api/auth/login')).toHaveLength(0)
    await userEvent.click(screen.getByRole('link', { name: 'Back to sign in' }))
    expect(screen.getByLabelText('Current route')).toHaveTextContent('/login')
    expect(screen.getByRole('button', { name: 'Sign In to Younity' })).toBeVisible()
  })

  it('locks duplicate submissions while registration is pending', async () => {
    let resolve!: () => void
    delayRegistration = new Promise<void>((done) => { resolve = done })
    mount('organizer'); await fill('organizer'); await submitRegistration('organizer')
    const submit = screen.getByRole('button', { name: 'Submitting...' })
    expect(submit).toBeDisabled()
    fireEvent.submit(submit.closest('form')!)
    expect(posts('/api/auth/register/organizer')).toHaveLength(1)
    await act(async () => { resolve(); await delayRegistration })
    expect(await screen.findByRole('heading', { name: 'Enter verification code' })).toBeVisible()
  })

  it('cancels a registration when leaving and does not sign in from a stale response', async () => {
    let resolve!: () => void
    delayRegistration = new Promise<void>((done) => { resolve = done })
    const view = mount('student'); await fill('student'); await submitRegistration('student')
    const signal = posts('/api/auth/register/student')[0][1]?.signal
    view.unmount()
    expect(signal?.aborted).toBe(true)
    await act(async () => { resolve(); await delayRegistration })
    expect(posts('/api/auth/login')).toHaveLength(0)
  })
})
