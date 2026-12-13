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

function readSeenIds(key: string): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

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
          unseenCount: 0,
          markSeen: () => {},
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
    <AuthenticatedNotificationsProvider key={userId} userId={userId} request={requestProtected}>
      {children}
    </AuthenticatedNotificationsProvider>
  );
}

function AuthenticatedNotificationsProvider({
  children,
  request,
  userId,
}: {
  children: ReactNode;
  request: typeof fetch;
  userId: string | number;
}) {
  // Each socket is authorized only until the JWT used for its handshake expires.
  const extensions = useAuth().user?.timing?.extensions;
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const seenKey = `younity.notifications.seen.${userId}`;
  const [seenIds, setSeenIds] = useState(() => new Set(readSeenIds(seenKey)));
  const unseenCount = notifications.filter((item) => !item.isRead && !seenIds.has(item.id)).length;

  const markSeen = useCallback(() => {
    const ids = notifications.filter((item) => !item.isRead && !seenIds.has(item.id));
    if (!ids.length) return;

    const next = new Set([...seenIds, ...readSeenIds(seenKey), ...ids.map((item) => item.id)]);
    setSeenIds(next);
    try {
      localStorage.setItem(seenKey, JSON.stringify([...next]));
    } catch {
      // Keep the badge cleared for this session when storage is unavailable.
    }
  }, [notifications, seenIds, seenKey]);

  useEffect(() => {
    function syncSeen(event: StorageEvent) {
      if (event.key === seenKey) setSeenIds(new Set(readSeenIds(seenKey)));
    }

    window.addEventListener("storage", syncSeen);
    return () => window.removeEventListener("storage", syncSeen);
  }, [seenKey]);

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
  }, [refresh, extensions]);

  return (
    <NotificationsContext.Provider
      value={{
        notifications,
        unreadCount,
        unseenCount,
        markSeen,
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
