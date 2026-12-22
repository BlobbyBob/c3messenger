import { LitElement, html } from "lit";
import {
  C3ApiError,
  type C3AuthResult,
  type C3Authenticator,
} from "../c3/c3-auth";
import {
  type C3MessageClient,
} from "../c3/c3-messages";
import type { DraftStore, MessageDraft } from "../storage/draft-store";
import {
  createEmptyMessageCache,
  type MessageCache,
  type MessageStore,
} from "../storage/message-store";
import {
  type OutboxMessage,
  type MessageOutbox,
} from "../storage/outbox-store";
import { messengerIcon } from "./messenger-icons";
import { messengerAppStyles } from "./messenger-app-styles";
import type { PushNotificationPreferencesStore } from "../storage/push-notification-preferences";
import { establishNotificationPreviewBaseline } from "../notifications/push-notification-preview";
import { isRecord } from "../guards";
import type {
  PushAccessClient,
  PushAccessState,
} from "../notifications/push-access";
import type { PwaCapabilities } from "../pwa/pwa";
import type { TokenStore } from "../storage/token-store";
import type {
  ThemePreference,
  ThemePreferenceStore,
} from "../storage/theme-preference";
import {
  getConversations as groupConversations,
  errorMessage,
  type AppToast,
  type ToastSeverity,
  shouldSuppressToast,
  toastSeverity,
} from "./messenger-model";
import {
  conversationHistoryStateKey,
  messengerViewHistoryStateKey,
  readConversationHistoryKey,
  readMessengerRoute,
  readMessengerView,
  updateMessengerUrl,
  type MessengerView,
} from "./messenger-routing";
import "./messenger-contacts-view";
import "./messenger-conversation-view";
import "./messenger-settings-view";
import "./messenger-new-contact-dialog";
import {
  MessageHistoryController,
  type MessageHistoryState,
} from "./message-history-controller";
import {
  OutboxController,
  type OutboxState,
} from "./outbox-controller";

const defaultPwaCapabilities: PwaCapabilities = {
  installed: false,
  serviceWorkerSupported: false,
  notificationsSupported: false,
  pushSupported: false,
  iosHomeScreenInstallRequired: false,
};

export class MessengerApp extends LitElement {
  static properties = {
    authenticator: { attribute: false },
    messageClient: { attribute: false },
    messageStore: { attribute: false },
    outboxStore: { attribute: false },
    draftStore: { attribute: false },
    pwaCapabilities: { attribute: false },
    onApplyPwaUpdate: { attribute: false },
    pushAccessClient: { attribute: false },
    tokenStore: { attribute: false },
    notificationPreferencesStore: { attribute: false },
    themePreferenceStore: { attribute: false },
    themePreference: { state: true },
    pwaStatus: { state: true },
    pwaUpdateAvailable: { state: true },
    pwaUpdateApplying: { state: true },
    pushAccessState: { state: true },
    pushAccessKnown: { state: true },
    pushAccessStatus: { state: true },
    isChangingPushAccess: { state: true },
    isInitializing: { state: true },
    isClearingData: { state: true },
    clearDataStatus: { state: true },
    notificationPreviewsEnabled: { state: true },
    notificationSettingsStatus: { state: true },
    isSavingNotificationSettings: { state: true },
    authResult: { state: true },
    statusMessage: { state: true },
    messageCache: { state: true },
    messagesStatus: { state: true },
    isLoadingMessages: { state: true },
    isSynchronizingMessages: { state: true },
    canRetryMessages: { state: true },
    isSubmitting: { state: true },
    isSending: { state: true },
    sendStatus: { state: true },
    draftStatus: { state: true },
    draft: { state: true },
    outboxMessages: { state: true },
    activeConversationKey: { state: true },
    currentView: { state: true },
    contactSearch: { state: true },
    isNewContactDialogOpen: { state: true },
    newContactError: { state: true },
    readStatus: { state: true },
    isMarkingMessagesRead: { state: true },
    toasts: { state: true },
  };

  static styles = messengerAppStyles;

  declare authenticator: C3Authenticator | undefined;
  declare messageClient: C3MessageClient | undefined;
  declare messageStore: MessageStore | undefined;
  declare outboxStore: MessageOutbox | undefined;
  declare draftStore: DraftStore | undefined;
  declare pwaCapabilities: PwaCapabilities;
  declare onApplyPwaUpdate: (() => void) | undefined;
  declare pushAccessClient: PushAccessClient | undefined;
  declare tokenStore: TokenStore | undefined;
  declare notificationPreferencesStore:
    | PushNotificationPreferencesStore
    | undefined;
  declare themePreferenceStore: ThemePreferenceStore | undefined;
  declare private themePreference: ThemePreference;
  declare pwaStatus: string;
  declare pwaUpdateAvailable: boolean;
  declare private pwaUpdateApplying: boolean;
  declare private pushAccessState: PushAccessState;
  declare private pushAccessKnown: boolean;
  declare private pushAccessStatus: string;
  declare private isChangingPushAccess: boolean;
  declare private isInitializing: boolean;
  declare private isClearingData: boolean;
  declare private clearDataStatus: string;
  declare private notificationPreviewsEnabled: boolean;
  declare private notificationSettingsStatus: string;
  declare private isSavingNotificationSettings: boolean;
  declare private authResult: C3AuthResult | null;
  declare private statusMessage: string;
  declare private messageCache: MessageCache;
  declare private messagesStatus: string;
  declare private isLoadingMessages: boolean;
  declare private isSynchronizingMessages: boolean;
  declare private canRetryMessages: boolean;
  declare private isSubmitting: boolean;
  declare private isSending: boolean;
  declare private sendStatus: string;
  declare private draftStatus: string;
  declare private draft: MessageDraft;
  declare private outboxMessages: OutboxMessage[];
  declare private activeConversationKey: string | null;
  declare private currentView: MessengerView;
  declare private contactSearch: string;
  declare private isNewContactDialogOpen: boolean;
  declare private newContactError: string;
  declare private readStatus: string;
  declare private isMarkingMessagesRead: boolean;
  declare private toasts: AppToast[];
  private activeToken: string | null;
  private messageHistory: MessageHistoryController;
  private outboxController: OutboxController;
  private authNeedsRefresh: boolean;
  private draftChanged: boolean;
  private draftSaveQueue: Promise<void>;
  private draftSaveError: unknown | null;
  private draftLoadError: unknown | null;
  private draftReady: Promise<void>;
  private pushAccessRefreshGeneration: number;
  private toastSequence: number;
  private toastTimers: Map<number, number>;
  private hasNotifiedPwaUpdate: boolean;
  private systemThemeQuery: MediaQueryList | null;

