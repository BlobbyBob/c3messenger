import { describe, expect, it } from "bun:test";
import { createBrowserDraftStore } from "./draft-store";

describe("browser draft store", () => {
  it("preserves a composer draft across app instances and clears it after queueing", async () => {
    const databaseName = `40c3-messenger-draft-test-${crypto.randomUUID()}`;
    const firstStore = createBrowserDraftStore({ databaseName });
    const draft = { recipient: "lin", body: "A draft to keep" };

    await firstStore.save(draft);

    const reloadedStore = createBrowserDraftStore({ databaseName });
    await expect(reloadedStore.load()).resolves.toEqual(draft);

    await reloadedStore.clear();
    await expect(firstStore.load()).resolves.toEqual({
      recipient: "",
      body: "",
    });
  });
});
