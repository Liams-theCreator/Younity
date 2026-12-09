import { useEffect, useId, useRef, useState } from "react";
import { useAuth } from "../auth/useAuth";
import { useNotifications } from "./useNotifications";
import styles from "./NotificationInbox.module.css";

export default function NotificationInbox() {
  const { status } = useAuth();

  const { notifications, unreadCount, unseenCount, markSeen, loading, error, refresh, markAsRead } =
    useNotifications();

  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const inboxId = useId();

  useEffect(() => {
    if (!open) return;

    function dismiss(event: PointerEvent) {
      if (
        event.target instanceof Node &&
        !container.current?.contains(event.target)
      ) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
    }

    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (open && container.current?.checkVisibility?.() !== false) markSeen();
  }, [open, markSeen]);

  if (status !== "authenticated") return null;

  return (
    <div ref={container} className={styles.container}>
      <button
        ref={trigger}
        type="button"
        className={styles.trigger}
        aria-label={`Notifications, ${unseenCount} new`}
        aria-expanded={open}
        aria-controls={inboxId}
        onClick={() => {
          if (!open) void refresh();
          setOpen((previous) => !previous);
        }}
      >
        <svg
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
          <path d="M10 21h4" />
        </svg>

        {unseenCount > 0 && (
          <span className={styles.badge} aria-hidden="true">
            {unseenCount > 99 ? "99+" : unseenCount}
          </span>
        )}
      </button>

      <section
        id={inboxId}
        className={styles.panel}
        aria-label="Notification inbox"
        hidden={!open}
      >
        <header className={styles.header}>
          <div>
            <h2>Notifications</h2>
            <p>{unreadCount} unread</p>
          </div>

          <button
            type="button"
            className={styles.action}
            disabled={loading}
            onClick={() => void refresh()}
          >
            Refresh
          </button>
        </header>

        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}

        {loading && (
          <p role="status" className={styles.status}>
            Loading notifications...
          </p>
        )}

        {!loading && !error && notifications.length === 0 && (
          <p className={styles.status}>You have no notifications yet.</p>
        )}

        <ul className={styles.list}>
          {notifications.map((notification) => (
            <li
              key={notification.id}
              className={`${styles.item} ${
                notification.isRead ? "" : styles.unread
              }`}
            >
              <div className={styles.itemHeader}>
                <strong>{notification.title}</strong>

                {!notification.isRead && (
                  <span className={styles.dot} aria-label="Unread" />
                )}
              </div>

              <p>{notification.message}</p>

              <time dateTime={notification.createdAt}>
                {new Date(notification.createdAt).toLocaleString()}
              </time>

              {!notification.isRead && (
                <button
                  type="button"
                  className={styles.action}
                  disabled={loading}
                  onClick={() => void markAsRead(notification.id)}
                >
                  Mark as read
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
