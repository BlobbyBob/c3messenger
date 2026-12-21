import { afterEach, describe, expect, it } from "bun:test";
import { createC3Authenticator } from "./c3-auth";
import { createc3Transport } from "./c3-transport";
import "./messenger-app";
import { createBrowserTokenStore } from "./token-store";

describe("40C3 Messenger shell", () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it("provides a semantic message view and a skip link", async () => {
    const app = document.createElement("messenger-app");
    document.body.append(app);
    await app.updateComplete;

    const root = app.shadowRoot;
    const main = root?.querySelector("main");

    expect(root?.querySelector("header")).not.toBeNull();
    expect(root?.querySelector('nav[aria-label="Primary"]')).not.toBeNull();
    expect(main?.id).toBe("main-content");
    expect(main?.querySelector("h1")?.textContent).toBe("Messages");
    expect(root?.querySelector('a[href="#main-content"]')?.textContent?.trim()).toBe(
      "Skip to content",
    );
  });

  it("allows keyboard users to focus the skip link", async () => {
    const app = document.createElement("messenger-app");
    document.body.append(app);
    await app.updateComplete;

    const root = app.shadowRoot;
    const skipLink = root?.querySelector<HTMLAnchorElement>(
      'a[href="#main-content"]',
    );
    skipLink?.focus();

    expect(root?.activeElement).toBe(skipLink);
  });

  it("saves a validated token and shows You when no username is available", async () => {
    const tokenStore = createBrowserTokenStore({
      databaseName: `40c3-messenger-app-test-${crypto.randomUUID()}`,
    });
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
          if (url.pathname.endsWith("/auth/me/")) {
            return Response.json({ data: { user: {} } });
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
    const app = document.createElement("messenger-app");
    app.authenticator = authenticator;
    app.tokenStore = tokenStore;
    document.body.append(app);
    await app.updateComplete;

    const root = app.shadowRoot;
    const input = root?.querySelector<HTMLInputElement>("#api-token");
    const form = root?.querySelector<HTMLFormElement>("form");

    expect(input).not.toBeNull();
    expect(form).not.toBeNull();
    if (!input || !form) {
      return;
    }

    input.value = "participant-token";
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

    await waitForText(app, "Sending: Available");

    expect(await tokenStore.getToken()).toBe("participant-token");
    const appText = root?.textContent?.replace(/\s+/g, " ");
    expect(appText).toContain("Signed in as You");
    expect(appText).toContain("Message access: Available");
  });

  it("shows message access and sending as unavailable when the API denies both", async () => {
    const app = document.createElement("messenger-app");
    app.authenticator = createC3Authenticator(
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
            return Response.json({ data: { user: { username: "ada" } } });
          }
          if (init?.method === "OPTIONS") {
            return Response.json({
              methods: ["GET", "OPTIONS"],
              can_send: false,
            });
          }
          return new Response(null, { status: 403 });
        },
      }),
    );
    app.tokenStore = createBrowserTokenStore({
      databaseName: `40c3-messenger-app-test-${crypto.randomUUID()}`,
    });
    document.body.append(app);
    await app.updateComplete;

    const root = app.shadowRoot;
    const input = root?.querySelector<HTMLInputElement>("#api-token");
    const form = root?.querySelector<HTMLFormElement>("form");
    expect(input).not.toBeNull();
    expect(form).not.toBeNull();
    if (!input || !form) {
      return;
    }

    input.value = "read-disabled-token";
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

    await waitForText(app, "Sending: Unavailable");

    const appText = root?.textContent?.replace(/\s+/g, " ");
    expect(appText).toContain("Message access: Unavailable");
  });

  it("revalidates a saved token when the app loads", async () => {
    const databaseName = `40c3-messenger-app-test-${crypto.randomUUID()}`;
    const savedTokenStore = createBrowserTokenStore({ databaseName });
    await savedTokenStore.saveToken("saved-token");

    const app = document.createElement("messenger-app");
    app.authenticator = createC3Authenticator(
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
    app.tokenStore = createBrowserTokenStore({ databaseName });
    document.body.append(app);

    await waitForText(app, "Signed in as ada");

    expect(app.shadowRoot?.textContent).toContain("Saved token validated.");
  });
});

async function waitForText(
  app: HTMLElement & { updateComplete: Promise<unknown> },
  text: string,
): Promise<void> {
  const deadline = Date.now() + 1_000;
  while (Date.now() < deadline) {
    await app.updateComplete;
    if (app.shadowRoot?.textContent?.replace(/\s+/g, " ").includes(text)) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(`Timed out waiting for "${text}".`);
}
