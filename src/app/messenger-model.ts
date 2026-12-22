import { html, type TemplateResult } from "lit";
import {
  messageSubject,
  type C3Message,
} from "../c3/c3-messages";
import type {
  CachedMessage,
  MessageCache,
} from "../storage/message-store";
import type {
  OutboxMessage,
  OutboxMessageStatus,
} from "../storage/outbox-store";
import {
  messengerIcon,
  type MessengerIconName,
} from "./messenger-icons";

export interface MessageLoadResult {
  data: CachedMessage[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
  };
}

export interface ConversationMessage extends CachedMessage {
  deliveryStatus?: OutboxMessageStatus;
  deliveryError?: string | null;
  deliveryRetryAt?: number | null;
}

export interface DirectConversation {
  key: string;
  username: string | null;
  displayName: string;
  nickname: string;
  messages: ConversationMessage[];
}

export type ToastSeverity = "info" | "warning" | "error";

export interface AppToast {
  id: number;
  message: string;
  severity: ToastSeverity;
}

export function isToastProgress(message: string): boolean {
  return /^(?:checking token|loading (?:recent|older) messages|synchronizing message history|sending message|queueing message|marking received messages as read|preparing notification previews|checking shared push access|removing relay access before clearing local data)/i.test(
    message,
  );
}

export function shouldSuppressToast(message: string): boolean {
  return (
    isToastProgress(message) ||
    /^(?:\d+ messages synchronized\.|token validated and saved\.|saved token validated\.|showing saved messages\.)$/i.test(
      message,
    )
  );
}

export function toastSeverity(message: string): ToastSeverity {
  if (/message access is unavailable/i.test(message)) return "warning";
  if (
    /\b(?:could not|cannot|failed|failure|error|unavailable|denied|blocked|incomplete|uncertain|forbidden|unauthorized|invalid|expired|not sent|not cleared|not configured|unable)\b/i.test(
      message,
    )
  ) {
    return "error";
  }
  if (
    /\b(?:offline|queued|wait for|enter |connect to|not checked|not supported|warning)\b/i.test(
      message,
    )
  ) {
    return "warning";
  }
  return "info";
}

export function toConversationMessage(
  message: OutboxMessage,
): ConversationMessage {
  return {
    id: `outbox:${message.id}`,
    timestamp: message.createdAt,
    subject: messageSubject(message.body),
    body: message.body,
    sender: message.senderUsername
      ? { username: message.senderUsername }
      : null,
    recipient: { username: message.recipientUsername },
    direction: "sent",
    deliveryStatus: message.status,
    deliveryError: message.error,
    deliveryRetryAt: message.nextAttemptAt,
  };
}

export function deliveryStatusLabel(message: ConversationMessage): string {
  switch (message.deliveryStatus) {
    case "queued":
      return "Queued";
    case "sending":
      return "Sending…";
    case "uncertain":
      return `Delivery uncertain. ${message.deliveryError ?? "Check your Messages before trying again."}`;
    case "rate-limited":
      return typeof message.deliveryRetryAt !== "number"
        ? `Rate limited. ${message.deliveryError ?? "Try again later."}`
        : `Rate limited. Retry after ${new Date(message.deliveryRetryAt).toLocaleTimeString()}.`;
    case "failed":
      return `Not sent. ${message.deliveryError ?? "The Message could not be sent."}`;
    case "accepted":
      return "Sent.";
    default:
      return "";
  }
}

export function messageStatusIcon(
  message: ConversationMessage,
): MessengerIconName | null {
  if (message.deliveryStatus) {
    return message.deliveryStatus === "accepted" ? "square2" : "swirl";
  }

  const status = messageReadStatus(message);
  if (status === "Read") return "diamond";
  if (status === "Sent") return "square2";
  return null;
}

export function renderMessageStatus(
  message: ConversationMessage,
  placement: "block" | "details" | "inline" = "block",
): TemplateResult | "" {
  const label = message.deliveryStatus
    ? deliveryStatusLabel(message)
    : messageReadStatus(message);
  if (!label) return "";

  const icon = messageStatusIcon(message);
  if (!icon) {
    if (placement === "inline") return "";
    return html`<p class="delivery-status">${label}</p>`;
  }

  const hasDeliveryDetail =
    message.deliveryStatus === "uncertain" ||
    message.deliveryStatus === "rate-limited" ||
    message.deliveryStatus === "failed";
  if (placement === "inline") {
    return hasDeliveryDetail ? "" : renderDeliveryStatusIcon(label, icon);
  }
  if (placement === "details" && !hasDeliveryDetail) return "";

  return html`<p class="delivery-status">
    ${renderDeliveryStatusIcon(label, icon)}
    ${hasDeliveryDetail
      ? html`<span class="delivery-status-detail" aria-hidden="true">${label}</span>`
      : ""}
  </p>`;
}

function renderDeliveryStatusIcon(
  label: string,
  icon: MessengerIconName,
): TemplateResult {
  return html`<span
    class="delivery-status-icon"
    role="img"
    aria-label=${label}
    title=${label}
  >
    ${messengerIcon(icon)}
    <span class="sr-only">${label}</span>
  </span>`;
}

function messageReadStatus(message: ConversationMessage): string | null {
  if (message.read === true) return "Read";
  if (message.direction === "received" && message.read === false) {
    return "Unread";
  }
  if (message.direction === "sent" && message.read === false) return "Sent";
  return null;
}

