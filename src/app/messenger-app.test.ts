import { afterEach, describe, expect, it } from "bun:test";
import { createC3Authenticator } from "../c3/c3-auth";
import { createC3MessageClient } from "../c3/c3-messages";
import { createC3Transport } from "../c3/c3-transport";
import "./messenger-app";
import {
  emptyMessageListResponse,
  forbiddenMessageResponse,
  requestUrlFromInput,
  unprocessableMessageReadResponse,
} from "../test-support/test-helpers";
import { createBrowserMessageStore } from "../storage/message-store";
import { createBrowserOutboxStore } from "../storage/outbox-store";
import { createBrowserDraftStore } from "../storage/draft-store";
import { createBrowserTokenStore } from "../storage/token-store";
import {
  createBrowserPushNotificationPreferencesStore,
} from "../storage/push-notification-preferences";
import { createBrowserThemePreferenceStore } from "../storage/theme-preference";

describe("40C3 Messenger shell", () => {
  afterEach(() => {
    document.body.replaceChildren();
    window.localStorage.clear();
    document.documentElement.removeAttribute("data-theme");
    window.history.replaceState({}, "", "/");
    setNavigatorOnline(true);
  });

  it("lets a participant choose a color theme and restores the latest choice after reloads", async () => {
    const themePreferenceStore = createBrowserThemePreferenceStore({
      storage: window.localStorage,
    });
    const createApp = () => {
      const app = document.createElement("messenger-app");
      app.themePreferenceStore = themePreferenceStore;
      return app;
    };
    const app = createApp();
    document.body.append(app);

    await showView(app, "Settings");
    const themeSelect = await waitForSelector<HTMLSelectElement>(
      app,
      'select[aria-label="Color theme"]',
    );
    expect(themeSelect.value).toBe("system");
    expect(Array.from(themeSelect.options, (option) => option.value)).toEqual([
      "system",
      "light",
      "dark",
    ]);

    themeSelect.value = "dark";
    themeSelect.dispatchEvent(new Event("change", { bubbles: true }));
    await waitForSelectValue(app, 'select[aria-label="Color theme"]', "dark");
    app.remove();

    const reloadedApp = createApp();
    document.body.append(reloadedApp);
    await showView(reloadedApp, "Settings");
    const reloadedSelect = await waitForSelectValue(
      reloadedApp,
      'select[aria-label="Color theme"]',
      "dark",
    );
    reloadedSelect.value = "light";
    reloadedSelect.dispatchEvent(new Event("change", { bubbles: true }));
    await waitForSelectValue(
      reloadedApp,
      'select[aria-label="Color theme"]',
      "light",
    );
    reloadedApp.remove();

    const updatedApp = createApp();
    document.body.append(updatedApp);
    await showView(updatedApp, "Settings");
    await waitForSelectValue(
      updatedApp,
      'select[aria-label="Color theme"]',
      "light",
    );
  });

  it("offers a safe reload when an app update is ready", async () => {
    const app = document.createElement("messenger-app");
    let applyCount = 0;
    let finishDraftSave: (() => void) | undefined;
    let notifyDraftSaveStarted: (() => void) | undefined;
    let restoreDraft:
      | ((draft: { recipient: string; body: string }) => void)
      | undefined;
    let savedDraft: { recipient: string; body: string } | undefined;
    let updateApplied: (() => void) | undefined;
    const restoredDraft = new Promise<{ recipient: string; body: string }>(
      (resolve) => {
        restoreDraft = resolve;
      },
    );
    const updateCompleted = new Promise<void>((resolve) => {
      updateApplied = resolve;
    });
    const draftSaveStarted = new Promise<void>((resolve) => {
      notifyDraftSaveStarted = resolve;
    });
    app.draftStore = {
      load: () => restoredDraft,
      save: async (draft) => {
        savedDraft = draft;
        notifyDraftSaveStarted?.();
        await new Promise<void>((resolve) => {
          finishDraftSave = resolve;
        });
      },
      clear: async () => {},
    };
    app.pwaUpdateAvailable = true;
    app.onApplyPwaUpdate = () => {
      applyCount += 1;
      updateApplied?.();
    };
    document.body.append(app);
    await waitForSelector(app, ".toast");

    const root = app.shadowRoot;
    expect(root?.querySelector("p[role='status']")).toBeNull();
    expect(root?.querySelector(".pwa-message")).toBeNull();
    expect(root?.querySelector(".toast")).not.toBeNull();
    expect(
      root?.querySelector('button[aria-label="Update Now"]'),
    ).toBeNull();

    await showView(app, "Settings");
    expect(root?.querySelector("p[role='status']")).toBeNull();
    const updateButton = root?.querySelector<HTMLButtonElement>(
      'button[aria-label="Update Now"]',
    );
    expect(updateButton).not.toBeNull();
    expect(updateButton?.textContent?.trim()).toBe("Update Now");
    expect(applyCount).toBe(0);
    updateButton?.click();
    restoreDraft?.({ recipient: "lin", body: "A saved draft" });
    await draftSaveStarted;
    expect(applyCount).toBe(0);
    expect(savedDraft).toEqual({ recipient: "lin", body: "A saved draft" });
    finishDraftSave?.();
    await updateCompleted;

    expect(applyCount).toBe(1);
  });

  it("provides semantic Contacts navigation and a skip link", async () => {
    const app = document.createElement("messenger-app");
    document.body.append(app);
    await app.updateComplete;

    const root = app.shadowRoot;
    const main = root?.querySelector("main");

    const header = root?.querySelector("header");
    expect(header).not.toBeNull();
    const componentStyles = Array.from(root?.querySelectorAll("style") ?? [])
      .map((style) => style.textContent ?? "")
      .join("\n");
    expect(componentStyles).toMatch(
      /(?:^|\n)\s*header\s*\{[^}]*position:\s*sticky/s,
    );
    const refresh = root?.querySelector<HTMLButtonElement>(
      'button[aria-label="Refresh messages"]',
    );
    expect(refresh).toBeNull();
    expect(root?.querySelector('nav[aria-label="Primary"]')).not.toBeNull();
    expect(main?.id).toBe("main-content");
    expect(main?.querySelector("h1")?.textContent?.trim()).toBe("Contacts");
    expect(root?.querySelector('a[href="#main-content"]')?.textContent?.trim()).toBe(
      "Skip to content",
    );
  });

  it("shows the 40C3 logo in the app header", async () => {
    const app = document.createElement("messenger-app");
    document.body.append(app);
    await app.updateComplete;

    const brand = app.shadowRoot?.querySelector<HTMLAnchorElement>(".brand");
    const logo = brand?.querySelector<HTMLImageElement>("img");
    expect(logo).not.toBeNull();
    expect(logo?.getAttribute("src")).toBe("/40c3-logo.svg");
    expect(logo?.getAttribute("alt")).toBe("");
    expect(brand?.getAttribute("aria-label")).toBe("40C3 Messenger");
    expect(brand?.querySelector("span")?.textContent).toBe("Messenger");
  });

  it("uses square corners throughout the interface", async () => {
    const app = document.createElement("messenger-app");
    document.body.append(app);
    await app.updateComplete;

    const componentStyles = Array.from(
      app.shadowRoot?.querySelectorAll("style") ?? [],
    )
      .map((style) => style.textContent ?? "")
      .join("\n");
    const borderRadii = Array.from(
      componentStyles.matchAll(/border-radius:\s*([^;]+);/g),
      (match) => match[1].trim(),
    );
    expect(borderRadii.length).toBeGreaterThan(0);
    expect(borderRadii.every((radius) => radius === "0")).toBe(true);
  });

  it("shows app capability status in a Debug section at the bottom of Settings", async () => {
    const app = document.createElement("messenger-app");
    document.body.append(app);
    await app.updateComplete;

    const root = app.shadowRoot;
    expect(root?.querySelector(".pwa-status")).toBeNull();

    await showView(app, "Settings");

    const componentStyles = Array.from(root?.querySelectorAll("style") ?? [])
      .map((style) => style.textContent ?? "")
      .join("\n");
    expect(componentStyles).toMatch(
      /\.settings-grid\s*\{[^}]*gap:\s*1\.25rem/s,
    );
    expect(componentStyles).toMatch(
      /\.settings-grid\s*>\s*section\s*\{[^}]*gap:\s*0\.75rem/s,
    );
    const debugSection = root?.querySelector(
      ".settings-grid > section:last-child",
    );
    expect(debugSection?.querySelector("h2")?.textContent?.trim()).toBe(
      "Debug",
    );
    expect(debugSection?.classList.contains("pwa-status")).toBe(true);
    expect(debugSection?.textContent).toContain("App mode:");
  });

  it("waits for saved account validation before allowing data clearing", async () => {
    const tokenStore = createBrowserTokenStore({
      databaseName: `40c3-messenger-clear-init-${crypto.randomUUID()}`,
    });
    await tokenStore.saveToken("participant-token");

    let finishAuthentication:
      | ((result: {
          username: string;
          canReadMessages: boolean;
          canSend: boolean;
        }) => void)
      | undefined;
    let notifyAuthenticationStarted: (() => void) | undefined;
    const authenticationStarted = new Promise<void>((resolve) => {
      notifyAuthenticationStarted = resolve;
    });
    const authenticationPending = new Promise<{
      username: string;
      canReadMessages: boolean;
      canSend: boolean;
    }>((resolve) => {
      finishAuthentication = resolve;
    });
    const app = document.createElement("messenger-app");
    app.authenticator = {
      authenticate: async () => {
        notifyAuthenticationStarted?.();
        return authenticationPending;
      },
    };
    app.tokenStore = tokenStore;
    document.body.append(app);
    await authenticationStarted;
    await showView(app, "Settings");

    const clearButton = app.shadowRoot?.querySelector<HTMLButtonElement>(
      'button[aria-label="Clear local data and revoke relay access"]',
    );
    expect(clearButton?.disabled).toBe(true);

    finishAuthentication?.({
      username: "ada",
      canReadMessages: false,
      canSend: false,
    });
    await waitForText(app, "Signed in as ada");

    expect(
      app.shadowRoot?.querySelector<HTMLButtonElement>(
        'button[aria-label="Clear local data and revoke relay access"]',
      )?.disabled,
    ).toBe(false);
  });

  it("allows local clearing when no account token is saved", async () => {
    const app = document.createElement("messenger-app");
    app.authenticator = {
      authenticate: async () => ({
        username: "ada",
        canReadMessages: false,
        canSend: false,
      }),
    };
    app.tokenStore = createBrowserTokenStore({
      databaseName: `40c3-messenger-clear-empty-${crypto.randomUUID()}`,
    });
    document.body.append(app);
    await showView(app, "Settings");
    let clearButtonDisabled = true;
    const deadline = Date.now() + 1_000;
    while (clearButtonDisabled && Date.now() < deadline) {
      await app.updateComplete;
      clearButtonDisabled =
        app.shadowRoot?.querySelector<HTMLButtonElement>(
          'button[aria-label="Clear local data and revoke relay access"]',
        )?.disabled ?? true;
      if (clearButtonDisabled) {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
    }

    expect(clearButtonDisabled).toBe(false);
  });

  it("does not clear data while a conversation read update is pending", async () => {
    const databaseName = `40c3-messenger-clear-read-${crypto.randomUUID()}`;
    const tokenStore = createBrowserTokenStore({
      databaseName: `${databaseName}-tokens`,
    });
    const messageStore = createBrowserMessageStore({
      databaseName: `${databaseName}-messages`,
    });
    await tokenStore.saveToken("participant-token");
    await messageStore.save({
      messages: [
        {
          ...createMessage(
            "unread-message",
            "lin",
            "ada",
            "2026-12-22T05:00:00Z",
            "Unread",
            "Mark me read",
          ),
          direction: "received",
        },
      ],
      username: "ada",
      nicknames: {},
      page: 1,
      pageSize: 25,
      total: 1,
    });

    let finishReadUpdate: ((updatedCount: number) => void) | undefined;
    let notifyReadUpdateStarted: (() => void) | undefined;
    const readUpdateStarted = new Promise<void>((resolve) => {
      notifyReadUpdateStarted = resolve;
    });
    const readUpdatePending = new Promise<number>((resolve) => {
      finishReadUpdate = resolve;
    });
    const app = document.createElement("messenger-app");
    Object.assign(app, {
      authenticator: {
        authenticate: async () => ({
          username: "ada",
          canReadMessages: false,
          canSend: false,
        }),
      },
      tokenStore,
      messageStore,
      messageClient: {
        markMessagesRead: async () => {
          notifyReadUpdateStarted?.();
          return readUpdatePending;
        },
      },
    });
    setNavigatorOnline(false);
    document.body.append(app);
    await showView(app, "Settings");
    await waitForText(app, "Signed in as ada");

    await showView(app, "Contacts");
    const openButton = app.shadowRoot?.querySelector<HTMLButtonElement>(
      'button[aria-label="Open conversation with lin"]',
    );
    expect(openButton).not.toBeNull();
    openButton?.click();
    await readUpdateStarted;

    await showView(app, "Settings");
    const clearButton = app.shadowRoot?.querySelector<HTMLButtonElement>(
      'button[aria-label="Clear local data and revoke relay access"]',
    );
    expect(clearButton?.disabled).toBe(true);

    finishReadUpdate?.(1);
    const deadline = Date.now() + 1_000;
    while (clearButton?.disabled && Date.now() < deadline) {
      await app.updateComplete;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(clearButton?.disabled).toBe(false);
  });

  it("keeps local data until relay access is revoked, then clears messaging data", async () => {
    const databaseName = `40c3-messenger-clear-data-${crypto.randomUUID()}`;
    const tokenStore = createBrowserTokenStore({
      databaseName: `${databaseName}-tokens`,
    });
    const messageStore = createBrowserMessageStore({
      databaseName: `${databaseName}-messages`,
    });
    const outboxStore = createBrowserOutboxStore({
      databaseName: `${databaseName}-outbox`,
    });
    const draftStore = createBrowserDraftStore({
      databaseName: `${databaseName}-drafts`,
    });
    const preferences = createBrowserPushNotificationPreferencesStore({
      databaseName: `${databaseName}-notifications`,
    });
    await tokenStore.saveToken("participant-token");
    await messageStore.save({
      messages: [
        {
          ...createMessage(
            "saved-message",
            "lin",
            "ada",
            "2026-12-22T05:00:00Z",
            "Saved",
            "Private history",
          ),
          direction: "received",
        },
      ],
      username: "ada",
      nicknames: { lin: "Lin" },
      page: 1,
      pageSize: 25,
      total: 1,
    });
    await outboxStore.enqueue({
      id: "queued-message",
      senderUsername: "ada",
      recipientUsername: "lin",
      body: "Waiting to send",
      createdAt: "2026-12-22T05:00:00Z",
      status: "queued",
      nextAttemptAt: null,
      attemptId: null,
      error: null,
    });
    await draftStore.save({ recipient: "lin", body: "Draft text" });
    await preferences.setPreviewsEnabled(true);
    await preferences.saveMessageCursor("ada", {
      timestamp: Date.parse("2026-12-22T05:00:00Z"),
      messageIds: ["saved-message"],
    });

    let finishRevocation: (() => void) | undefined;
    let notifyRevocationStarted: (() => void) | undefined;
    const revocationStarted = new Promise<void>((resolve) => {
      notifyRevocationStarted = resolve;
    });
    const revocationPending = new Promise<void>((resolve) => {
      finishRevocation = resolve;
    });
    const revokedTokens: string[] = [];
    const app = document.createElement("messenger-app");
    Object.assign(app, {
      authenticator: {
        authenticate: async () => ({
          username: "ada",
          canReadMessages: false,
          canSend: false,
        }),
      },
      messageStore,
      draftStore,
      tokenStore,
      notificationPreferencesStore: preferences,
      pushAccessClient: {
        hasLocalConsent: async () => false,
        getState: async () => ({
          enabled: true,
          deviceCount: 1,
          localConsent: false,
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
        replaceToken: async () => ({
          enabled: true,
          deviceCount: 1,
          localConsent: true,
        }),
        revoke: async (token: string) => {
          revokedTokens.push(token);
          notifyRevocationStarted?.();
          await revocationPending;
          return { enabled: false, deviceCount: 0, localConsent: false };
        },
      },
    });
    const originalConfirm = window.confirm;
    window.confirm = () => true;

    try {
      document.body.append(app);
      await showView(app, "Settings");
      await waitForText(app, "Signed in as ada");
      Object.assign(app, { outboxStore });

      const clearButton = app.shadowRoot?.querySelector<HTMLButtonElement>(
        'button[aria-label="Clear local data and revoke relay access"]',
      );
      expect(clearButton).not.toBeNull();
      if (!clearButton) return;

      clearButton.click();
      await revocationStarted;

      expect(revokedTokens).toEqual(["participant-token"]);
      await expect(tokenStore.getToken()).resolves.toBe("participant-token");
      await expect(messageStore.load()).resolves.toMatchObject({
        messages: [{ id: "saved-message" }],
        nicknames: { lin: "Lin" },
      });
      await expect(outboxStore.list()).resolves.toHaveLength(1);
      await expect(draftStore.load()).resolves.toEqual({
        recipient: "lin",
        body: "Draft text",
      });
      await expect(preferences.getPreviewsEnabled()).resolves.toBe(true);

      finishRevocation?.();
      await waitForText(app, "Local messaging data and relay access were cleared.");

      await expect(tokenStore.getToken()).resolves.toBeNull();
      await expect(messageStore.load()).resolves.toMatchObject({
        messages: [],
        nicknames: {},
      });
      await expect(outboxStore.list()).resolves.toEqual([]);
      await expect(draftStore.load()).resolves.toEqual({
        recipient: "",
        body: "",
      });
      await expect(preferences.getPreviewsEnabled()).resolves.toBe(false);
      await expect(preferences.getMessageCursor("ada")).resolves.toBeNull();
    } finally {
      window.confirm = originalConfirm;
    }
  });

  it("preserves local data after failed or offline relay revocation", async () => {
    const originalConfirm = window.confirm;
    window.confirm = () => true;

    try {
      for (const failure of [
        { message: "The relay request failed (HTTP 503)." },
        { message: "Failed to fetch" },
        {
          message: "The relay still has active subscriptions.",
          response: {
            enabled: true,
            deviceCount: 1,
            localConsent: false,
          },
        },
      ]) {
        const databaseName = `40c3-messenger-clear-failure-${crypto.randomUUID()}`;
        const tokenStore = createBrowserTokenStore({
          databaseName: `${databaseName}-tokens`,
        });
        const messageStore = createBrowserMessageStore({
          databaseName: `${databaseName}-messages`,
        });
        const outboxStore = createBrowserOutboxStore({
          databaseName: `${databaseName}-outbox`,
        });
        const draftStore = createBrowserDraftStore({
          databaseName: `${databaseName}-drafts`,
        });
        const preferences = createBrowserPushNotificationPreferencesStore({
          databaseName: `${databaseName}-notifications`,
        });
        await tokenStore.saveToken("participant-token");
        await messageStore.save({
          messages: [
            {
              ...createMessage(
                "saved-message",
                "lin",
                "ada",
                "2026-12-22T05:00:00Z",
                "Saved",
                "Private history",
              ),
              direction: "received",
            },
          ],
          username: "ada",
          nicknames: { lin: "Lin" },
          page: 1,
          pageSize: 25,
          total: 1,
        });
        await outboxStore.enqueue({
          id: "queued-message",
          senderUsername: "ada",
          recipientUsername: "lin",
          body: "Waiting to send",
          createdAt: "2026-12-22T05:00:00Z",
          status: "queued",
          nextAttemptAt: null,
          attemptId: null,
          error: null,
        });
        await draftStore.save({ recipient: "lin", body: "Draft text" });
        await preferences.setPreviewsEnabled(true);
        await preferences.saveMessageCursor("ada", {
          timestamp: Date.parse("2026-12-22T05:00:00Z"),
          messageIds: ["saved-message"],
        });

        const app = document.createElement("messenger-app");
        Object.assign(app, {
          authenticator: {
            authenticate: async () => ({
              username: "ada",
              canReadMessages: false,
              canSend: false,
            }),
          },
          messageStore,
          draftStore,
          tokenStore,
          notificationPreferencesStore: preferences,
          pushAccessClient: {
            hasLocalConsent: async () => false,
            getState: async () => ({
              enabled: true,
              deviceCount: 1,
              localConsent: false,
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
            replaceToken: async () => ({
              enabled: true,
              deviceCount: 1,
              localConsent: true,
            }),
            revoke: async () => {
              if (failure.response) return failure.response;
              throw new Error(failure.message);
            },
          },
        });
        document.body.append(app);
        await showView(app, "Settings");
        await waitForText(app, "Signed in as ada");
        Object.assign(app, { outboxStore });

        const clearButton = app.shadowRoot?.querySelector<HTMLButtonElement>(
          'button[aria-label="Clear local data and revoke relay access"]',
        );
        expect(clearButton).not.toBeNull();
        if (!clearButton) return;
        clearButton.click();
        await waitForText(
          app,
          `Local messaging data was not cleared because relay access could not be removed: ${failure.message}`,
        );

        await expect(tokenStore.getToken()).resolves.toBe("participant-token");
        await expect(messageStore.load()).resolves.toMatchObject({
          messages: [{ id: "saved-message" }],
          nicknames: { lin: "Lin" },
        });
        await expect(outboxStore.list()).resolves.toMatchObject([
          { id: "queued-message", body: "Waiting to send" },
        ]);
        await expect(draftStore.load()).resolves.toEqual({
          recipient: "lin",
          body: "Draft text",
        });
        await expect(preferences.getPreviewsEnabled()).resolves.toBe(true);
        await expect(preferences.getMessageCursor("ada")).resolves.toEqual({
          timestamp: Date.parse("2026-12-22T05:00:00Z"),
          messageIds: ["saved-message"],
        });
        app.remove();
      }
    } finally {
      window.confirm = originalConfirm;
    }
  });

  it("lets a participant enable previews and persists the setting across reloads", async () => {
    const databaseName = `40c3-messenger-preview-setting-test-${crypto.randomUUID()}`;
    const tokenStore = createBrowserTokenStore({ databaseName });
    await tokenStore.saveToken("participant-token");
    const preferences = createBrowserPushNotificationPreferencesStore({
      databaseName: `${databaseName}-notifications`,
    });
    const historicalMessageId = "1b7f96c3-d742-4706-873a-e67a473f179f";
    const historicalMessage = {
      id: historicalMessageId,
      timestamp: "2026-12-22T05:00:00Z",
      subject: "Earlier message",
      body: "Already unread before previews are enabled",
      sender: { username: "lin" },
      recipient: { username: "ada" },
      read: false,
    };
    const transport = createC3Transport({
      baseUrl: "https://api.c3.test/",
      fetchImpl: async (input, init) => {
        const url = requestUrlFromInput(input);
        if (url.pathname.endsWith("/auth/me/")) {
          return Response.json({ data: { user: { username: "ada" } } });
        }
        if (init?.method === "OPTIONS") {
          return Response.json({
            methods: ["GET", "POST", "OPTIONS"],
            can_send: true,
          });
        }
        if (url.pathname.endsWith("/messages/") && url.searchParams.get("pageSize") === "1") {
          return emptyMessageListResponse();
        }
        if (url.pathname.endsWith("/messages/") && url.searchParams.has("read")) {
          return Response.json({
            data: [historicalMessage],
            pagination: { page_size: 100, page: 1, total: 1 },
          });
        }
        if (url.pathname.endsWith("/messages/")) {
          return Response.json({
            data: [historicalMessage],
            pagination: { page_size: 25, page: 1, total: 1 },
          });
        }
        return Response.json({
          methods: ["GET", "POST", "OPTIONS"],
          can_send: true,
        });
      },
    });
    const createApp = () => {
      const app = document.createElement("messenger-app");
      app.authenticator = createC3Authenticator(transport);
      app.messageClient = createC3MessageClient(transport);
      app.tokenStore = createBrowserTokenStore({ databaseName });
      app.notificationPreferencesStore =
        createBrowserPushNotificationPreferencesStore({
          databaseName: `${databaseName}-notifications`,
        });
      return app;
    };
    const app = createApp();
    document.body.append(app);

    await showView(app, "Settings");
    await waitForText(app, "Sending: Available");
    const checkbox = app.shadowRoot?.querySelector<HTMLInputElement>(
      'input[aria-label="Show message previews in notifications"]',
    );
    expect(checkbox?.checked).toBe(false);
    if (!checkbox) return;

    checkbox.checked = true;
    checkbox.dispatchEvent(new Event("change", { bubbles: true }));
    await waitForText(app, "Message previews are enabled.");
    expect(app.shadowRoot?.querySelector("p[role='status']")).toBeNull();
    expect(
      Array.from(
        app.shadowRoot?.querySelectorAll<HTMLElement>(".toast") ?? [],
      ).some((toast) =>
        toast.textContent?.includes("Message previews are enabled."),
      ),
    ).toBe(true);
    await expect(preferences.getPreviewsEnabled()).resolves.toBe(true);
    await expect(preferences.getMessageCursor("lin")).resolves.toEqual({
      timestamp: Date.parse(historicalMessage.timestamp),
      messageIds: [historicalMessageId],
    });
    app.remove();

    const reloadedApp = createApp();
    document.body.append(reloadedApp);
    await showView(reloadedApp, "Settings");
    const reloadedCheckbox = await waitForCheckboxState(
      reloadedApp,
      'input[aria-label="Show message previews in notifications"]',
      true,
    );
    reloadedCheckbox.checked = false;
    reloadedCheckbox.dispatchEvent(new Event("change", { bubbles: true }));
    await waitForText(reloadedApp, "Message previews are disabled.");
    await expect(preferences.getPreviewsEnabled()).resolves.toBe(false);
  });

  it("keeps previews disabled when the initial unread baseline cannot be fetched", async () => {
    const databaseName = `40c3-messenger-preview-baseline-failure-${crypto.randomUUID()}`;
    const tokenStore = createBrowserTokenStore({ databaseName });
    await tokenStore.saveToken("participant-token");
    const preferences = createBrowserPushNotificationPreferencesStore({
      databaseName: `${databaseName}-notifications`,
    });
    const transport = createC3Transport({
      baseUrl: "https://api.c3.test/",
      fetchImpl: async (input, init) => {
        const url = requestUrlFromInput(input);
        if (url.pathname.endsWith("/auth/me/")) {
          return Response.json({ data: { user: { username: "ada" } } });
        }
        if (init?.method === "OPTIONS") {
          return Response.json({
            methods: ["GET", "POST", "OPTIONS"],
            can_send: true,
          });
        }
        if (url.searchParams.get("pageSize") === "1") {
          return emptyMessageListResponse();
        }
        if (url.searchParams.has("read")) {
          return Response.json({ error: "API unavailable." }, { status: 503 });
        }
        return emptyMessageListResponse(25);
      },
    });
    const app = document.createElement("messenger-app");
    app.authenticator = createC3Authenticator(transport);
    app.messageClient = createC3MessageClient(transport);
    app.tokenStore = tokenStore;
    app.notificationPreferencesStore = preferences;
    document.body.append(app);

    await showView(app, "Settings");
    await waitForText(app, "Sending: Available");
    const checkbox = app.shadowRoot?.querySelector<HTMLInputElement>(
      'input[aria-label="Show message previews in notifications"]',
    );
    expect(checkbox).not.toBeNull();
    if (!checkbox) return;
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event("change", { bubbles: true }));

    await waitForText(
      app,
      "Notification previews could not be enabled: Messages could not be loaded (HTTP 503).",
    );

    expect(checkbox.checked).toBe(false);
    await expect(preferences.getPreviewsEnabled()).resolves.toBe(false);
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

  it("formats recent and event-day timestamps in Contacts and Conversation", async () => {
    const now = new Date(2027, 0, 4, 12);
    const restoreSystemTime = freezeSystemTime(now.toISOString());
    try {
      const databaseName = `40c3-messenger-time-labels-${crypto.randomUUID()}`;
      const tokenStore = createBrowserTokenStore({ databaseName });
      await tokenStore.saveToken("participant-token");
      const messageStore = createBrowserMessageStore({
        databaseName: `${databaseName}-messages`,
      });
      const draftStore = createBrowserDraftStore({
        databaseName: `${databaseName}-drafts`,
      });
      const timestamp = (
        year: number,
        month: number,
        day: number,
        hour: number,
        minute = 0,
      ) => new Date(year, month, day, hour, minute).toISOString();
      const conversations = [
        {
          peer: "minutes",
          timestamp: timestamp(2027, 0, 4, 11, 55),
          expected: "5 minutes ago",
        },
        {
          peer: "hours",
          timestamp: timestamp(2027, 0, 4, 10),
          expected: "2 hours ago",
        },
        {
          peer: "exactly-twelve",
          timestamp: timestamp(2027, 0, 4, 0),
          expected: "12 hours ago",
        },
        {
          peer: "day-eight",
          timestamp: timestamp(2027, 0, 3, 23, 59),
          expected: "Day 8",
        },
        {
          peer: "day-one",
          timestamp: timestamp(2026, 11, 27, 12),
          expected: "Day 1",
        },
        {
          peer: "day-minus-one",
          timestamp: timestamp(2026, 11, 26, 12),
          expected: "Day -1",
        },
        {
          peer: "day-minus-four",
          timestamp: timestamp(2026, 11, 23, 12),
          expected: "Day -4",
        },
        {
          peer: "outside-event",
          timestamp: timestamp(2026, 11, 22, 12),
          expected: "2026",
        },
      ];
      const messages = conversations.map(({ peer, timestamp }) => ({
        ...createMessage(
          `time-label-${peer}`,
          peer,
          "ada",
          timestamp,
          "Message",
          `Message from ${peer}`,
        ),
        read: true,
      }));
      const transport = createC3Transport({
        baseUrl: "https://api.c3.test/",
        fetchImpl: async (input, init) => {
          const url = requestUrlFromInput(input);
          if (url.pathname.endsWith("/auth/me/")) {
            return Response.json({ data: { user: { username: "ada" } } });
          }
          if (init?.method === "OPTIONS") {
            return Response.json({
              methods: ["GET", "POST", "OPTIONS"],
              can_send: true,
            });
          }
          if (url.searchParams.get("pageSize") === "1") {
            return emptyMessageListResponse();
          }
          return Response.json({
            data: messages,
            pagination: { page_size: 25, page: 1, total: messages.length },
          });
        },
      });
      const app = document.createElement("messenger-app");
      app.authenticator = createC3Authenticator(transport);
      app.messageClient = createC3MessageClient(transport);
      app.messageStore = messageStore;
      app.draftStore = draftStore;
      app.tokenStore = tokenStore;
      document.body.append(app);

      await waitForText(app, "Message from day-minus-four");
      await waitForMessageLoadingToFinish(app);

      const root = app.shadowRoot;
      const timeLabel = (peer: string) =>
        root
          ?.querySelector<HTMLTimeElement>(
            `button[aria-label="Open conversation with ${peer}"] .conversation-time`,
          )
          ?.textContent?.trim();
      for (const { peer, expected } of conversations) {
        expect(timeLabel(peer)).toContain(expected);
      }

      root
        ?.querySelector<HTMLButtonElement>(
          'button[aria-label="Open conversation with day-minus-four"]',
        )
        ?.click();
      await waitForText(app, "Message from day-minus-four");
      expect(
        root
          ?.querySelector<HTMLTimeElement>(
            'ul[aria-label="Messages with day-minus-four"] time',
          )
          ?.textContent?.trim(),
      ).toBe("Day -4");
    } finally {
      restoreSystemTime();
    }
  });

  it("shows Contacts, Conversation, and Settings as separate views", async () => {
    const databaseName = `40c3-messenger-views-${crypto.randomUUID()}`;
    const tokenStore = createBrowserTokenStore({ databaseName });
    await tokenStore.saveToken("participant-token");
    const messageStore = createBrowserMessageStore({
      databaseName: `${databaseName}-messages`,
    });
    const draftStore = createBrowserDraftStore({
      databaseName: `${databaseName}-drafts`,
    });
    await draftStore.save({
      recipient: "lin",
      body: "A draft that survives view changes",
    });
    const transport = createC3Transport({
      baseUrl: "https://api.c3.test/",
      fetchImpl: async (input, init) => {
        const url = requestUrlFromInput(input);
        if (url.pathname.endsWith("/auth/me/")) {
          return Response.json({ data: { user: { username: "ada" } } });
        }
        if (init?.method === "OPTIONS") {
          return Response.json({
            methods: ["GET", "POST", "OPTIONS"],
            can_send: true,
          });
        }
        if (url.searchParams.get("pageSize") === "1") {
          return emptyMessageListResponse();
        }
        return Response.json({
          data: [
            {
              ...createMessage(
                "view-message",
                "ada",
                "lin",
                "2026-12-22T06:00:00Z",
                "A message from Lin",
                "Recent Lin preview",
              ),
              read: true,
            },
            createMessage(
              "view-unread-message",
              "lin",
              "ada",
              "2026-12-22T05:00:00Z",
              "Unread",
              "Unread preview",
            ),
          ],
          pagination: { page_size: 25, page: 1, total: 2 },
        });
      },
    });
    const app = document.createElement("messenger-app");
    app.authenticator = createC3Authenticator(transport);
    app.messageClient = createC3MessageClient(transport);
    app.messageStore = messageStore;
    app.draftStore = draftStore;
    app.tokenStore = tokenStore;
    document.body.append(app);

    await waitForText(app, "Recent Lin preview");

    const root = app.shadowRoot;
    const mainHeading = () => root?.querySelector("main h1")?.textContent?.trim();
    expect(mainHeading()).toBe("Contacts");
    expect(
      root?.querySelectorAll('nav[aria-label="Primary"] button'),
    ).toHaveLength(1);
    expect(
      root?.querySelector(
        'nav[aria-label="Primary"] button[aria-label="Settings"]',
      ),
    ).not.toBeNull();
    expect(
      root?.querySelector(
        'nav[aria-label="Primary"] button[aria-label="Settings"] svg[data-icon="icon-10"]',
      ),
    ).not.toBeNull();
    const settingsIconShapes = Array.from(
      root
        ?.querySelector(
          'nav[aria-label="Primary"] button[aria-label="Settings"] svg[data-icon="icon-10"]',
        )
        ?.querySelectorAll("path, polygon, rect, circle, line, polyline") ?? [],
    );
    expect(settingsIconShapes.length).toBeGreaterThan(0);
    expect(
      settingsIconShapes.every(
        (shape) => shape.namespaceURI === "http://www.w3.org/2000/svg",
      ),
    ).toBe(true);
    await waitForMessageLoadingToFinish(app);
    expect(notificationMessages(app)).not.toContain(
      "2 Messages synchronized.",
    );
    expect(notificationMessages(app)).not.toContain("Saved token validated.");
    expect(
      root?.querySelector('ul[aria-label="Recent Direct conversations"]'),
    ).not.toBeNull();
    expect(
      root
        ?.querySelector<HTMLTimeElement>(".conversation-time")
        ?.getAttribute("datetime"),
    ).toBe("2026-12-22T06:00:00Z");
    const contactRow = root?.querySelector<HTMLButtonElement>(
      'button[aria-label="Open conversation with lin"]',
    );
    expect(
      contactRow?.querySelector(".conversation-avatar")?.textContent?.trim(),
    ).toBe("L");
    expect(
      contactRow?.querySelector(".conversation-preview")?.textContent?.trim(),
    ).toBe("You: Recent Lin preview");
    expect(
      contactRow?.querySelector(".unread-indicator")?.getAttribute("aria-label"),
    ).toBe("1 unread message");
    expect(
      contactRow?.querySelector(
        '.unread-indicator svg[data-icon="star"]',
      ),
    ).not.toBeNull();
    expect(
      contactRow?.querySelector(".conversation-delivery")?.textContent?.trim(),
    ).toBe("Read");
    expect(
      contactRow
        ?.querySelector(".conversation-delivery")
        ?.getAttribute("aria-label"),
    ).toBe("Read");
    expect(
      contactRow?.querySelector(
        '.conversation-delivery svg[data-icon="diamond"]',
      ),
    ).not.toBeNull();
    expect(
      contactRow
        ?.querySelector(
          '.conversation-delivery svg[data-icon="diamond"] polygon',
        )
        ?.getAttribute("points"),
    ).toBe("27.05 0 54.1 27.05 27.05 54.1 0 27.05");
    const timeAndDelivery = contactRow?.querySelector(
      ".conversation-time-and-delivery",
    );
    expect(
      timeAndDelivery?.firstElementChild?.classList.contains("conversation-time"),
    ).toBe(true);
    expect(
      timeAndDelivery?.lastElementChild?.classList.contains(
        "conversation-delivery",
      ),
    ).toBe(true);
    expect(root?.querySelector("textarea[name='body']")).toBeNull();
    expect(root?.querySelector("#api-token")).toBeNull();

    root
      ?.querySelector<HTMLButtonElement>(
        'button[aria-label="Open conversation with lin"]',
      )
      ?.click();
    await waitForText(app, "A message from Lin");
    expect(mainHeading()).toBe("Conversation");
    expect(root?.activeElement).toBe(
      root?.querySelector('button[aria-label="Back to conversations"]'),
    );
    expect(
      root?.querySelector(
        'button[aria-label="Back to conversations"] svg[data-icon="arrow-left"]',
      ),
    ).not.toBeNull();
    expect(
      root?.querySelector('ul[aria-label="Messages with lin"]'),
    ).not.toBeNull();
    expect(
      root?.querySelector('ul[aria-label="Recent Direct conversations"]'),
    ).toBeNull();
    expect(
      root
        ?.querySelector<HTMLTimeElement>(
          'ul[aria-label="Messages with lin"] li:last-child time',
        )
        ?.getAttribute("datetime"),
    ).toBe("2026-12-22T06:00:00Z");
    expect(
      root?.querySelector<HTMLTextAreaElement>("textarea[name='body']")?.value,
    ).toBe("A draft that survives view changes");
    expect(
      root?.querySelector(
        'button[aria-label="Send message"] svg[data-icon="box-fairydust"]',
      ),
    ).not.toBeNull();
    expect(root?.querySelector("#composer-heading")).toBeNull();
    expect(
      root?.querySelector<HTMLInputElement>("#message-recipient")?.type,
    ).toBe("hidden");
    expect(root?.querySelector('label[for="message-body"]')).toBeNull();
    expect(
      root
        ?.querySelector<HTMLTextAreaElement>("#message-body")
        ?.getAttribute("placeholder"),
    ).toBe("Message");
    expect(
      root
        ?.querySelector(".message-form")
        ?.classList.contains("conversation-composer"),
    ).toBe(true);
    expect(root?.querySelector("#api-token")).toBeNull();

    const settingsButton = Array.from(
      root?.querySelectorAll<HTMLButtonElement>(
        'nav[aria-label="Primary"] button',
      ) ?? [],
    ).find((button) => button.textContent?.trim() === "Settings");
    expect(settingsButton).not.toBeUndefined();
    settingsButton?.click();
    await app.updateComplete;
    expect(mainHeading()).toBe("Settings");
    expect(settingsButton?.getAttribute("aria-current")).toBe("page");
    expect(
      settingsButton?.querySelector(
        'svg[data-icon="icon-10-selected"] polygon',
      )?.getAttribute("fill"),
    ).toBe("var(--40c3-white)");
    expect(
      root?.querySelector('section[aria-labelledby="push-settings-heading"]'),
    ).not.toBeNull();
    expect(
      root?.querySelector('ul[aria-label="Recent Direct conversations"]'),
    ).toBeNull();
    expect(root?.querySelector("textarea[name='body']")).toBeNull();

    window.history.back();
    await waitForText(app, "Conversation");
    expect(mainHeading()).toBe("Conversation");
    expect(
      root?.querySelector<HTMLTextAreaElement>("textarea[name='body']")?.value,
    ).toBe("A draft that survives view changes");
    await showView(app, "Settings");

    const settingsToggle = root?.querySelector<HTMLButtonElement>(
      'nav[aria-label="Primary"] button[aria-label="Settings"]',
    );
    settingsToggle?.click();
    await waitForMainHeadingNot(app, "Settings");
    expect(mainHeading()).toBe("Conversation");
    expect(settingsToggle?.getAttribute("aria-current")).toBe("false");
    root
      ?.querySelector<HTMLButtonElement>(
        'button[aria-label="Back to conversations"]',
      )
      ?.click();
    await waitForMainHeading(app, "Contacts");
    expect(mainHeading()).toBe("Contacts");
    expect(root?.querySelector("#api-token")).toBeNull();

    const search = root?.querySelector<HTMLInputElement>(
      'input[aria-label="Search Contacts"]',
    );
    expect(search).not.toBeNull();
    if (!search) return;
    search.value = "not-a-contact";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    await app.updateComplete;
    expect(
      root?.querySelector('ul[aria-label="Recent Direct conversations"]'),
    ).toBeNull();
    expect(root?.textContent).toContain("No Contacts match your search.");

    search.value = "recent";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    await app.updateComplete;
    expect(
      root?.querySelector('ul[aria-label="Recent Direct conversations"]'),
    ).not.toBeNull();

    root
      ?.querySelector<HTMLButtonElement>(
        'button[aria-label="Start a Direct conversation"]',
      )
      ?.click();
    await waitForSelector(app, '[role="dialog"][aria-modal="true"]');
    expect(root?.querySelector('[role="dialog"][aria-modal="true"]')).not.toBeNull();
    const newContactName = root?.querySelector<HTMLInputElement>(
      'input[name="contact_username"]',
    );
    const newContactForm = root?.querySelector<HTMLFormElement>(
      "form.new-chat-form",
    );
    expect(root?.activeElement).toBe(newContactName);
    expect(newContactName).not.toBeNull();
    expect(newContactForm).not.toBeNull();
    if (!newContactName || !newContactForm) return;
    newContactName.value = "new-contact";
    newContactForm.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
    await waitForText(app, "Conversation");
    expect(mainHeading()).toBe("Conversation");
    expect(
      root?.querySelector<HTMLInputElement>("#message-recipient")?.value,
    ).toBe("new-contact");
    expect(root?.activeElement).toBe(root?.querySelector("#message-body"));
    expect(
      root?.querySelector<HTMLTextAreaElement>("textarea[name='body']")?.value,
    ).toBe("A draft that survives view changes");
  });

  it("shows a queued outgoing Message in its Conversation", async () => {
    const databaseName = `40c3-messenger-thread-outbox-${crypto.randomUUID()}`;
    const tokenStore = createBrowserTokenStore({
      databaseName: `${databaseName}-tokens`,
    });
    const messageStore = createBrowserMessageStore({
      databaseName: `${databaseName}-messages`,
    });
    const outboxStore = createBrowserOutboxStore({
      databaseName: `${databaseName}-outbox`,
    });
    await tokenStore.saveToken("participant-token");
    await messageStore.save({
      messages: [
        {
          ...createMessage(
            "saved-thread-message",
            "ada",
            "lin",
            "2026-12-22T05:00:00Z",
            "Earlier",
            "Earlier Message",
          ),
          direction: "sent",
          read: false,
        },
        {
          ...createMessage(
            "read-thread-message",
            "ada",
            "lin",
            "2026-12-22T05:30:00Z",
            "Read",
            "Read Message",
          ),
          direction: "sent",
          read: true,
        },
      ],
      username: "ada",
      nicknames: {},
      page: 1,
      pageSize: 25,
      total: 1,
    });
    await outboxStore.enqueue({
      id: "queued-thread-message",
      senderUsername: "ada",
      recipientUsername: "lin",
      body: "Waiting for a connection",
      createdAt: "2026-12-22T06:00:00Z",
      status: "queued",
      nextAttemptAt: null,
      attemptId: null,
      error: null,
    });
    const transport = createC3Transport({
      baseUrl: "https://api.c3.test/",
      fetchImpl: async (input, init) => {
        const url = requestUrlFromInput(input);
        if (url.pathname.endsWith("/auth/me/")) {
          return Response.json({ data: { user: { username: "ada" } } });
        }
        if (init?.method === "OPTIONS") {
          return Response.json({
            methods: ["GET", "POST", "OPTIONS"],
            can_send: true,
          });
        }
        return emptyMessageListResponse();
      },
    });
    const app = document.createElement("messenger-app");
    app.authenticator = createC3Authenticator(transport);
    app.messageClient = createC3MessageClient(transport);
    app.messageStore = messageStore;
    app.outboxStore = outboxStore;
    app.tokenStore = tokenStore;
    setNavigatorOnline(false);
    document.body.append(app);

    await waitForText(app, "Waiting for a connection");
    await waitForText(app, "Queued");
    const contactRow = app.shadowRoot?.querySelector<HTMLButtonElement>(
      'button[aria-label="Open conversation with lin"]',
    );
    expect(
      contactRow?.querySelector(".conversation-preview")?.textContent?.trim(),
    ).toBe("You: Waiting for a connection");
    expect(
      contactRow?.querySelector(
        '.conversation-delivery svg[data-icon="swirl"]',
      ),
    ).not.toBeNull();
    expect(
      app.shadowRoot?.querySelector(".outgoing-messages-section"),
    ).toBeNull();
    app.shadowRoot
      ?.querySelector<HTMLButtonElement>(
        'button[aria-label="Open conversation with lin"]',
      )
      ?.click();
    await waitForText(app, "Conversation");

    const messages = app.shadowRoot?.querySelector(
      'ul[aria-label="Messages with lin"]',
    );
    expect(messages?.textContent).toContain("Earlier Message");
    expect(messages?.textContent).toContain("Read Message");
    expect(messages?.textContent).toContain("Waiting for a connection");
    expect(messages?.textContent).toContain("Queued");
    const readMessage = Array.from(
      messages?.querySelectorAll<HTMLLIElement>("li.sent") ?? [],
    ).find((message) => message.textContent?.includes("Read Message"));
    const timeAndStatus = readMessage?.querySelector(".message-time-status");
    expect(timeAndStatus?.firstElementChild?.tagName).toBe("TIME");
    expect(
      timeAndStatus?.lastElementChild?.classList.contains(
        "delivery-status-icon",
      ),
    ).toBe(true);
    expect(
      timeAndStatus?.querySelector(
        '.delivery-status-icon svg[data-icon="diamond"]',
      ),
    ).not.toBeNull();
    expect(
      messages?.querySelector(
        'li.sent .message-time-status .delivery-status-icon svg[data-icon="swirl"]',
      ),
    ).not.toBeNull();
    const queuedMessage = Array.from(
      messages?.querySelectorAll<HTMLLIElement>("li.sent") ?? [],
    ).find((message) =>
      message.textContent?.includes("Waiting for a connection"),
    );
    expect(
      queuedMessage
        ?.querySelector(".delivery-status-icon")
        ?.getAttribute("aria-label"),
    ).toBe("Queued");
    expect(
      Array.from(messages?.querySelectorAll("li.sent") ?? []).some((message) =>
        message.querySelector('svg[data-icon="square2"]'),
      ),
    ).toBe(true);
    expect(
      Array.from(messages?.querySelectorAll("li.sent") ?? []).some((message) =>
        message.textContent?.includes("Waiting for a connection"),
      ),
    ).toBe(true);
  });

  it("returns to the conversation list with browser back navigation", async () => {
    const databaseName = `40c3-messenger-app-test-${crypto.randomUUID()}`;
    const tokenStore = createBrowserTokenStore({ databaseName });
    await tokenStore.saveToken("participant-token");
    const transport = createC3Transport({
      baseUrl: "https://api.c3.test/",
      fetchImpl: async (input, init) => {
        const url = requestUrlFromInput(input);
        if (url.pathname.endsWith("/auth/me/")) {
          return Response.json({ data: { user: { username: "ada" } } });
        }
        if (init?.method === "OPTIONS") {
          return Response.json({
            methods: ["GET", "POST", "OPTIONS"],
            can_send: true,
          });
        }
        if (url.searchParams.get("pageSize") === "1") {
          return emptyMessageListResponse();
        }
        return Response.json({
          data: [
            createMessage(
              "8b5a1998-e310-4438-a9da-a270e422e520",
              "ada",
              "lin",
              "2026-12-21T15:00:00Z",
              "Recent",
              "Conversation preview",
            ),
          ],
          pagination: { page_size: 25, page: 1, total: 1 },
        });
      },
    });
    const app = document.createElement("messenger-app");
    app.authenticator = createC3Authenticator(transport);
    app.messageClient = createC3MessageClient(transport);
    app.tokenStore = tokenStore;
    document.body.append(app);

    await waitForText(app, "Conversation preview");
    const root = app.shadowRoot;
    window.history.replaceState({}, "", window.location.href);
    root
      ?.querySelector<HTMLButtonElement>(
        'button[aria-label="Open conversation with lin"]',
      )
      ?.click();
    await app.updateComplete;
    expect(root?.querySelector("h2")?.textContent?.trim()).toBe("lin");

    window.history.back();
    await waitForText(app, "Direct conversations");

    expect(
      root?.querySelector('ul[aria-label="Recent Direct conversations"]'),
    ).not.toBeNull();
  });

  it("tracks and restores the Settings view in the URL", async () => {
    window.history.replaceState({}, "", "/?settings");
    const app = document.createElement("messenger-app");
    document.body.append(app);

    await waitForMainHeading(app, "Settings");
    expect(window.location.search).toBe("?settings");

    app.shadowRoot
      ?.querySelector<HTMLButtonElement>(
        'nav[aria-label="Primary"] button[aria-label="Settings"]',
      )
      ?.click();
    await waitForMainHeading(app, "Contacts");
    expect(window.location.search).toBe("");

    app.shadowRoot
      ?.querySelector<HTMLButtonElement>(
        'nav[aria-label="Primary"] button[aria-label="Settings"]',
      )
      ?.click();
    await waitForMainHeading(app, "Settings");
    expect(window.location.search).toBe("?settings");

    document.body.replaceChildren();
    const reloadedApp = document.createElement("messenger-app");
    document.body.append(reloadedApp);
    await waitForMainHeading(reloadedApp, "Settings");
    expect(window.location.search).toBe("?settings");
    window.history.replaceState({}, "", "/");
  });

  it("tracks and restores the open Direct conversation in the URL", async () => {
    window.history.replaceState({}, "", "/");
    const messageStore = createBrowserMessageStore({
      databaseName: `40c3-messenger-conversation-route-${crypto.randomUUID()}`,
    });
    await messageStore.save({
      messages: [
        {
          ...createMessage(
            "conversation-route-message",
            "lin",
            "ada",
            "2026-12-22T06:00:00Z",
            "A message from Lin",
            "A saved conversation",
          ),
          direction: "received",
          read: true,
        },
      ],
      username: "ada",
      nicknames: {},
      page: 1,
      pageSize: 25,
      total: 1,
    });
    const app = document.createElement("messenger-app");
    app.messageStore = messageStore;
    document.body.append(app);
    await waitForSelector(
      app,
      'button[aria-label="Open conversation with lin"]',
    );

    app.shadowRoot
      ?.querySelector<HTMLButtonElement>(
        'button[aria-label="Open conversation with lin"]',
      )
      ?.click();
    await waitForMainHeading(app, "Conversation");
    expect(window.location.search).toBe("?conversation=lin");

    document.body.replaceChildren();
    const reloadedApp = document.createElement("messenger-app");
    reloadedApp.messageStore = messageStore;
    document.body.append(reloadedApp);
    await waitForMainHeading(reloadedApp, "Conversation");
    expect(reloadedApp.shadowRoot?.querySelector("h2")?.textContent?.trim()).toBe(
      "lin",
    );
    expect(window.location.search).toBe("?conversation=lin");
    window.history.replaceState({}, "", "/");
  });

  it("opens the Direct conversation requested by a notification URL", async () => {
    const databaseName = `40c3-messenger-notification-route-${crypto.randomUUID()}`;
    const tokenStore = createBrowserTokenStore({ databaseName });
    await tokenStore.saveToken("participant-token");
    const unreadMessageId = "b9d77832-58f8-41bd-bfc0-3fed7f85b649";
    const firstPageMessages = Array.from({ length: 25 }, (_, index) => ({
      id: `recent-message-${index}`,
      timestamp: new Date(
        Date.parse("2026-12-22T06:00:00Z") - index * 1_000,
      ).toISOString(),
      subject: "Recent message",
      body: "A more recent conversation",
      sender: { username: "other" },
      recipient: { username: "ada" },
      read: false,
    }));
    const notificationMessage = {
      id: unreadMessageId,
      timestamp: "2026-12-22T05:00:00Z",
      subject: "A new message",
      body: "A notification preview",
      sender: { username: "lin" },
      recipient: { username: "ada" },
      read: false,
    };
    let markedMessageIds: unknown;
    const transport = createC3Transport({
      baseUrl: "https://api.c3.test/",
      fetchImpl: async (input, init) => {
        const url = requestUrlFromInput(input);
        if (url.pathname.endsWith("/auth/me/")) {
          return Response.json({ data: { user: { username: "ada" } } });
        }
        if (init?.method === "OPTIONS") {
          return Response.json({
            methods: ["GET", "POST", "OPTIONS"],
            can_send: true,
          });
        }
        if (url.pathname.endsWith("/messages/read/")) {
          markedMessageIds = JSON.parse(String(init?.body)).message_ids;
          return Response.json({ data: { updated_count: 1 } });
        }
        if (url.searchParams.get("pageSize") === "1") {
          return emptyMessageListResponse();
        }
        const page = Number(url.searchParams.get("page") ?? "1");
        return Response.json({
          data: page === 1 ? firstPageMessages : [notificationMessage],
          pagination: { page_size: 25, page, total: 26 },
        });
      },
    });
    const app = document.createElement("messenger-app");
    app.authenticator = createC3Authenticator(transport);
    app.messageClient = createC3MessageClient(transport);
    app.tokenStore = tokenStore;
    window.history.replaceState({}, "", "/?conversation=lin");
    document.body.append(app);

    await waitForText(app, "1 Message marked as read.");

    expect(app.shadowRoot?.querySelector("h2")?.textContent?.trim()).toBe(
      "lin",
    );
    expect(markedMessageIds).toEqual([unreadMessageId]);
    expect(new URL(window.location.href).searchParams.get("conversation")).toBe(
      "lin",
    );
    window.history.back();
    await waitForMainHeading(app, "Contacts");
  });

  it("saves a validated token and shows You when no username is available", async () => {
    const tokenStore = createBrowserTokenStore({
      databaseName: `40c3-messenger-app-test-${crypto.randomUUID()}`,
    });
    const authenticator = createC3Authenticator(
      createC3Transport({
        baseUrl: "https://api.c3.test/",
        fetchImpl: async (input, init) => {
          const url = requestUrlFromInput(input);
          if (url.pathname.endsWith("/auth/me/")) {
            return Response.json({ data: { user: {} } });
          }
          if (init?.method === "OPTIONS") {
            return Response.json({
              methods: ["GET", "POST", "OPTIONS"],
              can_send: true,
            });
          }
          return emptyMessageListResponse();
        },
      }),
    );
    const app = document.createElement("messenger-app");
    app.authenticator = authenticator;
    app.tokenStore = tokenStore;
    document.body.append(app);
    await app.updateComplete;
    await showView(app, "Settings");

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
    expect(notificationMessages(app)).not.toContain(
      "Token validated and saved.",
    );
  });

  it("shows message access and sending as unavailable when the API denies both", async () => {
    const app = document.createElement("messenger-app");
    app.authenticator = createC3Authenticator(
      createC3Transport({
        baseUrl: "https://api.c3.test/",
        fetchImpl: async (input, init) => {
          const url = requestUrlFromInput(input);
          if (url.pathname.endsWith("/auth/me/")) {
            return Response.json({ data: { user: { username: "ada" } } });
          }
          if (init?.method === "OPTIONS") {
            return Response.json({
              methods: ["GET", "OPTIONS"],
              can_send: false,
            });
          }
          return forbiddenMessageResponse();
        },
      }),
    );
    app.tokenStore = createBrowserTokenStore({
      databaseName: `40c3-messenger-app-test-${crypto.randomUUID()}`,
    });
    document.body.append(app);
    await app.updateComplete;
    await showView(app, "Settings");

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
    expect(root?.querySelector(".toast--warning")?.textContent).toContain(
      "Message access is unavailable.",
    );
    expect(root?.querySelector('a[href="#account-heading"]')).not.toBeNull();
    await startNewDirectConversation(app);
    expect(
      root?.querySelector<HTMLButtonElement>(".message-form button")?.disabled,
    ).toBe(true);
    expect(root?.querySelector("p[role='status']")).toBeNull();
  });

  it("revalidates a saved token when the app loads", async () => {
    const databaseName = `40c3-messenger-app-test-${crypto.randomUUID()}`;
    const savedTokenStore = createBrowserTokenStore({ databaseName });
    await savedTokenStore.saveToken("saved-token");

    const app = document.createElement("messenger-app");
    app.authenticator = createC3Authenticator(
      createC3Transport({
        baseUrl: "https://api.c3.test/",
        fetchImpl: async (input, init) => {
          const url = requestUrlFromInput(input);
          if (url.pathname.endsWith("/auth/me/")) {
            return Response.json({ data: { user: { username: "ada" } } });
          }
          if (init?.method === "OPTIONS") {
            return Response.json({
              methods: ["GET", "POST", "OPTIONS"],
              can_send: true,
            });
          }
          return emptyMessageListResponse();
        },
      }),
    );
    app.tokenStore = createBrowserTokenStore({ databaseName });
    document.body.append(app);

    await showView(app, "Settings");
    await waitForText(app, "Signed in as ada");

    expect(notificationMessages(app)).not.toContain("Saved token validated.");
  });

  it("synchronizes paginated messages and groups them by peer username", async () => {
    const databaseName = `40c3-messenger-app-test-${crypto.randomUUID()}`;
    const tokenStore = createBrowserTokenStore({ databaseName });
    await tokenStore.saveToken("participant-token");
    const pageOne = [
      createMessage(
        "message-1",
        "ada",
        "lin",
        "2026-12-21T14:00:00Z",
        "Latest from Lin",
        "Latest Lin preview",
      ),
      createMessage(
        "message-2",
        "mo",
        "ada",
        "2026-12-21T13:00:00Z",
        "From Mo",
        "Mo preview",
      ),
      ...Array.from({ length: 23 }, (_, index) =>
        createMessage(
          `older-${index}`,
          "ada",
          "lin",
          `2026-12-20T12:${String(index).padStart(2, "0")}:00Z`,
          "Older from Lin",
          "Older Lin preview",
        ),
      ),
    ];
    const pageTwo = [
      createMessage(
        "message-26",
        "ada",
        "lin",
        "2026-12-19T13:00:00Z",
        "Older from Lin",
        "Older page Lin preview",
      ),
      createMessage(
        "message-27",
        "ada",
        "zara",
        "2026-12-19T12:00:00Z",
        "From Zara",
        "Zara preview",
      ),
    ];
    let resolvePageTwo: ((response: Response) => void) | undefined;
    const pendingPageTwo = new Promise<Response>((resolve) => {
      resolvePageTwo = resolve;
    });
    let pageTwoRequested = false;
    const requests: Array<{ url: URL; authorization: string | null }> = [];
    const transport = createC3Transport({
      baseUrl: "https://api.c3.test/",
      fetchImpl: async (input, init) => {
        const url = requestUrlFromInput(input);
        const headers = new Headers(init?.headers);
        requests.push({
          url,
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
        if (url.searchParams.get("pageSize") === "1") {
          return emptyMessageListResponse();
        }

        const page = Number(url.searchParams.get("page") ?? 1);
        if (page === 2) {
          pageTwoRequested = true;
          return pendingPageTwo;
        }
        return Response.json({
          data: pageOne,
          pagination: { page_size: 25, page, total: 27 },
        });
      },
    });
    const app = document.createElement("messenger-app");
    app.authenticator = createC3Authenticator(transport);
    app.messageClient = createC3MessageClient(transport);
    const messageStore = createBrowserMessageStore({
      databaseName: `${databaseName}-messages`,
    });
    app.messageStore = messageStore;
    app.tokenStore = tokenStore;
    document.body.append(app);

    await waitForText(app, "Latest Lin preview");

    const root = app.shadowRoot;
    const conversationList =
      'ul[aria-label="Recent Direct conversations"]';
    expect(
      root?.querySelectorAll(`${conversationList} > li`),
    ).toHaveLength(2);
    expect(
      Array.from(root?.querySelectorAll(`${conversationList} > li > h3`) ?? [])
        .map(
          (heading) =>
            heading.querySelector(".conversation-name")?.textContent?.trim(),
        ),
    ).toEqual(["lin", "mo"]);
    root
      ?.querySelector<HTMLButtonElement>(
        'button[aria-label="Open conversation with lin"]',
      )
      ?.click();
    await app.updateComplete;
    expect(
      root?.querySelectorAll('ul[aria-label="Messages with lin"] > li'),
    ).toHaveLength(24);

    await waitForSelector(app, '.conversation-section[aria-busy="true"]');
    expect(pageTwoRequested).toBe(true);
    expect(resolvePageTwo).not.toBeUndefined();
    if (!resolvePageTwo) return;
    resolvePageTwo(
      Response.json({
        data: pageTwo,
        pagination: { page_size: 25, page: 2, total: 27 },
      }),
    );
    await waitForText(app, "Older page Lin preview");
    await waitForMessageLoadingToFinish(app);
    expect(
      root?.querySelectorAll('ul[aria-label="Messages with lin"] > li'),
    ).toHaveLength(25);

    const messagePages = requests
      .filter(
        ({ url }) =>
          url.pathname.endsWith("/messages/") &&
          url.searchParams.get("pageSize") === "25",
      )
      .map(({ url }) => url.searchParams.get("page"));
    expect(messagePages).toEqual(["1", "2"]);
    expect(
      requests
        .filter(({ url }) => url.searchParams.get("pageSize") === "25")
        .every(
          ({ url }) =>
            url.searchParams.get("sortBy") === "timestamp" &&
            url.searchParams.get("sortOrder") === "desc",
        ),
    ).toBe(true);
    expect(
      requests
        .filter(({ url }) => url.searchParams.get("pageSize") === "25")
        .every(
          ({ authorization }) =>
            authorization === "Bearer participant-token",
        ),
    ).toBe(true);
    root
      ?.querySelector<HTMLButtonElement>(
        'button[aria-label="Back to conversations"]',
      )
      ?.click();
    await waitForText(app, "Zara preview");
    expect(
      root?.querySelectorAll(`${conversationList} > li`),
    ).toHaveLength(3);
  });

  it("keeps recent conversations usable while synchronizing older Messages", async () => {
    const databaseName = `40c3-messenger-app-test-${crypto.randomUUID()}`;
    const tokenStore = createBrowserTokenStore({ databaseName });
    await tokenStore.saveToken("participant-token");
    const pageOne = Array.from({ length: 25 }, (_, index) =>
      createMessage(
        `recent-${index}`,
        "ada",
        "lin",
        `2026-12-21T14:${String(59 - index).padStart(2, "0")}:00Z`,
        "Recent from Lin",
        index === 0 ? "Most recent preview" : "Recent Lin preview",
      ),
    );
    let resolvePageTwo: ((response: Response) => void) | undefined;
    const pendingPageTwo = new Promise<Response>((resolve) => {
      resolvePageTwo = resolve;
    });
    let pageTwoRequested = false;
    const transport = createC3Transport({
      baseUrl: "https://api.c3.test/",
      fetchImpl: async (input, init) => {
        const url = requestUrlFromInput(input);
        if (url.pathname.endsWith("/auth/me/")) {
          return Response.json({ data: { user: { username: "ada" } } });
        }
        if (init?.method === "OPTIONS") {
          return Response.json({
            methods: ["GET", "POST", "OPTIONS"],
            can_send: true,
          });
        }
        if (url.searchParams.get("pageSize") === "1") {
          return emptyMessageListResponse();
        }
        const page = Number(url.searchParams.get("page") ?? 1);
        if (page === 2) {
          pageTwoRequested = true;
          return pendingPageTwo;
        }
        return Response.json({
          data: pageOne,
          pagination: { page_size: 25, page, total: 26 },
        });
      },
    });
    const app = document.createElement("messenger-app");
    app.authenticator = createC3Authenticator(transport);
    app.messageClient = createC3MessageClient(transport);
    app.messageStore = createBrowserMessageStore({
      databaseName: `${databaseName}-messages`,
    });
    app.tokenStore = tokenStore;
    document.body.append(app);

    await waitForText(app, "Most recent preview");
    await waitForSelector(app, '.contacts-section[aria-busy="true"]');

    const root = app.shadowRoot;
    expect(pageTwoRequested).toBe(true);
    expect(
      root?.querySelector<HTMLButtonElement>(
        'button[aria-label="Open conversation with lin"]',
      )?.disabled,
    ).toBe(false);
    expect(
      root?.querySelectorAll(
        'ul[aria-label="Recent Direct conversations"] > li',
      ),
    ).toHaveLength(1);

    expect(resolvePageTwo).not.toBeUndefined();
    if (!resolvePageTwo) return;
    resolvePageTwo(
      Response.json({
        data: [
          createMessage(
            "older-zara",
            "ada",
            "zara",
            "2026-12-20T13:00:00Z",
            "Older from Zara",
            "Zara historical preview",
          ),
        ],
        pagination: { page_size: 25, page: 2, total: 26 },
      }),
    );
    await waitForText(app, "Zara historical preview");
    await waitForMessageLoadingToFinish(app);

    expect(
      root?.querySelectorAll(
        'ul[aria-label="Recent Direct conversations"] > li',
      ),
    ).toHaveLength(2);
  });

  it("resumes an interrupted history sync from its last saved page", async () => {
    const databaseName = `40c3-messenger-app-test-${crypto.randomUUID()}`;
    const messageDatabaseName = `${databaseName}-messages`;
    const tokenStore = createBrowserTokenStore({ databaseName });
    await tokenStore.saveToken("participant-token");
    const pageOne = Array.from({ length: 25 }, (_, index) =>
      createMessage(
        `page-one-${index}`,
        "ada",
        "lin",
        `2026-12-21T14:${String(59 - index).padStart(2, "0")}:00Z`,
        "Recent from Lin",
        index === 0 ? "Most recent preview" : "Recent Lin preview",
      ),
    );
    const pageTwo = Array.from({ length: 25 }, (_, index) =>
      createMessage(
        `page-two-${index}`,
        "ada",
        "mo",
        `2026-12-20T14:${String(59 - index).padStart(2, "0")}:00Z`,
        "Older from Mo",
        index === 0 ? "Page two history preview" : "Older Mo preview",
      ),
    );
    const pageThree = [
      createMessage(
        "page-three-1",
        "ada",
        "zara",
        "2026-12-19T14:00:00Z",
        "Oldest from Zara",
        "Final historical preview",
      ),
    ];
    let history = [...pageOne, ...pageTwo, ...pageThree];
    const requestedPages: number[] = [];
    let failPageThree = true;
    const transport = createC3Transport({
      baseUrl: "https://api.c3.test/",
      fetchImpl: async (input, init) => {
        const url = requestUrlFromInput(input);
        if (url.pathname.endsWith("/auth/me/")) {
          return Response.json({ data: { user: { username: "ada" } } });
        }
        if (init?.method === "OPTIONS") {
          return Response.json({
            methods: ["GET", "POST", "OPTIONS"],
            can_send: true,
          });
        }
        if (url.searchParams.get("pageSize") === "1") {
          return emptyMessageListResponse();
        }

        const page = Number(url.searchParams.get("page") ?? 1);
        requestedPages.push(page);
        if (page === 3 && failPageThree) {
          failPageThree = false;
          return Response.json({ errors: [] }, { status: 500 });
        }
        return Response.json({
          data: history.slice((page - 1) * 25, page * 25),
          pagination: { page_size: 25, page, total: history.length },
        });
      },
    });
    const createApp = () => {
      const app = document.createElement("messenger-app");
      app.authenticator = createC3Authenticator(transport);
      app.messageClient = createC3MessageClient(transport);
      app.messageStore = createBrowserMessageStore({
        databaseName: messageDatabaseName,
      });
      app.tokenStore = createBrowserTokenStore({ databaseName });
      document.body.append(app);
      return app;
    };

    const firstApp = createApp();
    await waitForText(firstApp, "Page two history preview");
    await waitForText(firstApp, "History sync incomplete.");
    firstApp.remove();

    const resumedApp = createApp();
    await waitForText(resumedApp, "Final historical preview");
    await waitForMessageLoadingToFinish(resumedApp);

    expect(requestedPages).toEqual([1, 2, 3, 1, 3]);
    expect(
      resumedApp.shadowRoot?.querySelectorAll(
        'ul[aria-label="Recent Direct conversations"] > li',
      ),
    ).toHaveLength(3);

    const newMessages = Array.from({ length: 26 }, (_, index) =>
      createMessage(
        `new-message-${index}`,
        "ada",
        index === 25 ? "ivy" : "zara",
        `2026-12-22T14:${String(59 - index).padStart(2, "0")}:00Z`,
        "New Message",
        index === 25 ? "Ivy historical preview" : "New Zara preview",
      ),
    );
    history = [...newMessages, ...history];
    const updatedApp = createApp();
    await waitForText(updatedApp, "Ivy historical preview");
    await waitForMessageLoadingToFinish(updatedApp);

    expect(requestedPages).toEqual([1, 2, 3, 1, 3, 1, 2, 3, 4]);
    expect(
      updatedApp.shadowRoot?.querySelectorAll(
        'ul[aria-label="Recent Direct conversations"] > li',
      ),
    ).toHaveLength(4);
  });

  it("does not mix an old account's history into the newly authenticated account", async () => {
    const databaseName = `40c3-messenger-app-test-${crypto.randomUUID()}`;
    const tokenStore = createBrowserTokenStore({ databaseName });
    await tokenStore.saveToken("ada-token");
    let resolveAdaPageTwo: ((response: Response) => void) | undefined;
    const pendingAdaPageTwo = new Promise<Response>((resolve) => {
      resolveAdaPageTwo = resolve;
    });
    const transport = createC3Transport({
      baseUrl: "https://api.c3.test/",
      fetchImpl: async (input, init) => {
        const url = requestUrlFromInput(input);
        const authorization = new Headers(init?.headers).get("Authorization");
        if (url.pathname.endsWith("/auth/me/")) {
          const username =
            authorization === "Bearer bob-token" ? "bob" : "ada";
          return Response.json({ data: { user: { username } } });
        }
        if (init?.method === "OPTIONS") {
          return Response.json({
            methods: ["GET", "POST", "OPTIONS"],
            can_send: true,
          });
        }
        if (url.searchParams.get("pageSize") === "1") {
          return emptyMessageListResponse();
        }
        if (authorization === "Bearer bob-token") {
          return Response.json({
            data: [
              createMessage(
                "bob-message",
                "bob",
                "zara",
                "2026-12-21T15:00:00Z",
                "Bob's recent Message",
                "Bob recent preview",
              ),
            ],
            pagination: { page_size: 25, page: 1, total: 1 },
          });
        }
        const page = Number(url.searchParams.get("page") ?? 1);
        if (page === 2) return pendingAdaPageTwo;
        return Response.json({
          data: [
            createMessage(
              "ada-message",
              "ada",
              "lin",
              "2026-12-21T14:00:00Z",
              "Ada's recent Message",
              "Ada recent preview",
            ),
          ],
          pagination: { page_size: 25, page, total: 26 },
        });
      },
    });
    const app = document.createElement("messenger-app");
    app.authenticator = createC3Authenticator(transport);
    app.messageClient = createC3MessageClient(transport);
    app.messageStore = createBrowserMessageStore({
      databaseName: `${databaseName}-messages`,
    });
    app.tokenStore = tokenStore;
    document.body.append(app);

    await waitForSelector(app, '.contacts-section[aria-busy="true"]');
    await showView(app, "Settings");
    const accountForm = app.shadowRoot?.querySelector<HTMLFormElement>(
      "form.auth-form",
    );
    const tokenInput = accountForm?.querySelector<HTMLInputElement>("#api-token");
    expect(accountForm).not.toBeNull();
    expect(tokenInput).not.toBeNull();
    if (!accountForm || !tokenInput) return;

    tokenInput.value = "bob-token";
    accountForm.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
    await showView(app, "Contacts");
    await waitForText(app, "Bob recent preview");

    expect(resolveAdaPageTwo).not.toBeUndefined();
    if (!resolveAdaPageTwo) return;
    resolveAdaPageTwo(
      Response.json({
        data: [
          createMessage(
            "ada-old-message",
            "ada",
            "lin",
            "2026-12-20T14:00:00Z",
            "Ada's older Message",
            "Ada old preview",
          ),
        ],
        pagination: { page_size: 25, page: 2, total: 26 },
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    await app.updateComplete;

    expect(app.shadowRoot?.textContent).toContain("Bob recent preview");
    expect(app.shadowRoot?.textContent).not.toContain("Ada old preview");
    await showView(app, "Settings");
    expect(app.shadowRoot?.textContent).toContain("Signed in as bob");
  });

  it("marks received Messages as read only after opening a Direct conversation", async () => {
    const databaseName = `40c3-messenger-app-test-${crypto.randomUUID()}`;
    const tokenStore = createBrowserTokenStore({ databaseName });
    await tokenStore.saveToken("participant-token");
    const unreadReceivedId = "0f7d0b92-1660-4734-bdc2-af95b62001b9";
    const readReceivedId = "b2b65f34-f90e-4d02-9d0d-a4b3b0fdd39d";
    const sentMessageId = "8b5a1998-e310-4438-a9da-a270e422e520";
    const markReadRequests: Array<{
      authorization: string | null;
      payload: unknown;
    }> = [];
    const messages = [
      {
        ...createMessage(
          unreadReceivedId,
          "lin",
          "ada",
          "2026-12-21T15:00:00Z",
          "Unread",
          "Unread Message preview",
        ),
        read: false,
      },
      {
        ...createMessage(
          readReceivedId,
          "lin",
          "ada",
          "2026-12-21T14:55:00Z",
          "Already read",
          "Already-read Message",
        ),
        read: true,
      },
      createMessage(
        sentMessageId,
        "ada",
        "lin",
        "2026-12-21T14:50:00Z",
        "Sent",
        "Sent Message",
      ),
      {
        ...createMessage(
          "not-an-id",
          "lin",
          "ada",
          "2026-12-21T14:45:00Z",
          "Unavailable ID",
          "Message without an ID",
        ),
        id: null,
        read: false,
      },
    ];
    const transport = createC3Transport({
      baseUrl: "https://api.c3.test/",
      fetchImpl: async (input, init) => {
        const url = requestUrlFromInput(input);
        if (url.pathname.endsWith("/auth/me/")) {
          return Response.json({ data: { user: { username: "ada" } } });
        }
        if (init?.method === "OPTIONS") {
          return Response.json({
            methods: ["GET", "POST", "OPTIONS"],
            can_send: true,
          });
        }
        if (url.pathname.endsWith("/messages/read/")) {
          markReadRequests.push({
            authorization: new Headers(init?.headers).get("Authorization"),
            payload: JSON.parse(String(init?.body)),
          });
          return Response.json({ data: { updated_count: 1 } });
        }
        if (url.searchParams.get("pageSize") === "1") {
          return emptyMessageListResponse();
        }
        return Response.json({
          data: messages,
          pagination: { page_size: 25, page: 1, total: messages.length },
        });
      },
    });
    const app = document.createElement("messenger-app");
    app.authenticator = createC3Authenticator(transport);
    app.messageClient = createC3MessageClient(transport);
    app.messageStore = createBrowserMessageStore({
      databaseName: `${databaseName}-messages`,
    });
    app.tokenStore = tokenStore;
    document.body.append(app);

    await waitForText(app, "Unread Message preview");
    const root = app.shadowRoot;
    const openConversation = root?.querySelector<HTMLButtonElement>(
      'button[aria-label="Open conversation with lin"]',
    );
    expect(openConversation).not.toBeNull();
    expect(markReadRequests).toHaveLength(0);
    expect(
      root?.querySelector(".unread-indicator")?.getAttribute("aria-label"),
    ).toBe("2 unread messages");
    if (!openConversation) return;

    openConversation.click();

    await waitForText(app, "1 Message marked as read.");
    expect(markReadRequests).toEqual([
      {
        authorization: "Bearer participant-token",
        payload: { message_ids: [unreadReceivedId] },
      },
    ]);
    expect(root?.querySelector("h2")?.textContent?.trim()).toBe("lin");

    root
      ?.querySelector<HTMLButtonElement>(
        'button[aria-label="Back to conversations"]',
      )
      ?.click();
    await waitForText(app, "Direct conversations");
    expect(
      root?.querySelector(".unread-indicator")?.getAttribute("aria-label"),
    ).toBe("1 unread message");
  });

  it("reconciles partial read updates from the message list", async () => {
    const databaseName = `40c3-messenger-app-test-${crypto.randomUUID()}`;
    const tokenStore = createBrowserTokenStore({ databaseName });
    await tokenStore.saveToken("participant-token");
    const markedId = "0f7d0b92-1660-4734-bdc2-af95b62001b9";
    const unreadId = "b2b65f34-f90e-4d02-9d0d-a4b3b0fdd39d";
    let readUpdateAccepted = false;
    let fullListRequestCount = 0;
    const messages = (updated: boolean) => [
      {
        ...createMessage(
          markedId,
          "lin",
          "ada",
          "2026-12-21T15:00:00Z",
          "First",
          "First unread Message",
        ),
        read: updated,
      },
      {
        ...createMessage(
          unreadId,
          "lin",
          "ada",
          "2026-12-21T14:00:00Z",
          "Second",
          "Second unread Message",
        ),
        read: false,
      },
    ];
    const transport = createC3Transport({
      baseUrl: "https://api.c3.test/",
      fetchImpl: async (input, init) => {
        const url = requestUrlFromInput(input);
        if (url.pathname.endsWith("/auth/me/")) {
          return Response.json({ data: { user: { username: "ada" } } });
        }
        if (init?.method === "OPTIONS") {
          return Response.json({
            methods: ["GET", "POST", "OPTIONS"],
            can_send: true,
          });
        }
        if (url.pathname.endsWith("/messages/read/")) {
          readUpdateAccepted = true;
          return Response.json({ data: { updated_count: 1 } });
        }
        if (url.searchParams.get("pageSize") === "1") {
          return emptyMessageListResponse();
        }
        fullListRequestCount += 1;
        return Response.json({
          data: messages(readUpdateAccepted),
          pagination: { page_size: 25, page: 1, total: 2 },
        });
      },
    });
    const app = document.createElement("messenger-app");
    app.authenticator = createC3Authenticator(transport);
    app.messageClient = createC3MessageClient(transport);
    app.tokenStore = tokenStore;
    document.body.append(app);

    await waitForSelector(
      app,
      '.unread-indicator[aria-label="2 unread messages"]',
    );
    app.shadowRoot
      ?.querySelector<HTMLButtonElement>(
        'button[aria-label="Open conversation with lin"]',
      )
      ?.click();
    await waitForText(app, "1 of 2 Messages marked as read.");

    expect(fullListRequestCount).toBe(2);
    app.shadowRoot
      ?.querySelector<HTMLButtonElement>(
        'button[aria-label="Back to conversations"]',
      )
      ?.click();
    await waitForText(app, "Direct conversations");
    expect(
      app.shadowRoot
        ?.querySelector(".unread-indicator")
        ?.getAttribute("aria-label"),
    ).toBe("1 unread message");
  });

  it("marks newly visible received Messages as read during history sync", async () => {
    const databaseName = `40c3-messenger-app-test-${crypto.randomUUID()}`;
    const tokenStore = createBrowserTokenStore({ databaseName });
    await tokenStore.saveToken("participant-token");
    const receivedMessageId = "0f7d0b92-1660-4734-bdc2-af95b62001b9";
    const markReadPayloads: unknown[] = [];
    let resolvePageTwo: ((response: Response) => void) | undefined;
    const pendingPageTwo = new Promise<Response>((resolve) => {
      resolvePageTwo = resolve;
    });
    const transport = createC3Transport({
      baseUrl: "https://api.c3.test/",
      fetchImpl: async (input, init) => {
        const url = requestUrlFromInput(input);
        if (url.pathname.endsWith("/auth/me/")) {
          return Response.json({ data: { user: { username: "ada" } } });
        }
        if (init?.method === "OPTIONS") {
          return Response.json({
            methods: ["GET", "POST", "OPTIONS"],
            can_send: true,
          });
        }
        if (url.pathname.endsWith("/messages/read/")) {
          markReadPayloads.push(JSON.parse(String(init?.body)));
          return Response.json({ data: { updated_count: 1 } });
        }
        if (url.searchParams.get("pageSize") === "1") {
          return emptyMessageListResponse();
        }
        const page = Number(url.searchParams.get("page") ?? 1);
        if (page === 2) return pendingPageTwo;
        return Response.json({
          data:
            page === 1
              ? [
                  createMessage(
                    "8b5a1998-e310-4438-a9da-a270e422e520",
                    "ada",
                    "lin",
                    "2026-12-21T15:00:00Z",
                    "Sent",
                    "Sent Message preview",
                  ),
                ]
              : [
                  createMessage(
                    receivedMessageId,
                    "lin",
                    "ada",
                    "2026-12-21T14:00:00Z",
                    "Received",
                    "Older received Message",
                  ),
                ],
          pagination: { page_size: 1, page, total: 2 },
        });
      },
    });
    const app = document.createElement("messenger-app");
    app.authenticator = createC3Authenticator(transport);
    app.messageClient = createC3MessageClient(transport);
    app.tokenStore = tokenStore;
    document.body.append(app);

    await waitForText(app, "Sent Message preview");
    await waitForSelector(app, '.contacts-section[aria-busy="true"]');
    app.shadowRoot
      ?.querySelector<HTMLButtonElement>(
        'button[aria-label="Open conversation with lin"]',
      )
      ?.click();
    await app.updateComplete;
    expect(markReadPayloads).toHaveLength(0);

    expect(resolvePageTwo).not.toBeUndefined();
    if (!resolvePageTwo) return;
    resolvePageTwo(
      Response.json({
        data: [
          createMessage(
            receivedMessageId,
            "lin",
            "ada",
            "2026-12-21T14:00:00Z",
            "Received",
            "Older received Message",
          ),
        ],
        pagination: { page_size: 1, page: 2, total: 2 },
      }),
    );
    await waitForText(app, "1 Message marked as read.");

    expect(markReadPayloads).toEqual([
      { message_ids: [receivedMessageId] },
    ]);
    expect(
      app.shadowRoot?.querySelectorAll('ul[aria-label="Messages with lin"] > li'),
    ).toHaveLength(2);
  });

  it("explains an unprocessable read request in the open conversation", async () => {
    const databaseName = `40c3-messenger-app-test-${crypto.randomUUID()}`;
    const tokenStore = createBrowserTokenStore({ databaseName });
    await tokenStore.saveToken("participant-token");
    let readRequestCount = 0;
    const transport = createC3Transport({
      baseUrl: "https://api.c3.test/",
      fetchImpl: async (input, init) => {
        const url = requestUrlFromInput(input);
        if (url.pathname.endsWith("/auth/me/")) {
          return Response.json({ data: { user: { username: "ada" } } });
        }
        if (init?.method === "OPTIONS") {
          return Response.json({
            methods: ["GET", "POST", "OPTIONS"],
            can_send: true,
          });
        }
        if (url.pathname.endsWith("/messages/read/")) {
          readRequestCount += 1;
          return unprocessableMessageReadResponse();
        }
        if (url.searchParams.get("pageSize") === "1") {
          return emptyMessageListResponse();
        }
        return Response.json({
          data: [
            createMessage(
              "0f7d0b92-1660-4734-bdc2-af95b62001b9",
              "lin",
              "ada",
              "2026-12-21T15:00:00Z",
              "Unread",
              "Unread Message preview",
            ),
          ],
          pagination: { page_size: 25, page: 1, total: 1 },
        });
      },
    });
    const app = document.createElement("messenger-app");
    app.authenticator = createC3Authenticator(transport);
    app.messageClient = createC3MessageClient(transport);
    app.tokenStore = tokenStore;
    document.body.append(app);

    await waitForText(app, "Unread Message preview");
    app.shadowRoot
      ?.querySelector<HTMLButtonElement>(
        'button[aria-label="Open conversation with lin"]',
      )
      ?.click();
    await waitForText(
      app,
      "The selected Messages could not be marked as read. Check the Message IDs and try again.",
    );

    expect(readRequestCount).toBe(1);
    app.shadowRoot
      ?.querySelector<HTMLButtonElement>(
        'button[aria-label="Back to conversations"]',
      )
      ?.click();
    await waitForText(app, "Direct conversations");
    expect(
      app.shadowRoot
        ?.querySelector(".unread-indicator")
        ?.getAttribute("aria-label"),
    ).toBe("1 unread message");
  });

  it("uses sent and received API filters when the profile username is unavailable", async () => {
    const databaseName = `40c3-messenger-app-test-${crypto.randomUUID()}`;
    const tokenStore = createBrowserTokenStore({ databaseName });
    await tokenStore.saveToken("participant-token");
    const sentMessage = createMessage(
      "sent-message",
      "ada",
      "lin",
      "2026-12-21T14:00:00Z",
      "Sent to Lin",
      "Sent preview",
    );
    const receivedMessage = createMessage(
      "received-message",
      "mo",
      "ada",
      "2026-12-21T13:00:00Z",
      "Received from Mo",
      "Received preview",
    );
    const sentPageOne = [
      sentMessage,
      ...Array.from({ length: 24 }, (_, index) =>
        createMessage(
          `sent-page-one-${index}`,
          "ada",
          "lin",
          `2026-12-20T14:${String(59 - index).padStart(2, "0")}:00Z`,
          "Sent to Lin",
          "Sent preview",
        ),
      ),
    ];
    const sentPageTwo = Array.from({ length: 5 }, (_, index) =>
      createMessage(
        `sent-page-two-${index}`,
        "ada",
        "lin",
        `2026-12-19T14:${String(59 - index).padStart(2, "0")}:00Z`,
        "Older sent to Lin",
        "Older Sent preview",
      ),
    );
    const requests: URL[] = [];
    const transport = createC3Transport({
      baseUrl: "https://api.c3.test/",
      fetchImpl: async (input, init) => {
        const url = requestUrlFromInput(input);
        requests.push(url);
        if (url.pathname.endsWith("/auth/me/")) {
          return Response.json({ data: { user: {} } });
        }
        if (init?.method === "OPTIONS") {
          return Response.json({
            methods: ["GET", "POST", "OPTIONS"],
            can_send: true,
          });
        }
        if (url.searchParams.get("pageSize") === "1") {
          return emptyMessageListResponse();
        }
        const page = Number(url.searchParams.get("page") ?? 1);
        if (url.searchParams.get("sent") === "true") {
          return Response.json({
            data: page === 1 ? sentPageOne : sentPageTwo,
            pagination: { page_size: 25, page, total: 30 },
          });
        }
        if (url.searchParams.get("received") === "true") {
          return Response.json({
            data: page === 1 ? [receivedMessage] : [],
            pagination: { page_size: 25, page, total: 1 },
          });
        }
        return emptyMessageListResponse(25);
      },
    });
    const app = document.createElement("messenger-app");
    app.authenticator = createC3Authenticator(transport);
    app.messageClient = createC3MessageClient(transport);
    app.messageStore = createBrowserMessageStore({
      databaseName: `${databaseName}-messages`,
    });
    app.tokenStore = tokenStore;
    document.body.append(app);

    await waitForText(app, "Sent preview");
    await waitForText(app, "Received preview");
    await waitForMessageLoadingToFinish(app);

    const conversationHeadings = Array.from(
      app.shadowRoot?.querySelectorAll(
        'ul[aria-label="Recent Direct conversations"] > li > h3',
      ) ?? [],
    ).map(
      (heading) => heading.querySelector(".conversation-name")?.textContent?.trim(),
    );
    expect(conversationHeadings).toEqual(["lin", "mo"]);
    expect(
      requests.some((url) => url.searchParams.get("sent") === "true"),
    ).toBe(true);
    expect(
      requests.some((url) => url.searchParams.get("received") === "true"),
    ).toBe(true);
    expect(
      requests.some(
        (url) =>
          url.searchParams.get("page") === "2" &&
          url.searchParams.get("sent") === "true",
      ),
    ).toBe(true);
    expect(
      requests.some(
        (url) =>
          url.searchParams.get("page") === "2" &&
          url.searchParams.get("received") === "true",
      ),
    ).toBe(true);
  });

  it("keeps messages visible when the API does not include their sender", async () => {
    const databaseName = `40c3-messenger-app-test-${crypto.randomUUID()}`;
    const tokenStore = createBrowserTokenStore({ databaseName });
    await tokenStore.saveToken("participant-token");
    const transport = createC3Transport({
      baseUrl: "https://api.c3.test/",
      fetchImpl: async (input, init) => {
        const url = requestUrlFromInput(input);
        if (url.pathname.endsWith("/auth/me/")) {
          return Response.json({ data: { user: { username: "BlobbyBob" } } });
        }
        if (init?.method === "OPTIONS") {
          return Response.json({
            methods: ["GET", "POST", "OPTIONS"],
            can_send: true,
          });
        }
        if (url.searchParams.get("pageSize") === "1") {
          return emptyMessageListResponse();
        }
        return Response.json({
          data: [
            {
              id: "message-one",
              timestamp: "2026-12-21T14:00:00Z",
              subject: "First subject",
              body: "First message body",
              sender: null,
              recipient: { username: "BlobbyBob" },
              read: true,
            },
            {
              id: "message-two",
              timestamp: "2026-12-21T13:00:00Z",
              subject: "Second subject",
              body: "Second message body",
              sender: null,
              recipient: { username: "BlobbyBob" },
              read: true,
            },
          ],
          pagination: { page_size: 25, page: 1, total: 2 },
        });
      },
    });
    const app = document.createElement("messenger-app");
    app.authenticator = createC3Authenticator(transport);
    app.messageClient = createC3MessageClient(transport);
    app.messageStore = createBrowserMessageStore({
      databaseName: `${databaseName}-messages`,
    });
    app.tokenStore = tokenStore;
    document.body.append(app);

    await waitForText(app, "Unknown participant");
    await waitForMessageLoadingToFinish(app);

    const root = app.shadowRoot;
    expect(
      Array.from(
        root?.querySelectorAll(
          'ul[aria-label="Recent Direct conversations"] > li > h3',
        ) ?? [],
      ).map(
        (heading) => heading.querySelector(".conversation-name")?.textContent?.trim(),
      ),
    ).toEqual(["Unknown participant", "Unknown participant"]);
    const unknownConversations = root?.querySelectorAll<HTMLButtonElement>(
      'button[aria-label="Open conversation with Unknown participant"]',
    );
    expect(unknownConversations).toHaveLength(2);
    unknownConversations?.[0]?.click();
    await app.updateComplete;
    expect(root?.textContent).toContain("First message body");
    expect(
      root?.querySelectorAll('ul[aria-label="Messages with Unknown participant"]'),
    ).toHaveLength(1);
    root
      ?.querySelector<HTMLButtonElement>(
        'button[aria-label="Back to conversations"]',
      )
      ?.click();
    await waitForText(app, "Direct conversations");
    root
      ?.querySelectorAll<HTMLButtonElement>(
        'button[aria-label="Open conversation with Unknown participant"]',
      )[1]
      ?.click();
    await app.updateComplete;
    expect(root?.textContent).toContain("Second message body");
  });

  it("groups self-addressed messages under the signed-in participant", async () => {
    const databaseName = `40c3-messenger-app-test-${crypto.randomUUID()}`;
    const tokenStore = createBrowserTokenStore({ databaseName });
    await tokenStore.saveToken("participant-token");
    const transport = createC3Transport({
      baseUrl: "https://api.c3.test/",
      fetchImpl: async (input, init) => {
        const url = requestUrlFromInput(input);
        if (url.pathname.endsWith("/auth/me/")) {
          return Response.json({ data: { user: { username: "BlobbyBob" } } });
        }
        if (init?.method === "OPTIONS") {
          return Response.json({
            methods: ["GET", "POST", "OPTIONS"],
            can_send: true,
          });
        }
        if (url.searchParams.get("pageSize") === "1") {
          return emptyMessageListResponse();
        }
        return Response.json({
          data: [
            createMessage(
              "self-message-one",
              "BlobbyBob",
              "BlobbyBob",
              "2026-12-21T14:00:00Z",
              "First self-addressed message",
              "First self-addressed body",
            ),
            createMessage(
              "self-message-two",
              "BlobbyBob",
              "BlobbyBob",
              "2026-12-21T13:00:00Z",
              "Second self-addressed message",
              "Second self-addressed body",
            ),
          ],
          pagination: { page_size: 25, page: 1, total: 2 },
        });
      },
    });
    const app = document.createElement("messenger-app");
    app.authenticator = createC3Authenticator(transport);
    app.messageClient = createC3MessageClient(transport);
    app.messageStore = createBrowserMessageStore({
      databaseName: `${databaseName}-messages`,
    });
    app.tokenStore = tokenStore;
    document.body.append(app);

    await waitForText(app, "BlobbyBob");
    await waitForMessageLoadingToFinish(app);

    const root = app.shadowRoot;
    expect(
      Array.from(
        root?.querySelectorAll(
          'ul[aria-label="Recent Direct conversations"] > li > h3',
        ) ?? [],
      ).map(
        (heading) => heading.querySelector(".conversation-name")?.textContent?.trim(),
      ),
    ).toEqual(["BlobbyBob"]);
    root
      ?.querySelector<HTMLButtonElement>(
        'button[aria-label="Open conversation with BlobbyBob"]',
      )
      ?.click();
    await app.updateComplete;
    expect(
      root?.querySelectorAll(
        'ul[aria-label="Messages with BlobbyBob"] > li',
      ),
    ).toHaveLength(2);
    expect(root?.textContent).toContain("First self-addressed body");
  });

  it("keeps conversations and local nicknames available offline", async () => {
    const databaseName = `40c3-messenger-app-test-${crypto.randomUUID()}`;
    const messageDatabaseName = `${databaseName}-messages`;
    const tokenStore = createBrowserTokenStore({ databaseName });
    await tokenStore.saveToken("participant-token");
    const messageStore = createBrowserMessageStore({
      databaseName: messageDatabaseName,
    });
    const message = createMessage(
      "cached-message",
      "ada",
      "lin",
      "2026-12-21T14:00:00Z",
      "Recent from Lin",
      "Cached Lin preview",
    );
    const onlineTransport = createC3Transport({
      baseUrl: "https://api.c3.test/",
      fetchImpl: async (input, init) => {
        const url = requestUrlFromInput(input);
        if (url.pathname.endsWith("/auth/me/")) {
          return Response.json({ data: { user: { username: "ada" } } });
        }
        if (init?.method === "OPTIONS") {
          return Response.json({
            methods: ["GET", "POST", "OPTIONS"],
            can_send: true,
          });
        }
        if (url.searchParams.get("pageSize") === "1") {
          return emptyMessageListResponse();
        }
        return Response.json({
          data: [message],
          pagination: { page_size: 25, page: 1, total: 1 },
        });
      },
    });
    const onlineApp = document.createElement("messenger-app");
    onlineApp.authenticator = createC3Authenticator(onlineTransport);
    onlineApp.messageClient = createC3MessageClient(onlineTransport);
    onlineApp.messageStore = messageStore;
    onlineApp.tokenStore = tokenStore;
    document.body.append(onlineApp);

    await waitForText(onlineApp, "Cached Lin preview");
    await waitForMessageLoadingToFinish(onlineApp);

    onlineApp.shadowRoot
      ?.querySelector<HTMLButtonElement>(
        'button[aria-label="Open conversation with lin"]',
      )
      ?.click();
    await onlineApp.updateComplete;
    onlineApp.shadowRoot
      ?.querySelector<HTMLButtonElement>(
        'button[aria-label="Edit nickname for lin"]',
      )
      ?.click();
    await onlineApp.updateComplete;
    const nickname = onlineApp.shadowRoot?.querySelector<HTMLInputElement>(
      'input[aria-label="Nickname for lin"]',
    );
    expect(nickname).not.toBeNull();
    if (!nickname) return;
    nickname.value = "Lin contact";
    nickname.dispatchEvent(new Event("change", { bubbles: true }));
    await waitForText(onlineApp, "Nickname saved for lin.");
    expect(
      onlineApp.shadowRoot
        ?.querySelector(".conversation-name-button")
        ?.textContent?.trim(),
    ).toContain("Lin contact");
    expect(
      onlineApp.shadowRoot
        ?.querySelector(".conversation-original-name")
        ?.textContent?.trim(),
    ).toBe("lin");
    onlineApp.shadowRoot
      ?.querySelector<HTMLButtonElement>(
        'button[aria-label="Edit nickname for lin"]',
      )
      ?.click();
    await onlineApp.updateComplete;
    expect(
      onlineApp.shadowRoot
        ?.querySelector(".conversation-original-name")
        ?.textContent?.trim(),
    ).toBe("lin");
    onlineApp.remove();

    const offlineTransport = createC3Transport({
      baseUrl: "https://api.c3.test/",
      fetchImpl: async () => {
        throw new Error("Network unavailable.");
      },
    });
    const offlineApp = document.createElement("messenger-app");
    offlineApp.authenticator = createC3Authenticator(offlineTransport);
    offlineApp.messageClient = createC3MessageClient(offlineTransport);
    offlineApp.messageStore = createBrowserMessageStore({
      databaseName: messageDatabaseName,
    });
    offlineApp.tokenStore = createBrowserTokenStore({ databaseName });
    document.body.append(offlineApp);

    await waitForText(offlineApp, "Cached Lin preview");
    await waitForText(
      offlineApp,
      "Could not refresh Messages. Showing saved Messages.",
    );
    expect(notificationMessages(offlineApp)).not.toContain(
      "Showing saved Messages.",
    );
    await showView(offlineApp, "Contacts");
    expect(
      offlineApp.shadowRoot?.querySelector(
        'ul[aria-label="Recent Direct conversations"] > li > h3',
      )?.querySelector(".conversation-name")?.textContent?.trim(),
    ).toBe("Lin contact");
  });

  it("shows a recoverable message-scope error when the list endpoint denies access", async () => {
    const databaseName = `40c3-messenger-app-test-${crypto.randomUUID()}`;
    const tokenStore = createBrowserTokenStore({ databaseName });
    await tokenStore.saveToken("participant-token");
    let denyMessageList = true;
    const transport = createC3Transport({
      baseUrl: "https://api.c3.test/",
      fetchImpl: async (input, init) => {
        const url = requestUrlFromInput(input);
        if (url.pathname.endsWith("/auth/me/")) {
          return Response.json({ data: { user: { username: "ada" } } });
        }
        if (init?.method === "OPTIONS") {
          return Response.json({
            methods: ["GET", "POST", "OPTIONS"],
            can_send: true,
          });
        }
        if (url.searchParams.get("pageSize") === "1") {
          return emptyMessageListResponse();
        }
        if (denyMessageList) return forbiddenMessageResponse();
        return Response.json({
          data: [
            createMessage(
              "recovered-message",
              "ada",
              "lin",
              "2026-12-21T14:00:00Z",
              "Recovered",
              "Recovered preview",
            ),
          ],
          pagination: { page_size: 25, page: 1, total: 1 },
        });
      },
    });
    const app = document.createElement("messenger-app");
    app.authenticator = createC3Authenticator(transport);
    app.messageClient = createC3MessageClient(transport);
    const messageStore = createBrowserMessageStore({
      databaseName: `${databaseName}-messages`,
    });
    app.messageStore = messageStore;
    app.tokenStore = tokenStore;
    document.body.append(app);

    await waitForText(
      app,
      "Message access is unavailable. Use a token with message access.",
    );
    expect(app.shadowRoot?.querySelector("p[role='status']")).toBeNull();
    expect(
      app.shadowRoot?.querySelector(".toast--warning")?.textContent,
    ).toContain("Message access is unavailable.");
    await waitForMessageLoadingToFinish(app);
    expect(app.shadowRoot?.textContent).not.toContain("No recent Messages.");

    expect(
      app.shadowRoot?.querySelector('button[aria-label="Refresh messages"]'),
    ).toBeNull();

    app.remove();
    denyMessageList = false;

    const refreshedApp = document.createElement("messenger-app");
    refreshedApp.authenticator = createC3Authenticator(transport);
    refreshedApp.messageClient = createC3MessageClient(transport);
    refreshedApp.messageStore = messageStore;
    refreshedApp.tokenStore = tokenStore;
    document.body.append(refreshedApp);
    await waitForText(refreshedApp, "Recovered preview");

    expect(refreshedApp.shadowRoot?.textContent).toContain(
      "Direct conversations",
    );
  });

  it("shows loading and empty states while fetching the first message page", async () => {
    const databaseName = `40c3-messenger-app-test-${crypto.randomUUID()}`;
    const tokenStore = createBrowserTokenStore({ databaseName });
    await tokenStore.saveToken("participant-token");
    let resolveMessageList: ((response: Response) => void) | undefined;
    const messageList = new Promise<Response>((resolve) => {
      resolveMessageList = resolve;
    });
    let messageListRequestCount = 0;
    const transport = createC3Transport({
      baseUrl: "https://api.c3.test/",
      fetchImpl: async (input, init) => {
        const url = requestUrlFromInput(input);
        if (url.pathname.endsWith("/auth/me/")) {
          return Response.json({ data: { user: { username: "ada" } } });
        }
        if (init?.method === "OPTIONS") {
          return Response.json({
            methods: ["GET", "POST", "OPTIONS"],
            can_send: true,
          });
        }
        if (url.searchParams.get("pageSize") === "1") {
          return emptyMessageListResponse();
        }
        messageListRequestCount += 1;
        if (messageListRequestCount > 1) {
          return Response.json({
            data: [
              createMessage(
                "new-message",
                "ada",
                "lin",
                "2026-12-21T14:00:00Z",
                "New message",
                "New message preview",
              ),
            ],
            pagination: { page_size: 25, page: 1, total: 1 },
          });
        }
        return messageList;
      },
    });
    const app = document.createElement("messenger-app");
    app.authenticator = createC3Authenticator(transport);
    app.messageClient = createC3MessageClient(transport);
    app.messageStore = createBrowserMessageStore({
      databaseName: `${databaseName}-messages`,
    });
    app.tokenStore = tokenStore;
    document.body.append(app);

    await waitForSelector(app, 'section[aria-busy="true"]');
    expect(app.shadowRoot?.textContent).toContain("Direct conversations");
    resolveMessageList?.(
      Response.json({
        data: [],
        pagination: { page_size: 25, page: 1, total: 0 },
      }),
    );
    await waitForText(app, "No recent Messages.");
    await waitForMessageLoadingToFinish(app);

    expect(
      app.shadowRoot?.querySelector(
        'ul[aria-label="Recent Direct conversations"]',
      ),
    ).toBeNull();
    expect(
      app.shadowRoot?.querySelector('button[aria-label="Refresh messages"]'),
    ).toBeNull();
    expect(messageListRequestCount).toBe(1);
  });

  it("sends a plain-text message and creates the Contact after success", async () => {
    const databaseName = `40c3-messenger-app-test-${crypto.randomUUID()}`;
    const tokenStore = createBrowserTokenStore({ databaseName });
    await tokenStore.saveToken("participant-token");
    const messageStore = createBrowserMessageStore({
      databaseName: `${databaseName}-messages`,
    });
    let sentPayload: unknown;
    const sentAuthorizations: string[] = [];
    const transport = createC3Transport({
      baseUrl: "https://api.c3.test/",
      fetchImpl: async (input, init) => {
        const url = requestUrlFromInput(input);
        if (url.pathname.endsWith("/auth/me/")) {
          return Response.json({ data: { user: { username: "ada" } } });
        }
        if (init?.method === "OPTIONS") {
          return Response.json({
            methods: ["GET", "POST", "OPTIONS"],
            can_send: true,
          });
        }
        if (url.pathname.endsWith("/messages/") && init?.method === "POST") {
          sentPayload = JSON.parse(String(init.body));
          sentAuthorizations.push(
            new Headers(init.headers).get("Authorization") ?? "",
          );
          return Response.json(
            {
              data: {
                id: "sent-message",
                timestamp: "2026-12-21T15:00:00Z",
                subject: "Hello Lin",
                body: "Hello Lin",
                sender: { username: "ada" },
                recipient: { username: "lin" },
              },
            },
            { status: 201 },
          );
        }
        return url.searchParams.get("pageSize") === "1"
          ? emptyMessageListResponse()
          : emptyMessageListResponse(25);
      },
    });
    const app = document.createElement("messenger-app");
    app.authenticator = createC3Authenticator(transport);
    app.messageClient = createC3MessageClient(transport);
    app.messageStore = messageStore;
    app.outboxStore = createBrowserOutboxStore({
      databaseName: `${databaseName}-outbox`,
    });
    app.tokenStore = tokenStore;
    document.body.append(app);

    await showView(app, "Settings");
    await waitForText(app, "Sending: Available");
    await showView(app, "Contacts");
    await waitForMessageLoadingToFinish(app);
    expect(
      app.shadowRoot?.querySelector(
        'ul[aria-label="Recent Direct conversations"]',
      ),
    ).toBeNull();
    await startNewDirectConversation(app);

    const root = app.shadowRoot;
    const recipient = root?.querySelector<HTMLInputElement>(
      'input[name="recipient_username"]',
    );
    const body = root?.querySelector<HTMLTextAreaElement>(
      'textarea[name="body"]',
    );
    const form = root?.querySelector<HTMLFormElement>("form.message-form");
    expect(recipient).not.toBeNull();
    expect(body).not.toBeNull();
    expect(form).not.toBeNull();
    expect(root?.querySelector('[name="subject"]')).toBeNull();
    if (!recipient || !body || !form) return;

    recipient.value = "lin";
    body.value = "Hello Lin";
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await waitForText(app, "Message sent to lin.");
    expect(
      root?.querySelector('ul[aria-label="Messages with lin"]'),
    ).not.toBeNull();

    expect(sentPayload).toEqual({
      recipient_username: "lin",
      subject: "Hello Lin",
      body: "Hello Lin",
    });
    expect(sentAuthorizations).toEqual(["Bearer participant-token"]);
    expect(root?.querySelector<HTMLOptionElement>(
      "#message-recipient",
    )?.value).toBe("lin");
    await showView(app, "Contacts");
    expect(
      root?.querySelector(
        'ul[aria-label="Recent Direct conversations"] > li > h3',
      )?.querySelector(".conversation-name")?.textContent?.trim(),
    ).toBe("lin");
    expect(root?.textContent).toContain("Hello Lin");

    app.remove();
    const reloadedApp = document.createElement("messenger-app");
    reloadedApp.messageStore = messageStore;
    document.body.append(reloadedApp);
    await waitForText(reloadedApp, "Hello Lin");
    expect(
      reloadedApp.shadowRoot?.querySelector(
        'ul[aria-label="Recent Direct conversations"] > li > h3',
      )?.querySelector(".conversation-name")?.textContent?.trim(),
    ).toBe("lin");
  });

  it("preserves drafts and queued Messages across app reloads", async () => {
    const databaseName = `40c3-messenger-offline-test-${crypto.randomUUID()}`;
    const tokenStore = createBrowserTokenStore({ databaseName });
    await tokenStore.saveToken("participant-token");
    let online = true;
    let sendCount = 0;
    const transport = createC3Transport({
      baseUrl: "https://api.c3.test/",
      fetchImpl: async (input, init) => {
        if (!online) throw new TypeError("Network unavailable.");
        const url = requestUrlFromInput(input);
        if (url.pathname.endsWith("/auth/me/")) {
          return Response.json({ data: { user: { username: "ada" } } });
        }
        if (init?.method === "OPTIONS") {
          return Response.json({
            methods: ["GET", "POST", "OPTIONS"],
            can_send: true,
          });
        }
        if (url.pathname.endsWith("/messages/") && init?.method === "POST") {
          sendCount += 1;
          const payload = JSON.parse(String(init.body));
          return Response.json(
            {
              data: {
                id: `sent-${sendCount}`,
                timestamp: "2026-12-21T15:00:00Z",
                subject: payload.subject,
                body: payload.body,
                sender: { username: "ada" },
                recipient: { username: payload.recipient_username },
              },
            },
            { status: 201 },
          );
        }
        return emptyMessageListResponse();
      },
    });
    const createApp = () => {
      const app = document.createElement("messenger-app");
      app.authenticator = createC3Authenticator(transport);
      app.messageClient = createC3MessageClient(transport);
      app.messageStore = createBrowserMessageStore({
        databaseName: `${databaseName}-messages`,
      });
      app.outboxStore = createBrowserOutboxStore({
        databaseName: `${databaseName}-outbox`,
      });
      app.draftStore = createBrowserDraftStore({
        databaseName: `${databaseName}-drafts`,
      });
      app.tokenStore = createBrowserTokenStore({ databaseName });
      return app;
    };

    const firstPage = createApp();
    document.body.append(firstPage);
    await showView(firstPage, "Settings");
    await waitForText(firstPage, "Sending: Available");
    await showView(firstPage, "Contacts");
    await waitForMessageLoadingToFinish(firstPage);
    firstPage.remove();

    online = false;
    setNavigatorOnline(false);
    const offlinePage = createApp();
    document.body.append(offlinePage);
    await startNewDirectConversation(offlinePage);
    await waitForText(offlinePage, "Conversation");

    const recipient = offlinePage.shadowRoot?.querySelector<HTMLInputElement>(
      'input[name="recipient_username"]',
    );
    const body = offlinePage.shadowRoot?.querySelector<HTMLTextAreaElement>(
      'textarea[name="body"]',
    );
    const form = offlinePage.shadowRoot?.querySelector<HTMLFormElement>(
      "form.message-form",
    );
    expect(recipient).not.toBeNull();
    expect(body).not.toBeNull();
    expect(form).not.toBeNull();
    if (!recipient || !body || !form) return;

    recipient.value = "lin";
    body.value = "A draft before the app update";
    recipient.dispatchEvent(new Event("input", { bubbles: true }));
    body.dispatchEvent(new Event("input", { bubbles: true }));
    const draftStore = createBrowserDraftStore({
      databaseName: `${databaseName}-drafts`,
    });
    await waitForDraft(draftStore, {
      recipient: "lin",
      body: "A draft before the app update",
    });
    offlinePage.remove();

    const resumedPage = createApp();
    document.body.append(resumedPage);
    await waitForMainHeading(resumedPage, "Conversation");
    const restoredRecipient =
      resumedPage.shadowRoot?.querySelector<HTMLInputElement>(
        'input[name="recipient_username"]',
      );
    const restoredBody = resumedPage.shadowRoot?.querySelector<HTMLTextAreaElement>(
      'textarea[name="body"]',
    );
    const restoredForm = resumedPage.shadowRoot?.querySelector<HTMLFormElement>(
      "form.message-form",
    );
    expect(restoredRecipient?.value).toBe("lin");
    expect(restoredBody?.value).toBe("A draft before the app update");
    expect(restoredForm).not.toBeNull();
    if (!restoredRecipient || !restoredBody || !restoredForm) return;

    restoredBody.value = "A Message composed offline";
    restoredBody.dispatchEvent(new Event("input", { bubbles: true }));
    await waitForDraft(draftStore, {
      recipient: "lin",
      body: "A Message composed offline",
    });
    restoredForm.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
    await waitForText(resumedPage, "Queued");
    expect(sendCount).toBe(0);
    expect(
      resumedPage.shadowRoot?.querySelector(
        'ul[aria-label="Recent Direct conversations"]',
      ),
    ).toBeNull();
    await waitForDraft(draftStore, { recipient: "", body: "" });
    resumedPage.remove();

    const reloadedPage = createApp();
    document.body.append(reloadedPage);
    await waitForText(reloadedPage, "A Message composed offline");
    await waitForText(reloadedPage, "Queued");
    await waitForMainHeading(reloadedPage, "Conversation");
    expect(sendCount).toBe(0);
    expect(
      reloadedPage.shadowRoot?.querySelector(
        'ul[aria-label="Recent Direct conversations"]',
      ),
    ).toBeNull();

    online = true;
    setNavigatorOnline(true);
    window.dispatchEvent(new Event("online"));
    await waitForText(reloadedPage, "Message sent to lin.");
    await showView(reloadedPage, "Contacts");
    const contact = await waitForSelector<HTMLLIElement>(
      reloadedPage,
      'ul[aria-label="Recent Direct conversations"] > li',
    );
    expect(
      contact.querySelector(".conversation-name")?.textContent?.trim(),
    ).toBe("lin");
    contact.querySelector<HTMLButtonElement>(
      'button[aria-label="Open conversation with lin"]',
    )?.click();
    expect(sendCount).toBe(1);
    await expect(
      createBrowserOutboxStore({
        databaseName: `${databaseName}-outbox`,
      }).list(),
    ).resolves.toEqual([]);
    expect(reloadedPage.shadowRoot?.textContent).toContain(
      "A Message composed offline",
    );
    await showView(reloadedPage, "Contacts");
    expect(
      reloadedPage.shadowRoot?.querySelector(
        'ul[aria-label="Recent Direct conversations"] > li > h3',
      )?.querySelector(".conversation-name")?.textContent?.trim(),
    ).toBe("lin");
  });

  it("keeps a rejected offline Message visible after a page reload", async () => {
    const databaseName = `40c3-messenger-rejected-offline-test-${crypto.randomUUID()}`;
    const tokenStore = createBrowserTokenStore({ databaseName });
    await tokenStore.saveToken("participant-token");
    let online = true;
    const transport = createC3Transport({
      baseUrl: "https://api.c3.test/",
      fetchImpl: async (input, init) => {
        if (!online) throw new TypeError("Network unavailable.");
        const url = requestUrlFromInput(input);
        if (url.pathname.endsWith("/auth/me/")) {
          return Response.json({ data: { user: { username: "ada" } } });
        }
        if (init?.method === "OPTIONS") {
          return Response.json({
            methods: ["GET", "POST", "OPTIONS"],
            can_send: true,
          });
        }
        if (url.pathname.endsWith("/messages/") && init?.method === "POST") {
          return new Response(null, { status: 422 });
        }
        return emptyMessageListResponse();
      },
    });
    const createApp = () => {
      const app = document.createElement("messenger-app");
      app.authenticator = createC3Authenticator(transport);
      app.messageClient = createC3MessageClient(transport);
      app.outboxStore = createBrowserOutboxStore({
        databaseName: `${databaseName}-outbox`,
      });
      app.tokenStore = createBrowserTokenStore({ databaseName });
      return app;
    };

    const onlinePage = createApp();
    document.body.append(onlinePage);
    await showView(onlinePage, "Settings");
    await waitForText(onlinePage, "Sending: Available");
    await showView(onlinePage, "Contacts");
    await waitForMessageLoadingToFinish(onlinePage);
    onlinePage.remove();

    online = false;
    setNavigatorOnline(false);
    const offlinePage = createApp();
    document.body.append(offlinePage);
    await startNewDirectConversation(offlinePage);
    await waitForText(offlinePage, "Conversation");
    const recipient = offlinePage.shadowRoot?.querySelector<HTMLInputElement>(
      'input[name="recipient_username"]',
    );
    const body = offlinePage.shadowRoot?.querySelector<HTMLTextAreaElement>(
      'textarea[name="body"]',
    );
    const form = offlinePage.shadowRoot?.querySelector<HTMLFormElement>(
      "form.message-form",
    );
    expect(recipient).not.toBeNull();
    expect(body).not.toBeNull();
    expect(form).not.toBeNull();
    if (!recipient || !body || !form) return;

    recipient.value = "lin";
    body.value = "A Message rejected after reload";
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await waitForText(offlinePage, "Queued");
    offlinePage.remove();

    const reloadedPage = createApp();
    document.body.append(reloadedPage);
    await waitForText(reloadedPage, "A Message rejected after reload");
    await waitForText(reloadedPage, "Queued");

    online = true;
    setNavigatorOnline(true);
    window.dispatchEvent(new Event("online"));
    await waitForText(reloadedPage, "Not sent.");
    await waitForText(
      reloadedPage,
      "This recipient does not accept Messages from you, or this Message was blocked.",
    );
    await showView(reloadedPage, "Contacts");

    const failedContact =
      reloadedPage.shadowRoot?.querySelector<HTMLButtonElement>(
        'button[aria-label="Open conversation with lin"]',
      );
    expect(
      failedContact
        ?.querySelector(".conversation-preview")
        ?.textContent?.trim(),
    ).toBe("You: A Message rejected after reload");
    expect(
      failedContact?.querySelector(
        '.conversation-delivery svg[data-icon="swirl"]',
      ),
    ).not.toBeNull();
    expect(
      reloadedPage.shadowRoot?.querySelector(".outgoing-messages-section"),
    ).toBeNull();
    expect(failedContact).not.toBeNull();
    failedContact?.click();
    await waitForText(reloadedPage, "Conversation");
    const thread = reloadedPage.shadowRoot?.querySelector(
      'ul[aria-label="Messages with lin"]',
    );
    expect(thread?.textContent).toContain("A Message rejected after reload");
    expect(thread?.textContent).toContain("Not sent.");
    await expect(
      createBrowserOutboxStore({
        databaseName: `${databaseName}-outbox`,
      }).list(),
    ).resolves.toEqual([
      expect.objectContaining({
        body: "A Message rejected after reload",
        status: "failed",
      }),
    ]);
  });

  it("shows uncertain delivery after a network failure and does not retry it after reload", async () => {
    const databaseName = `40c3-messenger-uncertain-test-${crypto.randomUUID()}`;
    const tokenStore = createBrowserTokenStore({ databaseName });
    await tokenStore.saveToken("participant-token");
    let sendCount = 0;
    const transport = createC3Transport({
      baseUrl: "https://api.c3.test/",
      fetchImpl: async (input, init) => {
        const url = requestUrlFromInput(input);
        if (url.pathname.endsWith("/auth/me/")) {
          return Response.json({ data: { user: { username: "ada" } } });
        }
        if (init?.method === "OPTIONS") {
          return Response.json({
            methods: ["GET", "POST", "OPTIONS"],
            can_send: true,
          });
        }
        if (url.pathname.endsWith("/messages/") && init?.method === "POST") {
          sendCount += 1;
          if (sendCount === 1) throw new TypeError("Network unavailable.");
          return Response.json(
            {
              data: {
                id: "should-not-be-sent-again",
                timestamp: "2026-12-21T15:00:00Z",
                subject: "Hello Lin",
                body: "Hello Lin",
                sender: { username: "ada" },
                recipient: { username: "lin" },
              },
            },
            { status: 201 },
          );
        }
        return emptyMessageListResponse();
      },
    });
    const createApp = () => {
      const app = document.createElement("messenger-app");
      app.authenticator = createC3Authenticator(transport);
      app.messageClient = createC3MessageClient(transport);
      app.outboxStore = createBrowserOutboxStore({
        databaseName: `${databaseName}-outbox`,
      });
      app.tokenStore = createBrowserTokenStore({ databaseName });
      return app;
    };

    const app = createApp();
    document.body.append(app);
    await showView(app, "Settings");
    await waitForText(app, "Sending: Available");
    await showView(app, "Contacts");
    await waitForMessageLoadingToFinish(app);
    await startNewDirectConversation(app);
    const recipient = app.shadowRoot?.querySelector<HTMLInputElement>(
      'input[name="recipient_username"]',
    );
    const body = app.shadowRoot?.querySelector<HTMLTextAreaElement>(
      'textarea[name="body"]',
    );
    const form = app.shadowRoot?.querySelector<HTMLFormElement>(
      "form.message-form",
    );
    expect(recipient).not.toBeNull();
    expect(body).not.toBeNull();
    expect(form).not.toBeNull();
    if (!recipient || !body || !form) return;

    recipient.value = "lin";
    body.value = "Delivery may have succeeded";
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await waitForText(app, "Delivery uncertain");
    expect(sendCount).toBe(1);
    app.remove();

    const reloadedApp = createApp();
    document.body.append(reloadedApp);
    await waitForText(reloadedApp, "Delivery uncertain");
    expect(sendCount).toBe(1);
    await expect(
      createBrowserOutboxStore({
        databaseName: `${databaseName}-outbox`,
      }).list(),
    ).resolves.toEqual([
      expect.objectContaining({ status: "uncertain" }),
    ]);
  });

  it("shows each documented send failure without creating a Contact", async () => {
    const failures: Array<{
      status: number;
      message: string;
      retryAfter?: string;
    }> = [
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
      const databaseName = `40c3-messenger-app-test-${crypto.randomUUID()}`;
      const tokenStore = createBrowserTokenStore({ databaseName });
      await tokenStore.saveToken("participant-token");
      const transport = createC3Transport({
        baseUrl: "https://api.c3.test/",
        fetchImpl: async (input, init) => {
          const url = requestUrlFromInput(input);
          if (url.pathname.endsWith("/auth/me/")) {
            return Response.json({ data: { user: { username: "ada" } } });
          }
          if (init?.method === "OPTIONS") {
            return Response.json({
              methods: ["GET", "POST", "OPTIONS"],
              can_send: true,
            });
          }
          if (init?.method === "POST") {
            return new Response(null, {
              status: failure.status,
              headers: failure.retryAfter
                ? { "Retry-After": failure.retryAfter }
                : undefined,
            });
          }
          return url.searchParams.get("pageSize") === "1"
            ? emptyMessageListResponse()
            : emptyMessageListResponse(25);
        },
      });
      const app = document.createElement("messenger-app");
      app.authenticator = createC3Authenticator(transport);
      app.messageClient = createC3MessageClient(transport);
      app.outboxStore = createBrowserOutboxStore({
        databaseName: `${databaseName}-outbox`,
      });
      app.tokenStore = tokenStore;
      document.body.append(app);

      await showView(app, "Settings");
      await waitForText(app, "Sending: Available");
      await showView(app, "Contacts");
      await waitForMessageLoadingToFinish(app);
      await startNewDirectConversation(app);
      const root = app.shadowRoot;
      const recipient = root?.querySelector<HTMLInputElement>(
        'input[name="recipient_username"]',
      );
      const body = root?.querySelector<HTMLTextAreaElement>(
        'textarea[name="body"]',
      );
      const form = root?.querySelector<HTMLFormElement>("form.message-form");
      expect(recipient).not.toBeNull();
      expect(body).not.toBeNull();
      expect(form).not.toBeNull();
      if (!recipient || !body || !form) return;

      recipient.value = "lin";
      body.value = "Hello Lin";
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await waitForText(app, failure.message);

      expect(
        root?.querySelector(
          'ul[aria-label="Recent Direct conversations"] > li',
        ),
      ).toBeNull();
      if (failure.status === 503) {
        expect(
          root?.querySelector<HTMLButtonElement>(".message-form button")
            ?.disabled,
        ).toBe(true);
      }
      app.remove();
    }
  });

  it("keeps the active account unchanged while a Message send is pending", async () => {
    const databaseName = `40c3-messenger-app-test-${crypto.randomUUID()}`;
    const tokenStore = createBrowserTokenStore({ databaseName });
    await tokenStore.saveToken("ada-token");
    const authenticationTokens: string[] = [];
    let resolvePendingSend: ((response: Response) => void) | undefined;
    let notifySendStarted: (() => void) | undefined;
    const sendStarted = new Promise<void>((resolve) => {
      notifySendStarted = resolve;
    });
    const pendingSend = new Promise<Response>((resolve) => {
      resolvePendingSend = resolve;
    });
    const transport = createC3Transport({
      baseUrl: "https://api.c3.test/",
      fetchImpl: async (input, init) => {
        const url = requestUrlFromInput(input);
        if (url.pathname.endsWith("/auth/me/")) {
          const authorization = new Headers(init?.headers).get("Authorization");
          if (authorization) authenticationTokens.push(authorization);
          const username =
            authorization === "Bearer bob-token" ? "bob" : "ada";
          return Response.json({ data: { user: { username } } });
        }
        if (init?.method === "OPTIONS") {
          return Response.json({
            methods: ["GET", "POST", "OPTIONS"],
            can_send: true,
          });
        }
        if (init?.method === "POST") {
          notifySendStarted?.();
          return pendingSend;
        }
        return url.searchParams.get("pageSize") === "1"
          ? emptyMessageListResponse()
          : emptyMessageListResponse(25);
      },
    });
    const app = document.createElement("messenger-app");
    app.authenticator = createC3Authenticator(transport);
    app.messageClient = createC3MessageClient(transport);
    app.outboxStore = createBrowserOutboxStore({
      databaseName: `${databaseName}-outbox`,
    });
    app.tokenStore = tokenStore;
    document.body.append(app);

    await showView(app, "Settings");
    await waitForText(app, "Sending: Available");
    await showView(app, "Contacts");
    await waitForMessageLoadingToFinish(app);
    await startNewDirectConversation(app);
    const root = app.shadowRoot;
    const recipient = root?.querySelector<HTMLInputElement>(
      'input[name="recipient_username"]',
    );
    const body = root?.querySelector<HTMLTextAreaElement>(
      'textarea[name="body"]',
    );
    const messageForm = root?.querySelector<HTMLFormElement>(
      "form.message-form",
    );
    expect(recipient).not.toBeNull();
    expect(body).not.toBeNull();
    expect(messageForm).not.toBeNull();
    if (!recipient || !body || !messageForm) return;

    recipient.value = "lin";
    body.value = "Hello Lin";
    messageForm.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
    await sendStarted;
    await showView(app, "Settings");
    const accountInput = root?.querySelector<HTMLInputElement>("#api-token");
    const accountForm = root?.querySelector<HTMLFormElement>("form.auth-form");
    const connect = root?.querySelector<HTMLButtonElement>(
      "form.auth-form button",
    );
    expect(accountInput).not.toBeNull();
    expect(accountForm).not.toBeNull();
    expect(connect).not.toBeNull();
    if (!accountInput || !accountForm) return;
    const accountChangeWasDisabled =
      accountInput.disabled && Boolean(connect?.disabled);

    accountInput.value = "bob-token";
    accountForm.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
    if (authenticationTokens.includes("Bearer bob-token")) {
      await waitForText(app, "Signed in as bob");
    }

    expect(resolvePendingSend).not.toBeUndefined();
    if (!resolvePendingSend) return;
    resolvePendingSend(
      Response.json(
        {
          data: {
            id: "sent-message",
            timestamp: "2026-12-21T15:00:00Z",
            subject: "Hello Lin",
            body: "Hello Lin",
            sender: { username: "ada" },
            recipient: { username: "lin" },
          },
        },
        { status: 201 },
      ),
    );
    await showView(app, "Contacts");
    const contact = await waitForSelector<HTMLLIElement>(
      app,
      'ul[aria-label="Recent Direct conversations"] > li',
    );
    const openButton = contact.querySelector<HTMLButtonElement>(
      'button[aria-label="Open conversation with lin"]',
    );
    expect(openButton).not.toBeNull();
    openButton?.click();
    await app.updateComplete;
    await waitForText(app, "Message sent to lin.");
    await showView(app, "Settings");

    expect(accountChangeWasDisabled).toBe(true);
    expect(authenticationTokens).toEqual(["Bearer ada-token"]);
    expect(root?.textContent).toContain("Signed in as ada");
  });
});

function createMessage(
  id: string,
  sender: string,
  recipient: string,
  timestamp: string,
  subject: string,
  body: string,
) {
  return {
    id,
    timestamp,
    in_reply_to: null,
    subject,
    body,
    sender: { username: sender },
    recipient: { username: recipient },
    read: false,
    has_responded: false,
  };
}

function freezeSystemTime(timestamp: string): () => void {
  const originalDate = globalThis.Date;
  const frozenTime = originalDate.parse(timestamp);
  globalThis.Date = new Proxy(originalDate, {
    construct(target, args) {
      return Reflect.construct(target, args.length > 0 ? args : [frozenTime]);
    },
    get(target, property, receiver) {
      if (property === "now") return () => frozenTime;
      return Reflect.get(target, property, receiver);
    },
  });
  return () => {
    globalThis.Date = originalDate;
  };
}

type TestMessengerApp = HTMLElement & { updateComplete: Promise<unknown> };

async function showView(
  app: TestMessengerApp,
  view: "Contacts" | "Settings",
): Promise<void> {
  await app.updateComplete;
  const url = new URL(window.location.href);
  if (url.searchParams.has("settings")) {
    await waitForMainHeading(app, "Settings");
  } else if (url.searchParams.get("conversation")) {
    await waitForMainHeading(app, "Conversation");
  }
  const heading = () =>
    app.shadowRoot?.querySelector("main h1")?.textContent?.trim();
  if (view === "Settings") {
    if (heading() === "Settings") return;
    const settingsButton = app.shadowRoot?.querySelector<HTMLButtonElement>(
      'nav[aria-label="Primary"] button[aria-label="Settings"]',
    );
    if (!settingsButton) throw new Error("Settings navigation is unavailable.");
    settingsButton.click();
    await waitForMainHeading(app, "Settings");
    return;
  }

  if (heading() === "Settings") {
    app.shadowRoot
      ?.querySelector<HTMLButtonElement>(
        'nav[aria-label="Primary"] button[aria-label="Settings"]',
      )
      ?.click();
    await waitForMainHeadingNot(app, "Settings");
  }
  if (heading() === "Conversation") {
    app.shadowRoot
      ?.querySelector<HTMLButtonElement>(
        'button[aria-label="Back to conversations"]',
      )
      ?.click();
    await waitForMainHeading(app, "Contacts");
  }
}

async function startNewDirectConversation(
  app: TestMessengerApp,
): Promise<void> {
  await showView(app, "Contacts");
  const button = app.shadowRoot?.querySelector<HTMLButtonElement>(
    'button[aria-label="Start a Direct conversation"]',
  );
  if (!button) throw new Error("Starting a Direct conversation is unavailable.");
  button.click();
  await waitForSelector(app, "form.new-chat-form");
  const nameInput = app.shadowRoot?.querySelector<HTMLInputElement>(
    'input[name="contact_username"]',
  );
  const form = app.shadowRoot?.querySelector<HTMLFormElement>(
    "form.new-chat-form",
  );
  if (!nameInput || !form) {
    throw new Error("The new chat form is unavailable.");
  }
  nameInput.value = "lin";
  form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  await app.updateComplete;
  await waitForSelector(app, "form.message-form");
}

async function waitForSelector<T extends Element>(
  app: TestMessengerApp,
  selector: string,
): Promise<T> {
  const deadline = Date.now() + 1_000;
  while (Date.now() < deadline) {
    await app.updateComplete;
    const element = app.shadowRoot?.querySelector<T>(selector);
    if (element) return element;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(`Timed out waiting for selector "${selector}".`);
}

async function waitForSelectValue(
  app: TestMessengerApp,
  selector: string,
  expected: string,
): Promise<HTMLSelectElement> {
  const deadline = Date.now() + 1_000;
  while (Date.now() < deadline) {
    await app.updateComplete;
    const select =
      app.shadowRoot?.querySelector<HTMLSelectElement>(selector) ?? null;
    if (select?.value === expected) return select;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(`Timed out waiting for select value "${expected}".`);
}

async function waitForCheckboxState(
  app: TestMessengerApp,
  selector: string,
  checked: boolean,
): Promise<HTMLInputElement> {
  const deadline = Date.now() + 1_000;
  while (Date.now() < deadline) {
    await app.updateComplete;
    const checkbox =
      app.shadowRoot?.querySelector<HTMLInputElement>(selector) ?? null;
    if (checkbox?.checked === checked) return checkbox;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(`Timed out waiting for checkbox state in "${selector}".`);
}

async function waitForText(
  app: TestMessengerApp,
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

function notificationMessages(app: TestMessengerApp): string[] {
  return Array.from(
    app.shadowRoot?.querySelectorAll(".toast > span") ?? [],
    (notification) => notification.textContent?.trim() ?? "",
  );
}

async function waitForMainHeading(
  app: TestMessengerApp,
  expected: string,
): Promise<void> {
  const deadline = Date.now() + 1_000;
  while (Date.now() < deadline) {
    await app.updateComplete;
    if (
      app.shadowRoot?.querySelector("main h1")?.textContent?.trim() ===
      expected
    ) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(`Timed out waiting for main heading "${expected}".`);
}

async function waitForMainHeadingNot(
  app: TestMessengerApp,
  excluded: string,
): Promise<void> {
  const deadline = Date.now() + 1_000;
  while (Date.now() < deadline) {
    await app.updateComplete;
    const heading = app.shadowRoot
      ?.querySelector("main h1")
      ?.textContent?.trim();
    if (heading && heading !== excluded) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(`Timed out waiting for main heading other than "${excluded}".`);
}

async function waitForDraft(
  store: ReturnType<typeof createBrowserDraftStore>,
  expected: { recipient: string; body: string },
): Promise<void> {
  const deadline = Date.now() + 1_000;
  while (Date.now() < deadline) {
    const draft = await store.load();
    if (
      draft.recipient === expected.recipient &&
      draft.body === expected.body
    ) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("Timed out waiting for the saved Message draft.");
}

async function waitForMessageLoadingToFinish(
  app: TestMessengerApp,
): Promise<void> {
  const deadline = Date.now() + 1_000;
  while (Date.now() < deadline) {
    await app.updateComplete;
    if (!app.shadowRoot?.querySelector('section[aria-busy="true"]')) {
      return;
    }

    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("Timed out waiting for Messages to finish loading.");
}

function setNavigatorOnline(online: boolean): void {
  Object.defineProperty(window.navigator, "onLine", {
    configurable: true,
    value: online,
  });
}