  constructor() {
    super();
    this.authResult = null;
    this.statusMessage = "Enter your 40C3 API token to check access.";
    this.messageCache = createEmptyMessageCache();
    this.pwaCapabilities = defaultPwaCapabilities;
    this.pwaStatus = "";
    this.pwaUpdateAvailable = false;
    this.pwaUpdateApplying = false;
    this.pushAccessState = {
      enabled: false,
      deviceCount: 0,
      localConsent: false,
    };
    this.pushAccessKnown = false;
    this.pushAccessStatus = "";
    this.isChangingPushAccess = false;
    this.isInitializing = true;
    this.isClearingData = false;
    this.clearDataStatus = "";
    this.notificationPreviewsEnabled = false;
    this.notificationSettingsStatus = "";
    this.isSavingNotificationSettings = false;
    this.messagesStatus = "Connect to load recent Messages.";
    this.isLoadingMessages = false;
    this.isSynchronizingMessages = false;
    this.canRetryMessages = false;
    this.isSubmitting = false;
    this.isSending = false;
    this.sendStatus = "";
    this.draftStatus = "";
    this.draft = { recipient: "", body: "" };
    this.outboxMessages = [];
    this.activeConversationKey = null;
    this.currentView = "contacts";
    this.contactSearch = "";
    this.isNewContactDialogOpen = false;
    this.newContactError = "";
    this.readStatus = "";
    this.isMarkingMessagesRead = false;
    this.toasts = [];
    this.activeToken = null;
    this.messageHistory = new MessageHistoryController({
      getState: () => this.getMessageHistoryState(),
      updateState: (update) => this.updateMessageHistoryState(update),
    });
    this.outboxController = new OutboxController({
      getState: () => this.getOutboxState(),
      updateState: (update) => this.updateOutboxState(update),
      clearSavedDraft: () => this.clearSavedDraft(),
      useAuthenticatedAccount: (username) =>
        this.useAuthenticatedAccount(username),
    });
    this.authNeedsRefresh = false;
    this.draftChanged = false;
    this.draftSaveQueue = Promise.resolve();
    this.draftSaveError = null;
    this.draftLoadError = null;
    this.draftReady = Promise.resolve();
    this.pushAccessRefreshGeneration = 0;
    this.toastSequence = 0;
    this.toastTimers = new Map();
    this.hasNotifiedPwaUpdate = false;
    this.themePreference = "system";
    this.themePreferenceStore = undefined;
    this.systemThemeQuery = null;
  }

  connectedCallback(): void {
    super.connectedCallback();
    if (typeof window.matchMedia === "function") {
      this.systemThemeQuery = window.matchMedia(
        "(prefers-color-scheme: dark)",
      );
      this.systemThemeQuery.addEventListener(
        "change",
        this.handleSystemThemeChange,
      );
    }
    this.applyThemePreference(this.themePreference);
    window.addEventListener("popstate", this.handlePopState);
    window.addEventListener("online", this.handleResume);
    window.addEventListener("pageshow", this.handleResume);
    window.addEventListener("focus", this.handleResume);
    document.addEventListener("visibilitychange", this.handlePageVisibility);
  }

  disconnectedCallback(): void {
    this.systemThemeQuery?.removeEventListener(
      "change",
      this.handleSystemThemeChange,
    );
    this.systemThemeQuery = null;
    window.removeEventListener("popstate", this.handlePopState);
    window.removeEventListener("online", this.handleResume);
    window.removeEventListener("pageshow", this.handleResume);
    window.removeEventListener("focus", this.handleResume);
    document.removeEventListener("visibilitychange", this.handlePageVisibility);
    this.outboxController.dispose();
    for (const timer of this.toastTimers.values()) {
      window.clearTimeout(timer);
    }
    this.toastTimers.clear();
    this.toasts = [];
    this.hasNotifiedPwaUpdate = false;
    this.messageHistory.cancel();
    super.disconnectedCallback();
  }

  protected updated(changedProperties: Map<PropertyKey, unknown>): void {
    const statusProperties = [
      "pwaStatus",
      "statusMessage",
      "messagesStatus",
      "sendStatus",
      "draftStatus",
      "readStatus",
      "pushAccessStatus",
      "clearDataStatus",
      "newContactError",
    ] as const;

    for (const property of statusProperties) {
      const previousValue = changedProperties.get(property);
      if (typeof previousValue !== "string") continue;
      const message = this[property].trim();
      if (message && !shouldSuppressToast(message)) {
        this.showToast(message, toastSeverity(message));
      }
    }

    if (
      changedProperties.has("authResult") &&
      this.authResult?.canReadMessages &&
      !this.authResult.canSend
    ) {
      this.showToast("Sending is currently unavailable.", "warning");
    }

    if (changedProperties.has("pushAccessState")) {
      const previousState = changedProperties.get("pushAccessState");
      if (isRecord(previousState)) {
        const previousEnabled = previousState.enabled === true;
        const previousDeviceCount =
          typeof previousState.deviceCount === "number"
            ? previousState.deviceCount
            : 0;
        if (
          previousEnabled !== this.pushAccessState.enabled ||
          previousDeviceCount !== this.pushAccessState.deviceCount
        ) {
          this.showToast(
            this.pushAccessState.enabled
              ? `Push notifications are enabled on ${this.pushAccessState.deviceCount} ${this.pushAccessState.deviceCount === 1 ? "device" : "devices"}.`
              : "Push notifications are off.",
            "info",
          );
        }
      }
    }

    if (this.pwaUpdateAvailable && !this.hasNotifiedPwaUpdate) {
      this.hasNotifiedPwaUpdate = true;
      this.showToast("A new app version is ready.", "info");
    } else if (!this.pwaUpdateAvailable) {
      this.hasNotifiedPwaUpdate = false;
    }
  }

