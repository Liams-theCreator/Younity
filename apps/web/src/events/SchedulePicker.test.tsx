import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import SchedulePicker from './SchedulePicker'

function setup(start = '2028-02-29T10:00', end = '2028-02-29T12:00') {
  const onApply = vi.fn()
  const onEditingChange = vi.fn()
  render(
    <SchedulePicker
      start={start}
      end={end}
      disabled={false}
      onApply={onApply}
      onEditingChange={onEditingChange}
    />,
  )
  return { onApply, onEditingChange }
}
describe('event schedule picker', () => {
  it('stages date changes and cancels without changing the event', async () => {
    const { onApply, onEditingChange } = setup()
    await userEvent.click(screen.getByRole('button', { name: 'Wednesday, 1 March 2028' }))
    expect(onEditingChange).toHaveBeenLastCalledWith(true)
    expect(onApply).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    const trigger = screen.getByRole('button', { name: /Event Schedule/ })
    expect(trigger).toHaveFocus()
    expect(trigger).toHaveTextContent('29 Feb 2028')
    expect(onEditingChange).toHaveBeenLastCalledWith(false)
    await userEvent.click(trigger)
    expect(screen.getByLabelText('Start date')).toHaveValue('2028-02-29')
  })

  it('supports keyboard navigation through leap days and across month boundaries', async () => {
    setup()
    const leapDay = screen.getByRole('button', { name: 'Tuesday, 29 February 2028' })
    leapDay.focus()
    await userEvent.keyboard('{ArrowRight}')
    const march = screen.getByRole('button', { name: 'Wednesday, 1 March 2028' })
    expect(march).toHaveFocus()
    expect(screen.getByRole('grid', { name: 'March 2028' })).toBeVisible()
    await userEvent.keyboard('{Home}')
    expect(screen.getByRole('button', { name: 'Monday, 28 February 2028' })).toHaveFocus()
    await userEvent.keyboard('{PageDown}')
    expect(screen.getByRole('button', { name: 'Tuesday, 28 March 2028' })).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    expect(screen.getByRole('gridcell', { selected: true })).toHaveTextContent('28')
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('region', { name: 'Schedule picker' })).not.toBeInTheDocument()
  })
  it('selects dates from the calendar without changing existing times', async () => {
    const { onApply } = setup()
    await userEvent.click(screen.getByRole('button', { name: 'Wednesday, 1 March 2028' }))
    expect(screen.getByLabelText('Start date')).toHaveValue('2028-03-01')
    const end = screen.getByRole('button', { name: 'Friday, 3 March 2028' })
    end.focus()
    await userEvent.keyboard('{Enter}')
    expect(screen.getByLabelText('Start date')).toHaveValue('2028-03-01')
    expect(screen.getByLabelText('End date')).toHaveValue('2028-03-03')
    await userEvent.click(screen.getByRole('button', { name: 'Apply Schedule' }))
    expect(onApply).toHaveBeenCalledExactlyOnceWith('2028-03-01T10:00', '2028-03-03T12:00')
  })

  it('clears both dates and removes the highlight when the same day is selected again', async () => {
    const { onApply, onEditingChange } = setup('', '')
    const day = screen.getByRole('grid').querySelector<HTMLButtonElement>('button[tabindex="0"]')!
    await userEvent.click(day)
    expect(day.closest('td')).toHaveAttribute('aria-selected', 'true')
    await userEvent.click(day)
    expect(day.closest('td')).toHaveAttribute('aria-selected', 'false')
    expect(screen.getByLabelText('Start date')).toHaveValue('')
    expect(screen.getByLabelText('End date')).toHaveValue('')
    expect(onEditingChange).toHaveBeenLastCalledWith(false)
    await userEvent.click(day)
    await userEvent.click(screen.getByRole('button', { name: 'Apply Schedule' }))
    expect(onApply).toHaveBeenCalledExactlyOnceWith(
      `${day.dataset.day}T00:00`, `${day.dataset.day}T23:59:59.999`,
    )
  })

  it('preserves the saved timestamps when both dates stay the same', async () => {
    const { onApply } = setup('2028-02-29T11:17', '2028-03-01T12:00')
    expect(screen.getByLabelText('Start date')).toHaveValue('2028-02-29')
    expect(screen.getByLabelText('End date')).toHaveValue('2028-03-01')
    await userEvent.click(screen.getByRole('button', { name: 'Apply Schedule' }))
    expect(onApply).toHaveBeenCalledExactlyOnceWith('2028-02-29T11:17', '2028-03-01T12:00')
  })

  it('accepts dates only without presets and saves an inclusive calendar range', async () => {
    const { onApply } = setup('', '')
    expect(screen.queryByText('Presets')).not.toBeInTheDocument()
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Apply Schedule' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Choose a start date and an end date.')
    fireEvent.change(screen.getByLabelText('Start date'), { target: { value: '2028-02-29' } })
    fireEvent.change(screen.getByLabelText('End date'), { target: { value: '2028-02-28' } })
    await userEvent.click(screen.getByRole('button', { name: 'Apply Schedule' }))
    expect(screen.getByRole('alert')).toHaveTextContent('The end date must be on or after the start date.')
    expect(onApply).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText('End date'), { target: { value: '2028-02-29' } })
    await userEvent.click(screen.getByRole('button', { name: 'Apply Schedule' }))
    expect(onApply).toHaveBeenCalledExactlyOnceWith('2028-02-29T00:00', '2028-02-29T23:59:59.999')
  })
})
