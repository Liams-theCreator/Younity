import type { EventFormat } from '../events/discovery.model'
import type { ReviewRequestContext } from './model'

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

// The service returns view models. The moderation API adapter owns wire formats.
export interface EventModerationService {
  list(context: ReviewRequestContext): Promise<ModerationEventSummary[]>
  detail(id: string, context: ReviewRequestContext): Promise<ModerationEventDetail>
  remove(id: string, reason: string, context: ReviewRequestContext): Promise<ModerationEventDetail>
}
