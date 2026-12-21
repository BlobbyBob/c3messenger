import { describe, expect, it } from "bun:test";
import { createC3Authenticator } from "./c3-auth";
import { createc3Transport } from "./c3-transport";

describe("C3 authentication", () => {
  it("validates a token and reports message and send access", async () => {
    const requests: Array<{
      path: string;
      method: string;
      authorization: string | null;
    }> = [];
    const authenticator = createC3Authenticator(
      createc3Transport({
        baseUrl: "https://api.c3.test/",
        fetchImpl: async (input, init) => {
          const url = new URL(
            typeof input === "string"
              ? input
              : input instanceof URL
                ? input.href
                : input.url,
          );
          const headers = new Headers(init?.headers);
          requests.push({
            path: `${url.pathname}${url.search}`,
            method: init?.method ?? "GET",
            authorization: headers.get("Authorization"),
          });

          if (url.pathname.endsWith("/auth/me/")) {
            return Response.json({ data: { user: { username: "ada" } } });
          }
          if (init?.method === "OPTIONS") {
            return Response.json({
              methods: ["GET", "POST", "OPTIONS"],
              can_send: true,
            });
          }
          return Response.json({ data: [] });
        },
      }),
    );

    const result = await authenticator.authenticate("participant-token");

    expect(result).toEqual({
      username: "ada",
      canReadMessages: true,
      canSend: true,
    });
    expect(requests).toEqual([
      {
        path: "/congress/2026/auth/me/",
        method: "GET",
        authorization: "Bearer participant-token",
      },
      {
        path: "/congress/2026/messages/?pageSize=1",
        method: "GET",
        authorization: "Bearer participant-token",
      },
      {
        path: "/congress/2026/messages/",
        method: "OPTIONS",
        authorization: null,
      },
    ]);
  });

  it("accepts introspection when the optional username is unavailable", async () => {
    const authenticator = createMockAuthenticator({ includeUsername: false });

    await expect(authenticator.authenticate("participant-token")).resolves.toEqual({
      username: null,
      canReadMessages: true,
      canSend: true,
    });
  });

  it("reports missing message access without treating the token as invalid", async () => {
    const authenticator = createMockAuthenticator({ messageStatus: 403 });

    await expect(authenticator.authenticate("participant-token")).resolves.toEqual({
      username: "ada",
      canReadMessages: false,
      canSend: true,
    });
  });

  it("reports when the API has disabled sending", async () => {
    const authenticator = createMockAuthenticator({ canSend: false });

    await expect(authenticator.authenticate("participant-token")).resolves.toEqual({
      username: "ada",
      canReadMessages: true,
      canSend: false,
    });
  });
});

function createMockAuthenticator({
  username = "ada",
  includeUsername = true,
  messageStatus = 200,
  canSend = true,
}: {
  username?: string | null;
  includeUsername?: boolean;
  messageStatus?: number;
  canSend?: boolean;
} = {}) {
  const user = includeUsername ? { username } : {};

  return createC3Authenticator(
    createc3Transport({
      baseUrl: "https://api.c3.test/",
      fetchImpl: async (input, init) => {
        const url = new URL(
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.href
              : input.url,
        );

        if (url.pathname.endsWith("/auth/me/")) {
          return Response.json({ data: { user } });
        }
        if (init?.method === "OPTIONS") {
          return Response.json({
            methods: canSend ? ["GET", "POST", "OPTIONS"] : ["GET", "OPTIONS"],
            can_send: canSend,
          });
        }
        return new Response(null, { status: messageStatus });
      },
    }),
  );
}
