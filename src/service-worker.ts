import { createC3Authenticator } from "./c3-auth";
import { createC3MessageClient } from "./c3-messages";
import { createC3Transport } from "./c3-transport";
import { deliverQueuedMessages } from "./message-delivery";
import {
  installMessageSyncHandler,
  registerBackgroundMessageSyncFromWorker,
  type MessageSyncRegistration,
} from "./message-sync";
import { createBrowserOutboxStore, type MessageOutbox } from "./outbox-store";
import { createBrowserTokenStore, type TokenStore } from "./token-store";

export interface OutboxWorkerDependencies {
  outbox: MessageOutbox;
  tokenStore: Pick<TokenStore, "getToken">;
  authenticator: Pick<ReturnType<typeof createC3Authenticator>, "authenticate">;
  messageClient: ReturnType<typeof createC3MessageClient>;
  registerSync: () => Promise<void>;
}

export function installOutboxWorker(
  scope: Pick<EventTarget, "addEventListener">,
  dependencies: OutboxWorkerDependencies,
): void {
  installMessageSyncHandler(scope, async () => {
    await dependencies.outbox.recoverInterrupted();
    const token = await dependencies.tokenStore.getToken();
    if (!token) return;

    const authResult = await dependencies.authenticator.authenticate(token);
    if (!authResult.canSend) return;

    await deliverQueuedMessages({
      outbox: dependencies.outbox,
      messageClient: dependencies.messageClient,
      token,
      username: authResult.username,
    });
    const pending = await dependencies.outbox.list();
    if (
      pending.some(
        (message) =>
          message.senderUsername === authResult.username &&
          message.status === "rate-limited" &&
          message.nextAttemptAt !== null,
      )
    ) {
      await dependencies.registerSync();
    }
  });
}

if (typeof window === "undefined") {
  const transport = createC3Transport({
    baseUrl: "https://api.events.ccc.de/",
  });
  installOutboxWorker(globalThis, {
    outbox: createBrowserOutboxStore(),
    tokenStore: createBrowserTokenStore(),
    authenticator: createC3Authenticator(transport),
    messageClient: createC3MessageClient(transport),
    registerSync: () =>
      registerBackgroundMessageSyncFromWorker(
        (
          globalThis as typeof globalThis & {
            registration: MessageSyncRegistration;
          }
        ).registration,
      ),
  });
}
