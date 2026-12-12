import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { apiRequest } from '../api/client'
import EmailVerificationPage from './EmailVerificationPage'

vi.mock('../api/client', () => ({ apiRequest: vi.fn() }))
const request = vi.mocked(apiRequest)
const email = 'student@example.test'

function mount(path = '/verify-email') {
  render(<MemoryRouter initialEntries={[path]}><EmailVerificationPage /></MemoryRouter>)
}

beforeEach(() => {
  request.mockReset()
  sessionStorage.clear()
})

describe('EmailVerificationPage', () => {
  it('lets users correct a rejected code and submits a leading zero as a string', async () => {
    request.mockResolvedValueOnce(new Response(null, { status: 400 }))
      .mockResolvedValueOnce(Response.json({ message: 'Email verified successfully.' }))
    const user = userEvent.setup()
    mount()
    await user.type(screen.getByLabelText('Registration email'), email)
    const input = screen.getByLabelText('Verification code')
    await user.type(input, '184217')
    await user.click(screen.getByRole('button', { name: 'Verify email' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Code is incorrect')
    await user.clear(input)
    await user.type(input, '084217')
    await user.click(screen.getByRole('button', { name: 'Verify email' }))
    expect(await screen.findByRole('heading', { name: 'Email verified' })).toBeVisible()
    expect(request).toHaveBeenLastCalledWith('/api/email-verification/verify-email',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ email, code: '084217' }) }))
  })

  it('lets an old pending registration request a new code using its email', async () => {
    request.mockResolvedValue(Response.json({ message: 'Check your inbox.' }))
    const user = userEvent.setup()
    mount('/verify-email?token=obsolete')
    await user.type(screen.getByLabelText('Registration email'), email)
    await user.click(screen.getByRole('button', { name: 'Resend code' }))
    expect(await screen.findByRole('status')).toHaveTextContent('check your inbox')
    expect(request).toHaveBeenCalledExactlyOnceWith('/api/auth/resend-verification',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ email }) }))
  })

  it('shows the resend cooldown and leaves the current code available to submit', async () => {
    request.mockResolvedValueOnce(new Response(null, { status: 429 }))
    const user = userEvent.setup()
    mount()
    await user.type(screen.getByLabelText('Registration email'), email)
    await user.type(screen.getByLabelText('Verification code'), '084217')
    await user.click(screen.getByRole('button', { name: 'Resend code' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('wait one minute')
    expect(screen.getByRole('button', { name: /Resend code in/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Verify email' })).toBeEnabled()
    expect(screen.getByLabelText('Verification code')).toHaveValue('084217')
  })
})