  private getMessageHistoryState(): MessageHistoryState {
    return {
      activeToken: this.activeToken,
      authResult: this.authResult,
      messageClient: this.messageClient,
      messageStore: this.messageStore,
      messageCache: this.messageCache,
      messagesStatus: this.messagesStatus,
      isLoadingMessages: this.isLoadingMessages,
      isSynchronizingMessages: this.isSynchronizingMessages,
      canRetryMessages: this.canRetryMessages,
      activeConversationKey: this.activeConversationKey,
      isClearingData: this.isClearingData,
      readStatus: this.readStatus,
      isMarkingMessagesRead: this.isMarkingMessagesRead,
    };
  }

  private updateMessageHistoryState(
    update: Partial<MessageHistoryState>,
  ): void {
    Object.assign(this, update);
  }

  private getOutboxState(): OutboxState {
    return {
      activeToken: this.activeToken,
      authenticator: this.authenticator,
      messageClient: this.messageClient,
      messageStore: this.messageStore,
      outboxStore: this.outboxStore,
      tokenStore: this.tokenStore,
      authResult: this.authResult,
      messageCache: this.messageCache,
      outboxMessages: this.outboxMessages,
      isClearingData: this.isClearingData,
      isSending: this.isSending,
      authNeedsRefresh: this.authNeedsRefresh,
      sendStatus: this.sendStatus,
    };
  }

  private updateOutboxState(update: Partial<OutboxState>): void {
    Object.assign(this, update);
  }

  private showToast(message: string, severity: ToastSeverity): void {
    const text = message.trim();
    if (!text) return;

    const id = ++this.toastSequence;
    const toast: AppToast = { id, message: text, severity };
    const nextToasts = [...this.toasts, toast];
    if (nextToasts.length > 3) {
      const removedToast = nextToasts.shift();
      if (removedToast) {
        const timer = this.toastTimers.get(removedToast.id);
        if (timer !== undefined) window.clearTimeout(timer);
        this.toastTimers.delete(removedToast.id);
      }
    }
    this.toasts = nextToasts;

    const timeout = severity === "info" ? 5_000 : 8_000;
    this.toastTimers.set(
      id,
      window.setTimeout(() => this.dismissToast(id), timeout),
    );
  }

  private dismissToast(id: number): void {
    const timer = this.toastTimers.get(id);
    if (timer !== undefined) window.clearTimeout(timer);
    this.toastTimers.delete(id);
    this.toasts = this.toasts.filter((toast) => toast.id !== id);
  }

  private readonly handlePopState = async (
    event: PopStateEvent,
  ): Promise<void> => {
    const conversationKey = readConversationHistoryKey(event.state);
    this.activeConversationKey = conversationKey;
    this.currentView =
      readMessengerView(event.state) ??
      (conversationKey ? "conversation" : "contacts");
    this.readStatus = "";
    await this.updateComplete;
    this.shadowRoot?.querySelector<HTMLElement>("main")?.focus();
    if (conversationKey) {
      void this.messageHistory.markConversationMessagesRead(conversationKey);
    }
  };

  private readonly handleShowSettings = (): void => {
    if (this.currentView === "settings") {
      window.history.back();
      return;
    }
    this.navigateToView("settings");
  };

  private readonly handleContactSearchInput = (
    event: CustomEvent<string>,
  ): void => {
    this.contactSearch = event.detail;
  };

  private readonly handleOpenNewContactDialog = async (): Promise<void> => {
    if (this.isClearingData) return;
    await this.draftReady;
    if (this.isClearingData) return;
    this.newContactError = "";
    this.isNewContactDialogOpen = true;
    await this.updateComplete;
    this.shadowRoot
      ?.querySelector<HTMLInputElement>("#new-contact-username")
      ?.focus();
  };

  private readonly handleCloseNewContactDialog = async (): Promise<void> => {
    this.isNewContactDialogOpen = false;
    await this.updateComplete;
    this.shadowRoot
      ?.querySelector<HTMLButtonElement>(".new-chat-button")
      ?.focus();
  };

  private readonly handleNewContactInput = (): void => {
    this.newContactError = "";
  };

  private readonly handleSubmitNewContact = async (
    event: CustomEvent<string>,
  ): Promise<void> => {
    if (this.isClearingData) return;

    const username = event.detail.trim();
    if (!username) {
      this.newContactError = "Enter a contact username.";
      this.shadowRoot
        ?.querySelector<HTMLInputElement>("#new-contact-username")
        ?.focus();
      return;
    }

    const existingConversation = groupConversations(
      this.messageCache,
      this.authResult?.username ?? null,
    ).find(
      (conversation) => conversation.username === username,
    );
    this.activeConversationKey = existingConversation?.key ?? null;
    this.draft = { ...this.draft, recipient: username };
    this.draftChanged = true;
    void this.persistDraft(this.draft);
    this.readStatus = "";
    this.isNewContactDialogOpen = false;
    this.navigateToView("conversation");
    await this.updateComplete;
    const nextField =
      this.shadowRoot?.querySelector<HTMLTextAreaElement>("#message-body") ??
      this.shadowRoot?.querySelector<HTMLInputElement>("#message-recipient") ??
      this.shadowRoot?.querySelector<HTMLElement>("main");
    nextField?.focus();

    if (existingConversation) {
      void this.messageHistory.markConversationMessagesRead(
        existingConversation.key,
      );
    }
  };

  private navigateToView(view: MessengerView): void {
    if (this.currentView === view) return;
    const currentHistoryState = window.history.state;
    const conversationUsername =
      this.activeConversationKey?.startsWith("peer:")
        ? this.activeConversationKey.slice("peer:".length)
        : view === "conversation"
          ? this.draft.recipient.trim()
          : null;
    const url = updateMessengerUrl(
      new URL(window.location.href),
      view,
      conversationUsername,
    );
    window.history.pushState(
      {
        ...(isRecord(currentHistoryState) ? currentHistoryState : {}),
        [conversationHistoryStateKey]: this.activeConversationKey,
        [messengerViewHistoryStateKey]: view,
      },
      "",
      url.href,
    );
    this.currentView = view;
  }

