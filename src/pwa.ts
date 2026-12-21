export interface PwaCapabilitiesInput {
  userAgent: string;
  platform: string;
  maxTouchPoints: number;
  legacyStandalone: boolean;
  displayModeStandalone: boolean;
  serviceWorker: boolean;
  notifications: boolean;
  pushManager: boolean;
}

export interface PwaCapabilities {
  installed: boolean;
  serviceWorkerSupported: boolean;
  notificationsSupported: boolean;
  pushSupported: boolean;
  iosHomeScreenInstallRequired: boolean;
}

export interface PwaWorker {
  state: string;
  addEventListener(type: "statechange", listener: () => void): void;
  postMessage(message: unknown): void;
}

export interface PwaRegistration {
  waiting: PwaWorker | null;
  installing: PwaWorker | null;
  update(): Promise<unknown>;
  addEventListener(type: "updatefound", listener: () => void): void;
}

export interface PwaServiceWorkerContainer {
  controller: PwaWorker | null;
  register(
    scriptURL: string,
    options: { type: "module"; updateViaCache: "none" },
  ): Promise<PwaRegistration>;
  addEventListener(type: "controllerchange", listener: () => void): void;
}

export interface PwaLifecycleOptions {
  serviceWorker?: PwaServiceWorkerContainer;
  fetchVersion: () => Promise<string>;
  versionStore: Pick<Storage, "getItem" | "setItem">;
  reload: () => void;
  onUpdateAvailable: (available: boolean) => void;
  onError: (error: unknown) => void;
  resumeEvents?: PwaResumeEvents;
}

export interface PwaResumeEvents {
  window: EventTarget;
  document: EventTarget;
  isVisible: () => boolean;
}

export interface PwaLifecycle {
  start(): Promise<void>;
  checkForUpdates(): Promise<void>;
  applyUpdate(): void;
}

const activeVersionStorageKey = "fortyC3MessengerActiveVersion";
const serviceWorkerScript = "/service-worker.js";

export function detectPwaCapabilities(
  input: PwaCapabilitiesInput,
): PwaCapabilities {
  const installed = input.legacyStandalone || input.displayModeStandalone;
  const isIOS =
    /iPhone|iPad|iPod/i.test(input.userAgent) ||
    /iPhone|iPad|iPod/i.test(input.platform) ||
    (input.platform === "MacIntel" && input.maxTouchPoints > 1);
  const iosVersion = isIOS ? readIOSVersion(input.userAgent) : null;
  const iosHomeScreenInstallRequired =
    isIOS &&
    (!installed ||
      iosVersion === null ||
      iosVersion.major < 16 ||
      (iosVersion.major === 16 && iosVersion.minor < 4));
  const browserSupportsPush =
    input.serviceWorker && input.notifications && input.pushManager;

  return {
    installed,
    serviceWorkerSupported: input.serviceWorker,
    notificationsSupported: input.notifications,
    pushSupported:
      browserSupportsPush &&
      (!isIOS || !iosHomeScreenInstallRequired),
    iosHomeScreenInstallRequired,
  };
}

export function createPwaLifecycle({
  serviceWorker,
  fetchVersion,
  versionStore,
  reload,
  onUpdateAvailable,
  onError,
  resumeEvents,
}: PwaLifecycleOptions): PwaLifecycle {
  let registration: PwaRegistration | undefined;
  let activeVersion: string | null = null;
  let isUpdateAvailable = false;
  let applyingUpdate = false;
  let started = false;
  let pendingVersionCheck: Promise<void> | null = null;

  const checkOnResume = (): void => {
    void checkForUpdates().catch(onError);
  };
  const checkWhenVisible = (): void => {
    if (resumeEvents?.isVisible()) checkOnResume();
  };

  const setUpdateAvailable = (): void => {
    if (isUpdateAvailable) return;
    isUpdateAvailable = true;
    onUpdateAvailable(true);
  };

  const reloadForVersion = (): void => {
    if (activeVersion === null) {
      throw new Error("The current app version is unavailable.");
    }
    versionStore.setItem(activeVersionStorageKey, activeVersion);
    reload();
  };

  const handleControllerChange = (): void => {
    if (!applyingUpdate) return;
    applyingUpdate = false;
    reloadForVersion();
  };

  const handleUpdateFound = (): void => {
    const installing = registration?.installing;
    if (!installing) return;
    installing.addEventListener("statechange", () => {
      if (installing.state === "installed" && serviceWorker?.controller) {
        setUpdateAvailable();
      }
    });
  };

  const registerServiceWorker = async (): Promise<void> => {
    if (!serviceWorker || registration) return;
    serviceWorker.addEventListener(
      "controllerchange",
      handleControllerChange,
    );
    registration = await serviceWorker.register(serviceWorkerScript, {
      type: "module",
      updateViaCache: "none",
    });
    registration.addEventListener("updatefound", handleUpdateFound);
    if (registration.waiting && serviceWorker.controller) {
      setUpdateAvailable();
    }
  };

  const checkForUpdates = async (): Promise<void> => {
    if (pendingVersionCheck) return pendingVersionCheck;

    pendingVersionCheck = (async () => {
      const version = await fetchVersion();
      if (!version.trim()) {
        throw new Error("The app version response is empty.");
      }
      activeVersion = version;

      const installedVersion = versionStore.getItem(activeVersionStorageKey);
      if (installedVersion === null) {
        versionStore.setItem(activeVersionStorageKey, version);
      } else if (installedVersion !== version) {
        setUpdateAvailable();
      }

      await registerServiceWorker();
      if (!registration) return;
      await registration.update();
      if (registration.waiting && serviceWorker?.controller) {
        setUpdateAvailable();
      }
    })();

    try {
      await pendingVersionCheck;
    } finally {
      pendingVersionCheck = null;
    }
  };

  return {
    async start() {
      if (started) return;
      started = true;

      resumeEvents?.window.addEventListener("online", checkOnResume);
      resumeEvents?.window.addEventListener("focus", checkOnResume);
      resumeEvents?.window.addEventListener("pageshow", checkOnResume);
      resumeEvents?.document.addEventListener(
        "visibilitychange",
        checkWhenVisible,
      );

      await checkForUpdates();
    },
    checkForUpdates,
    applyUpdate() {
      if (!isUpdateAvailable || activeVersion === null) {
        throw new Error("No app update is available.");
      }

      const waiting = registration?.waiting;
      if (!waiting || !serviceWorker) {
        reloadForVersion();
        return;
      }

      applyingUpdate = true;
      if (!serviceWorker.controller) {
        waiting.addEventListener("statechange", () => {
          if (!applyingUpdate || waiting.state !== "activated") return;
          applyingUpdate = false;
          reloadForVersion();
        });
      }
      waiting.postMessage({ type: "SKIP_WAITING" });
    },
  };
}

function readIOSVersion(
  userAgent: string,
): { major: number; minor: number } | null {
  const match =
    userAgent.match(
      /(?:CPU (?:iPhone )?OS|iPhone OS)\s+(\d+)[._](\d+)/i,
    ) ?? userAgent.match(/Version\/(\d+)\.(\d+)/i);
  if (!match) return null;

  return {
    major: Number(match[1]),
    minor: Number(match[2]),
  };
}
