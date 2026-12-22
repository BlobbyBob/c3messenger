import { describe, expect, it } from "bun:test";
import { createPwaLifecycle, detectPwaCapabilities } from "./pwa";

describe("PWA capabilities", () => {
  const supportedCapabilities = {
    serviceWorker: true,
    notifications: true,
    pushManager: true,
  };

  it("reports the detected capabilities for supported and unsupported browsers", () => {
    expect(
      detectPwaCapabilities({
        ...supportedCapabilities,
        userAgent: "Test browser",
        platform: "Linux",
        maxTouchPoints: 0,
        legacyStandalone: false,
        displayModeStandalone: false,
      }),
    ).toEqual({
      installed: false,
      serviceWorkerSupported: true,
      notificationsSupported: true,
      pushSupported: true,
      iosHomeScreenInstallRequired: false,
    });

    expect(
      detectPwaCapabilities({
        userAgent: "Test browser",
        platform: "Linux",
        maxTouchPoints: 0,
        legacyStandalone: false,
        displayModeStandalone: false,
        serviceWorker: false,
        notifications: false,
        pushManager: false,
      }),
    ).toEqual({
      installed: false,
      serviceWorkerSupported: false,
      notificationsSupported: false,
      pushSupported: false,
      iosHomeScreenInstallRequired: false,
    });
  });

  it("limits iOS push support to Home Screen apps on iOS 16.4 or newer", () => {
    const iosEnvironment = {
      ...supportedCapabilities,
      userAgent:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 16_4 like Mac OS X) AppleWebKit/605.1.15",
      platform: "iPhone",
      maxTouchPoints: 5,
      legacyStandalone: false,
      displayModeStandalone: false,
    };

    expect(detectPwaCapabilities(iosEnvironment).pushSupported).toBe(false);
    expect(
      detectPwaCapabilities({
        ...iosEnvironment,
        displayModeStandalone: true,
      }).pushSupported,
    ).toBe(true);
    expect(
      detectPwaCapabilities({
        ...iosEnvironment,
        userAgent:
          "Mozilla/5.0 (iPhone; CPU iPhone OS 16_3 like Mac OS X) AppleWebKit/605.1.15",
        legacyStandalone: true,
      }).pushSupported,
    ).toBe(false);
  });

  it("offers a changed version without reloading until the participant accepts", async () => {
    let remoteVersion = "build-1";
    let savedVersion: string | null = "build-1";
    let reloadCount = 0;
    const updateStates: boolean[] = [];
    const lifecycle = createPwaLifecycle({
      fetchVersion: async () => remoteVersion,
      versionStore: {
        getItem: () => savedVersion,
        setItem: (_key, value) => {
          savedVersion = value;
        },
      },
      reload: () => {
        reloadCount += 1;
      },
      onUpdateAvailable: (available) => updateStates.push(available),
      onError: (error) => {
        throw error;
      },
    });

    await lifecycle.start();
    expect(updateStates).toEqual([]);
    expect(reloadCount).toBe(0);

    remoteVersion = "build-2";
    await lifecycle.checkForUpdates();
    expect(updateStates).toEqual([true]);
    expect(reloadCount).toBe(0);

    lifecycle.applyUpdate();
    expect(savedVersion).toBe("build-2");
    expect(reloadCount).toBe(1);
  });

  it("checks the app version again when the browser resumes online", async () => {
    let remoteVersion = "build-1";
    let versionChecks = 0;
    let announceUpdate: (() => void) | undefined;
    const updateAnnounced = new Promise<void>((resolve) => {
      announceUpdate = resolve;
    });
    const windowEvents = new window.EventTarget();
    const documentEvents = new window.EventTarget();
    const lifecycle = createPwaLifecycle({
      fetchVersion: async () => {
        versionChecks += 1;
        return remoteVersion;
      },
      versionStore: {
        getItem: () => "build-1",
        setItem: () => {},
      },
      reload: () => {},
      onUpdateAvailable: (available) => {
        if (available) announceUpdate?.();
      },
      onError: (error) => {
        throw error;
      },
      resumeEvents: {
        window: windowEvents,
        document: documentEvents,
        isVisible: () => true,
      },
    });

    await lifecycle.start();
    expect(versionChecks).toBe(1);
    remoteVersion = "build-2";
    windowEvents.dispatchEvent(new Event("online"));
    await updateAnnounced;

    expect(versionChecks).toBe(2);
  });

  it("activates a waiting service worker only after the update is accepted", async () => {
    let reloadCount = 0;
    let controllerChange: (() => void) | undefined;
    let postedMessage: unknown;
    const registration = {
      waiting: {
        state: "installed",
        addEventListener: () => {},
        postMessage: (message: unknown) => {
          postedMessage = message;
        },
      },
      installing: null,
      update: async () => {},
      addEventListener: () => {},
    };
    const lifecycle = createPwaLifecycle({
      serviceWorker: {
        controller: {
          state: "activated",
          addEventListener: () => {},
          postMessage: () => {},
        },
        register: async () => registration,
        addEventListener: (_type, listener) => {
          controllerChange = listener;
        },
      },
      fetchVersion: async () => "build-1",
      versionStore: { getItem: () => "build-1", setItem: () => {} },
      reload: () => {
        reloadCount += 1;
      },
      onUpdateAvailable: () => {},
      onError: (error) => {
        throw error;
      },
    });

    await lifecycle.start();
    expect(reloadCount).toBe(0);

    lifecycle.applyUpdate();
    expect(postedMessage).toEqual({ type: "SKIP_WAITING" });
    expect(reloadCount).toBe(0);

    controllerChange?.();
    expect(reloadCount).toBe(1);
  });

  it("reloads after activating an update when no worker currently controls the page", async () => {
    let reloadCount = 0;
    let stateChange: (() => void) | undefined;
    const waitingWorker = {
      state: "installed",
      addEventListener: (_type: string, listener: () => void) => {
        stateChange = listener;
      },
      postMessage: () => {},
    };
    const lifecycle = createPwaLifecycle({
      serviceWorker: {
        controller: null,
        register: async () => ({
          waiting: waitingWorker,
          installing: null,
          update: async () => {},
          addEventListener: () => {},
        }),
        addEventListener: () => {},
      },
      fetchVersion: async () => "build-2",
      versionStore: { getItem: () => "build-1", setItem: () => {} },
      reload: () => {
        reloadCount += 1;
      },
      onUpdateAvailable: () => {},
      onError: (error) => {
        throw error;
      },
    });

    await lifecycle.start();
    lifecycle.applyUpdate();
    expect(reloadCount).toBe(0);

    waitingWorker.state = "activated";
    stateChange?.();
    expect(reloadCount).toBe(1);
  });
});