  private initializeViewFromLocation(): void {
    const url = new URL(window.location.href);
    const route = readMessengerRoute(url);
    const historyState = window.history.state;
    const routeUrl = updateMessengerUrl(
      new URL(url.href),
      route.view,
      route.username,
    );
    const routeHistoryState = {
      ...(isRecord(historyState) ? historyState : {}),
      [conversationHistoryStateKey]: route.conversationKey,
      [messengerViewHistoryStateKey]: route.view,
    };
    const currentEntryTracksRoute =
      readMessengerView(historyState) === route.view &&
      (route.view !== "conversation" ||
        readConversationHistoryKey(historyState) === route.conversationKey);
    if (route.view === "contacts" || currentEntryTracksRoute) {
      window.history.replaceState(routeHistoryState, "", routeUrl.href);
      this.activeConversationKey = route.conversationKey;
      this.currentView = route.view;
      return;
    }

    const contactsUrl = updateMessengerUrl(new URL(url.href), "contacts", null);
    const contactsHistoryState = {
      ...(isRecord(historyState) ? historyState : {}),
      [conversationHistoryStateKey]: null,
      [messengerViewHistoryStateKey]: "contacts",
    };
    window.history.replaceState(contactsHistoryState, "", contactsUrl.href);

    this.activeConversationKey = route.conversationKey;
    this.currentView = route.view;
    window.history.pushState(
      routeHistoryState,
      "",
      routeUrl.href,
    );
  }

  protected async firstUpdated(): Promise<void> {
    this.initializeViewFromLocation();

    if (this.themePreferenceStore) {
      try {
        this.themePreference =
          this.themePreferenceStore.getPreference();
      } catch (error) {
        this.showToast(
          `Color theme could not be loaded: ${errorMessage(error)}`,
          "error",
        );
      }
    }
    this.applyThemePreference(this.themePreference);

    if (this.notificationPreferencesStore) {
      try {
        this.notificationPreviewsEnabled =
          await this.notificationPreferencesStore.getPreviewsEnabled();
        this.notificationSettingsStatus = this.notificationPreviewsEnabled
          ? "Message previews are enabled."
          : "Message previews are disabled.";
      } catch (error) {
        this.notificationSettingsStatus = `Notification preferences could not be loaded: ${errorMessage(error)}`;
        this.showToast(this.notificationSettingsStatus, "error");
      }
    }

    if (this.draftStore) {
      this.draftReady = this.loadSavedDraft();
      await this.draftReady;
    }

    if (this.messageStore) {
      try {
        this.messageCache = await this.messageStore.load();
        if (this.messageCache.messages.length > 0) {
          this.messagesStatus = "Showing saved Messages.";
        }
      } catch (error) {
        this.messagesStatus = `Saved Messages could not be loaded: ${errorMessage(error)}`;
      }
    }

    if (this.outboxStore) {
      try {
        this.outboxMessages = await this.outboxStore.recoverInterrupted();
      } catch (error) {
        this.sendStatus = `Queued Messages could not be loaded: ${errorMessage(error)}`;
      }
    }

    if (!this.authenticator || !this.tokenStore) {
      this.isInitializing = false;
      return;
    }

    try {
      const token = await this.tokenStore.getToken();
      if (!token || this.authResult) {
        this.isInitializing = false;
        return;
      }

      this.activeToken = token;
      let authenticatedOnline = true;
      try {
        const authResult = await this.authenticator.authenticate(token);
        await this.tokenStore.saveAuthResult(token, authResult);
        this.authResult = authResult;
        this.authNeedsRefresh = false;
      } catch (error) {
        if (window.navigator.onLine && error instanceof C3ApiError) throw error;
        const savedAuthResult = await this.tokenStore.getAuthResult(token);
        if (!savedAuthResult) throw error;
        this.authResult = savedAuthResult;
        authenticatedOnline = false;
        this.authNeedsRefresh = true;
        this.statusMessage = "Offline. Using saved account access.";
        this.messagesStatus =
          this.messageCache.messages.length > 0
            ? "Could not refresh Messages. Showing saved Messages."
            : "Offline. No saved Messages are available.";
      }

      await this.useAuthenticatedAccount(this.authResult.username);
      await this.refreshPushAccess(token);
      if (authenticatedOnline) {
        this.statusMessage = "Saved token validated.";
        await this.messageHistory.loadRecent();
      }
      await this.outboxController.refreshFromStore();
      if (window.navigator.onLine) void this.outboxController.resume();
    } catch (error) {
      this.statusMessage = errorMessage(error);
      if (this.activeToken && this.messageClient) {
        this.canRetryMessages = true;
      }
      if (this.messageCache.messages.length > 0) {
        this.messagesStatus = "Could not refresh Messages. Showing saved Messages.";
      } else {
        this.messagesStatus = `Messages could not be loaded: ${errorMessage(error)}`;
      }
    }
    if (this.activeConversationKey) {
      await this.messageHistory.markConversationMessagesRead(
        this.activeConversationKey,
      );
    }
    this.isInitializing = false;
  }

