import type {
  Notification,
  UnreadCountResponse,
  MarkAsReadResponse,
} from "./model";

type NotificationContext = {
  request: typeof fetch;
  signal?: AbortSignal;
};

export class NotificationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotificationError";
  }
}

async function requestNotification(
  path: string,
  context: NotificationContext,
  method: "GET" | "PATCH" = "GET",
): Promise<Response> {
  const response = await context.request(path, {
    method,
    credentials: "include",
    cache: "no-store",
    signal: context.signal,
  });

  if (response.status === 401) {
    throw new NotificationError("Your session has expired.");
  }

  if (response.status === 403) {
    throw new NotificationError("Access denied.");
  }

  if (response.status === 404) {
    throw new NotificationError("Notification not found.");
  }

  if (!response.ok) {
    throw new NotificationError("Could not complete the notification request.");
  }

  return response;
}

export const notificationService = {
  async list(context: NotificationContext): Promise<Notification[]> {
    const response = await requestNotification("/api/notifications", context);

    const body = await response.json();

    if (!Array.isArray(body)) {
      throw new NotificationError("Invalid notification response.");
    }

    return body;
  },

  async unreadCount(
    context: NotificationContext,
  ): Promise<UnreadCountResponse> {
    const response = await requestNotification(
      "/api/notifications/unread-count",
      context,
    );

    const body = await response.json();

    if (!Number.isInteger(body?.count) || body.count < 0) {
      throw new NotificationError("Invalid unread count.");
    }

    return body;
  },

  async markAsRead(
    notificationId: string,
    context: NotificationContext,
  ): Promise<MarkAsReadResponse> {
    const response = await requestNotification(
      `/api/notifications/${encodeURIComponent(notificationId)}/read`,
      context,
      "PATCH",
    );

    const body = await response.json();

    if (body?.success !== true) {
      throw new NotificationError("Could not mark notification as read.");
    }

    return body;
  },
};
