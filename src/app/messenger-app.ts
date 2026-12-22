import { LitElement, css, html } from "lit";
import {
  C3ApiError,
  type C3AuthResult,
  type C3Authenticator,
} from "../c3/c3-auth";
import {
  messageSubject,
  type C3Message,
  type C3MessageClient,
} from "../c3/c3-messages";
import { deliverQueuedMessages } from "../messaging/message-delivery";
import type { DraftStore, MessageDraft } from "../storage/draft-store";
import { registerBackgroundMessageSync } from "../messaging/message-sync";
import {
  createEmptyMessageCache,
  type CachedMessage,
  type MessageCache,
  type MessageStore,
} from "../storage/message-store";
import {
  type MessageOutbox,
  type OutboxMessage,
  type OutboxMessageStatus,
} from "../storage/outbox-store";
import type { PushNotificationPreferencesStore } from "../storage/push-notification-preferences";
import { establishNotificationPreviewBaseline } from "../notifications/push-notification-preview";
import { isRecord } from "../guards";
import type {
  PushAccessClient,
  PushAccessState,
} from "../notifications/push-access";
import type { PwaCapabilities } from "../pwa/pwa";
import type { TokenStore } from "../storage/token-store";

interface MessageLoadResult {
  data: CachedMessage[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
  };
}

interface DirectConversation {
  key: string;
  username: string | null;
  displayName: string;
  nickname: string;
  messages: ConversationMessage[];
}

interface ConversationMessage extends CachedMessage {
  deliveryStatus?: OutboxMessageStatus;
  deliveryError?: string | null;
  deliveryRetryAt?: number | null;
}

type MessengerView = "contacts" | "conversation" | "settings";