  protected render() {
    const contacts = groupConversations(
      this.messageCache,
      this.authResult?.username ?? null,
    );
    const conversations = groupConversations(
      this.messageCache,
      this.authResult?.username ?? null,
      this.currentView === "conversation"
        ? this.getPendingOutboxMessages()
        : [],
    );
    const queuedMessages = this.getPendingOutboxMessages();
    const activeConversation =
      conversations.find(({ key }) => key === this.activeConversationKey) ??
      null;

    return html`
      <a class="skip-link" href="#main-content">Skip to content</a>
      <div class="shell ${this.currentView === "contacts" ? "contacts-mode" : ""}">
        <header>
          <a
            class="brand"
            href="#main-content"
            aria-label="40C3 Messenger"
          >
            <img class="brand-logo" src="/40c3-logo.svg" alt="" />
            <span>Messenger</span>
          </a>
          <nav aria-label="Primary">
            <button
              type="button"
              aria-label="Settings"
              aria-current=${this.currentView === "settings" ? "page" : "false"}
              @click=${this.handleShowSettings}
            >
              ${messengerIcon(
                this.currentView === "settings"
                  ? "icon-10-selected"
                  : "icon-10",
              )}
              <span class="sr-only">Settings</span>
            </button>
          </nav>
        </header>
        ${this.toasts.length > 0
          ? html`
              <div class="toast-region" aria-label="Notifications">
                ${this.toasts.map(
                  ({ id, message, severity }) => html`
                    <div
                      class="toast toast--${severity}"
                      role=${severity === "error" ? "alert" : "status"}
                      aria-live=${severity === "error"
                        ? "assertive"
                        : "polite"}
                      aria-atomic="true"
                    >
                      <span>${message}</span>
                      <button
                        class="toast-dismiss"
                        type="button"
                        aria-label="Dismiss notification: ${message}"
                        @click=${() => this.dismissToast(id)}
                      >
                        ×
                      </button>
                    </div>
                  `,
                )}
              </div>
            `
          : ""}
        <main
          id="main-content"
          class=${this.currentView === "contacts"
            ? "contacts-main"
            : this.currentView === "conversation"
              ? "conversation-main"
              : ""}
          tabindex="-1"
        >
          <h1 class=${this.currentView === "conversation" ? "sr-only" : ""}>
            ${this.currentView === "contacts"
              ? "Contacts"
              : this.currentView === "conversation"
                ? "Conversation"
                : "Settings"}
          </h1>
          ${this.currentView === "contacts"
            ? html`
                <messenger-contacts-view
                  .conversations=${contacts}
                  .queuedMessages=${queuedMessages}
                  .hasAuthResult=${Boolean(this.authResult)}
                  .messagesStatus=${this.messagesStatus}
                  .contactSearch=${this.contactSearch}
                  .hasMoreMessages=${this.hasMoreMessages}
                  .isLoadingMessages=${this.isLoadingMessages}
                  .isSynchronizingMessages=${this.isSynchronizingMessages}
                  .isClearingData=${this.isClearingData}
                  .isMarkingMessagesRead=${this.isMarkingMessagesRead}
                  @contact-search=${(event: CustomEvent<string>) =>
                    this.handleContactSearchInput(event)}
                  @open-conversation=${(event: CustomEvent<string>) =>
                    this.handleOpenConversation(event.detail)}
                  @load-older=${this.handleLoadOlder}
                ></messenger-contacts-view>
              `
            : ""}
          ${this.currentView === "conversation"
            ? html`
                <messenger-conversation-view
                  .conversation=${activeConversation}
                  .draft=${this.draft}
                  .authResult=${this.authResult}
                  .isSending=${this.isSending}
                  .isClearingData=${this.isClearingData}
                  .isMarkingMessagesRead=${this.isMarkingMessagesRead}
                  .isLoadingMessages=${this.isLoadingMessages}
                  .pwaUpdateApplying=${this.pwaUpdateApplying}
                  @close-conversation=${this.handleCloseConversation}
                  @nickname-change=${this.handleNicknameChange}
                  @draft-change=${this.handleDraftInput}
                  @send-message=${this.handleSendMessage}
                ></messenger-conversation-view>
              `
            : ""}
          ${this.currentView === "settings"
            ? html`
                <messenger-settings-view
                  .authResult=${this.authResult}
                  .pwaCapabilities=${this.pwaCapabilities}
                  .pwaUpdateAvailable=${this.pwaUpdateAvailable}
                  .isSubmitting=${this.isSubmitting}
                  .isSending=${this.isSending}
                  .isSynchronizingMessages=${this.isSynchronizingMessages}
                  .isClearingData=${this.isClearingData}
                  .pwaUpdateApplying=${this.pwaUpdateApplying}
                  .notificationPreferencesAvailable=${Boolean(this.notificationPreferencesStore)}
                  .notificationPreviewsEnabled=${this.notificationPreviewsEnabled}
                  .themePreference=${this.themePreference}
                  .themePreferenceAvailable=${Boolean(
                    this.themePreferenceStore,
                  )}
                  .canEnablePreviews=${Boolean(
                    this.activeToken &&
                    this.messageClient &&
                    this.authResult?.canReadMessages,
                  )}
                  .isSavingNotificationSettings=${this.isSavingNotificationSettings}
                  .pushAccessState=${this.pushAccessState}
                  .pushAccessAvailable=${Boolean(this.pushAccessClient)}
                  .isChangingPushAccess=${this.isChangingPushAccess}
                  .isInitializing=${this.isInitializing}
                  .isLoadingMessages=${this.isLoadingMessages}
                  .isMarkingMessagesRead=${this.isMarkingMessagesRead}
                  @connect-token=${this.handleSubmit}
                  @apply-pwa-update=${this.handleApplyPwaUpdate}
                  @notification-previews-change=${this.handleNotificationPreviewsChange}
                  @theme-preference-change=${this.handleThemePreferenceChange}
                  @enable-push-access=${this.handleEnablePush}
                  @check-push-access=${this.handleCheckPushAccess}
                  @disable-push-access=${this.handleDisablePush}
                  @clear-data=${this.handleClearData}
                ></messenger-settings-view>
              `
            : ""}
        </main>
        ${this.currentView === "contacts"
          ? html`
              <messenger-new-contact-dialog
                .isOpen=${this.isNewContactDialogOpen}
                .isClearingData=${this.isClearingData}
                .error=${this.newContactError}
                @new-contact-open=${this.handleOpenNewContactDialog}
                @new-contact-close=${this.handleCloseNewContactDialog}
                @new-contact-input=${this.handleNewContactInput}
                @new-contact-submit=${this.handleSubmitNewContact}
              ></messenger-new-contact-dialog>
            `
          : ""}
      </div>
    `;
  }

  private readonly handleSubmit = async (
    event: CustomEvent<string>,
  ): Promise<void> => {
    const settingsView = event.currentTarget as HTMLElement;
    if (this.isClearingData) return;
    if (this.isSending) {
      this.statusMessage = "Wait for the Message send to finish before changing accounts.";
      return;
    }

    const token = event.detail.trim();

    if (!token) {
      this.statusMessage = "Enter a 40C3 API token.";
      return;
    }
    if (!this.authenticator || !this.tokenStore) {
      this.statusMessage = "Authentication is not configured.";
      return;
    }

    this.sendStatus = "";
    this.statusMessage = "Checking token…";
    this.isSubmitting = true;

    try {
      const result = await this.authenticator.authenticate(token);
      const previousToken = this.activeToken;
      if (previousToken && previousToken !== token) {
        if (this.pushAccessClient) {
          this.pushAccessState = await this.pushAccessClient.replaceToken(
            previousToken,
            token,
          );
          this.pushAccessKnown = this.pushAccessState.localConsent;
        } else if (this.pushAccessState.enabled) {
          throw new Error(
            "Push access could not be synchronized because the relay client is unavailable.",
          );
        }
      }
      await this.tokenStore.saveToken(token);
      await this.tokenStore.saveAuthResult(token, result);
      this.messageHistory.cancel();
      this.authResult = result;
      this.authNeedsRefresh = false;
      this.activeToken = token;
      await this.useAuthenticatedAccount(result.username);
      this.statusMessage = "Token validated and saved.";
      settingsView
        .querySelector<HTMLFormElement>(".auth-form")
        ?.reset();
      if (previousToken !== token && !this.pushAccessState.enabled) {
        await this.refreshPushAccess(token);
      }
      await this.messageHistory.loadRecent();
    } catch (error) {
      this.statusMessage = errorMessage(error);
    } finally {
      this.isSubmitting = false;
    }
  };