export function conversationDeliveryStatus(
  message: ConversationMessage,
): string | null {
  return message.deliveryStatus
    ? deliveryStatusLabel(message)
    : messageReadStatus(message);
}

export function nameInitial(name: string): string {
  return Array.from(name.trim())[0]?.toLocaleUpperCase() ?? "?";
}

export function formatShortMessageTimestamp(timestamp: string): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return timestamp;

  const today = new Date();
  const relativeTime = formatRecentMessageTimestamp(date, today);
  if (relativeTime) return relativeTime;
  const eventDay = formatEventDay(date);
  if (eventDay) return eventDay;

  const dateNumber = (value: Date): number =>
    Date.UTC(value.getFullYear(), value.getMonth(), value.getDate());
  const dayDifference = Math.round(
    (dateNumber(today) - dateNumber(date)) / 86_400_000,
  );
  const isSameDay = (left: Date, right: Date): boolean =>
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate();
  if (isSameDay(date, today)) {
    return new Intl.DateTimeFormat(undefined, {
      timeStyle: "short",
    }).format(date);
  }
  if (dayDifference === 1) return "Yesterday";
  if (dayDifference > 1 && dayDifference < 7) {
    return new Intl.DateTimeFormat(undefined, { weekday: "short" }).format(
      date,
    );
  }

  return new Intl.DateTimeFormat(
    undefined,
    date.getFullYear() === today.getFullYear()
      ? { month: "short", day: "numeric" }
      : { month: "short", day: "numeric", year: "numeric" },
  ).format(date);
}

export function formatMessageTimestamp(timestamp: string): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return timestamp;

  const now = new Date();
  const relativeTime = formatRecentMessageTimestamp(date, now);
  if (relativeTime) return relativeTime;
  const eventDay = formatEventDay(date);
  if (eventDay) return eventDay;

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function formatRecentMessageTimestamp(date: Date, now: Date): string | null {
  const elapsedMilliseconds = now.getTime() - date.getTime();
  if (elapsedMilliseconds < 0 || elapsedMilliseconds > 12 * 60 * 60 * 1000) {
    return null;
  }

  const unit = elapsedMilliseconds < 60 * 60 * 1000 ? "minute" : "hour";
  const amount =
    unit === "minute"
      ? Math.max(1, Math.floor(elapsedMilliseconds / 60_000))
      : Math.floor(elapsedMilliseconds / 3_600_000);
  return new Intl.RelativeTimeFormat("en", { numeric: "always" }).format(
    -amount,
    unit,
  );
}

function formatEventDay(date: Date): string | null {
  const month = date.getMonth();
  const day = date.getDate();
  const dayOffset =
    month === 11 && day >= 23
      ? day - 27
      : month === 0 && day <= 3
        ? day + 4
        : null;
  if (dayOffset === null) return null;

  return `Day ${dayOffset < 0 ? dayOffset : dayOffset + 1}`;
}

export function newestFirst(left: CachedMessage, right: CachedMessage): number {
  return Date.parse(right.timestamp) - Date.parse(left.timestamp);
}

export function mergeCachedMessages(
  existing: CachedMessage[],
  incoming: CachedMessage[],
): CachedMessage[] {
  const messages = new Map<string, CachedMessage>();
  for (const message of [...existing, ...incoming]) {
    const key =
      message.id === null
        ? JSON.stringify([
            message.timestamp,
            message.subject,
            message.body,
            message.sender?.username,
            message.recipient.username,
          ])
        : `id:${message.id}`;
    const previous = messages.get(key);
    messages.set(
      key,
      previous
        ? {
            ...previous,
            ...message,
            direction: message.direction ?? previous.direction,
          }
        : message,
    );
  }
  return [...messages.values()].sort(newestFirst);
}

export function getConversations(
  cache: MessageCache,
  authUsername: string | null,
  pendingMessages: OutboxMessage[] = [],
): DirectConversation[] {
  const username = authUsername ?? cache.username;
  const messages = [
    ...cache.messages,
    ...pendingMessages.map(toConversationMessage),
  ].sort(newestFirst);
  const conversations = new Map<string, DirectConversation>();
  let unknownConversationIndex = 0;

  for (const message of messages) {
    const direction =
      message.direction ??
      (username && message.sender?.username === username
        ? "sent"
        : username && message.recipient.username === username
          ? "received"
          : undefined);
    const conversationMessage = direction
      ? { ...message, direction }
      : message;
    let peerUsername: string | null;
    if (direction === "sent") {
      peerUsername = conversationMessage.recipient.username;
    } else if (direction === "received") {
      peerUsername = conversationMessage.sender?.username ?? null;
    } else {
      peerUsername = username
        ? message.sender?.username ?? message.recipient.username
        : null;
    }

    const conversationKey =
      peerUsername === null
        ? `unknown:${unknownConversationIndex++}`
        : `peer:${peerUsername}`;
    const conversation = conversations.get(conversationKey);
    if (conversation) {
      conversation.messages.push(conversationMessage);
    } else {
      conversations.set(conversationKey, {
        key: conversationKey,
        username: peerUsername,
        displayName: peerUsername ?? "Unknown participant",
        nickname:
          peerUsername === null ? "" : cache.nicknames[peerUsername] ?? "",
        messages: [conversationMessage],
      });
    }
  }

  return [...conversations.values()];
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "An unexpected error occurred.";
}
