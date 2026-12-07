import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { io } from "socket.io-client";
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
    async (background = false) => {
      const session = lifetime.current;

      if (!session || session.signal.aborted) return;

      pendingRefresh.current?.abort();

      const controller = new AbortController();
      pendingRefresh.current = controller;

      if (!background) {
        setLoading(true);
      }
      setError(null);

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

        setNotifications([...new Map(items.map((item) => [item.id, item])).values()]);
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

    const socket = io({
      path: "/api/socket.io",
      transports: ["websocket"],
      autoConnect: false,
    });
    const refreshInbox = () => {
      void refresh(true);
    };
    socket.on("connect", refreshInbox);
    socket.on("notification.created", refreshInbox);

    queueMicrotask(() => {
      if (!controller.signal.aborted) {
        refreshInbox();
        socket.connect();
      }
    });

    return () => {
      controller.abort();
      socket.off("connect", refreshInbox);
      socket.off("notification.created", refreshInbox);
      socket.disconnect();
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
