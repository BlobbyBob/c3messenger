import { describe, expect, it } from "bun:test";
import { createBrowserPushNotificationPreferencesStore } from "./push-notification-preferences";

describe("push notification preferences", () => {
  it("keeps previews off by default and persists the participant's choice", async () => {
    const databaseName = `40c3-messenger-notification-preferences-${crypto.randomUUID()}`;
    const preferences = createBrowserPushNotificationPreferencesStore({
      databaseName,
    });

    await expect(preferences.getPreviewsEnabled()).resolves.toBe(false);
    await preferences.setPreviewsEnabled(true);

    const reloadedPreferences =
      createBrowserPushNotificationPreferencesStore({ databaseName });
    await expect(reloadedPreferences.getPreviewsEnabled()).resolves.toBe(true);
  });

  it("persists a notification cursor independently for each Direct conversation", async () => {
    const databaseName = `40c3-messenger-notification-cursor-${crypto.randomUUID()}`;
    const preferences = createBrowserPushNotificationPreferencesStore({
      databaseName,
    });
    const cursor = {
      timestamp: Date.parse("2026-12-22T06:00:00Z"),
      messageIds: ["b9d77832-58f8-41bd-bfc0-3fed7f85b649"],
    };

    await preferences.saveMessageCursor("lin", cursor);

    const reloadedPreferences =
      createBrowserPushNotificationPreferencesStore({ databaseName });
    await expect(reloadedPreferences.getMessageCursor("lin")).resolves.toEqual(
      cursor,
    );
    await expect(
      reloadedPreferences.getMessageCursor("ada"),
    ).resolves.toBeNull();
  });
});
