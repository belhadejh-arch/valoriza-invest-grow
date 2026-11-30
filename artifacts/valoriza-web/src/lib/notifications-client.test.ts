import assert from "node:assert/strict";
import test from "node:test";
import { getUserNotifications, markNotificationAsRead } from "./valoriza-tasks.functions";

test("mark all sends the actual mutation input and subsequent reads return the saved state", async () => {
  const originalFetch = globalThis.fetch;
  const windowDescriptor = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: {} });
  const notifications = [
    { id: "one", isRead: false },
    { id: "two", isRead: false },
    { id: "three", isRead: true },
  ];
  let writes = 0;
  // Simulated API transport: exercise the real client functions, not a real database.
  globalThis.fetch = async (url, init) => {
    if (init?.method === "POST") {
      assert.equal(url, "/api/app/notifications/read");
      assert.equal(new Headers(init.headers).get("content-type"), "application/json");
      assert.deepEqual(JSON.parse(String(init.body)), { markAll: true });
      writes += 1;
      const markedCount = notifications.filter((item) => !item.isRead).length;
      notifications.forEach((item) => { item.isRead = true; });
      return Response.json({ ok: true, markedCount });
    }
    assert.equal(url, "/api/app/notifications");
    return Response.json({
      notifications,
      unreadCount: notifications.filter((item) => !item.isRead).length,
    });
  };
  try {
    assert.equal((await getUserNotifications()).unreadCount, 2);
    assert.deepEqual(await markNotificationAsRead({ markAll: true }), { ok: true, markedCount: 2 });
    const refreshed = await getUserNotifications();
    assert.equal(refreshed.unreadCount, 0);
    assert.ok(refreshed.notifications.every((item) => item.isRead));
    assert.deepEqual(await markNotificationAsRead({ markAll: true }), { ok: true, markedCount: 0 });
    assert.equal(writes, 2);
  } finally {
    globalThis.fetch = originalFetch;
    if (windowDescriptor) Object.defineProperty(globalThis, "window", windowDescriptor);
    else Reflect.deleteProperty(globalThis, "window");
  }
});

test("individual notification input is preserved and failed writes do not report success", async () => {
  const originalFetch = globalThis.fetch;
  const windowDescriptor = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: {} });
  try {
    globalThis.fetch = async (_url, init) => {
      assert.deepEqual(JSON.parse(String(init?.body)), { notificationId: "one" });
      return Response.json({ ok: true, markedCount: 1 });
    };
    assert.deepEqual(await markNotificationAsRead({ notificationId: "one" }), { ok: true, markedCount: 1 });
    globalThis.fetch = async () => Response.json({ message: "DATABASE_UNAVAILABLE" }, { status: 503 });
    await assert.rejects(markNotificationAsRead({ markAll: true }));
  } finally {
    globalThis.fetch = originalFetch;
    if (windowDescriptor) Object.defineProperty(globalThis, "window", windowDescriptor);
    else Reflect.deleteProperty(globalThis, "window");
  }
});
