import { describe, expect, it } from "bun:test";
import { createBrowserTokenStore } from "./token-store";

describe("shared browser token storage", () => {
  it("makes a saved token available to another browser context", async () => {
    const databaseName = `40c3-messenger-test-${crypto.randomUUID()}`;
    const appStore = createBrowserTokenStore({ databaseName });
    await appStore.saveToken("participant-token");

    const serviceWorkerStore = createBrowserTokenStore({ databaseName });

    await expect(serviceWorkerStore.getToken()).resolves.toBe(
      "participant-token",
    );
  });

  it("restores known account access offline but clears it when the token changes", async () => {
    const databaseName = `40c3-messenger-test-${crypto.randomUUID()}`;
    const store = createBrowserTokenStore({ databaseName });
    await store.saveToken("participant-token");
    await store.saveAuthResult("participant-token", {
      username: "ada",
      canReadMessages: true,
      canSend: true,
    });

    const afterReload = createBrowserTokenStore({ databaseName });
    await expect(
      afterReload.getAuthResult("participant-token"),
    ).resolves.toEqual({
      username: "ada",
      canReadMessages: true,
      canSend: true,
    });

    await afterReload.saveToken("different-token");
    await expect(afterReload.getAuthResult("different-token")).resolves.toBeNull();
    await expect(
      afterReload.saveAuthResult("participant-token", {
        username: "ada",
        canReadMessages: true,
        canSend: true,
      }),
    ).rejects.toThrow("Saved account access does not match the stored API token.");
    await expect(afterReload.getAuthResult("different-token")).resolves.toBeNull();
  });
});
