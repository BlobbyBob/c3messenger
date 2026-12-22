import { afterEach, describe, expect, it } from "bun:test";
import "../app/messenger-app";
import {
  createBrowserPushAccessApi,
  createBrowserPushAccessClient,
  createBrowserPushConsentStore,
} from "./push-access";
import { createBrowserTokenStore } from "../storage/token-store";

describe("push access settings", () => {
  afterEach(() => {
    document.body.replaceChildren();
    window.history.replaceState({}, "", "/");
  });

  it("discloses relay access and enrolls only after the participant opts in", async () => {
    const tokenStore = createBrowserTokenStore({
      databaseName: `40c3-push-access-${crypto.randomUUID()}`,
    });
    await tokenStore.saveToken("participant-token");

    const enableCalls: string[] = [];
    const app = document.createElement("messenger-app");
    Object.assign(app, {
      authenticator: {
        authenticate: async () => ({
          username: "ada",
          canReadMessages: false,
          canSend: false,
        }),
      },
      pwaCapabilities: {
        installed: true,
        serviceWorkerSupported: true,
        notificationsSupported: true,
        pushSupported: true,
        iosHomeScreenInstallRequired: false,
      },
      pushAccessClient: {
        hasLocalConsent: async () => false,
        getState: async () => ({
          enabled: false,
          deviceCount: 0,
          localConsent: false,
        }),
        checkState: async () => ({
          enabled: false,
          deviceCount: 0,
          localConsent: true,
        }),
        enable: async (token: string) => {
          enableCalls.push(token);
          return { enabled: true, deviceCount: 1, localConsent: true };
        },
        replaceToken: async () => ({
          enabled: true,
          deviceCount: 1,
          localConsent: true,
        }),
        revoke: async () => ({
          enabled: false,
          deviceCount: 0,
          localConsent: false,
        }),
      },
      tokenStore,
    });
    document.body.append(app);

    await showSettings(app);
    await waitForText(app, "Signed in as ada");
    await waitForText(app, "Push notifications");
    const settings = app.shadowRoot?.querySelector("#push-settings");
    const disclosure =
      settings?.textContent?.replace(/\s+/g, " ").toLowerCase() ?? "";
    expect(disclosure).toContain("2.5 minutes");
    expect(disclosure).toContain("message contents pass through the relay temporarily");
    expect(disclosure).toContain(
      "turning this off from any device removes access everywhere",
    );
    expect(disclosure).toContain(
      "the relay keeps your token and subscription until you turn push off",
    );
    expect(disclosure).toContain(
      "checking shared access sends your token to the relay only to read its status",
    );
    expect(disclosure).toContain(
      "changing your 40c3 token automatically sends both the old and new tokens to the relay",
    );
    expect(enableCalls).toEqual([]);

    const enableButton = settings?.querySelector<HTMLButtonElement>(
      'button[aria-label="Send access token to server for push notifications"]',
    );
    expect(enableButton).not.toBeNull();
    enableButton?.click();
    await Promise.resolve();
    expect(enableCalls).toEqual(["participant-token"]);

    await waitForText(app, "Push notifications are enabled on 1 device.");
  });

  it("lets a new device enroll when shared push access is already enabled", async () => {
    const tokenStore = createBrowserTokenStore({
      databaseName: `40c3-push-add-device-${crypto.randomUUID()}`,
    });
    await tokenStore.saveToken("participant-token");
    let localConsent = false;
    let remoteState = { enabled: true, deviceCount: 2 };
    const enabledTokens: string[] = [];
    const app = document.createElement("messenger-app");
    Object.assign(app, {
      authenticator: {
        authenticate: async () => ({
          username: "ada",
          canReadMessages: false,
          canSend: false,
        }),
      },
      pwaCapabilities: {
        installed: true,
        serviceWorkerSupported: true,
        notificationsSupported: true,
        pushSupported: true,
        iosHomeScreenInstallRequired: false,
      },
      pushAccessClient: {
        hasLocalConsent: async () => localConsent,
        getState: async () => ({ ...remoteState, localConsent }),
        checkState: async () => {
          localConsent = true;
          return { ...remoteState, localConsent };
        },
        enable: async (token: string) => {
          enabledTokens.push(token);
          remoteState = { enabled: true, deviceCount: 3 };
          return { ...remoteState, localConsent: true };
        },
        replaceToken: async () => ({ ...remoteState, localConsent: true }),
        revoke: async () => ({
          enabled: false,
          deviceCount: 0,
          localConsent: false,
        }),
      },
      tokenStore,
    });
    document.body.append(app);

    await showSettings(app);
    await waitForText(app, "Signed in as ada");
    const checkButton = app.shadowRoot?.querySelector<HTMLButtonElement>(
      'button[aria-label="Check shared push access"]',
    );
    checkButton?.click();
    await waitForText(app, "Push notifications are enabled on 2 devices.");

    const enableButton = app.shadowRoot?.querySelector<HTMLButtonElement>(
      'button[aria-label="Send access token to server for push notifications"]',
    );
    expect(enableButton).not.toBeNull();
    enableButton?.click();
    await waitForText(app, "Push notifications are enabled on 3 devices.");
    expect(enabledTokens).toEqual(["participant-token"]);
  });

  it("automatically replaces relay access before saving a changed token", async () => {
    const tokenStore = createBrowserTokenStore({
      databaseName: `40c3-push-token-change-${crypto.randomUUID()}`,
    });
    await tokenStore.saveToken("old-token");
    const replacements: Array<[string, string]> = [];
    const app = document.createElement("messenger-app");
    Object.assign(app, {
      authenticator: {
        authenticate: async () => ({
          username: "ada",
          canReadMessages: false,
          canSend: false,
        }),
      },
      pushAccessClient: {
        hasLocalConsent: async () => false,
        getState: async () => ({
          enabled: true,
          deviceCount: 2,
          localConsent: true,
        }),
        checkState: async () => ({
          enabled: true,
          deviceCount: 2,
          localConsent: true,
        }),
        enable: async () => ({
          enabled: true,
          deviceCount: 2,
          localConsent: true,
        }),
        replaceToken: async (oldToken: string, newToken: string) => {
          replacements.push([oldToken, newToken]);
          return { enabled: true, deviceCount: 2, localConsent: true };
        },
        revoke: async () => ({
          enabled: false,
          deviceCount: 0,
          localConsent: false,
        }),
      },
      tokenStore,
    });
    document.body.append(app);

    await showSettings(app);
    await waitForText(app, "Signed in as ada");
    const form = app.shadowRoot?.querySelector<HTMLFormElement>(".auth-form");
    const tokenInput =
      form?.querySelector<HTMLInputElement>("#api-token");
    if (!form || !tokenInput) throw new Error("The account form is unavailable.");
    tokenInput.value = "new-token";
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

    await waitForStoredToken(tokenStore, "new-token");
    expect(replacements).toEqual([["old-token", "new-token"]]);
    await expect(tokenStore.getToken()).resolves.toBe("new-token");
  });

  it("keeps the existing local token when relay replacement fails", async () => {
    const tokenStore = createBrowserTokenStore({
      databaseName: `40c3-push-token-failure-${crypto.randomUUID()}`,
    });
    await tokenStore.saveToken("old-token");
    const app = document.createElement("messenger-app");
    Object.assign(app, {
      authenticator: {
        authenticate: async () => ({
          username: "ada",
          canReadMessages: false,
          canSend: false,
        }),
      },
      pushAccessClient: {
        hasLocalConsent: async () => false,
        getState: async () => ({
          enabled: true,
          deviceCount: 1,
          localConsent: true,
        }),
        checkState: async () => ({
          enabled: true,
          deviceCount: 1,
          localConsent: true,
        }),
        enable: async () => ({
          enabled: true,
          deviceCount: 1,
          localConsent: true,
        }),
        replaceToken: async () => {
          throw new Error("relay unavailable");
        },
        revoke: async () => ({
          enabled: false,
          deviceCount: 0,
          localConsent: false,
        }),
      },
      tokenStore,
    });
    document.body.append(app);

    await showSettings(app);
    await waitForText(app, "Signed in as ada");
    const form = app.shadowRoot?.querySelector<HTMLFormElement>(".auth-form");
    const tokenInput =
      form?.querySelector<HTMLInputElement>("#api-token");
    if (!form || !tokenInput) throw new Error("The account form is unavailable.");
    tokenInput.value = "new-token";
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

    await waitForText(app, "relay unavailable");
    expect(app.shadowRoot?.textContent).toContain("Signed in as ada");
    await expect(tokenStore.getToken()).resolves.toBe("old-token");
  });

  it("refreshes shared enrollment state and revokes access from this device", async () => {
    const tokenStore = createBrowserTokenStore({
      databaseName: `40c3-push-revoke-${crypto.randomUUID()}`,
    });
    await tokenStore.saveToken("participant-token");
    let remoteState = {
      enabled: false,
      deviceCount: 0,
      localConsent: false,
    };
    const revokedTokens: string[] = [];
    const checkedTokens: string[] = [];
    const app = document.createElement("messenger-app");
    Object.assign(app, {
      authenticator: {
        authenticate: async () => ({
          username: "ada",
          canReadMessages: false,
          canSend: false,
        }),
      },
      pushAccessClient: {
        hasLocalConsent: async () => remoteState.localConsent,
        getState: async () => remoteState,
        checkState: async (token: string) => {
          checkedTokens.push(token);
          remoteState = { ...remoteState, localConsent: true };
          return remoteState;
        },
        enable: async () => ({
          enabled: true,
          deviceCount: 1,
          localConsent: true,
        }),
        replaceToken: async () => remoteState,
        revoke: async (token: string) => {
          revokedTokens.push(token);
          remoteState = {
            enabled: false,
            deviceCount: 0,
            localConsent: false,
          };
          return remoteState;
        },
      },
      tokenStore,
    });
    document.body.append(app);

    await showSettings(app);
    await waitForText(app, "Signed in as ada");
    await waitForText(app, "Push notifications");
    const checkButton = app.shadowRoot?.querySelector<HTMLButtonElement>(
      'button[aria-label="Check shared push access"]',
    );
    expect(checkButton).not.toBeNull();
    checkButton?.click();
    await Promise.resolve();
    expect(checkedTokens).toEqual(["participant-token"]);
    await waitForText(app, "Push notifications are off.");

    remoteState = { enabled: true, deviceCount: 2, localConsent: true };
    window.dispatchEvent(new Event("focus"));
    await waitForText(app, "Push notifications are enabled on 2 devices.");

    const revokeButton = app.shadowRoot?.querySelector<HTMLButtonElement>(
      'button[aria-label="Turn off push notifications"]',
    );
    expect(revokeButton).not.toBeNull();
    revokeButton?.click();
    await waitForText(app, "Push notifications are off.");
    expect(revokedTokens).toEqual(["participant-token"]);
  });
});

