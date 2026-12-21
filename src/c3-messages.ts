import { C3ApiError } from "./c3-auth";
import type { C3Transport } from "./c3-transport";

const messagesPath = "/congress/2026/messages/";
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
}

export interface C3MessageClient {
  listMessages(
    token: string,
    page: number,
    options?: C3MessageListOptions,
  ): Promise<C3MessagePage>;
}

export function createC3MessageClient(
  transport: C3Transport,
): C3MessageClient {
  return {
    async listMessages(token, page, options) {
      if (!Number.isInteger(page) || page < 1) {
        throw new RangeError("Message pages start at 1.");
      }

      const query = new URLSearchParams({
        pageSize: String(defaultPageSize),
        page: String(page),
        sortBy: "timestamp",
        sortOrder: "desc",
      });
      if (options?.direction) {
        query.set(options.direction, "true");
      }
      const response = await transport.request(
        `${messagesPath}?${query}`,
        { headers: { Authorization: `Bearer ${token}` } },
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
  };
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
    data: body.data.map(parseMessage),
    pagination: { pageSize, page, total },
  };
}

function parseMessage(value: unknown): C3Message {
  const id = isRecord(value) ? value.id : undefined;
  if (
    !isRecord(value) ||
    (id !== undefined && id !== null && typeof id !== "string") ||
    !isMessageContent(value)
  ) {
    throw new C3ApiError("The message list response was invalid.");
  }

  return {
    id: typeof id === "string" ? id : null,
    timestamp: value.timestamp,
    subject: value.subject,
    body: value.body,
    sender: value.sender,
    recipient: value.recipient,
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
    isMessageUser(value.recipient)
  );
}

function isMessageUser(value: unknown): value is C3MessageUser {
  return isRecord(value) && typeof value.username === "string";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
