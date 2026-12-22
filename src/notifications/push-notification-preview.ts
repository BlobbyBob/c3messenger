import {
  type C3Message,
  type C3MessageClient,
} from "../c3/c3-messages";
import {
  type MessageNotificationCursor,
  type PushNotificationPreferencesStore,
} from "../storage/push-notification-preferences";

const notificationPageSize = 100;

export async function listUnreadReceivedMessages(
  token: string,
  messageClient: Pick<C3MessageClient, "listMessages">,
  signal?: AbortSignal,
): Promise<C3Message[]> {
  const options = {
    direction: "received",
    read: false,
    pageSize: notificationPageSize,
    ...(signal ? { signal } : {}),
  } as const;
  const firstPage = await messageClient.listMessages(token, 1, options);
  throwIfAborted(signal);

  const pages = [firstPage];
  const totalPages = Math.ceil(
    firstPage.pagination.total / firstPage.pagination.pageSize,
  );
  for (let page = 2; page <= totalPages; page += 1) {
    throwIfAborted(signal);
    pages.push(await messageClient.listMessages(token, page, options));
  }
  throwIfAborted(signal);
  return pages.flatMap(({ data }) => data);
}

export async function establishNotificationPreviewBaseline(
  token: string,
  messageClient: Pick<C3MessageClient, "listMessages">,
  preferences: Pick<PushNotificationPreferencesStore, "saveMessageCursor">,
  signal?: AbortSignal,
): Promise<void> {
  const messages = await listUnreadReceivedMessages(
    token,
    messageClient,
    signal,
  );
  const messagesByUsername = new Map<string, C3Message[]>();
  for (const message of messages) {
    const username = message.sender?.username;
    if (message.read !== false || !username) continue;
    const conversationMessages = messagesByUsername.get(username);
    if (conversationMessages) {
      conversationMessages.push(message);
    } else {
      messagesByUsername.set(username, [message]);
    }
  }

  await Promise.all(
    [...messagesByUsername].map(([username, conversationMessages]) =>
      preferences.saveMessageCursor(
        username,
        createMessageNotificationCursor(conversationMessages),
      ),
    ),
  );
  throwIfAborted(signal);
}

export function createMessageNotificationCursor(
  messages: C3Message[],
  previous: MessageNotificationCursor | null = null,
): MessageNotificationCursor {
  if (messages.length === 0) {
    throw new Error("At least one Message is required for a notification cursor.");
  }

  const latestTimestamp = Math.max(
    ...messages.map((message) => Date.parse(message.timestamp)),
  );
  const previousIds =
    previous?.timestamp === latestTimestamp ? previous.messageIds : [];
  const messageIds = messages
    .filter((message) => Date.parse(message.timestamp) === latestTimestamp)
    .map((message) => message.id)
    .filter((id): id is string => id !== null);
  return {
    timestamp: latestTimestamp,
    messageIds: [...new Set([...previousIds, ...messageIds])],
  };
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new Error("Fetching notification Messages was cancelled.");
  }
}
