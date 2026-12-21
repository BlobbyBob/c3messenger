import { describe, expect, it } from "vitest";
import { createc3Transport } from "./c3-transport";

describe("C3 API transport", () => {
  it("sends requests through an injectable fetch boundary", async () => {
    let requestedUrl: URL | undefined;
    let requestInit: RequestInit | undefined;
    const transport = createc3Transport({
      baseUrl: "https://api.c3.test/v1/",
      fetchImpl: async (input, init) => {
        requestedUrl = new URL(
          typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
        );
        requestInit = init;
        return new Response('{"messages":[]}', {
          headers: { "content-type": "application/json" },
        });
      },
    });

    const response = await transport.request("messages/", {
      headers: { Authorization: "Bearer test-token" },
    });

    expect(requestedUrl?.href).toBe("https://api.40c3.test/v1/messages/");
    expect(requestInit?.headers).toEqual({
      Authorization: "Bearer test-token",
    });
    expect(await response.json()).toEqual({ messages: [] });
  });
});
