import { isRecord } from "../guards";

export interface PushRelayState {
  enabled: boolean;
  deviceCount: number;
}

export interface PushAccessState extends PushRelayState {
  localConsent: boolean;
}

export interface PushAccessClient {
  hasLocalConsent(token: string): Promise<boolean>;
  getState(token: string): Promise<PushAccessState>;
  checkState(token: string): Promise<PushAccessState>;
  enable(token: string): Promise<PushAccessState>;
  replaceToken(
    previousToken: string,
    token: string,
  ): Promise<PushAccessState>;
  revoke(token: string): Promise<PushAccessState>;
}

export interface PushConsentStore {
  has(token: string): Promise<boolean>;
  grant(token: string): Promise<void>;
  clear(token: string): Promise<void>;
  replace(previousToken: string, token: string): Promise<void>;
}

export interface PushAccessApi {
  getConfig(): Promise<{ vapidPublicKey: string }>;
  getState(token: string): Promise<PushRelayState>;
  register(
    token: string,
    subscription?: BrowserPushSubscription,
    previousToken?: string,
  ): Promise<PushRelayState>;
  revoke(token: string): Promise<PushRelayState>;
}

export interface PushNotificationApi {
  readonly permission: NotificationPermission;
  requestPermission(): Promise<NotificationPermission>;
}

export interface BrowserPushSubscription {
  readonly endpoint: string;
  toJSON(): unknown;
}

export interface BrowserPushManager {
  getSubscription(): Promise<BrowserPushSubscription | null>;
  subscribe(options: {
    userVisibleOnly: boolean;
    applicationServerKey: Uint8Array<ArrayBuffer>;
  }): Promise<BrowserPushSubscription>;
}

export interface PushServiceWorkerContainer {
  readonly ready: Promise<{ pushManager: BrowserPushManager }>;
}

export type PushFetch = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

export interface BrowserPushAccessClientOptions {
  notification?: PushNotificationApi;
  serviceWorker?: PushServiceWorkerContainer;
  consentStore: PushConsentStore;
  api: PushAccessApi;
}

const consentStorageKey = "fortyC3MessengerPushConsentToken";
const textEncoder = new TextEncoder();

export function createBrowserPushConsentStore(
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem">,
): PushConsentStore {
  const fingerprint = async (token: string): Promise<string> => {
    const digest = await crypto.subtle.digest(
      "SHA-256",
      textEncoder.encode(token),
    );
    return Array.from(new Uint8Array(digest), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
  };

  return {
    async has(token) {
      return storage.getItem(consentStorageKey) === (await fingerprint(token));
    },
    async grant(token) {
      storage.setItem(consentStorageKey, await fingerprint(token));
    },
    async clear(token) {
      if (storage.getItem(consentStorageKey) === (await fingerprint(token))) {
        storage.removeItem(consentStorageKey);
      }
    },
    async replace(previousToken, token) {
      const previousFingerprint = await fingerprint(previousToken);
      if (storage.getItem(consentStorageKey) !== previousFingerprint) {
        throw new Error("Local push consent is unavailable for this token.");
      }
      storage.setItem(consentStorageKey, await fingerprint(token));
    },
  };
}

export function createBrowserPushAccessApi(
  fetchImpl: PushFetch = globalThis.fetch,
): PushAccessApi {
  return {
    getConfig: () => requestVapidConfig(fetchImpl),
    getState: (token) => requestPushState(fetchImpl, token),
    register: (token, subscription, previousToken) =>
      registerPushAccess(fetchImpl, token, subscription, previousToken),
    async revoke(token) {
      const response = await fetchImpl("/api/push-access", {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      return readPushStateResponse(response);
    },
  };
}

export function createBrowserPushAccessClient({
  notification,
  serviceWorker,
  consentStore,
  api,
}: BrowserPushAccessClientOptions): PushAccessClient {
  return {
    hasLocalConsent(token) {
      return consentStore.has(token);
    },

    getState(token) {
      return getConsentedPushState(consentStore, api, token);
    },

    async checkState(token) {
      const state = await api.getState(token);
      await consentStore.grant(token);
      return { ...state, localConsent: true };
    },

    async enable(token) {
      if (!serviceWorker) {
        throw new Error("Service workers are unavailable in this browser.");
      }
      if (!notification) {
        throw new Error("Notifications are unavailable in this browser.");
      }
      await requestNotificationPermission(notification);
      await consentStore.grant(token);

      const { vapidPublicKey } = await api.getConfig();
      const registration = await serviceWorker.ready;
      const existingSubscription =
        await registration.pushManager.getSubscription();
      const subscription =
        existingSubscription ??
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: decodeVapidPublicKey(vapidPublicKey),
        }));
      const state = await api.register(token, subscription);
      return { ...state, localConsent: true };
    },

    async replaceToken(previousToken, token) {
      const hadLocalConsent = await consentStore.has(previousToken);
      const registration =
        hadLocalConsent && serviceWorker
          ? await serviceWorker.ready
          : undefined;
      const subscription = await registration?.pushManager.getSubscription();
      const state = await api.register(
        token,
        subscription ?? undefined,
        previousToken,
      );
      if (hadLocalConsent) {
        await consentStore.replace(previousToken, token);
      } else if (state.enabled) {
        await consentStore.grant(token);
      }
      return {
        ...state,
        localConsent: hadLocalConsent || state.enabled,
      };
    },

    async revoke(token) {
      const state = await api.revoke(token);
      await consentStore.clear(token);
      return { ...state, localConsent: false };
    },
  };
}

