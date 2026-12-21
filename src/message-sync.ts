export const messageSyncTag = "send-queued-messages";
const serviceWorkerScript = "/service-worker.js";

export interface MessageSyncManager {
  register(tag: string): Promise<void>;
}

export interface MessageSyncRegistration {
  sync?: MessageSyncManager;
}

export interface MessageServiceWorkerContainer {
  register(
    scriptURL: string,
    options: { type: "module"; updateViaCache: "none" },
  ): Promise<MessageSyncRegistration>;
}

export function installMessageSyncHandler(
  scope: Pick<EventTarget, "addEventListener">,
  deliverQueuedMessages: () => Promise<unknown>,
): void {
  scope.addEventListener("sync", (event) => {
    if (!isBackgroundSyncEvent(event) || event.tag !== messageSyncTag) return;
    event.waitUntil(Promise.resolve(deliverQueuedMessages()).then(() => {}));
  });
}

export async function registerBackgroundMessageSync(
  serviceWorker = browserServiceWorkerContainer(),
): Promise<boolean> {
  if (!serviceWorker) return false;

  const registration = await serviceWorker.register(serviceWorkerScript, {
    type: "module",
    updateViaCache: "none",
  });
  if (!registration.sync) return false;

  await registration.sync.register(messageSyncTag);
  return true;
}

function browserServiceWorkerContainer():
  | MessageServiceWorkerContainer
  | undefined {
  if (
    typeof navigator === "undefined" ||
    !("serviceWorker" in navigator) ||
    !navigator.serviceWorker
  ) {
    return undefined;
  }
  return navigator.serviceWorker as MessageServiceWorkerContainer;
}

function isBackgroundSyncEvent(
  event: Event,
): event is Event & {
  tag: string;
  waitUntil(promise: Promise<unknown>): void;
} {
  return (
    "tag" in event &&
    typeof event.tag === "string" &&
    "waitUntil" in event &&
    typeof event.waitUntil === "function"
  );
}