  private readonly handleLoadOlder = (): void => {
    void this.messageHistory.synchronize();
  };

  private readonly handleApplyPwaUpdate = async (): Promise<void> => {
    if (this.pwaUpdateApplying) return;
    if (!this.onApplyPwaUpdate) {
      this.pwaStatus = "The app update action is unavailable.";
      return;
    }

    this.pwaUpdateApplying = true;
    try {
      await this.flushDraftForPwaUpdate();
      await this.onApplyPwaUpdate();
    } catch (error) {
      this.pwaUpdateApplying = false;
      this.pwaStatus = `The app could not be updated: ${errorMessage(error)}`;
    }
  };

  private readonly handleNotificationPreviewsChange = async (
    event: CustomEvent<boolean>,
  ): Promise<void> => {
    if (this.isClearingData) return;
    const preferenceStore = this.notificationPreferencesStore;
    if (!preferenceStore) {
      this.notificationSettingsStatus =
        "Notification preview settings are unavailable.";
      this.notificationPreviewsEnabled = false;
      this.showToast(this.notificationSettingsStatus, "error");
      return;
    }

    const enabled = event.detail;
    const previousValue = this.notificationPreviewsEnabled;
    this.notificationPreviewsEnabled = enabled;
    this.isSavingNotificationSettings = true;
    this.notificationSettingsStatus = enabled
      ? "Preparing notification previews…"
      : "";
    const controller = new AbortController();
    const timeout =
      enabled
        ? window.setTimeout(() => controller.abort(), 10_000)
        : null;
    try {
      if (enabled) {
        const token = this.activeToken;
        if (
          !token ||
          !this.messageClient ||
          !this.authResult?.canReadMessages
        ) {
          throw new Error(
            "Connect to an account with Message access before enabling previews.",
          );
        }
        await establishNotificationPreviewBaseline(
          token,
          this.messageClient,
          preferenceStore,
          controller.signal,
        );
      }
      await preferenceStore.setPreviewsEnabled(enabled);
      this.notificationSettingsStatus = enabled
        ? "Message previews are enabled."
        : "Message previews are disabled.";
      this.showToast(this.notificationSettingsStatus, "info");
    } catch (error) {
      this.notificationPreviewsEnabled = previousValue;
      this.notificationSettingsStatus = `Notification previews could not be ${enabled ? "enabled" : "disabled"}: ${errorMessage(error)}`;
      this.showToast(this.notificationSettingsStatus, "error");
    } finally {
      if (timeout !== null) window.clearTimeout(timeout);
      this.isSavingNotificationSettings = false;
    }
  };

  private readonly handleThemePreferenceChange = (
    event: CustomEvent<ThemePreference>,
  ): void => {
    if (this.isClearingData) return;
    const preferenceStore = this.themePreferenceStore;
    if (!preferenceStore) {
      this.showToast("Color theme settings are unavailable.", "error");
      return;
    }

    const previousPreference = this.themePreference;
    this.themePreference = event.detail;
    try {
      preferenceStore.setPreference(event.detail);
      this.applyThemePreference(event.detail);
    } catch (error) {
      this.themePreference = previousPreference;
      this.showToast(
        `Color theme could not be saved: ${errorMessage(error)}`,
        "error",
      );
    }
  };

  private readonly handleSystemThemeChange = (): void => {
    if (this.themePreference === "system") {
      this.applyThemePreference(this.themePreference);
    }
  };

  private applyThemePreference(preference: ThemePreference): void {
    const isDark =
      preference === "dark" ||
      (preference === "system" && this.systemThemeQuery?.matches === true);
    document.documentElement.dataset.theme = isDark ? "dark" : "light";
  }

  private readonly handleEnablePush = async (): Promise<void> => {
    const token = this.activeToken;
    const client = this.pushAccessClient;
    if (!token || !client) return;

    await this.performPushAccessAction(
      () => client.enable(token),
      "Push enrollment failed: ",
    );
  };

  private readonly handleCheckPushAccess = async (): Promise<void> => {
    const token = this.activeToken;
    const client = this.pushAccessClient;
    if (!token || !client) return;

    await this.performPushAccessAction(
      () => client.checkState(token),
      "Push access could not be checked: ",
      "Checking shared push access…",
    );
  };

  private readonly handleDisablePush = async (): Promise<void> => {
    const token = this.activeToken;
    const client = this.pushAccessClient;
    if (!token || !client) return;

    await this.performPushAccessAction(
      () => client.revoke(token),
      "Push access could not be removed: ",
    );
  };

