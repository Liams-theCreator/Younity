import { createContext } from "react";
import type { Notification } from "./model";

export type NotificationsContextValue = {
  notifications: Notification[];
  unreadCount: number;
  unseenCount: number;
  markSeen: () => void;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  markAsRead: (notificationId: string) => Promise<void>;
};

export const NotificationsContext = createContext<
  NotificationsContextValue | undefined
>(undefined);