async function requestNotificationPermission(
  notification: PushNotificationApi,
): Promise<void> {
  if (notification.permission === "denied") {
    throw new Error("Notification permission is blocked in this browser.");
  }
  if (notification.permission === "granted") return;

  const permission = await notification.requestPermission();
  if (permission !== "granted") {
    throw new Error("Notification permission was not granted.");
  }
}

async function requestPushState(
  fetchImpl: PushFetch,
  token: string,
): Promise<PushRelayState> {
  const response = await fetchImpl("/api/push-access", {
    headers: { Authorization: `Bearer ${token}` },
  });
  return readPushStateResponse(response);
}

async function getConsentedPushState(
  consentStore: PushConsentStore,
  api: PushAccessApi,
  token: string,
): Promise<PushAccessState> {
  if (!(await consentStore.has(token))) {
    return { enabled: false, deviceCount: 0, localConsent: false };
  }
  const state = await api.getState(token);
  return { ...state, localConsent: true };
}

async function requestVapidConfig(
  fetchImpl: PushFetch,
): Promise<{ vapidPublicKey: string }> {
  const response = await fetchImpl("/api/push-config");
  const payload = await readResponseJson(response);
  if (!isRecord(payload) || typeof payload.vapidPublicKey !== "string") {
    throw new Error("The push relay configuration response is invalid.");
  }
  return { vapidPublicKey: payload.vapidPublicKey };
}

async function registerPushAccess(
  fetchImpl: PushFetch,
  token: string,
  subscription?: BrowserPushSubscription,
  previousToken?: string,
): Promise<PushRelayState> {
  const body: {
    subscription?: {
      endpoint: string;
      keys: { p256dh: string; auth: string };
    };
    previousToken?: string;
  } = {};
  if (subscription) body.subscription = readSubscription(subscription);
  if (previousToken) body.previousToken = previousToken;

  const response = await fetchImpl("/api/push-access", {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  return readPushStateResponse(response);
}

function readSubscription(subscription: BrowserPushSubscription): {
  endpoint: string;
  keys: { p256dh: string; auth: string };
} {
  const value = subscription.toJSON();
  if (
    !isRecord(value) ||
    typeof value.endpoint !== "string" ||
    !isRecord(value.keys) ||
    typeof value.keys.p256dh !== "string" ||
    typeof value.keys.auth !== "string"
  ) {
    throw new Error("The browser push subscription is invalid.");
  }
  return {
    endpoint: value.endpoint,
    keys: { p256dh: value.keys.p256dh, auth: value.keys.auth },
  };
}

function decodeVapidPublicKey(value: string): Uint8Array<ArrayBuffer> {
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
    bytes = Uint8Array.from(
      atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "=")),
      (character) => character.charCodeAt(0),
    );
  } catch {
    throw new Error("The push relay public key is invalid.");
  }
  if (bytes.byteLength !== 65 || bytes[0] !== 4) {
    throw new Error("The push relay public key is invalid.");
  }
  return bytes;
}

async function readPushStateResponse(
  response: Response,
): Promise<PushRelayState> {
  const payload = await readResponseJson(response);
  if (
    !isRecord(payload) ||
    typeof payload.enabled !== "boolean" ||
    typeof payload.deviceCount !== "number" ||
    !Number.isInteger(payload.deviceCount) ||
    payload.deviceCount < 0
  ) {
    throw new Error("The push relay response is invalid.");
  }
  return {
    enabled: payload.enabled,
    deviceCount: payload.deviceCount,
  };
}

async function readResponseJson(response: Response): Promise<unknown> {
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    if (!response.ok) {
      throw new Error(`The push relay request failed (HTTP ${response.status}).`);
    }
    throw new Error("The push relay response is invalid.");
  }

  if (!response.ok) {
    const message =
      isRecord(payload) && typeof payload.error === "string"
        ? payload.error
        : `The push relay request failed (HTTP ${response.status}).`;
    throw new Error(message);
  }
  return payload;
}
