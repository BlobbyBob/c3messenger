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
});