const conversationHistoryStateKey = "fortyC3MessengerConversationKey";
const messengerViewHistoryStateKey = "fortyC3MessengerView";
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
    readStatus: { state: true },
    isMarkingMessagesRead: { state: true },
  };

  static styles = css`
    :host {
      display: block;
      min-height: 100vh;
      color: #17212b;
      background: #fff;
      font: 1rem/1.5 system-ui, sans-serif;
    }

    *,
    *::before,
    *::after {
      box-sizing: border-box;
    }

    .shell {
      display: flex;
      min-height: 100vh;
      min-height: 100dvh;
      flex-direction: column;
      background: #f3f5f7;
    }

    .pwa-status,
    .pwa-message,
    .app-update {
      width: min(58rem, calc(100% - 2rem));
      margin-inline: auto;
    }

    .pwa-status,
    .pwa-message {
      color: #4a5967;
      font-size: 0.9rem;
    }

    .pwa-status p,
    .app-update p {
      margin-block: 0.5rem;
    }

    .app-update {
      display: grid;
      gap: 0.5rem;
      margin-block: 1rem;
      padding: 1rem;
      border: 1px solid #176b87;
      border-radius: 0.35rem;
    }

    .app-update h2 {
      margin: 0;
    }

    .skip-link {
      position: fixed;
      z-index: 1;
      inset-block-start: 1rem;
      inset-inline-start: 1rem;
      padding: 0.65rem 0.9rem;
      transform: translateY(-200%);
      border-radius: 0.25rem;
      color: #fff;
      background: #17212b;
    }

    .skip-link:focus {
      transform: translateY(0);
    }

    header {
      display: flex;
      align-items: center;
      gap: 1.5rem;
      min-height: 4rem;
      padding: 0.5rem clamp(1rem, 4vw, 2rem);
      border-bottom: 1px solid #d7dee5;
      background: #fff;
    }

    .brand {
      color: inherit;
      font-weight: 700;
      text-decoration: none;
    }

    nav {
      display: flex;
      gap: 0.5rem;
      margin-inline-start: auto;
    }

    nav button {
      min-height: 2.5rem;
      padding: 0.4rem 0.8rem;
      border-color: transparent;
      color: #34495e;
      background: transparent;
    }

    nav button[aria-current="page"] {
      border-color: #d3e6ee;
      color: #0c5068;
      background: #e8f3f7;
      font-weight: 700;
    }

    a:focus-visible,
    main:focus-visible,
    input:focus-visible,
    button:focus-visible {
      outline: 3px solid #176b87;
      outline-offset: 3px;
    }

    main {
      width: min(64rem, calc(100% - 2rem));
      margin: 0 auto;
      padding-block: clamp(1rem, 4vh, 2.5rem);
    }

    h1 {
      margin: 0;
      font-size: clamp(1.7rem, 4vw, 2.25rem);
      line-height: 1.2;
    }

    p {
      max-width: 42rem;
      margin-block: 1rem 0;
      color: #4a5967;
    }

    main > section,
    .contacts-toolbar {
      padding: clamp(1rem, 3vw, 1.5rem);
      border: 1px solid #d9e0e6;
      background: #fff;
    }

    main > section {
      margin-block-start: 1rem;
      border-radius: 0.75rem;
    }

    .contacts-toolbar {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 0.5rem 1rem;
      margin-block-start: 1rem;
      border-radius: 0.75rem 0.75rem 0 0;
    }

    .contacts-toolbar label {
      grid-column: 1 / -1;
      color: #4a5967;
      font-size: 0.9rem;
      font-weight: 600;
    }

    .contacts-toolbar input {
      width: 100%;
    }

    .auth-form {
      display: grid;
      gap: 0.6rem;
      max-width: 28rem;
      margin-block-start: 1.5rem;
    }

    .message-form {
      display: grid;
      gap: 0.6rem;
      margin-block-start: 1rem;
      padding-block-start: 1rem;
      border-top: 1px solid #d9e0e6;
    }

    input,
    textarea,
    button {
      min-height: 2.75rem;
      padding: 0.6rem 0.75rem;
      border: 1px solid #9aa8b4;
      border-radius: 0.25rem;
      font: inherit;
    }

    button {
      justify-self: start;
      color: #fff;
      background: #176b87;
      border-color: #176b87;
      cursor: pointer;
    }

    button:disabled {
      cursor: wait;
      opacity: 0.7;
    }

    button:focus-visible,
    input:focus-visible,
    textarea:focus-visible,
    a:focus-visible {
      outline: 3px solid #176b87;
      outline-offset: 2px;
    }

    .account-status {
      margin-block-start: 1.5rem;
    }

    .conversation-list {
      display: grid;
      gap: 0;
      margin: 1rem 0 0;
      padding: 0;
      border: 1px solid #d9e0e6;
      border-radius: 0.75rem;
      overflow: hidden;
      list-style: none;
      background: #fff;
    }

    .conversation {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 0.2rem 1rem;
      padding: 0.9rem 1rem;
      border-bottom: 1px solid #e4e9ed;
    }

    .conversation:last-child {
      border-bottom: 0;
    }

    .conversation h3 {
      margin: 0;
      grid-column: 1;
    }

    .conversation-open {
      display: flex;
      align-items: center;
      width: 100%;
      min-height: 2.8rem;
      padding: 0;
      border: 0;
      color: #17212b;
      background: transparent;
      font-weight: 700;
      text-align: start;
    }

    .conversation-open::before {
      display: grid;
      width: 2.75rem;
      height: 2.75rem;
      flex: 0 0 auto;
      place-items: center;
      margin-inline-end: 0.8rem;
      border-radius: 50%;
      color: #0c5068;
      background: #dcecf2;
      content: attr(data-initial);
      font-size: 1.1rem;
      font-weight: 700;
    }

    .conversation-preview {
      grid-column: 1;
      margin: 0;
      color: #4a5967;
      font-size: 0.92rem;
      overflow-wrap: anywhere;
    }

    .conversation-time {
      grid-column: 2;
      grid-row: 2;
      color: #5b6872;
      font-size: 0.8rem;
      white-space: nowrap;
    }

    .delivery-status {
      color: #4a5967;
      font-size: 0.9rem;
    }

    .unread-count {
      grid-column: 2;
      grid-row: 1;
      align-self: center;
      min-width: 1.4rem;
      padding: 0.1rem 0.4rem;
      border-radius: 999px;
      color: #fff;
      background: #176b87;
      font-weight: 700;
      text-align: center;
    }

    .conversation-thread-header {
      display: flex;
      align-items: center;
      gap: 1rem;
      margin-block-end: 1rem;
      padding-block-end: 1rem;
      border-bottom: 1px solid #d9e0e6;
    }

    .conversation-thread-header h2 {
      margin: 0;
      font-size: 1.2rem;
    }

    .conversation-messages {
      display: grid;
      gap: 0.6rem;
      max-height: min(62vh, 42rem);
      margin: 0;
      padding: 0;
      overflow-y: auto;
      list-style: none;
    }

    .conversation-messages li {
      width: fit-content;
      max-width: min(80%, 42rem);
      padding: 0.65rem 0.85rem;
      border-radius: 1rem 1rem 1rem 0.25rem;
      background: #edf1f4;
      overflow-wrap: anywhere;
    }

    .conversation-messages li.sent {
      justify-self: end;
      border-radius: 1rem 1rem 0.25rem 1rem;
      color: #fff;
      background: #176b87;
    }

    .conversation-messages p {
      margin-block: 0.3rem 0;
      color: inherit;
    }

    .conversation-messages time {
      display: block;
      margin-block-start: 0.35rem;
      color: #50616d;
      font-size: 0.75rem;
      text-align: end;
    }

    .conversation-messages li.sent time,
    .conversation-messages li.sent .delivery-status {
      color: #e7f2f6;
    }

    .conversation-messages .delivery-status {
      margin-block-start: 0.45rem;
    }

    .conversation-empty,
    .empty-state {
      padding: 1rem;
      border-radius: 0.6rem;
      background: #f3f5f7;
    }

    .settings-grid {
      display: grid;
      gap: 1rem;
      margin-block-start: 1rem;
    }

    .settings-grid > section {
      margin: 0;
      padding: clamp(1rem, 3vw, 1.5rem);
      border: 1px solid #d9e0e6;
      border-radius: 0.75rem;
      background: #fff;
    }

    .nickname-field {
      display: grid;
      gap: 0.25rem;
      max-width: 24rem;
      grid-column: 1 / -1;
      margin-block-start: 0.75rem;
      color: #4a5967;
      font-size: 0.9rem;
    }

    .message-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.75rem;
      margin-block-start: 1rem;
    }

    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      padding: 0;
      margin: -1px;
      overflow: hidden;
      clip: rect(0, 0, 0, 0);
      white-space: nowrap;
      border: 0;
    }

    @media (min-width: 56rem) {
      .settings-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }

      .settings-grid > section:last-child {
        grid-column: 1 / -1;
      }
    }

    @media (max-width: 40rem) {
      header {
        flex-wrap: wrap;
      }

      main {
        width: calc(100% - 1rem);
        padding-block: 0.75rem;
      }

      .contacts-toolbar {
        grid-template-columns: 1fr;
      }

      .contacts-toolbar label {
        grid-column: 1;
      }

      .conversation-messages li {
        max-width: 90%;
      }
    }
  `;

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
  declare private readStatus: string;
  declare private isMarkingMessagesRead: boolean;
  private activeToken: string | null;
  private historySyncGeneration: number;
  private isFlushingOutbox: boolean;
  private retryTimer: number | null;
  private authNeedsRefresh: boolean;
  private draftChanged: boolean;
  private draftSaveQueue: Promise<void>;
  private draftSaveError: unknown | null;
  private draftLoadError: unknown | null;
  private draftReady: Promise<void>;
  private pushAccessRefreshGeneration: number;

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
    this.readStatus = "";
    this.isMarkingMessagesRead = false;
    this.activeToken = null;
    this.historySyncGeneration = 0;
    this.isFlushingOutbox = false;
    this.retryTimer = null;
    this.authNeedsRefresh = false;
    this.draftChanged = false;
    this.draftSaveQueue = Promise.resolve();
    this.draftSaveError = null;
    this.draftLoadError = null;
    this.draftReady = Promise.resolve();
    this.pushAccessRefreshGeneration = 0;
  }

  connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener("popstate", this.handlePopState);
    window.addEventListener("online", this.handleResume);
    window.addEventListener("pageshow", this.handleResume);
    window.addEventListener("focus", this.handleResume);
    document.addEventListener("visibilitychange", this.handlePageVisibility);
  }

  disconnectedCallback(): void {
    window.removeEventListener("popstate", this.handlePopState);
    window.removeEventListener("online", this.handleResume);
    window.removeEventListener("pageshow", this.handleResume);
    window.removeEventListener("focus", this.handleResume);
    document.removeEventListener("visibilitychange", this.handlePageVisibility);
    if (this.retryTimer !== null) {
      window.clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    this.cancelHistorySync();
    super.disconnectedCallback();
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
      void this.markConversationMessagesRead(conversationKey);
    }
  };

  private readonly handleShowContacts = (): void => {
    this.navigateToView("contacts");
  };

  private readonly handleShowSettings = (): void => {
    this.navigateToView("settings");
  };

  private readonly handleContactSearchInput = (event: Event): void => {
    this.contactSearch = (event.currentTarget as HTMLInputElement).value;
  };

  private readonly handleStartConversation = async (): Promise<void> => {
    if (this.isClearingData) return;
    this.activeConversationKey = null;
    this.readStatus = "";
    this.navigateToView("conversation");
    await this.updateComplete;
    this.shadowRoot
      ?.querySelector<HTMLInputElement>("#message-recipient")
      ?.focus();
  };

  private navigateToView(view: MessengerView): void {
    if (this.currentView === view) return;
    const currentHistoryState = window.history.state;
    window.history.pushState(
      {
        ...(isRecord(currentHistoryState) ? currentHistoryState : {}),
        [conversationHistoryStateKey]: this.activeConversationKey,
        [messengerViewHistoryStateKey]: view,
      },
      "",
      window.location.href,
    );
    this.currentView = view;
  }

  protected async firstUpdated(): Promise<void> {
    if (this.notificationPreferencesStore) {
      try {
        this.notificationPreviewsEnabled =
          await this.notificationPreferencesStore.getPreviewsEnabled();
        this.notificationSettingsStatus = this.notificationPreviewsEnabled
          ? "Message previews are enabled."
          : "Message previews are disabled.";
      } catch (error) {
        this.notificationSettingsStatus = `Notification preferences could not be loaded: ${errorMessage(error)}`;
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
        await this.loadRecentMessages();
      }
      await this.refreshOutboxFromStore();
      if (window.navigator.onLine) void this.resumeOutbox();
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
    await this.openNotificationConversationFromLocation();
    this.isInitializing = false;
  }

  protected render() {
    const contacts = this.getConversations();
    const conversations = this.getConversations(
      this.currentView === "conversation",
    );
    const searchTerm = this.contactSearch.trim().toLowerCase();
    const filteredConversations = contacts.filter((conversation) =>
      [
        conversation.displayName,
        conversation.nickname,
        conversation.username ?? "",
        conversation.messages[0]?.subject ?? "",
        conversation.messages[0]?.body ?? "",
      ]
        .join(" ")
        .toLowerCase()
        .includes(searchTerm),
    );
    const queuedMessages = this.getPendingOutboxMessages();
    const activeConversation =
      conversations.find(
        ({ key }) => key === this.activeConversationKey,
      ) ?? null;
    const notificationSettingsMessage =
      this.notificationSettingsStatus ||
      (!this.notificationPreferencesStore
        ? "Notification preview settings are unavailable."
        : !this.notificationPreviewsEnabled &&
            !this.authResult?.canReadMessages
          ? "Connect an account with Message access to enable previews."
          : "");

    return html`
      <a class="skip-link" href="#main-content">Skip to content</a>
      <div class="shell">
        <header>
          <a class="brand" href="#main-content">40C3 Messenger</a>
          <nav aria-label="Primary">
            <button
              type="button"
              aria-label="Contacts"
              aria-current=${this.currentView === "contacts" ? "page" : "false"}
              @click=${this.handleShowContacts}
            >
              Contacts
            </button>
            <button
              type="button"
              aria-label="Settings"
              aria-current=${this.currentView === "settings" ? "page" : "false"}
              @click=${this.handleShowSettings}
            >
              Settings
            </button>
          </nav>
        </header>
        ${this.pwaStatus
          ? html`<p class="pwa-message" role="status">${this.pwaStatus}</p>`
          : ""}
        ${this.pwaUpdateAvailable
          ? html`
              <section class="app-update" aria-labelledby="app-update-heading">
                <h2 id="app-update-heading">A new app version is ready</h2>
                <p>
                  Your Message drafts, saved history, and queued Messages are
                  saved locally.
                </p>
                <button
                  type="button"
                  aria-label="Reload to update"
                  ?disabled=${this.isSending ||
                  this.isSubmitting ||
                  this.isSynchronizingMessages ||
                  this.isClearingData ||
                  this.pwaUpdateApplying}
                  @click=${this.handleApplyPwaUpdate}
                >
                  Reload to update
                </button>
              </section>
            `
          : ""}
        <main id="main-content" tabindex="-1">
          <h1>
            ${this.currentView === "contacts"
              ? "Contacts"
              : this.currentView === "conversation"
                ? "Conversation"
                : "Settings"}
          </h1>
          ${this.currentView === "contacts"
            ? html`
                <div class="contacts-toolbar">
                  <label for="contact-search">Search Contacts</label>
                  <input
                    id="contact-search"
                    type="search"
                    aria-label="Search Contacts"
                    .value=${this.contactSearch}
                    @input=${this.handleContactSearchInput}
                  />
                  <button
                    type="button"
                    aria-label="Start a Direct conversation"
                    @click=${this.handleStartConversation}
                  >
                    New conversation
                  </button>
                </div>
              `
            : ""}
          ${this.currentView !== "settings"
            ? html`
          <section
            aria-labelledby="conversations-heading"
            aria-busy=${this.isLoadingMessages ? "true" : "false"}
          >
            ${this.currentView === "conversation"
              ? html`
                  <div class="conversation-thread-header">
                    <button
                      type="button"
                      aria-label="Back to conversations"
                      ?disabled=${this.isClearingData ||
                      this.isMarkingMessagesRead}
                      @click=${this.handleCloseConversation}
                    >
                      Contacts
                    </button>
                    <h2 id="conversations-heading">
                      ${activeConversation
                        ? activeConversation.nickname ||
                          activeConversation.displayName
                        : "New Direct conversation"}
                    </h2>
                  </div>
                `
              : html`<h2 id="conversations-heading">Direct conversations</h2>`}
            <p role="status" aria-live="polite" aria-atomic="true">
              ${this.messagesStatus}
            </p>
            ${this.currentView === "conversation"
              ? html`
                  ${activeConversation
                    ? html`
                        <ul
                          class="conversation-messages"
                          aria-label="Messages with ${activeConversation.displayName}"
                        >
                          ${[...activeConversation.messages]
                            .reverse()
                            .map(
                              (message) => html`
                                <li
                                  class=${message.direction === "sent"
                                    ? "sent"
                                    : "received"}
                                  aria-label=${message.direction === "sent"
                                    ? "Sent Message"
                                    : "Received Message"}
                                >
                                  ${message.subject &&
                                  message.subject !== message.body
                                    ? html`<p><strong>${message.subject}</strong></p>`
                                    : ""}
                                  <p>${message.body}</p>
                                  ${message.deliveryStatus
                                    ? html`
                                        <p class="delivery-status" role="status">
                                          ${deliveryStatusLabel(message)}
                                        </p>
                                      `
                                    : messageReadStatus(message)
                                      ? html`<p class="delivery-status">
                                          ${messageReadStatus(message)}
                                        </p>`
                                      : ""}
                                  <time datetime=${message.timestamp}>
                                    ${formatMessageTimestamp(message.timestamp)}
                                  </time>
                                </li>
                              `,
                            )}
                        </ul>
                        ${activeConversation.username
                          ? html`
                              <label class="nickname-field">
                                Nickname for ${activeConversation.username}
                                (optional)
                                <input
                                  aria-label="Nickname for ${activeConversation.username}"
                                  data-peer=${activeConversation.username}
                                  .value=${activeConversation.nickname}
                                  ?disabled=${this.isClearingData}
                                  @change=${this.handleNicknameChange}
                                />
                              </label>
                            `
                          : ""}
                      `
                    : html`<p class="conversation-empty">
                        Start a Direct conversation by entering a Contact's
                        username below.
                      </p>`}
                  <p role="status" aria-live="polite" aria-atomic="true">
                    ${this.readStatus}
                  </p>
                `
              : filteredConversations.length > 0
                ? html`
                    <ul
                      class="conversation-list"
                      aria-label="Recent Direct conversations"
                    >
                      ${filteredConversations.map(
                        ({
                          key,
                          username,
                          displayName,
                          nickname,
                          messages,
                        }) => {
                          const unreadCount = messages.filter(
                            (message) =>
                              message.direction === "received" &&
                              message.read === false,
                          ).length;
                          const latestMessage = messages[0];

                          return html`
                            <li class="conversation">
                              <h3>
                                <button
                                  type="button"
                                  class="conversation-open"
                                  aria-label="Open conversation with ${displayName}"
                                  data-initial=${(nickname || displayName)
                                    .slice(0, 1)
                                    .toUpperCase()}
                                  ?disabled=${this.isClearingData ||
                                  this.isMarkingMessagesRead}
                                  @click=${() =>
                                    this.handleOpenConversation(key)}
                                >
                                  ${nickname || displayName}
                                </button>
                              </h3>
                              ${latestMessage
                                ? html`
                                    <p class="conversation-preview">
                                      ${latestMessage.body}
                                    </p>
                                    <time
                                      class="conversation-time"
                                      datetime=${latestMessage.timestamp}
                                    >
                                      ${formatMessageTimestamp(
                                        latestMessage.timestamp,
                                      )}
                                    </time>
                                    ${latestMessage.deliveryStatus
                                      ? html`
                                          <p class="delivery-status" role="status">
                                            ${deliveryStatusLabel(latestMessage)}
                                          </p>
                                        `
                                      : ""}
                                  `
                                : ""}
                              ${unreadCount > 0
                                ? html`
                                    <span class="unread-count">
                                      ${unreadCount} unread
                                    </span>
                                  `
                                : ""}
                              ${username
                                ? html`
                                    <label class="nickname-field">
                                      Nickname for ${username} (optional)
                                      <input
                                        aria-label="Nickname for ${username}"
                                        data-peer=${username}
                                        .value=${nickname}
                                        ?disabled=${this.isClearingData}
                                        @change=${this.handleNicknameChange}
                                      />
                                    </label>
                                  `
                                : ""}
                            </li>
                          `;
                        },
                      )}
                    </ul>
                  `
                : contacts.length > 0
                  ? html`<p class="empty-state">
                      No Contacts match your search.
                    </p>`
                  : this.messagesStatus === "No recent Messages."
                    ? html`<p class="empty-state">
                        No recent Messages. Start a Direct conversation to
                        create a Contact.
                      </p>`
                    : !this.authResult
                      ? html`<p class="empty-state">
                          Connect an account in Settings to load Contacts and
                          start a Direct conversation.
                        </p>`
                      : ""}
            <div class="message-actions">
              ${this.currentView === "contacts" && this.hasMoreMessages
                ? html`
                    <button
                      type="button"
                      aria-label="Load older messages"
                      ?disabled=${this.isLoadingMessages ||
                      this.isSynchronizingMessages ||
                      this.isClearingData}
                      @click=${this.handleLoadOlder}
                    >
                      ${this.isSynchronizingMessages
                        ? "Synchronizing…"
                        : this.isLoadingMessages
                          ? "Loading…"
                          : "Load older messages"}
                    </button>
                  `
                : ""}
              ${this.currentView === "contacts" &&
              this.authResult?.canReadMessages &&
              !this.canRetryMessages
                ? html`
                    <button
                      type="button"
                      aria-label="Refresh messages"
                      ?disabled=${this.isLoadingMessages ||
                      this.isSynchronizingMessages ||
                      this.isClearingData}
                      @click=${this.handleRefreshMessages}
                    >
                      Refresh messages
                    </button>
                  `
                : ""}
              ${this.currentView === "contacts" && this.canRetryMessages
                ? html`
                    <button
                      type="button"
                      @click=${this.handleRetryMessages}
                    >
                      Retry loading messages
                    </button>
                  `
                : ""}
            </div>
          </section>
          ${queuedMessages.length > 0 && this.currentView === "contacts"
            ? html`
                    <section aria-labelledby="outgoing-heading">
                      <h2 id="outgoing-heading">Outgoing Messages</h2>
                      <ul aria-label="Outgoing Messages">
                        ${queuedMessages.map(
                          (message) => html`
                            <li>
                              <p><strong>To ${message.recipientUsername}</strong></p>
                              <p>${message.body}</p>
                              <p class="delivery-status" role="status">
                                ${deliveryStatusLabel(
                                  toConversationMessage(message),
                                )}
                              </p>
                              <button
                                type="button"
                                aria-label="Open conversation with ${message.recipientUsername}"
                                @click=${() =>
                                  this.handleOpenConversation(
                                    `peer:${message.recipientUsername}`,
                                  )}
                              >
                                Open conversation
                              </button>
                            </li>
                          `,
                        )}
                      </ul>
                    </section>
                  `
            : ""}
          ${this.currentView === "conversation" && this.authResult
            ? html`
                <section aria-labelledby="composer-heading">
                  <h2 id="composer-heading">Compose a Message</h2>
                  <form
                    class="message-form"
                    @submit=${this.handleSendMessage}
                  >
                    <label for="message-recipient">Recipient username</label>
                    <input
                      id="message-recipient"
                      name="recipient_username"
                      list="contact-suggestions"
                      autocomplete="off"
                      required
                      .value=${this.draft.recipient ||
                      activeConversation?.username ||
                      ""}
                      @input=${this.handleDraftInput}
                      ?disabled=${this.isSending ||
                      this.isClearingData ||
                      this.pwaUpdateApplying}
                    />
                    <datalist id="contact-suggestions">
                      ${conversations.map(
                        ({ username }) =>
                          username
                            ? html`<option value=${username}></option>`
                            : "",
                      )}
                    </datalist>
                    <label for="message-body">Message</label>
                    <textarea
                      id="message-body"
                      name="body"
                      rows="5"
                      required
                      .value=${this.draft.body}
                      @input=${this.handleDraftInput}
                      ?disabled=${this.isSending ||
                      this.isClearingData ||
                      this.pwaUpdateApplying}
                    ></textarea>
                    ${this.draftStatus
                      ? html`<p role="alert">${this.draftStatus}</p>`
                      : ""}
                    <button
                      type="submit"
                      ?disabled=${this.isSending ||
                      this.isClearingData ||
                      !this.authResult.canSend}
                    >
                      ${this.isSending ? "Sending…" : "Send message"}
                    </button>
                    <p role="status" aria-live="polite" aria-atomic="true">
                      ${this.sendStatus ||
                      (this.authResult.canSend
                        ? ""
                        : "Sending is currently unavailable.")}
                    </p>
                  </form>
                </section>
              `
            : ""}
          ` : ""}
          ${this.currentView === "settings"
            ? html`
          <div class="settings-grid">
          <section aria-labelledby="account-heading">
            <h2 id="account-heading">Account</h2>
            <form class="auth-form" @submit=${this.handleSubmit}>
              <label for="api-token">40C3 Bearer token</label>
              <input
                id="api-token"
                name="token"
                type="password"
                autocomplete="new-password"
                spellcheck="false"
                required
                ?disabled=${this.isSubmitting ||
                this.isSending ||
                this.isClearingData}
              />
              <button
                type="submit"
                ?disabled=${this.isSubmitting ||
                this.isSending ||
                this.isClearingData}
              >
                ${this.isSubmitting ? "Checking token…" : "Connect"}
              </button>
            </form>
            <p role="status" aria-live="polite" aria-atomic="true">
              ${this.statusMessage}
            </p>
            ${this.authResult
              ? html`
                  <div class="account-status">
                    <p>Signed in as ${this.authResult.username || "You"}</p>
                    <p>
                      Message access:
                      ${this.authResult.canReadMessages
                        ? "Available"
                        : "Unavailable"}
                    </p>
                    ${!this.authResult.canReadMessages
                      ? html`
                          <p role="alert">
                            Message access is unavailable. Use a token with
                            message access.
                            <a href="#account-heading">Review account access</a>
                          </p>
                        `
                      : ""}
                    <p>
                      Sending:
                      ${this.authResult.canSend ? "Available" : "Unavailable"}
                    </p>
                  </div>
                `
              : ""}
          </section>
          <section id="push-settings" aria-labelledby="push-settings-heading">
            <h2 id="push-settings-heading">Push notifications</h2>
            <p>
              When enabled, your 40C3 API token is stored by a relay server.
              The relay polls for new Messages about every 2.5 minutes. Message
              contents pass through the relay temporarily and are not stored.
              The relay keeps your token and subscription until you turn push
              off.
              Turning this off from any device removes access everywhere.
              Checking shared access sends your token to the relay only to read
              its status; it does not enroll this device. Changing your 40C3
              token automatically sends both the old and new tokens to the
              relay to move any existing shared push access.
            </p>
            <label>
              <input
                type="checkbox"
                aria-label="Show message previews in notifications"
                .checked=${this.notificationPreviewsEnabled}
                ?disabled=${!this.notificationPreferencesStore ||
                this.isSavingNotificationSettings ||
                this.isClearingData ||
                (!this.notificationPreviewsEnabled &&
                  (!this.activeToken ||
                    !this.authResult?.canReadMessages ||
                    !this.messageClient))}
                @change=${this.handleNotificationPreviewsChange}
              />
              Show message previews in notifications
            </label>
            <p>
              When enabled, this device fetches unread Messages directly from
              40C3 for notification previews. The relay continues to send only
              a generic alert.
            </p>
            <p role="status" aria-live="polite" aria-atomic="true">
              ${notificationSettingsMessage}
            </p>
            <p role="status" aria-live="polite" aria-atomic="true">
              ${this.pushAccessStatus ||
              (this.pushAccessState.enabled
                ? `Push notifications are enabled on ${this.pushAccessState.deviceCount} ${this.pushAccessState.deviceCount === 1 ? "device" : "devices"}.`
                : this.pushAccessState.localConsent || this.pushAccessKnown
                  ? "Push notifications are off."
                  : "Push access has not been checked on this device.")}
            </p>
            ${this.authResult
              ? html`
                  ${!this.pushAccessState.localConsent &&
                  this.pushAccessClient
                    ? html`
                        <button
                          type="button"
                          aria-label="Check shared push access"
                          ?disabled=${this.isChangingPushAccess ||
                          this.isClearingData}
                          @click=${this.handleCheckPushAccess}
                        >
                          ${this.isChangingPushAccess
                            ? "Checking…"
                            : "Check shared push access"}
                        </button>
                      `
                    : ""}
                  ${this.pushAccessState.enabled
                    ? html`
                    <button
                      type="button"
                      aria-label="Turn off push notifications"
                      ?disabled=${this.isChangingPushAccess ||
                      this.isClearingData}
                      @click=${this.handleDisablePush}
                    >
                      Turn off push notifications
                    </button>
                  `
                    : ""}
                  ${this.pwaCapabilities.pushSupported &&
                  this.pushAccessClient
                    ? html`
                    <button
                      type="button"
                      aria-label="Send access token to server for push notifications"
                      ?disabled=${this.isChangingPushAccess ||
                      this.isClearingData}
                      @click=${this.handleEnablePush}
                    >
                      ${this.isChangingPushAccess
                        ? "Enabling…"
                        : "Send access token to server for push notifications"}
                    </button>
                  `
                    : this.pushAccessState.enabled
                      ? ""
                      : html`<p>
                          Push notifications are not supported in this browser
                          or installation.
                        </p>`}
                `
              : html`<p>Connect an account to manage push notifications.</p>`}
          </section>
          <section aria-labelledby="clear-data-heading">
            <h2 id="clear-data-heading">Clear local and relay data</h2>
            <p>
              This permanently deletes this device's saved API token, Message
              history, Contacts and nicknames, drafts, queued Messages, and
              notification preferences. If a token is saved, relay access is
              removed first. Local data is kept if that removal cannot be
              confirmed.
            </p>
            <button
              type="button"
              aria-label="Clear local data and revoke relay access"
              ?disabled=${this.isClearingData ||
              this.isInitializing ||
              this.isSending ||
              this.isSubmitting ||
              this.isSynchronizingMessages ||
              this.isLoadingMessages ||
              this.isMarkingMessagesRead ||
              this.pwaUpdateApplying ||
              this.isSavingNotificationSettings ||
              this.isChangingPushAccess}
              @click=${this.handleClearData}
            >
              ${this.isClearingData
                ? "Removing relay access before clearing local data…"
                : "Clear local and relay data"}
            </button>
            <p role="status" aria-live="polite" aria-atomic="true">
              ${this.clearDataStatus}
            </p>
          </section>
          <section class="pwa-status" aria-labelledby="debug-heading">
            <h2 id="debug-heading">Debug</h2>
            <p>
              App mode: ${this.pwaCapabilities.installed
                ? "standalone"
                : "browser"}.
              Service worker: ${this.pwaCapabilities.serviceWorkerSupported
                ? "available"
                : "unavailable"}.
              Notifications: ${this.pwaCapabilities.notificationsSupported
                ? "available"
                : "unavailable"}.
              Push: ${this.pwaCapabilities.pushSupported
                ? "available"
                : "unavailable"}.
            </p>
            ${this.pwaCapabilities.iosHomeScreenInstallRequired
              ? html`<p>
                  Install to the Home Screen on iOS/iPadOS 16.4 or newer to
                  enable push notifications.
                </p>`
              : ""}
          </section>
          </div>
            `
            : ""}
        </main>
      </div>
    `;
  }

  private readonly handleSubmit = async (event: Event): Promise<void> => {
    event.preventDefault();
    if (this.isClearingData) return;
    if (this.isSending) {
      this.statusMessage = "Wait for the Message send to finish before changing accounts.";
      return;
    }

    const form = event.currentTarget as HTMLFormElement;
    const token = form.querySelector<HTMLInputElement>("#api-token")?.value.trim();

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
      this.cancelHistorySync();
      this.authResult = result;
      this.authNeedsRefresh = false;
      this.activeToken = token;
      await this.useAuthenticatedAccount(result.username);
      this.statusMessage = "Token validated and saved.";
      form.reset();
      if (previousToken !== token && !this.pushAccessState.enabled) {
        await this.refreshPushAccess(token);
      }
      await this.loadRecentMessages();
    } catch (error) {
      this.statusMessage = errorMessage(error);
    } finally {
      this.isSubmitting = false;
    }
  };

  private readonly handleLoadOlder = (): void => {
    void this.synchronizeMessageHistory();
  };

  private readonly handleRetryMessages = (): void => {
    void this.loadRecentMessages();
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
    event: Event,
  ): Promise<void> => {
    if (this.isClearingData) return;
    const preferenceStore = this.notificationPreferencesStore;
    if (!preferenceStore) {
      this.notificationSettingsStatus =
        "Notification preview settings are unavailable.";
      this.notificationPreviewsEnabled = false;
      return;
    }

    const enabled = (event.currentTarget as HTMLInputElement).checked;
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
    } catch (error) {
      this.notificationPreviewsEnabled = previousValue;
      this.notificationSettingsStatus = `Notification previews could not be ${enabled ? "enabled" : "disabled"}: ${errorMessage(error)}`;
    } finally {
      if (timeout !== null) window.clearTimeout(timeout);
      this.isSavingNotificationSettings = false;
    }
  };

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
      this.isFlushingOutbox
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

      this.cancelHistorySync();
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
    try {
      this.pushAccessState = await action();
      this.pushAccessKnown = true;
      this.pushAccessStatus = "";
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

  private readonly handleDraftInput = (event: Event): void => {
    if (this.isClearingData) return;
    const form = (event.currentTarget as HTMLElement).closest("form");
    const recipient = form?.querySelector<HTMLInputElement>(
      "#message-recipient",
    );
    const body = form?.querySelector<HTMLTextAreaElement>("#message-body");
    if (!recipient || !body) return;

    this.draft = { recipient: recipient.value, body: body.value };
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

  private readonly handleSendMessage = async (event: Event): Promise<void> => {
    event.preventDefault();
    if (this.isClearingData) return;
    const form = event.currentTarget as HTMLFormElement;
    const recipient = form
      .querySelector<HTMLInputElement>("#message-recipient")
      ?.value.trim();
    const body = form.querySelector<HTMLTextAreaElement>("#message-body")?.value;

    if (!recipient) {
      this.sendStatus = "Enter a recipient username.";
      return;
    }
    if (!body?.trim()) {
      this.sendStatus = "Enter a Message.";
      return;
    }
    if (!this.activeToken || !this.messageClient) {
      this.sendStatus = "Message sending is not configured.";
      return;
    }
    if (!this.outboxStore) {
      this.sendStatus = "Message queue storage is not configured.";
      return;
    }
    if (!this.authResult?.canSend) {
      this.sendStatus = "Sending is currently unavailable.";
      return;
    }
    if (this.isSending) {
      this.sendStatus = "Wait for the Message send to finish before sending another.";
      return;
    }

    if (this.currentView === "conversation" && !this.activeConversationKey) {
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

    this.isSending = true;
    let messagePersisted = false;
    try {
      const queuedMessage: OutboxMessage = {
        id: crypto.randomUUID(),
        senderUsername: this.authResult.username,
        recipientUsername: recipient,
        body,
        createdAt: new Date().toISOString(),
        status: "queued",
        nextAttemptAt: null,
        attemptId: null,
        error: null,
      };
      this.sendStatus = "Queueing Message…";
      await this.outboxStore.enqueue(queuedMessage);
      messagePersisted = true;
      await this.clearSavedDraft();
      form.reset();
      this.outboxMessages = await this.outboxStore.list();

      if (!window.navigator.onLine) {
        this.sendStatus = `Message queued for ${recipient}; it will be sent when you are online.`;
        await this.registerMessageSync();
        this.scheduleOutboxRetry();
        return;
      }

      this.sendStatus = "Sending Message…";
      const results = await deliverQueuedMessages({
        outbox: this.outboxStore,
        messageClient: this.messageClient,
        token: this.activeToken,
        username: this.authResult.username,
      });
      const result = results.find(({ id }) => id === queuedMessage.id);
      const reconciliationError = await this.refreshOutboxFromStore();

      if (result?.status === "accepted") {
        if (!reconciliationError) {
          this.sendStatus = `Message sent to ${recipient}.`;
        }
      } else if (result?.status === "failed") {
        this.sendStatus = result.error ?? "The Message could not be sent.";
        if (result.httpStatus === 503 && this.authResult) {
          this.authResult = { ...this.authResult, canSend: false };
        }
      } else if (result?.status === "uncertain") {
        this.sendStatus = result.error ?? "Delivery status is uncertain.";
      } else if (result?.status === "rate-limited") {
        this.sendStatus = result.error ?? "The Message was rate-limited.";
      } else {
        this.sendStatus = `Message queued for ${recipient}.`;
      }

      await this.registerMessageSync();
      this.scheduleOutboxRetry();
    } catch (error) {
      this.sendStatus = messagePersisted
        ? `Message is stored locally, but delivery status could not be confirmed: ${errorMessage(error)}`
        : `Message could not be queued: ${errorMessage(error)}`;
      if (messagePersisted) {
        try {
          this.outboxMessages = await this.outboxStore.recoverInterrupted();
        } catch (recoveryError) {
          this.sendStatus += ` Outbox status could not be refreshed: ${errorMessage(recoveryError)}`;
        }
      }
    } finally {
      this.isSending = false;
    }
  };

  private readonly handleResume = (): void => {
    void this.resumeOutbox();
    if (this.activeToken) void this.refreshPushAccess(this.activeToken);
  };

  private readonly handlePageVisibility = (): void => {
    if (document.visibilityState === "visible") {
      void this.resumeOutbox();
      if (this.activeToken) void this.refreshPushAccess(this.activeToken);
    }
  };

  private async resumeOutbox(): Promise<void> {
    if (
      !this.outboxStore ||
      !window.navigator.onLine ||
      this.isClearingData ||
      this.isSending ||
      this.isFlushingOutbox
    ) {
      return;
    }

    this.isFlushingOutbox = true;
    try {
      if (!this.activeToken && this.tokenStore) {
        this.activeToken = await this.tokenStore.getToken();
      }
      if (!this.activeToken) return;

      if ((!this.authResult || this.authNeedsRefresh) && this.authenticator) {
        const refreshedAuth = await this.authenticator.authenticate(
          this.activeToken,
        );
        await this.tokenStore?.saveAuthResult(this.activeToken, refreshedAuth);
        this.authResult = refreshedAuth;
        this.authNeedsRefresh = false;
        await this.useAuthenticatedAccount(refreshedAuth.username);
      }

      await this.refreshOutboxFromStore();
      if (!this.authResult?.canSend || !this.messageClient) return;

      const now = Date.now();
      const pending = await this.outboxStore.list();
      const hasEligibleMessage = pending.some(
        (message) =>
          message.senderUsername === this.authResult?.username &&
          (message.status === "queued" ||
            (message.status === "rate-limited" &&
              message.nextAttemptAt !== null &&
              message.nextAttemptAt <= now)),
      );
      if (!hasEligibleMessage) return;

      this.isSending = true;
      const results = await deliverQueuedMessages({
        outbox: this.outboxStore,
        messageClient: this.messageClient,
        token: this.activeToken,
        username: this.authResult.username,
      });
      const reconciliationError = await this.refreshOutboxFromStore();

      for (const result of results) {
        if (result.status === "accepted") {
          const message = pending.find(({ id }) => id === result.id);
          if (message && !reconciliationError) {
            this.sendStatus = `Message sent to ${message.recipientUsername}.`;
          }
        } else if (result.error) {
          this.sendStatus = result.error;
          if (
            result.status === "failed" &&
            result.httpStatus === 503 &&
            this.authResult
          ) {
            this.authResult = { ...this.authResult, canSend: false };
          }
        }
      }

      await this.registerMessageSync();
    } catch (error) {
      this.sendStatus = `Queued Messages could not be sent: ${errorMessage(error)}`;
    } finally {
      this.isSending = false;
      this.isFlushingOutbox = false;
      this.scheduleOutboxRetry();
    }
  }

  private async refreshOutboxFromStore(): Promise<string | null> {
    if (!this.outboxStore) return null;

    const username = this.authResult?.username ?? this.messageCache.username;
    const messages = await this.outboxStore.list();
    let reconciliationError: string | null = null;
    for (const queued of messages) {
      if (queued.senderUsername !== username) continue;

      if (queued.status === "accepted" && queued.acceptedMessage) {
        const accepted: CachedMessage = {
          ...queued.acceptedMessage,
          direction: "sent",
        };
        const mergedMessages = mergeCachedMessages(
          this.messageCache.messages,
          [accepted],
        );
        const addedCount =
          mergedMessages.length - this.messageCache.messages.length;
        this.messageCache = {
          ...this.messageCache,
          messages: mergedMessages,
          page: Math.max(this.messageCache.page, 1),
          total: this.messageCache.total + addedCount,
        };
        if (this.messageStore) {
          try {
            await this.messageStore.save(this.messageCache);
          } catch (error) {
            reconciliationError = `Message sent to ${queued.recipientUsername}, but the conversation could not be saved for offline use: ${errorMessage(error)}`;
            this.sendStatus = reconciliationError;
            continue;
          }
        }
        await this.outboxStore.remove(queued.id);
      } else if (queued.status === "failed") {
        this.sendStatus = queued.error ?? "The Message could not be sent.";
      }
    }

    this.outboxMessages = await this.outboxStore.list();
    return reconciliationError;
  }

  private async registerMessageSync(): Promise<void> {
    if (
      !this.outboxMessages.some(
        (message) =>
          message.status === "queued" || message.status === "rate-limited",
      )
    ) {
      return;
    }

    try {
      const registered = await registerBackgroundMessageSync();
      if (!registered && !this.sendStatus) {
        this.sendStatus =
          "Queued Message saved locally; it will send when you return online.";
      }
    } catch (error) {
      this.sendStatus = `Message remains queued; Background Sync could not be registered: ${errorMessage(error)}. It will send when you return online.`;
    }
  }

  private scheduleOutboxRetry(): void {
    if (this.retryTimer !== null) {
      window.clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }

    const nextRetry = this.outboxMessages
      .filter(
        (message) =>
          message.status === "rate-limited" &&
          message.nextAttemptAt !== null,
      )
      .reduce<number | null>(
        (earliest, message) => {
          if (message.nextAttemptAt === null) return earliest;
          return earliest === null
            ? message.nextAttemptAt
            : Math.min(earliest, message.nextAttemptAt);
        },
        null,
      );
    if (nextRetry === null) return;

    const delay = Math.max(1_000, nextRetry - Date.now());
    this.retryTimer = window.setTimeout(() => {
      this.retryTimer = null;
      void this.resumeOutbox();
    }, delay);
  }

  private readonly handleRefreshMessages = (): void => {
    void this.loadRecentMessages();
  };

  private readonly handleOpenConversation = async (key: string): Promise<void> => {
    const currentHistoryState = window.history.state;
    window.history.pushState(
      {
        ...(isRecord(currentHistoryState) ? currentHistoryState : {}),
        [conversationHistoryStateKey]: key,
        [messengerViewHistoryStateKey]: "conversation",
      },
      "",
      window.location.href,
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
    await this.markConversationMessagesRead(key);
  };

  private async openNotificationConversationFromLocation(): Promise<void> {
    const url = new URL(window.location.href);
    const username = url.searchParams.get("conversation");
    if (!username) return;

    const conversationKey = `peer:${username}`;
    url.searchParams.delete("conversation");
    const historyState = window.history.state;
    window.history.replaceState(
      {
        ...(isRecord(historyState) ? historyState : {}),
        [conversationHistoryStateKey]: conversationKey,
        [messengerViewHistoryStateKey]: "conversation",
      },
      "",
      url.href,
    );
    this.activeConversationKey = conversationKey;
    this.currentView = "conversation";
    this.readStatus = "";
    await this.markConversationMessagesRead(conversationKey);
  }

  private async markConversationMessagesRead(key: string): Promise<void> {
    if (this.isClearingData || this.isMarkingMessagesRead) return;
    await this.updateComplete;
    if (this.isClearingData) return;
    const conversation = this.getConversations().find(
      ({ key: conversationKey }) => conversationKey === key,
    );
    if (!conversation) return;

    const messageIds = [
      ...new Set(
        conversation.messages
          .filter(
            (message) =>
              message.direction === "received" &&
              message.id !== null &&
              message.read !== true,
          )
          .map((message) => message.id)
          .filter((id): id is string => id !== null),
      ),
    ];
    if (messageIds.length === 0) return;
    if (!this.activeToken || !this.messageClient) {
      this.readStatus = "Connect to mark received Messages as read.";
      return;
    }

    this.isMarkingMessagesRead = true;
    this.readStatus = "Marking received Messages as read…";
    try {
      const updatedCount = await this.messageClient.markMessagesRead(
        this.activeToken,
        messageIds,
      );
      if (updatedCount === messageIds.length) {
        const updatedIds = new Set(messageIds);
        this.messageCache = {
          ...this.messageCache,
          messages: this.messageCache.messages.map((message) =>
            message.id !== null && updatedIds.has(message.id)
              ? { ...message, read: true }
              : message,
          ),
        };
      } else {
        try {
          await this.refreshConversationReadStatuses(messageIds);
        } catch (error) {
          this.readStatus = `${updatedCount} of ${messageIds.length} Messages marked as read, but unread status could not be refreshed: ${errorMessage(error)}`;
          return;
        }
      }

      if (this.messageStore) {
        try {
          await this.messageStore.save(this.messageCache);
        } catch (error) {
          this.readStatus = `Messages marked as read, but the update could not be saved for offline use: ${errorMessage(error)}`;
          return;
        }
      }

      this.readStatus =
        updatedCount === messageIds.length
          ? `${updatedCount} Message${updatedCount === 1 ? "" : "s"} marked as read.`
          : `${updatedCount} of ${messageIds.length} Messages marked as read.`;
    } catch (error) {
      this.readStatus = errorMessage(error);
    } finally {
      this.isMarkingMessagesRead = false;
    }
  }

  private async refreshConversationReadStatuses(
    messageIds: string[],
  ): Promise<void> {
    if (!this.activeToken || !this.messageClient) {
      throw new Error("Message read status refresh is not configured.");
    }

    const requestedIds = new Set(messageIds);
    const readStatuses = new Map<string, boolean | null | undefined>();
    const username =
      this.authResult?.username ?? this.messageCache.username;
    const lastPage = Math.max(this.messageCache.page, 1);
    for (let page = 1; page <= lastPage; page += 1) {
      const messages = username
        ? (await this.messageClient.listMessages(this.activeToken, page)).data
        : (await this.listMessagesWithoutUsername(page)).data;
      for (const message of messages) {
        if (message.id !== null && requestedIds.has(message.id)) {
          readStatuses.set(message.id, message.read);
        }
      }
    }

    this.messageCache = {
      ...this.messageCache,
      messages: this.messageCache.messages.map((message) =>
        message.id !== null && readStatuses.has(message.id)
          ? { ...message, read: readStatuses.get(message.id) }
          : message,
      ),
    };
  }

  private readonly handleCloseConversation = (): void => {
    if (
      readConversationHistoryKey(window.history.state) ===
      this.activeConversationKey
    ) {
      window.history.back();
      return;
    }
    this.activeConversationKey = null;
    this.currentView = "contacts";
    this.readStatus = "";
  };

  private readonly handleNicknameChange = async (event: Event): Promise<void> => {
    if (this.isClearingData) return;
    const input = event.currentTarget as HTMLInputElement;
    const username = input.dataset.peer;
    if (!username) return;

    const nickname = input.value.trim();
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
    return (
      this.messageCache.page > 0 &&
      this.messageCache.page * this.messageCache.pageSize <
        this.messageCache.total
    );
  }

  private getConversations(includePendingOutbox = false): Array<{
    key: string;
    username: string | null;
    displayName: string;
    nickname: string;
    messages: ConversationMessage[];
  }> {
    const username =
      this.authResult?.username ?? this.messageCache.username;
    const messages = [
      ...this.messageCache.messages,
      ...(includePendingOutbox
        ? this.getPendingOutboxMessages().map(toConversationMessage)
        : []),
    ].sort(newestFirst);
    const conversations = new Map<string, DirectConversation>();
    let unknownConversationIndex = 0;

    for (const message of messages) {
      const direction =
        message.direction ??
        (username && message.sender?.username === username
          ? "sent"
          : username && message.recipient.username === username
            ? "received"
            : undefined);
      const conversationMessage = direction
        ? { ...message, direction }
        : message;
      let peerUsername: string | null;
      if (direction === "sent") {
        peerUsername = conversationMessage.recipient.username;
      } else if (direction === "received") {
        peerUsername = conversationMessage.sender?.username ?? null;
      } else {
        peerUsername = username
          ? message.sender?.username ?? message.recipient.username
          : null;
      }

      const conversationKey =
        peerUsername === null
          ? `unknown:${unknownConversationIndex++}`
          : `peer:${peerUsername}`;
      const conversation = conversations.get(conversationKey);
      if (conversation) {
        conversation.messages.push(conversationMessage);
      } else {
        conversations.set(conversationKey, {
          key: conversationKey,
          username: peerUsername,
          displayName: peerUsername ?? "Unknown participant",
          nickname:
            peerUsername === null
              ? ""
              : this.messageCache.nicknames[peerUsername] ?? "",
          messages: [conversationMessage],
        });
      }
    }

    return [...conversations.values()];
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
      this.cancelHistorySync();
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

  private async loadRecentMessages(): Promise<void> {
    if (!this.authResult?.canReadMessages) {
      this.messagesStatus =
        "Message access is unavailable. Use a token with message access.";
      return;
    }
    if (await this.loadMessages(1)) {
      void this.synchronizeMessageHistory();
    }
  }

  private async synchronizeMessageHistory(): Promise<void> {
    if (
      this.isSynchronizingMessages ||
      !this.hasMoreMessages ||
      !this.activeToken ||
      !this.messageClient
    ) {
      return;
    }

    const generation = this.historySyncGeneration;
    this.isSynchronizingMessages = true;
    try {
      while (this.hasMoreMessages && generation === this.historySyncGeneration) {
        const loaded = await this.loadMessages(
          this.messageCache.page + 1,
          true,
          generation,
        );
        if (!loaded) return;
      }
    } finally {
      if (generation === this.historySyncGeneration) {
        this.isSynchronizingMessages = false;
      }
    }
  }

  private cancelHistorySync(): void {
    this.historySyncGeneration += 1;
    this.isSynchronizingMessages = false;
    this.isLoadingMessages = false;
  }

  private async loadMessages(
    page: number,
    backgroundSync = false,
    generation = this.historySyncGeneration,
  ): Promise<boolean> {
    if (!this.activeToken || !this.messageClient) {
      this.messagesStatus = "Message loading is not configured.";
      return false;
    }
    if (this.isLoadingMessages) {
      return false;
    }

    const token = this.activeToken;
    this.isLoadingMessages = true;
    this.canRetryMessages = false;
    this.messagesStatus =
      backgroundSync
        ? this.historySyncProgress()
        : page === 1
          ? "Loading recent Messages…"
          : "Loading older Messages…";

    try {
      const username =
        this.authResult?.username ?? this.messageCache.username;
      const result = username
        ? await this.messageClient.listMessages(token, page)
        : await this.listMessagesWithoutUsername(page);
      if (
        generation !== this.historySyncGeneration ||
        token !== this.activeToken
      ) {
        return false;
      }
      const restartHistory =
        page === 1 &&
        this.messageCache.page > 1 &&
        (this.messageCache.total !== result.pagination.total ||
          this.messageCache.pageSize !== result.pagination.pageSize);
      this.messageCache = {
        ...this.messageCache,
        messages: mergeCachedMessages(this.messageCache.messages, result.data),
        username:
          this.authResult?.username ?? this.messageCache.username,
        page: restartHistory
          ? 1
          : Math.max(this.messageCache.page, result.pagination.page),
        pageSize: result.pagination.pageSize,
        total: result.pagination.total,
      };

      if (this.messageStore) {
        try {
          await this.messageStore.save(this.messageCache);
        } catch (error) {
          this.messagesStatus = backgroundSync
            ? `History sync incomplete. Messages could not be saved for offline use: ${errorMessage(error)}`
            : `Messages loaded, but could not be saved for offline use: ${errorMessage(error)}`;
          this.canRetryMessages = true;
          return false;
        }
      }

      this.messagesStatus = this.hasMoreMessages
        ? this.historySyncProgress()
        : this.messageCache.messages.length > 0
          ? `${this.messageCache.messages.length} Messages synchronized.`
          : "No recent Messages.";

      if (this.activeConversationKey) {
        await this.markConversationMessagesRead(this.activeConversationKey);
      }
      return true;
    } catch (error) {
      if (
        generation !== this.historySyncGeneration ||
        token !== this.activeToken
      ) {
        return false;
      }
      if (backgroundSync) {
        this.messagesStatus = `History sync incomplete. ${errorMessage(error)} Older Messages will resume when you return or retry.`;
      } else {
        this.messagesStatus =
          error instanceof C3ApiError && error.status === 403
            ? error.message
            : `Messages could not be loaded: ${errorMessage(error)}`;
        if (this.messageCache.messages.length > 0) {
          this.messagesStatus += " Showing saved Messages.";
        }
      }
      this.canRetryMessages = true;
      return false;
    } finally {
      if (generation === this.historySyncGeneration) {
        this.isLoadingMessages = false;
      }
    }
  }

  private historySyncProgress(): string {
    const totalPages = Math.ceil(
      this.messageCache.total / this.messageCache.pageSize,
    );
    return `Synchronizing message history: page ${this.messageCache.page} of ${totalPages}…`;
  }

  private async listMessagesWithoutUsername(
    page: number,
  ): Promise<MessageLoadResult> {
    if (!this.activeToken || !this.messageClient) {
      throw new Error("Message loading is not configured.");
    }

    const [sent, received] = await Promise.all([
      this.messageClient.listMessages(this.activeToken, page, {
        direction: "sent",
      }),
      this.messageClient.listMessages(this.activeToken, page, {
        direction: "received",
      }),
    ]);

    return {
      data: [
        ...sent.data.map((message) => ({ ...message, direction: "sent" as const })),
        ...received.data.map((message) => ({
          ...message,
          direction: "received" as const,
        })),
      ],
      pagination: {
        page,
        pageSize: Math.min(
          sent.pagination.pageSize,
          received.pagination.pageSize,
        ),
        total: Math.max(sent.pagination.total, received.pagination.total),
      },
    };
  }
}

function readConversationHistoryKey(state: unknown): string | null {
  const key = isRecord(state)
    ? state[conversationHistoryStateKey]
    : undefined;
  return typeof key === "string" ? key : null;
}

function readMessengerView(state: unknown): MessengerView | null {
  const view = isRecord(state) ? state[messengerViewHistoryStateKey] : undefined;
  return view === "contacts" ||
    view === "conversation" ||
    view === "settings"
    ? view
    : null;
}

function toConversationMessage(message: OutboxMessage): ConversationMessage {
  return {
    id: `outbox:${message.id}`,
    timestamp: message.createdAt,
    subject: messageSubject(message.body),
    body: message.body,
    sender: message.senderUsername
      ? { username: message.senderUsername }
      : null,
    recipient: { username: message.recipientUsername },
    direction: "sent",
    deliveryStatus: message.status,
    deliveryError: message.error,
    deliveryRetryAt: message.nextAttemptAt,
  };
}

function deliveryStatusLabel(message: ConversationMessage): string {
  switch (message.deliveryStatus) {
    case "queued":
      return "Queued";
    case "sending":
      return "Sending…";
    case "uncertain":
      return `Delivery uncertain. ${message.deliveryError ?? "Check your Messages before trying again."}`;
    case "rate-limited":
      return typeof message.deliveryRetryAt !== "number"
        ? `Rate limited. ${message.deliveryError ?? "Try again later."}`
        : `Rate limited. Retry after ${new Date(message.deliveryRetryAt).toLocaleTimeString()}.`;
    case "failed":
      return `Not sent. ${message.deliveryError ?? "The Message could not be sent."}`;
    case "accepted":
      return "Sent.";
    default:
      return "";
  }
}

function messageReadStatus(message: ConversationMessage): string | null {
  if (message.read === true) return "Read";
  if (message.direction === "received" && message.read === false) {
    return "Unread";
  }
  if (message.direction === "sent" && message.read === false) return "Sent";
  return null;
}

function formatMessageTimestamp(timestamp: string): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return timestamp;

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function newestFirst(left: CachedMessage, right: CachedMessage): number {
  return Date.parse(right.timestamp) - Date.parse(left.timestamp);
}

function mergeCachedMessages(
  existing: CachedMessage[],
  incoming: CachedMessage[],
): CachedMessage[] {
  const messages = new Map<string, CachedMessage>();
  for (const message of [...existing, ...incoming]) {
    const key =
      message.id === null
        ? JSON.stringify([
            message.timestamp,
            message.subject,
            message.body,
            message.sender?.username,
            message.recipient.username,
          ])
        : `id:${message.id}`;
    const previous = messages.get(key);
    messages.set(
      key,
      previous
        ? {
            ...previous,
            ...message,
            direction: message.direction ?? previous.direction,
          }
        : message,
    );
  }
  return [...messages.values()].sort(newestFirst);
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return "An unexpected error occurred.";
}

if (!customElements.get("messenger-app")) {
  customElements.define("messenger-app", MessengerApp);
}

declare global {
  interface HTMLElementTagNameMap {
    "messenger-app": MessengerApp;
  }
}
