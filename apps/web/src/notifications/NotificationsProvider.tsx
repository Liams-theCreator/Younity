import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useAuth } from "../auth/useAuth";
import { NotificationsContext } from "./NotificationsContext";
import { notificationService } from "./service";
import type { Notification } from "./model";

export default function NotificationsProvider({
  children,
}: {
  children: ReactNode;
}) {
  const { status, user, requestProtected } = useAuth();

  const userId = status === "authenticated" ? user.id : null;

  if (!userId) {
    return (
      <NotificationsContext.Provider
        value={{
          notifications: [],
          unreadCount: 0,
          loading: false,
          error: null,
          refresh: async () => {},
          markAsRead: async () => {},
        }}
      >
        {children}
      </NotificationsContext.Provider>
    );
  }

  return (
    <AuthenticatedNotificationsProvider key={userId} request={requestProtected}>
      {children}
    </AuthenticatedNotificationsProvider>
  );
}

function AuthenticatedNotificationsProvider({
  children,
  request,
}: {
  children: ReactNode;
  request: typeof fetch;
}) {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const lifetime = useRef<AbortController | null>(null);
  const pendingRefresh = useRef<AbortController | null>(null);

  const refresh = useCallback(
    async (initial = false) => {
      const session = lifetime.current;

      if (!session || session.signal.aborted) return;

      pendingRefresh.current?.abort();

      const controller = new AbortController();
      pendingRefresh.current = controller;

      if (!initial) {
        setLoading(true);
        setError(null);
      }

      try {
        const context = {
          request,
          signal: controller.signal,
        };

        const [items, unread] = await Promise.all([
          notificationService.list(context),
          notificationService.unreadCount(context),
        ]);

        if (controller.signal.aborted || session.signal.aborted) {
          return;
        }

        setNotifications(items);
        setUnreadCount(unread.count);
      } catch (cause) {
        if (controller.signal.aborted || session.signal.aborted) {
          return;
        }

        setError(
          cause instanceof Error
            ? cause.message
            : "Could not load notifications.",
        );
      } finally {
        if (!controller.signal.aborted && !session.signal.aborted) {
          setLoading(false);
        }
      }
    },
    [request],
  );

  const markAsRead = useCallback(
    async (notificationId: string) => {
      const session = lifetime.current;

      if (!session || session.signal.aborted) return;

      setError(null);

      try {
        await notificationService.markAsRead(notificationId, {
          request,
          signal: session.signal,
        });

        if (!session.signal.aborted) {
          await refresh();
        }
      } catch (cause) {
        if (session.signal.aborted) return;

        setError(
          cause instanceof Error
            ? cause.message
            : "Could not mark notification as read.",
        );
      }
    },
    [request, refresh],
  );

  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;

    queueMicrotask(() => {
      if (!controller.signal.aborted) {
        void refresh(true);
      }
    });

    return () => {
      controller.abort();
      pendingRefresh.current?.abort();
      lifetime.current = null;
    };
  }, [refresh]);

  return (
    <NotificationsContext.Provider
      value={{
        notifications,
        unreadCount,
        loading,
        error,
        refresh,
        markAsRead,
      }}
    >
      {children}
    </NotificationsContext.Provider>
  );
}