  private readonly handleClearData = async (): Promise<void> => {
    if (this.isClearingData) return;
    if (this.isInitializing) {
      this.clearDataStatus =
        "Wait for local data to finish loading before clearing it.";
      return;
    }

    const tokenStore = this.tokenStore;
    const messageStore = this.messageStore;
    const outboxStore = this.outboxStore;
    const draftStore = this.draftStore;
    const notificationPreferencesStore = this.notificationPreferencesStore;
    if (
      !tokenStore ||
      !messageStore ||
      !outboxStore ||
      !draftStore ||
      !notificationPreferencesStore
    ) {
      this.clearDataStatus =
        "Local messaging data could not be cleared because storage is unavailable.";
      return;
    }

    if (
      this.isSubmitting ||
      this.isSending ||
      this.isLoadingMessages ||
      this.isSynchronizingMessages ||
      this.isMarkingMessagesRead ||
      this.pwaUpdateApplying ||
      this.isSavingNotificationSettings ||
      this.isChangingPushAccess ||
      this.outboxController.isFlushingOutbox
    ) {
      this.clearDataStatus =
        "Finish current account, Message, or notification activity before clearing data.";
      return;
    }

    if (
      !window.confirm(
        "Clear this device's saved API token, Message history, Contacts and nicknames, drafts, queued Messages, and notification preferences? If relay access is enabled, it will be removed everywhere first.",
      )
    ) {
      return;
    }

    this.isClearingData = true;
    this.pushAccessRefreshGeneration += 1;
    this.clearDataStatus = "Removing relay access before clearing local data…";
    let token: string | null = null;
    let tokenWasRead = false;
    let relayRemovalConfirmed = false;

    try {
      await this.draftReady;
      await this.draftSaveQueue;
      token = await tokenStore.getToken();
      tokenWasRead = true;
      if (token) {
        if (!this.pushAccessClient) {
          throw new Error("The push relay client is unavailable.");
        }
        const relayState = await this.pushAccessClient.revoke(token);
        if (relayState.enabled || relayState.deviceCount > 0) {
          throw new Error("The relay still has active subscriptions.");
        }
      }
      relayRemovalConfirmed = true;

      await Promise.all([
        tokenStore.clear(),
        messageStore.clear(),
        outboxStore.clear(),
        draftStore.clear(),
        notificationPreferencesStore.clear(),
      ]);

      this.messageHistory.cancel();
      this.activeToken = null;
      this.authResult = null;
      this.statusMessage = "Enter your 40C3 API token to check access.";
      this.messageCache = createEmptyMessageCache();
      this.messagesStatus = "Connect to load recent Messages.";
      this.canRetryMessages = false;
      this.sendStatus = "";
      this.draft = { recipient: "", body: "" };
      this.draftChanged = false;
      this.draftSaveError = null;
      this.draftLoadError = null;
      this.outboxMessages = [];
      this.activeConversationKey = null;
      this.readStatus = "";
      this.pushAccessState = {
        enabled: false,
        deviceCount: 0,
        localConsent: false,
      };
      this.pushAccessKnown = false;
      this.pushAccessStatus = "";
      this.notificationPreviewsEnabled = false;
      this.notificationSettingsStatus = "Message previews are disabled.";
      this.clearDataStatus = token
        ? "Local messaging data and relay access were cleared."
        : "Local messaging data was cleared.";
    } catch (error) {
      this.clearDataStatus = !tokenWasRead
        ? `Local messaging data was not cleared because the saved API token could not be checked: ${errorMessage(error)}`
        : relayRemovalConfirmed
          ? `Relay access was removed, but local messaging data could not be fully cleared: ${errorMessage(error)}`
          : `Local messaging data was not cleared because relay access could not be removed: ${errorMessage(error)}`;
    } finally {
      this.isClearingData = false;
    }
  };

  private async performPushAccessAction(
    action: () => Promise<PushAccessState>,
    errorPrefix: string,
    pendingStatus = "",
  ): Promise<void> {
    if (this.isChangingPushAccess || this.isClearingData) return;
    this.isChangingPushAccess = true;
    this.pushAccessRefreshGeneration += 1;
    this.pushAccessStatus = pendingStatus;
    const previousState = this.pushAccessState;
    try {
      this.pushAccessState = await action();
      this.pushAccessKnown = true;
      this.pushAccessStatus = "";
      if (
        previousState.enabled === this.pushAccessState.enabled &&
        previousState.deviceCount === this.pushAccessState.deviceCount
      ) {
        this.showToast(
          this.pushAccessState.enabled
            ? `Push notifications are enabled on ${this.pushAccessState.deviceCount} ${this.pushAccessState.deviceCount === 1 ? "device" : "devices"}.`
            : "Push notifications are off.",
          "info",
        );
      }
    } catch (error) {
      this.pushAccessStatus = `${errorPrefix}${errorMessage(error)}`;
    } finally {
      this.isChangingPushAccess = false;
    }
  }

  private async refreshPushAccess(token: string): Promise<void> {
    if (this.isClearingData) return;
    const generation = ++this.pushAccessRefreshGeneration;
    if (!this.pushAccessClient) {
      this.pushAccessKnown = false;
      return;
    }

    try {
      const localConsent = await this.pushAccessClient.hasLocalConsent(token);
      if (
        generation !== this.pushAccessRefreshGeneration ||
        token !== this.activeToken
      ) {
        return;
      }
      if (!localConsent) {
        this.pushAccessState = {
          enabled: false,
          deviceCount: 0,
          localConsent: false,
        };
        this.pushAccessKnown = false;
        this.pushAccessStatus = "";
        return;
      }
      this.pushAccessState = {
        ...this.pushAccessState,
        localConsent: true,
      };
      const state = await this.pushAccessClient.getState(token);
      if (
        generation !== this.pushAccessRefreshGeneration ||
        token !== this.activeToken
      ) {
        return;
      }
      this.pushAccessState = state;
      this.pushAccessKnown = this.pushAccessState.localConsent;
      this.pushAccessStatus = "";
    } catch (error) {
      if (
        generation !== this.pushAccessRefreshGeneration ||
        token !== this.activeToken
      ) {
        return;
      }
      this.pushAccessKnown = false;
      this.pushAccessStatus = `Push access could not be checked: ${errorMessage(error)}`;
    }
  }

  private readonly handleDraftInput = (
    event: CustomEvent<MessageDraft>,
  ): void => {
    if (this.isClearingData) return;
    this.draft = event.detail;
    this.draftChanged = true;
    void this.persistDraft(this.draft);
  };

  private persistDraft(draft: MessageDraft): Promise<void> {
    const store = this.draftStore;
    if (!store) {
      const error = new Error("Message draft storage is not configured.");
      this.draftSaveError = error;
      this.draftStatus = error.message;
      return Promise.resolve();
    }

    this.draftSaveQueue = this.draftSaveQueue.then(async () => {
      try {
        await store.save(draft);
        this.draftSaveError = null;
        this.draftStatus = "";
      } catch (error) {
        this.draftSaveError = error;
        this.draftStatus = `Message draft could not be saved: ${errorMessage(error)}`;
      }
    });
    return this.draftSaveQueue;
  }

  private async flushDraftForPwaUpdate(): Promise<void> {
    await this.draftReady;
    if (this.draftLoadError) throw this.draftLoadError;
    const store = this.draftStore;
    if (!store) {
      await this.draftSaveQueue;
      if (this.draftSaveError) throw this.draftSaveError;
      if (this.draft.recipient || this.draft.body) {
        throw new Error("Message draft storage is not configured.");
      }
      return;
    }

    while (true) {
      const pendingSaves = this.draftSaveQueue;
      await pendingSaves;

      const draft = this.draft;
      try {
        await store.save(draft);
      } catch (error) {
        this.draftStatus = `Message draft could not be saved: ${errorMessage(error)}`;
        throw error;
      }

      if (draft === this.draft && pendingSaves === this.draftSaveQueue) {
        this.draftSaveError = null;
        this.draftStatus = "";
        return;
      }
    }
  }

