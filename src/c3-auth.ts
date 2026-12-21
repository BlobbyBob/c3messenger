import type { C3Transport } from "./c3-transport";

const introspectionPath = "/congress/2026/auth/me/";
const messagesPath = "/congress/2026/messages/";
const messageAccessProbePath = `${messagesPath}?pageSize=1`;

export interface C3AuthResult {
  username: string | null;
  canReadMessages: boolean;
  canSend: boolean;
}

export interface C3Authenticator {
  authenticate(token: string): Promise<C3AuthResult>;
}

export class C3ApiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly retryAfter?: string,
  ) {
    super(message);
    this.name = "C3ApiError";
  }
}

export function createC3Authenticator(
  transport: C3Transport,
): C3Authenticator {
  return {
    async authenticate(token) {
      const authorization = `Bearer ${token}`;
      const introspection = await transport.request(introspectionPath, {
        headers: { Authorization: authorization },
      });

      if (!introspection.ok) {
        throw new C3ApiError(
          `The token could not be validated (HTTP ${introspection.status}).`,
          introspection.status,
        );
      }

      const introspectionBody: unknown = await introspection.json();
      const username = readUsername(introspectionBody);

      const messageAccess = await transport.request(messageAccessProbePath, {
        headers: { Authorization: authorization },
      });
      if (!messageAccess.ok && messageAccess.status !== 403) {
        throw new C3ApiError(
          `Message access could not be checked (HTTP ${messageAccess.status}).`,
          messageAccess.status,
        );
      }

      const messageOptions = await transport.request(messagesPath, {
        method: "OPTIONS",
      });
      if (!messageOptions.ok) {
        throw new C3ApiError(
          `Sending availability could not be checked (HTTP ${messageOptions.status}).`,
          messageOptions.status,
        );
      }

      const messageOptionsBody: unknown = await messageOptions.json();
      const canSend = readCanSend(messageOptionsBody);

      return {
        username,
        canReadMessages: messageAccess.ok,
        canSend,
      };
    },
  };
}

function readUsername(body: unknown): string | null {
  if (!isRecord(body) || !isRecord(body.data) || !isRecord(body.data.user)) {
    throw new C3ApiError("The token introspection response was invalid.");
  }

  const username = body.data.user.username;
  if (username === undefined || username === null) {
    return null;
  }
  if (typeof username !== "string") {
    throw new C3ApiError("The token introspection response was invalid.");
  }

  return username;
}

function readCanSend(body: unknown): boolean {
  if (
    !isRecord(body) ||
    typeof body.can_send !== "boolean" ||
    !Array.isArray(body.methods) ||
    !body.methods.every((method) => typeof method === "string")
  ) {
    throw new C3ApiError("The message options response was invalid.");
  }

  return body.can_send && body.methods.includes("POST");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
