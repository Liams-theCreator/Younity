import { act, fireEvent, render, screen } from '@testing-library/react'
import { Link, MemoryRouter } from 'react-router'
import { expect, it, vi } from 'vitest'
import { apiRequest } from '../api/client'
import PasswordResetPage from './PasswordResetPage'

vi.mock('../api/client', () => ({ apiRequest: vi.fn() }))

it('requests a link and shows a neutral confirmation', async () => {
  vi.mocked(apiRequest).mockResolvedValueOnce(new Response(null, { status: 204 }))
  render(<MemoryRouter><PasswordResetPage /></MemoryRouter>)
  const email = 'user@example.test'
  fireEvent.change(screen.getByLabelText('Email address'), { target: { value: email } })
  fireEvent.click(screen.getByText('Send reset link'))
  await screen.findByText(/check your inbox/)
  expect(apiRequest).toHaveBeenCalledWith('/api/auth/forgot-password',
    expect.objectContaining({ body: JSON.stringify({ email }) }))
})

it('checks confirmation before submitting the emailed token', async () => {
  const token = 'b'.repeat(64)
  const password = 'StrongPass123!'
  vi.mocked(apiRequest).mockResolvedValueOnce(new Response(null, { status: 204 }))
  render(<MemoryRouter initialEntries={['/reset-password#' + token]}><PasswordResetPage reset /></MemoryRouter>)
  fireEvent.change(screen.getByLabelText('New password'), { target: { value: password } })
  const confirm = screen.getByLabelText('Confirm new password')
  fireEvent.change(confirm, { target: { value: 'different' } })
  fireEvent.click(screen.getByText('Save new password'))
  await screen.findByText(/don’t match/)
  fireEvent.change(confirm, { target: { value: password } })
  fireEvent.click(screen.getByText('Save new password'))
  await screen.findByText(/password has been changed/)
  expect(apiRequest).toHaveBeenCalledWith('/api/auth/reset-password',
    expect.objectContaining({ body: JSON.stringify({ token, password }) }))
})

it('isolates pending replies and both fields when switching between reset links', async () => {
  let finish!: (response: Response) => void
  vi.mocked(apiRequest).mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  render(<MemoryRouter initialEntries={['/reset-password#' + 'a'.repeat(64)]}>
    <Link to={'#' + 'b'.repeat(64)}>Switch</Link>
    <PasswordResetPage reset />
  </MemoryRouter>)
  for (const label of ['New password', 'Confirm new password']) {
    fireEvent.change(screen.getByLabelText(label), { target: { value: 'StrongPass123!' } })
  }
  fireEvent.click(screen.getByText('Save new password'))
  fireEvent.click(screen.getByText('Switch'))
  await act(async () => finish(new Response(null, { status: 400 })))
  expect(screen.getByLabelText('New password')).toHaveValue('')
  expect(screen.getByLabelText('Confirm new password')).toHaveValue('')
  expect(screen.getByText('Save new password')).toBeEnabled()
})
