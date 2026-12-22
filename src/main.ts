import "./styles.css";
import { createC3Authenticator } from "./c3-auth";
import { createC3MessageClient } from "./c3-messages";
import { createC3Transport } from "./c3-transport";
import { createBrowserMessageStore } from "./message-store";
import { createBrowserOutboxStore } from "./outbox-store";
import { createBrowserDraftStore } from "./draft-store";
import { MessengerApp } from "./messenger-app";
import { createBrowserTokenStore } from "./token-store";
import { createBrowserPushNotificationPreferencesStore } from "./push-notification-preferences";
import { isRecord } from "./guards";
import {
  createBrowserPushAccessApi,
  createBrowserPushAccessClient,
  createBrowserPushConsentStore,
} from "./push-access";
import { createPwaLifecycle, detectPwaCapabilities } from "./pwa";

const app = document.querySelector("messenger-app");
if (!(app instanceof MessengerApp)) {
  throw new Error("The messenger app element is missing.");
}

const transport = createC3Transport({
  baseUrl: "https://api.events.ccc.de/",
});
app.authenticator = createC3Authenticator(transport);
app.messageClient = createC3MessageClient(transport);
app.messageStore = createBrowserMessageStore();
app.outboxStore = createBrowserOutboxStore();
app.draftStore = createBrowserDraftStore();
app.tokenStore = createBrowserTokenStore();
app.notificationPreferencesStore =
  createBrowserPushNotificationPreferencesStore();

const pwaNavigator = navigator as Navigator & { standalone?: boolean };
app.pwaCapabilities = detectPwaCapabilities({
  userAgent: navigator.userAgent,
  platform: navigator.platform,
  maxTouchPoints: navigator.maxTouchPoints,
  legacyStandalone: pwaNavigator.standalone === true,
  displayModeStandalone:
    typeof window.matchMedia === "function" &&
    window.matchMedia("(display-mode: standalone)").matches,
  serviceWorker: "serviceWorker" in navigator && !!navigator.serviceWorker,
  notifications: typeof Notification !== "undefined",
  pushManager: typeof PushManager !== "undefined",
});
app.pushAccessClient = createBrowserPushAccessClient({
  api: createBrowserPushAccessApi(),
  notification:
    typeof Notification === "undefined" ? undefined : Notification,
  serviceWorker:
    "serviceWorker" in navigator ? navigator.serviceWorker : undefined,
  consentStore: createBrowserPushConsentStore(window.localStorage),
});

const pwaLifecycle = createPwaLifecycle({
  serviceWorker:
    "serviceWorker" in navigator ? navigator.serviceWorker : undefined,
  fetchVersion: async () => {
    const version = await fetchAppVersion();
    app.pwaStatus = "";
    return version;
  },
  versionStore: window.localStorage,
  reload: () => window.location.reload(),
  onUpdateAvailable: (available) => {
    app.pwaUpdateAvailable = available;
  },
  onError: (error) => {
    app.pwaStatus = `App update check failed: ${errorMessage(error)}`;
  },
  resumeEvents: {
    window,
    document,
    isVisible: () => document.visibilityState === "visible",
  },
});
app.onApplyPwaUpdate = () => pwaLifecycle.applyUpdate();
void pwaLifecycle.start().catch((error: unknown) => {
  app.pwaStatus = `App update check failed: ${errorMessage(error)}`;
});

async function fetchAppVersion(): Promise<string> {
  const response = await fetch("/version.json", { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`The app version could not be checked (${response.status}).`);
  }
  const payload: unknown = await response.json();
  if (!isRecord(payload) || typeof payload.version !== "string") {
    throw new Error("The app version response is invalid.");
  }
  return payload.version;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
