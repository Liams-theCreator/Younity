export type NotificationType =
  | "FRIEND_REQUEST"
  | "FRIEND_REQUEST_ACCEPTED"
  | "ORGANIZATION_APPROVED"
  | "ORGANIZATION_REJECTED"
  | "ORGANIZATION_NEEDS_CHANGES"
  | "EVENT_PUBLISHED"
  | "EVENT_UPDATED"
  | "EVENT_CANCELLED"
  | "REGISTRATION_PENDING"
  | "REGISTRATION_CONFIRMED"
  | "REGISTRATION_REJECTED"
  | "REGISTRATION_CANCELLED"
  | "REGISTRATION_REMINDER";

export interface Notification {
  id: string;
  userId: string;
  type: NotificationType;
  title: string;
  message: string;
  eventId: string | null;
  organizationId: string | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface UnreadCountResponse {
  count: number;
}

export interface MarkAsReadResponse {
  success: boolean;
}
