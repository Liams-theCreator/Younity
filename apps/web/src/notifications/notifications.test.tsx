import { act, render, screen, waitFor, fireEvent } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import NotificationsProvider from "./NotificationsProvider";
import NotificationInbox from "./NotificationInbox";
import type { Notification } from "./model";

const auth = vi.hoisted(() => ({
  status: "authenticated",
  user: { id: "student-1" } as { id: string; timing?: { extensions: number } },
  requestProtected: vi.fn(),
}));

vi.mock("../auth/useAuth", () => ({
  useAuth: () => auth,
}));

const socket = vi.hoisted(() => ({
  handlers: new Map<string, () => void>(),
  connect: vi.fn(),
  disconnect: vi.fn(),
}));

vi.mock("socket.io-client", () => ({
  io: () => ({
    on: (event: string, handler: () => void) => socket.handlers.set(event, handler),
    off: (event: string) => socket.handlers.delete(event),
    connect: socket.connect,
    disconnect: socket.disconnect,
  }),
}));

const fixture: Notification = {
  id: "notification-1",
  userId: "student-1",
  type: "EVENT_UPDATED",
  title: "Event updated",
  message: "Campus Meetup has been rescheduled.",
  eventId: "event-1",
  organizationId: "organization-1",
  isRead: false,
  readAt: null,
  createdAt: "2026-12-04T12:00:00.000Z",
};

let items: Notification[];

function TestApp() {
  return (
    <NotificationsProvider>
      <NotificationInbox />
    </NotificationsProvider>
  );
}

async function openInbox() {
  const bell = await screen.findByRole("button", {
    name: "Notifications, 1 new",
  });

  fireEvent.click(bell);

  await screen.findByText(fixture.title);
}

beforeEach(() => {
  localStorage.clear();
  socket.handlers.clear();
  socket.connect.mockClear();
  socket.disconnect.mockClear();
  auth.status = "authenticated";
  auth.user = { id: "student-1" };
  items = [{ ...fixture }];

  auth.requestProtected
    .mockReset()
    .mockImplementation(
      async (input: RequestInfo | URL, options?: RequestInit) => {
        const path = String(input);

        if (path === "/api/notifications") {
          return Response.json(items);
        }

        if (path === "/api/notifications/unread-count") {
          return Response.json({
            count: items.filter((item) => !item.isRead).length,
          });
        }

        if (
          path === `/api/notifications/${fixture.id}/read` &&
          options?.method === "PATCH"
        ) {
          items = items.map((item) => ({
            ...item,
            isRead: true,
            readAt: new Date().toISOString(),
          }));

          return Response.json({ success: true });
        }

        return new Response(null, { status: 404 });
      },
    );
});

