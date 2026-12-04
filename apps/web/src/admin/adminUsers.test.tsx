import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, expect, it, vi } from 'vitest'
import App from '../App'
import { apiRequest } from '../api/client'

vi.mock('../api/client', () => ({ apiRequest: vi.fn() }))

const request = vi.mocked(apiRequest)
const account = {
  id: 'test-student',
  firstName: 'Sara',
  lastName: 'Example',
  email: 'sara@example.test',
  role: 'STUDENT',
  status: 'ACTIVE',
  emailVerifiedAt: '2026-12-04T12:00:00Z',
  createdAt: '2026-12-04T12:00:00Z',
}
const list = '/api/admin/users'
const detail = `${list}/${account.id}`

beforeEach(() => {
  request.mockReset()
})

function mount(path: string) {
  render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>)
}

it('searches the API, opens an account, and displays the saved name and role', async () => {
  const user = userEvent.setup()
  request.mockImplementation(async (input, options) => {
    const url = new URL(String(input), 'http://localhost')
    if (url.pathname === '/api/auth/me') {
      return Response.json({ id: 'test-admin', email: 'admin@example.test', role: 'ADMIN', status: 'ACTIVE', organization: null })
    }
    if (url.pathname === list) {
      const items = url.searchParams.get('q') === 'sara' ? [account] : []
      return Response.json({ items, page: 1, hasNextPage: false })
    }
    if (url.pathname === detail && options?.method === 'PATCH') {
      return Response.json({ ...account, firstName: 'Sarah' })
    }
    if (url.pathname === detail) return Response.json(account)
    if (url.pathname === `${detail}/role`) {
      return Response.json({ ...account, firstName: 'Sarah', role: 'ORGANIZER', status: 'PENDING' })
    }
    throw new Error('Unexpected request')
  })

  mount('/admin/users')
  await user.type(await screen.findByRole('searchbox'), 'sara')
  await user.click(screen.getByRole('button', { name: 'Search' }))
  await user.click(await screen.findByRole('link', { name: 'Sara Example' }))
  const firstName = await screen.findByRole('textbox', { name: 'First name' })
  await user.clear(firstName)
  await user.type(firstName, 'Sarah')
  await user.click(screen.getByRole('button', { name: 'Save names' }))
  expect(await screen.findByRole('heading', { name: 'Sarah Example' })).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Change role to Organizer' }))
  expect(await screen.findByText('Role changed.')).toBeVisible()
  expect(screen.getByText('Pending', { exact: true })).toBeVisible()
})

it('offers deactivation after deletion conflicts and returns to Users after successful deletion', async () => {
  const user = userEvent.setup()
  let attempts = 0
  request.mockImplementation(async (input, options) => {
    const path = new URL(String(input), 'http://localhost').pathname
    if (path === '/api/auth/me') {
      return Response.json({ id: 'test-admin', email: 'admin@example.test', role: 'ADMIN', status: 'ACTIVE', organization: null })
    }
    if (path === detail && options?.method === 'DELETE') {
      attempts++
      return attempts === 1
        ? Response.json({ message: 'This account has linked records.' }, { status: 409 })
        : new Response(null, { status: 204 })
    }
    if (path === `${detail}/deactivation` && options?.method === 'PATCH') {
      return Response.json({ ...account, status: 'SUSPENDED' })
    }
    if (path === `${detail}/reactivation` && options?.method === 'PATCH') {
      return Response.json(account)
    }
    if (path === detail) return Response.json(account)
    if (path === list) return Response.json({ items: [], page: 1, hasNextPage: false })
    throw new Error('Unexpected request')
  })

  const show = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal')
  const close = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close')
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: { configurable: true, value(this: HTMLDialogElement) { this.open = true } },
    close: { configurable: true, value(this: HTMLDialogElement) { this.open = false } },
  })
  try {
    mount(`/admin/users/${account.id}`)
    await user.click(await screen.findByRole('button', { name: 'Delete account' }))
    const dialog = screen.getByRole('dialog', { name: /Delete Sara Example/ })
    await user.click(within(dialog).getByRole('button', { name: 'Keep account' }))
    expect(attempts).toBe(0)
    await user.click(screen.getByRole('button', { name: 'Delete account' }))
    await user.click(within(dialog).getByRole('button', { name: 'Confirm deletion' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('linked records')
    await user.click(within(dialog).getByRole('button', { name: 'Keep account' }))
    await user.click(screen.getByRole('button', { name: 'Deactivate account' }))
    await user.click(within(dialog).getByRole('button', { name: 'Confirm deactivation' }))
    expect(await screen.findByText('Account deactivated.')).toBeVisible()
    expect(screen.getByText('Suspended', { exact: true })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Reactivate account' }))
    await user.click(within(dialog).getByRole('button', { name: 'Confirm reactivation' }))
    expect(await screen.findByText('Account reactivated.')).toBeVisible()
    expect(screen.getByText('Active', { exact: true })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Delete account' }))
    await user.click(within(dialog).getByRole('button', { name: 'Confirm deletion' }))
    expect(await screen.findByText('Account deleted.')).toBeVisible()
    expect(await screen.findByRole('heading', { name: 'Users' })).toBeVisible()
  } finally {
    if (show) Object.defineProperty(HTMLDialogElement.prototype, 'showModal', show)
    else Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
    if (close) Object.defineProperty(HTMLDialogElement.prototype, 'close', close)
    else Reflect.deleteProperty(HTMLDialogElement.prototype, 'close')
  }
})
