import { describe, expect, it } from "bun:test";
import {
  installMessageSyncHandler,
  messageSyncTag,
  registerBackgroundMessageSync,
} from "./message-sync";

describe("Background Sync for queued Messages", () => {
  it("runs the outbox handler only for its registered sync tag", async () => {
    const scope = new window.EventTarget();
    let deliveryCount = 0;
    let completion: Promise<void> | undefined;
    installMessageSyncHandler(scope, async () => {
      deliveryCount += 1;
    });

    const unrelated = createSyncEvent("unrelated-sync", (promise) => {
      completion = promise;
    });
    scope.dispatchEvent(unrelated);
    expect(deliveryCount).toBe(0);

    scope.dispatchEvent(
      createSyncEvent(messageSyncTag, (promise) => {
        completion = promise;
      }),
    );
    await completion;
    expect(deliveryCount).toBe(1);
  });

  it("registers Background Sync where supported and reports the fallback otherwise", async () => {
    const tags: string[] = [];
    await expect(
      registerBackgroundMessageSync({
        async register(_scriptUrl, _options) {
          return {
            sync: {
              async register(tag) {
                tags.push(tag);
              },
            },
          };
        },
      }),
    ).resolves.toBe(true);
    expect(tags).toEqual([messageSyncTag]);

    await expect(
      registerBackgroundMessageSync({
        async register() {
          return {};
        },
      }),
    ).resolves.toBe(false);
    await expect(registerBackgroundMessageSync(undefined)).resolves.toBe(false);
  });
});

function createSyncEvent(
  tag: string,
  waitUntil: (promise: Promise<void>) => void,
): Event {
  const event = new Event("sync");
  Object.defineProperties(event, {
    tag: { value: tag },
    waitUntil: { value: waitUntil },
  });
  return event;
}