describe("Notification inbox", () => {
  it("loads notifications and the unread count", async () => {
    render(<TestApp />);

    await openInbox();

    expect(screen.getByText(fixture.message)).toBeInTheDocument();

    expect(screen.getByText("1 unread")).toBeInTheDocument();

    expect(auth.requestProtected).toHaveBeenCalledWith(
      "/api/notifications",
      expect.objectContaining({
        method: "GET",
        credentials: "include",
        cache: "no-store",
      }),
    );
  });

  it("clears the badge when opened and only counts newly arrived notifications", async () => {
    const { unmount } = render(<TestApp />);
    await openInbox();

    const bell = screen.getByRole("button", { name: "Notifications, 0 new" });
    expect(screen.getByText("1 unread")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mark as read" })).toBeInTheDocument();
    fireEvent.click(bell);
    unmount();

    render(<TestApp />);
    await waitFor(() => expect(socket.connect).toHaveBeenCalledTimes(2));
    expect(screen.getByRole("button", { name: "Notifications, 0 new" })).toBeInTheDocument();

    items = [{ ...fixture, id: "notification-2" }, ...items];
    act(() => socket.handlers.get("notification.created")?.());
    await screen.findByRole("button", { name: "Notifications, 1 new" });
  });

  it("refreshes on live delivery and shows a missed notification once after reconnect", async () => {
    render(<TestApp />);
    await openInbox();
    expect(socket.connect).toHaveBeenCalledTimes(1);

    const live = { ...fixture, id: "notification-2", type: "FRIEND_REQUEST" as const, title: "New friend request", message: "Alice sent you a friend request. Open Friends to respond." };
    items = [live, ...items];
    act(() => socket.handlers.get("notification.created")?.());
    expect(await screen.findByText(live.title)).toBeInTheDocument();

    const missed = { ...fixture, id: "notification-3", type: "FRIEND_REQUEST_ACCEPTED" as const, title: "Friend request accepted" };
    items = [missed, ...items];
    expect(screen.queryByText(missed.title)).not.toBeInTheDocument();
    act(() => {
      socket.handlers.get("connect")?.();
      socket.handlers.get("notification.created")?.();
    });
    expect(await screen.findByText(missed.title)).toBeInTheDocument();
    expect(screen.getAllByText(missed.title)).toHaveLength(1);
    expect(screen.getByText("3 unread")).toBeInTheDocument();
  });

  it("marks a notification as read and refreshes the count", async () => {
    render(<TestApp />);

    await openInbox();

    const button = screen.getByRole("button", {
      name: "Mark as read",
    });

    await waitFor(() => expect(button).toBeEnabled());

    fireEvent.click(button);

    await screen.findByText("0 unread");

    expect(auth.requestProtected).toHaveBeenCalledWith(
      `/api/notifications/${fixture.id}/read`,
      expect.objectContaining({
        method: "PATCH",
        credentials: "include",
      }),
    );

    expect(
      screen.queryByRole("button", {
        name: "Mark as read",
      }),
    ).not.toBeInTheDocument();
  });

  it("shows an empty inbox when there are no notifications", async () => {
    items = [];

    render(<TestApp />);

    fireEvent.click(
      screen.getByRole("button", {
        name: "Notifications, 0 new",
      }),
    );

    expect(
      await screen.findByText("You have no notifications yet."),
    ).toBeInTheDocument();
  });

  it("displays an error when notification loading fails", async () => {
    auth.requestProtected.mockImplementation(
      async () => new Response(null, { status: 500 }),
    );

    render(<TestApp />);

    fireEvent.click(
      screen.getByRole("button", {
        name: "Notifications, 0 new",
      }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not complete the notification request.",
    );
  });

  it("does not fetch notifications for anonymous users", () => {
    auth.status = "anonymous";

    render(<TestApp />);

    expect(
      screen.queryByRole("button", {
        name: /Notifications/,
      }),
    ).not.toBeInTheDocument();

    expect(auth.requestProtected).not.toHaveBeenCalled();
  });

  it("clears notification data when the user signs out", async () => {
    const { rerender } = render(<TestApp />);

    await openInbox();

    auth.status = "anonymous";

    rerender(<TestApp />);

    expect(screen.queryByText(fixture.title)).not.toBeInTheDocument();
    expect(socket.disconnect).toHaveBeenCalledTimes(1);
    expect(socket.handlers.size).toBe(0);

    expect(
      screen.queryByRole("button", {
        name: /Notifications/,
      }),
    ).not.toBeInTheDocument();
  });

  it("does not reuse notifications from a previous account", async () => {
    const { rerender } = render(<TestApp />);

    await openInbox();

    auth.user = { id: "student-2" };
    items = [];

    rerender(<TestApp />);

    expect(screen.queryByText(fixture.title)).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Notifications, 0 new",
      }),
    );

    expect(
      await screen.findByText("You have no notifications yet."),
    ).toBeInTheDocument();
  });

  it("closes the inbox when Escape is pressed", async () => {
    render(<TestApp />);

    await openInbox();

    fireEvent.keyDown(document, { key: "Escape" });

    expect(
      screen.queryByRole("region", {
        name: "Notification inbox",
      }),
    ).not.toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: "Notifications, 0 new",
      }),
    ).toHaveFocus();
  });
});

it("reconnects the inbox after session rotation without remounting the page", async () => {
  auth.user.timing = { extensions: 10 };
  const { rerender } = render(<TestApp />);
  await openInbox();
  auth.user.timing = { extensions: 9 };
  rerender(<TestApp />);
  await waitFor(() => expect(socket.connect).toHaveBeenCalledTimes(2));
  expect(socket.disconnect).toHaveBeenCalledTimes(1);
  expect(screen.getByText(fixture.title)).toBeVisible();
});
