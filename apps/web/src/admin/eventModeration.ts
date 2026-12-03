import { object, text, date, uuid, response, json } from './reviewApi'
import { formats, type EventFormat } from '../events/discovery.model'
import { ReviewError, type ReviewRequestContext } from './model'

export const moderationStatusLabels = {
  DRAFT: 'Draft',
  PENDING_REVIEW: 'Pending review',
  PUBLISHED: 'Published',
  FULL: 'Full',
  CANCELLED: 'Cancelled',
  COMPLETED: 'Completed',
  REMOVED: 'Removed',
}

export type ModerationEventSummary = {
  id: string
  title: string
  organizerName: string
  startDate: string | null
  format: EventFormat | null
  status: keyof typeof moderationStatusLabels
}

export type ModerationEventDetail = ModerationEventSummary & {
  description: string | null
  location: string | null
  canRemove: boolean
  removalReason: string | null
}

export type EventRemoval = ModerationEventDetail & { emailDelivery: 'SENT' | 'FAILED' }
export const removalReasonLimit = 1000

// The service returns view models. The moderation API adapter owns wire formats.
export interface EventModerationService {
  list(context: ReviewRequestContext): Promise<ModerationEventSummary[]>
  detail(id: string, context: ReviewRequestContext): Promise<ModerationEventDetail>
  remove(id: string, reason: string, context: ReviewRequestContext): Promise<EventRemoval>
}

const base = '/api/admin/events'

function summary(value: unknown): ModerationEventSummary {
  const row = object(value)
  const format = formats.find(format => format === row.format)
  if (!format || typeof row.status !== 'string' || !Object.hasOwn(moderationStatusLabels, row.status)) {
    throw new ReviewError('unavailable')
  }
  return {
    id: uuid(row.id), title: text(row.title), organizerName: text(row.organizerName),
    startDate: date(row.startDate), format, status: row.status as ModerationEventSummary['status'],
  }
}

function detail(value: unknown, expectedId: string): ModerationEventDetail {
  const row = object(value)
  const event = summary(row)
  if (event.id !== expectedId || typeof row.canRemove !== 'boolean' ||
      (row.canRemove && event.status === 'REMOVED')) throw new ReviewError('unavailable')
  return {
    ...event, description: text(row.description, false), canRemove: row.canRemove,
    location: row.location === null ? null : text(row.location, false),
    removalReason: row.removalReason === null ? null : text(row.removalReason),
  }
}

export const adminEventModerationService: EventModerationService = {
  async list(context) {
    const rows = await json(await response(base, context, 'list'))
    if (!Array.isArray(rows)) throw new ReviewError('unavailable')
    return rows.map(summary)
  },
  async detail(id, context) {
    return detail(await json(await response(`${base}/${encodeURIComponent(id)}`, context, 'detail')), id)
  },
  async remove(id, input, context) {
    const reason = input.trim()
    if (!reason || reason.length > removalReasonLimit) throw new ReviewError('validation')
    const result = await response(`${base}/${encodeURIComponent(id)}/removal`, context, 'mutation', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason }),
    })
    const row = object(await json(result))
    const event = detail(row, id)
    if (event.status !== 'REMOVED' || event.removalReason !== reason ||
        (row.emailDelivery !== 'SENT' && row.emailDelivery !== 'FAILED')) throw new ReviewError('unavailable')
    return { ...event, emailDelivery: row.emailDelivery }
  },
}