  private async loadSavedDraft(): Promise<void> {
    if (!this.draftStore) return;
    try {
      const draft = await this.draftStore.load();
      this.draftLoadError = null;
      if (!this.draftChanged) this.draft = draft;
    } catch (error) {
      this.draftLoadError = error;
      this.draftStatus = `Saved Message draft could not be loaded: ${errorMessage(error)}`;
    }
  }

  private async clearSavedDraft(): Promise<void> {
    this.draft = { recipient: "", body: "" };
    this.draftChanged = true;
    await this.draftSaveQueue;
    if (!this.draftStore) {
      this.draftStatus = "Queued Message draft could not be cleared.";
      return;
    }

    try {
      await this.draftStore.clear();
      this.draftSaveError = null;
      this.draftLoadError = null;
      this.draftStatus = "";
    } catch (error) {
      this.draftStatus = `Queued Message draft could not be cleared: ${errorMessage(error)}`;
    }
  }

  private readonly handleSendMessage = (
    event: CustomEvent<{ recipient: string; body: string }>,
  ): void => {
    if (this.isClearingData) return;
    const recipient = event.detail.recipient.trim();
    if (this.currentView === "conversation" && !this.activeConversationKey && recipient) {
      this.activeConversationKey = `peer:${recipient}`;
      const currentHistoryState = window.history.state;
      window.history.replaceState(
        {
          ...(isRecord(currentHistoryState) ? currentHistoryState : {}),
          [conversationHistoryStateKey]: this.activeConversationKey,
          [messengerViewHistoryStateKey]: "conversation",
        },
        "",
        window.location.href,
      );
    }

    void this.outboxController.send(recipient, event.detail.body);
  };

  private readonly handleResume = (): void => {
    void this.outboxController.resume();
    if (this.activeToken) void this.refreshPushAccess(this.activeToken);
  };

  private readonly handlePageVisibility = (): void => {
    if (document.visibilityState === "visible") {
      void this.outboxController.resume();
      if (this.activeToken) void this.refreshPushAccess(this.activeToken);
    }
  };

  private readonly handleOpenConversation = async (key: string): Promise<void> => {
    const conversation = groupConversations(
      this.messageCache,
      this.authResult?.username ?? null,
      this.getPendingOutboxMessages(),
    ).find(
      ({ key: conversationKey }) => conversationKey === key,
    );
    const recipient =
      conversation?.username ??
      (key.startsWith("peer:") ? key.slice("peer:".length) : "");
    if (recipient && this.draft.recipient !== recipient) {
      this.draft = { ...this.draft, recipient };
      this.draftChanged = true;
      void this.persistDraft(this.draft);
    }

    const currentHistoryState = window.history.state;
    const url = updateMessengerUrl(
      new URL(window.location.href),
      "conversation",
      recipient || null,
    );
    window.history.pushState(
      {
        ...(isRecord(currentHistoryState) ? currentHistoryState : {}),
        [conversationHistoryStateKey]: key,
        [messengerViewHistoryStateKey]: "conversation",
      },
      "",
      url.href,
    );
    this.activeConversationKey = key;
    this.currentView = "conversation";
    this.readStatus = "";
    await this.updateComplete;
    this.shadowRoot
      ?.querySelector<HTMLButtonElement>(
        'button[aria-label="Back to conversations"]',
      )
      ?.focus();
    await this.messageHistory.markConversationMessagesRead(key);
  };

  private readonly handleCloseConversation = (): void => {
    if (
      readMessengerView(window.history.state) === "conversation" &&
      readConversationHistoryKey(window.history.state) === this.activeConversationKey
    ) {
      window.history.back();
      return;
    }
    this.activeConversationKey = null;
    this.currentView = "contacts";
    this.readStatus = "";
    const currentHistoryState = window.history.state;
    window.history.replaceState(
      {
        ...(isRecord(currentHistoryState) ? currentHistoryState : {}),
        [conversationHistoryStateKey]: null,
        [messengerViewHistoryStateKey]: "contacts",
      },
      "",
      window.location.href,
    );
  };

  private readonly handleNicknameChange = async (
    event: CustomEvent<{ username: string; nickname: string }>,
  ): Promise<void> => {
    if (this.isClearingData) return;
    const { username, nickname } = event.detail;
    const nicknames = { ...this.messageCache.nicknames };
    if (nickname) {
      nicknames[username] = nickname;
    } else {
      delete nicknames[username];
    }
    this.messageCache = { ...this.messageCache, nicknames };

    if (!this.messageStore) {
      this.messagesStatus = "Nickname storage is not configured.";
      return;
    }

    try {
      await this.messageStore.save(this.messageCache);
      this.messagesStatus = nickname
        ? `Nickname saved for ${username}.`
        : `Nickname removed for ${username}.`;
    } catch (error) {
      this.messagesStatus = `Nickname could not be saved: ${errorMessage(error)}`;
    }
  };

  private get hasMoreMessages(): boolean {
    return this.messageHistory.hasMoreMessages;
  }

  private getPendingOutboxMessages(): OutboxMessage[] {
    const username =
      this.authResult?.username ?? this.messageCache.username;
    return this.outboxMessages
      .filter(
        (message) =>
          message.senderUsername === username &&
          message.status !== "accepted",
      );
  }

  private async useAuthenticatedAccount(
    username: string | null,
  ): Promise<void> {
    if (
      username &&
      this.messageCache.username &&
      username !== this.messageCache.username
    ) {
      this.messageHistory.cancel();
      this.activeConversationKey = null;
      this.readStatus = "";
      this.messageCache = createEmptyMessageCache(username);
      if (this.messageStore) {
        await this.messageStore.save(this.messageCache);
      }
      return;
    }

    this.messageCache = {
      ...this.messageCache,
      username: username ?? this.messageCache.username,
    };
  }
}

if (!customElements.get("messenger-app")) {
  customElements.define("messenger-app", MessengerApp);
}

declare global {
  interface HTMLElementTagNameMap {
    "messenger-app": MessengerApp;
  }
}
