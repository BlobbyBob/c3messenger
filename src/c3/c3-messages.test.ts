import { describe, expect, it } from "bun:test";
import { C3ApiError } from "./c3-auth";
import { createC3MessageClient } from "./c3-messages";
import { createC3Transport } from "./c3-transport";
import {
  requestUrlFromInput,
  unprocessableMessageReadResponse,
} from "../test-support/test-helpers";

describe("C3 messages", () => {
  it("requests only unread received Messages in the requested batch size", async () => {
    let requestedUrl: URL | undefined;
    const client = createC3MessageClient(
      createC3Transport({
        baseUrl: "https://api.c3.test/",
        fetchImpl: async (input) => {
          requestedUrl = requestUrlFromInput(input);
          return Response.json({
            data: [],
            pagination: { page_size: 100, page: 1, total: 0 },
          });
        },
      }),
    );

    await client.listMessages("participant-token", 1, {
      direction: "received",
      read: false,
      pageSize: 100,
    });

    expect(requestedUrl?.searchParams.get("received")).toBe("true");
    expect(requestedUrl?.searchParams.get("read")).toBe("false");
    expect(requestedUrl?.searchParams.get("pageSize")).toBe("100");
  });

  it("sends a message with an API subject derived from its body", async () => {
    let requestedUrl: URL | undefined;
    let requestInit: RequestInit | undefined;
    const body = `First line\twith\n\nbreaks ${"x".repeat(220)}`;
    const expectedSubject = `First line with  breaks ${"x".repeat(176)}`;
    const client = createC3MessageClient(
      createC3Transport({
        baseUrl: "https://api.c3.test/",
        fetchImpl: async (input, init) => {
          requestedUrl = requestUrlFromInput(input);
          requestInit = init;
          return Response.json(
            {
              data: {
                id: "message-id",
                timestamp: "2026-12-21T15:00:00Z",
                subject: expectedSubject,
                body,
                sender: { username: "ada" },
                recipient: { username: "lin" },
              },
            },
            { status: 201 },
          );
        },
      }),
    );

    const message = await client.sendMessage("participant-token", "lin", body);

    expect(requestedUrl?.pathname).toBe("/congress/2026/messages/");
    expect(requestInit?.method).toBe("POST");
    expect(new Headers(requestInit?.headers).get("Authorization")).toBe(
      "Bearer participant-token",
    );
    expect(new Headers(requestInit?.headers).get("Content-Type")).toBe(
      "application/json",
    );
    expect(JSON.parse(String(requestInit?.body))).toEqual({
      recipient_username: "lin",
      subject: expectedSubject,
      body,
    });
    expect(message).toEqual({
      id: "message-id",
      timestamp: "2026-12-21T15:00:00Z",
      subject: expectedSubject,
      body,
      sender: { username: "ada" },
      recipient: { username: "lin" },
    });
  });

  it("truncates a subject at a Unicode character boundary", async () => {
    let requestBody: unknown;
    const body = `${"x".repeat(199)}😀tail`;
    const expectedSubject = `${"x".repeat(199)}😀`;
    const client = createC3MessageClient(
      createC3Transport({
        baseUrl: "https://api.c3.test/",
        fetchImpl: async (_input, init) => {
          requestBody = JSON.parse(String(init?.body));
          return Response.json(
            {
              data: {
                id: "message-id",
                timestamp: "2026-12-21T15:00:00Z",
                subject: expectedSubject,
                body,
                sender: { username: "ada" },
                recipient: { username: "lin" },
              },
            },
            { status: 201 },
          );
        },
      }),
    );

    await client.sendMessage("participant-token", "lin", body);

    expect(requestBody).toEqual({
      recipient_username: "lin",
      subject: expectedSubject,
      body,
    });
  });

  it("accepts a successful send response without a Message ID", async () => {
    const client = createC3MessageClient(
      createC3Transport({
        baseUrl: "https://api.c3.test/",
        fetchImpl: async () =>
          Response.json(
            {
              data: {
                timestamp: "2026-12-21T15:00:00Z",
                subject: "Hello Lin",
                body: "Hello Lin",
                sender: { username: "ada" },
                recipient: { username: "lin" },
              },
            },
            { status: 201 },
          ),
      }),
    );

    await expect(
      client.sendMessage("participant-token", "lin", "Hello Lin"),
    ).resolves.toEqual({
      id: null,
      timestamp: "2026-12-21T15:00:00Z",
      subject: "Hello Lin",
      body: "Hello Lin",
      sender: { username: "ada" },
      recipient: { username: "lin" },
    });
  });

  it("explains the documented send failures and preserves Retry-After", async () => {
    const failures = [
      {
        status: 403,
        message: "A valid congress ticket is required to send Messages.",
      },
      {
        status: 404,
        message: "The recipient username was not found.",
      },
      {
        status: 422,
        message:
          "This recipient does not accept Messages from you, or this Message was blocked.",
      },
      {
        status: 429,
        message: "Too many Messages sent. Retry after 30.",
        retryAfter: "30",
      },
      {
        status: 503,
        message: "Sending Messages is currently disabled.",
      },
    ];

    for (const failure of failures) {
      const client = createC3MessageClient(
        createC3Transport({
          baseUrl: "https://api.c3.test/",
          fetchImpl: async () =>
            new Response(null, {
              status: failure.status,
              headers: failure.retryAfter
                ? { "Retry-After": failure.retryAfter }
                : undefined,
            }),
        }),
      );

      const send = client.sendMessage("participant-token", "lin", "Hello");
      await expect(send).rejects.toBeInstanceOf(C3ApiError);
      await expect(send).rejects.toMatchObject({
        status: failure.status,
        message: failure.message,
        retryAfter: failure.retryAfter,
      });
    }
  });

  it("marks Messages as read through the documented endpoint", async () => {
    let requestedUrl: URL | undefined;
    let requestInit: RequestInit | undefined;
    const client = createC3MessageClient(
      createC3Transport({
        baseUrl: "https://api.c3.test/",
        fetchImpl: async (input, init) => {
          requestedUrl = requestUrlFromInput(input);
          requestInit = init;
          return Response.json({ data: { updated_count: 2 } });
        },
      }),
    );

    await expect(
      client.markMessagesRead("participant-token", [
        "0f7d0b92-1660-4734-bdc2-af95b62001b9",
        "b2b65f34-f90e-4d02-9d0d-a4b3b0fdd39d",
      ]),
    ).resolves.toBe(2);

    expect(requestedUrl?.pathname).toBe("/congress/2026/messages/read/");
    expect(requestInit?.method).toBe("PATCH");
    expect(new Headers(requestInit?.headers).get("Authorization")).toBe(
      "Bearer participant-token",
    );
    expect(new Headers(requestInit?.headers).get("Content-Type")).toBe(
      "application/json",
    );
    expect(JSON.parse(String(requestInit?.body))).toEqual({
      message_ids: [
        "0f7d0b92-1660-4734-bdc2-af95b62001b9",
        "b2b65f34-f90e-4d02-9d0d-a4b3b0fdd39d",
      ],
    });
  });

  it("explains an unprocessable read request", async () => {
    const client = createC3MessageClient(
      createC3Transport({
        baseUrl: "https://api.c3.test/",
        fetchImpl: async () => unprocessableMessageReadResponse(),
      }),
    );

    await expect(
      client.markMessagesRead("participant-token", [
        "0f7d0b92-1660-4734-bdc2-af95b62001b9",
      ]),
    ).rejects.toMatchObject({
      name: "C3ApiError",
      message:
        "The selected Messages could not be marked as read. Check the Message IDs and try again.",
      status: 422,
    });
  });
});