async function showSettings(app: HTMLElement): Promise<void> {
  const component = app as HTMLElement & { updateComplete: Promise<unknown> };
  await component.updateComplete;
  const button = app.shadowRoot?.querySelector<HTMLButtonElement>(
    'nav[aria-label="Primary"] button[aria-label="Settings"]',
  );
  if (!button) throw new Error("Settings navigation is unavailable.");
  button.click();
  await component.updateComplete;
}

describe("browser push enrollment", () => {
  it("persists local consent without storing the API token", async () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        values.set(key, value);
      },
      removeItem: (key: string) => {
        values.delete(key);
      },
    };
    const firstStore = createBrowserPushConsentStore(storage);

    await expect(firstStore.has("participant-token")).resolves.toBe(false);
    await firstStore.grant("participant-token");
    expect([...values.values()].join(" ")).not.toContain("participant-token");

    const afterReload = createBrowserPushConsentStore(storage);
    await expect(afterReload.has("participant-token")).resolves.toBe(true);
    await afterReload.replace("participant-token", "replacement-token");
    await expect(afterReload.has("participant-token")).resolves.toBe(false);
    await expect(afterReload.has("replacement-token")).resolves.toBe(true);
    expect([...values.values()].join(" ")).not.toContain("replacement-token");
    await afterReload.clear("replacement-token");
    await expect(afterReload.has("replacement-token")).resolves.toBe(false);
  });

  it("records local consent after moving existing shared access", async () => {
    let consentedToken: string | null = null;
    const client = createBrowserPushAccessClient({
      api: {
        getConfig: async () => ({ vapidPublicKey: "unused" }),
        getState: async () => ({ enabled: false, deviceCount: 0 }),
        register: async () => ({ enabled: true, deviceCount: 2 }),
        revoke: async () => ({ enabled: false, deviceCount: 0 }),
      },
      consentStore: {
        has: async (token) => consentedToken === token,
        grant: async (token) => {
          consentedToken = token;
        },
        clear: async (token) => {
          if (consentedToken === token) consentedToken = null;
        },
        replace: async (previousToken, token) => {
          if (consentedToken !== previousToken) {
            throw new Error("Local push consent is unavailable for this token.");
          }
          consentedToken = token;
        },
      },
    });

    await expect(
      client.replaceToken("old-token", "new-token"),
    ).resolves.toEqual({
      enabled: true,
      deviceCount: 2,
      localConsent: true,
    });
    await expect(client.hasLocalConsent("new-token")).resolves.toBe(true);
  });

  it("does not grant local consent when no shared access was moved", async () => {
    const client = createBrowserPushAccessClient({
      api: {
        getConfig: async () => ({ vapidPublicKey: "unused" }),
        getState: async () => ({ enabled: false, deviceCount: 0 }),
        register: async () => ({ enabled: false, deviceCount: 0 }),
        revoke: async () => ({ enabled: false, deviceCount: 0 }),
      },
      consentStore: {
        has: async () => false,
        grant: async () => {
          throw new Error("Consent should not be granted.");
        },
        clear: async () => {},
        replace: async () => {
          throw new Error("Consent should not be replaced.");
        },
      },
    });

    await expect(
      client.replaceToken("old-token", "new-token"),
    ).resolves.toEqual({
      enabled: false,
      deviceCount: 0,
      localConsent: false,
    });
  });

  it("does not send a token to the relay before local consent", async () => {
    const events: string[] = [];
    let consented = false;
    const client = createBrowserPushAccessClient({
      api: createBrowserPushAccessApi(async (input) => {
        events.push(String(input));
        return Response.json({ enabled: true, deviceCount: 2 });
      }),
      consentStore: {
        has: async () => consented,
        grant: async () => {
          consented = true;
          events.push("consent");
        },
        clear: async () => {
          consented = false;
        },
        replace: async () => {
          consented = true;
        },
      },
    });

    await expect(client.getState("participant-token")).resolves.toEqual({
      enabled: false,
      deviceCount: 0,
      localConsent: false,
    });
    expect(events).toEqual([]);

    await expect(client.checkState("participant-token")).resolves.toEqual({
      enabled: true,
      deviceCount: 2,
      localConsent: true,
    });
    expect(events).toEqual(["/api/push-access", "consent"]);
  });

  it("requests notification permission only when enrollment is invoked", async () => {
    const events: string[] = [];
    let permission: NotificationPermission = "default";
    let registrationInit: RequestInit | undefined;
    const pushSubscription = {
      endpoint: "https://push.example.test/device-1",
      keys: { p256dh: "AQIDBA", auth: "BQYHCA" },
    };
    const publicPoint = new Uint8Array(65);
    publicPoint[0] = 4;
    const vapidPublicKey = btoa(String.fromCharCode(...publicPoint));
    const client = createBrowserPushAccessClient({
      api: createBrowserPushAccessApi(async (input, init) => {
        const url = new URL(String(input), "https://relay.example.test");
        const method = init?.method ?? "GET";
        events.push(`${method} ${url.pathname}`);
        if (url.pathname === "/api/push-config") {
          return Response.json({ vapidPublicKey });
        }
        if (method === "PUT") {
          registrationInit = init;
          return Response.json({ enabled: true, deviceCount: 1 });
        }
        return Response.json({ enabled: false, deviceCount: 0 });
      }),
      consentStore: {
        has: async () => false,
        grant: async () => {
          events.push("consent");
        },
        clear: async () => {},
        replace: async () => {},
      },
      notification: {
        get permission() {
          return permission;
        },
        requestPermission: async () => {
          events.push("permission");
          permission = "granted";
          return permission;
        },
      },
      serviceWorker: {
        ready: Promise.resolve({
          pushManager: {
            getSubscription: async () => {
              events.push("getSubscription");
              return null;
            },
            subscribe: async () => {
              events.push("subscribe");
              return { endpoint: pushSubscription.endpoint, toJSON: () => pushSubscription };
            },
          },
        }),
      },
    });

    expect(events).toEqual([]);
    await expect(client.getState("participant-token")).resolves.toEqual({
      enabled: false,
      deviceCount: 0,
      localConsent: false,
    });
    expect(events).toEqual([]);
    expect(permission).toBe("default");

    await expect(client.enable("participant-token")).resolves.toEqual({
      enabled: true,
      deviceCount: 1,
      localConsent: true,
    });
    expect(events).toEqual([
      "permission",
      "consent",
      "GET /api/push-config",
      "getSubscription",
      "subscribe",
      "PUT /api/push-access",
    ]);
    expect(registrationInit?.headers).toEqual({
      Authorization: "Bearer participant-token",
      "Content-Type": "application/json",
    });
    expect(JSON.parse(String(registrationInit?.body))).toEqual({
      subscription: pushSubscription,
    });
  });
});

async function waitForText(
  app: HTMLElement,
  text: string,
  timeoutMs = 1000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await (app as HTMLElement & { updateComplete?: Promise<unknown> })
      .updateComplete;
    if (app.shadowRoot?.textContent?.includes(text)) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error(
    `Timed out waiting for "${text}". Visible text: ${app.shadowRoot?.textContent}`,
  );
}

async function waitForStoredToken(
  tokenStore: Pick<ReturnType<typeof createBrowserTokenStore>, "getToken">,
  expected: string,
): Promise<void> {
  const deadline = Date.now() + 1000;
  while (Date.now() < deadline) {
    if ((await tokenStore.getToken()) === expected) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error(`Timed out waiting for token store to save "${expected}".`);
}
