import { C3ApiError } from "./c3-auth";
import type { C3Transport } from "./c3-transport";
import { isRecord } from "../guards";

const messagesPath = "/congress/2026/messages/";
const readMessagesPath = `${messagesPath}read/`;
const defaultPageSize = 25;

export interface C3MessageUser {
  username: string;
}

export interface C3Message {
  id: string | null;
  timestamp: string;
  subject: string;
  body: string;
  sender: C3MessageUser | null;
  recipient: C3MessageUser;
  read?: boolean | null;
}

export interface C3MessagePage {
  data: C3Message[];
  pagination: {
    pageSize: number;
    page: number;
    total: number;
  };
}

export type C3MessageDirection = "sent" | "received";

export interface C3MessageListOptions {
  direction?: C3MessageDirection;
  read?: boolean;
  pageSize?: number;
  signal?: AbortSignal;
}

export interface C3MessageClient {
  listMessages(
    token: string,
    page: number,
    options?: C3MessageListOptions,
  ): Promise<C3MessagePage>;
  sendMessage(
    token: string,
    recipientUsername: string,
    body: string,
  ): Promise<C3Message>;
  markMessagesRead(token: string, messageIds: string[]): Promise<number>;
}

export function createC3MessageClient(
  transport: C3Transport,
): C3MessageClient {
  return {
    async listMessages(token, page, options) {
      if (!Number.isInteger(page) || page < 1) {
        throw new RangeError("Message pages start at 1.");
      }

      const pageSize = options?.pageSize ?? defaultPageSize;
      if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
        throw new RangeError("Message page sizes must be between 1 and 100.");
      }

      const query = new URLSearchParams({
        pageSize: String(pageSize),
        page: String(page),
        sortBy: "timestamp",
        sortOrder: "desc",
      });
      if (options?.direction) {
        query.set(options.direction, "true");
      }
      if (options?.read !== undefined) {
        query.set("read", String(options.read));
      }
      const response = await transport.request(
        `${messagesPath}?${query}`,
        {
          headers: { Authorization: `Bearer ${token}` },
          signal: options?.signal,
        },
      );

      if (!response.ok) {
        const message =
          response.status === 403
            ? "Message access is unavailable. Use a token with message access."
            : `Messages could not be loaded (HTTP ${response.status}).`;
        throw new C3ApiError(message, response.status);
      }

      let body: unknown;
      try {
        body = await response.json();
      } catch {
        throw new C3ApiError("The message list response was invalid.");
      }

      return parseMessagePage(body, page);
    },

    async sendMessage(token, recipientUsername, body) {
      const response = await transport.request(messagesPath, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          recipient_username: recipientUsername,
          subject: messageSubject(body),
          body,
        }),
      });

      if (!response.ok) {
        throw createMessageSendError(response);
      }

      let responseBody: unknown;
      try {
        responseBody = await response.json();
      } catch {
        throw new C3ApiError("The message send response was invalid.");
      }

      if (!isRecord(responseBody)) {
        throw new C3ApiError("The message send response was invalid.");
      }

      return parseMessage(
        responseBody.data,
        "The message send response was invalid.",
      );
    },

    async markMessagesRead(token, messageIds) {
      if (messageIds.length === 0) {
        throw new RangeError("At least one Message ID is required.");
      }

      const response = await transport.request(readMessagesPath, {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ message_ids: messageIds }),
      });

      if (!response.ok) {
        const message =
          response.status === 422
            ? "The selected Messages could not be marked as read. Check the Message IDs and try again."
            : `Messages could not be marked as read (HTTP ${response.status}).`;
        throw new C3ApiError(message, response.status);
      }

      let responseBody: unknown;
      try {
        responseBody = await response.json();
      } catch {
        throw new C3ApiError("The read update response was invalid.");
      }

      const updatedCount =
        isRecord(responseBody) && isRecord(responseBody.data)
          ? responseBody.data.updated_count
          : undefined;
      if (typeof updatedCount !== "number" || !Number.isInteger(updatedCount)) {
        throw new C3ApiError("The read update response was invalid.");
      }

      return updatedCount;
    },
  };
}

export function messageSubject(body: string): string {
  return Array.from(body.replace(/\s/g, " ")).slice(0, 200).join("");
}

function createMessageSendError(response: Response): C3ApiError {
  switch (response.status) {
    case 403:
      return new C3ApiError(
        "A valid congress ticket is required to send Messages.",
        response.status,
      );
    case 404:
      return new C3ApiError(
        "The recipient username was not found.",
        response.status,
      );
    case 422:
      return new C3ApiError(
        "This recipient does not accept Messages from you, or this Message was blocked.",
        response.status,
      );
    case 429: {
      const retryAfter = response.headers.get("Retry-After");
      return new C3ApiError(
        retryAfter
          ? `Too many Messages sent. Retry after ${retryAfter}.`
          : "Too many Messages sent. Please try again later.",
        response.status,
        retryAfter ?? undefined,
      );
    }
    case 503:
      return new C3ApiError(
        "Sending Messages is currently disabled.",
        response.status,
      );
    default:
      return new C3ApiError(
        `Message could not be sent (HTTP ${response.status}).`,
        response.status,
      );
  }
}

function parseMessagePage(body: unknown, requestedPage: number): C3MessagePage {
  if (
    !isRecord(body) ||
    !Array.isArray(body.data) ||
    !isRecord(body.pagination)
  ) {
    throw new C3ApiError("The message list response was invalid.");
  }

  const pageSize = body.pagination.page_size;
  const page = body.pagination.page;
  const total = body.pagination.total;
  if (
    typeof pageSize !== "number" ||
    !Number.isInteger(pageSize) ||
    pageSize < 1 ||
    typeof page !== "number" ||
    !Number.isInteger(page) ||
    page !== requestedPage ||
    typeof total !== "number" ||
    !Number.isInteger(total) ||
    total < 0
  ) {
    throw new C3ApiError("The message list response was invalid.");
  }

  return {
    data: body.data.map((message) => parseMessage(message)),
    pagination: { pageSize, page, total },
  };
}

function parseMessage(
  value: unknown,
  invalidMessage = "The message list response was invalid.",
): C3Message {
  const id = isRecord(value) ? value.id : undefined;
  if (
    !isRecord(value) ||
    (id !== undefined && id !== null && typeof id !== "string") ||
    !isMessageContent(value)
  ) {
    throw new C3ApiError(invalidMessage);
  }

  return {
    id: typeof id === "string" ? id : null,
    timestamp: value.timestamp,
    subject: value.subject,
    body: value.body,
    sender: value.sender,
    recipient: value.recipient,
    ...(value.read === undefined ? {} : { read: value.read }),
  };
}

export function isC3Message(value: unknown): value is C3Message {
  return (
    isRecord(value) &&
    (value.id === null || typeof value.id === "string") &&
    isMessageContent(value)
  );
}

function isMessageContent(
  value: unknown,
): value is Omit<C3Message, "id"> {
  return (
    isRecord(value) &&
    typeof value.timestamp === "string" &&
    !Number.isNaN(Date.parse(value.timestamp)) &&
    typeof value.subject === "string" &&
    typeof value.body === "string" &&
    (value.sender === null || isMessageUser(value.sender)) &&
    isMessageUser(value.recipient) &&
    (value.read === undefined ||
      value.read === null ||
      typeof value.read === "boolean")
  );
}

function isMessageUser(value: unknown): value is C3MessageUser {
  return isRecord(value) && typeof value.username === "string";
}
