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
import {
  messengerIcon,
  type MessengerIconName,
} from "./messenger-icons";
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

type ToastSeverity = "info" | "warning" | "error";

interface AppToast {
  id: number;
  message: string;
  severity: ToastSeverity;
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
    isNewContactDialogOpen: { state: true },
    newContactError: { state: true },
    isEditingNickname: { state: true },
    readStatus: { state: true },
    isMarkingMessagesRead: { state: true },
    toasts: { state: true },
  };

  static styles = css`
    :host {
      --40c3-ink: #031202;
      --40c3-green: #75b54b;
      --40c3-dark-green: #3b5831;
      --40c3-pale: #dfeed5;
      --40c3-border: #7eae83;
      --40c3-white: #fff;
      --40c3-warning: #f28931;
      --40c3-error: #eb6f83;
      display: block;
      min-height: 100vh;
      color: var(--40c3-ink);
      background: var(--40c3-white);
      font: 1rem/1.5 "Hack", monospace;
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
      background: var(--40c3-pale);
    }

    .shell.contacts-mode {
      background: var(--40c3-white);
    }

    .pwa-status,
    .app-update {
      width: min(58rem, calc(100% - 2rem));
      margin-inline: auto;
    }

    .pwa-status {
      color: var(--40c3-dark-green);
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
      border: 1px solid var(--40c3-green);
      border-radius: 0;
    }

    .app-update h2 {
      margin: 0;
    }

    .skip-link {
      position: fixed;
      z-index: 11;
      inset-block-start: 1rem;
      inset-inline-start: 1rem;
      padding: 0.65rem 0.9rem;
      transform: translateY(-200%);
      border-radius: 0;
      color: var(--40c3-white);
      background: var(--40c3-ink);
    }

    .skip-link:focus {
      transform: translateY(0);
    }

    header {
      position: sticky;
      z-index: 10;
      inset-block-start: 0;
      display: flex;
      align-items: center;
      gap: 1.5rem;
      min-height: 4rem;
      padding: 0.5rem clamp(1rem, 4vw, 2rem);
      border-bottom: 1px solid var(--40c3-border);
      background: var(--40c3-white);
    }

    .brand {
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
      font-family: "Jersey 10", sans-serif;
      font-size: 1.85rem;
      line-height: 1;
      color: inherit;
      text-decoration: none;
      text-transform: uppercase;
    }

    .brand-logo {
      display: block;
      width: 1.75rem;
      height: 2.3rem;
      object-fit: contain;
    }

    nav {
      display: flex;
      gap: 0.5rem;
      margin-inline-start: auto;
    }

    nav button {
      display: grid;
      width: 3rem;
      min-height: 2.75rem;
      padding: 0.4rem;
      place-items: center;
      border-color: transparent;
      color: var(--40c3-ink);
      background: transparent;
    }

    nav button .messenger-icon {
      width: 1.65rem;
      height: 1.65rem;
    }

    nav button:hover:not(:disabled) {
      color: var(--40c3-ink);
      background: var(--40c3-pale);
    }

    nav button[aria-current="page"] {
      border-color: var(--40c3-dark-green);
      color: var(--40c3-ink);
      background: var(--40c3-pale);
      font-weight: 700;
    }

    .toast-region {
      position: fixed;
      z-index: 20;
      inset-block-start: 4.5rem;
      inset-inline-end: 1rem;
      display: grid;
      gap: 0.5rem;
      width: min(25rem, calc(100% - 2rem));
      pointer-events: none;
    }

    .toast {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      align-items: start;
      gap: 0.75rem;
      padding: 0.75rem 0.85rem;
      border: 1px solid var(--40c3-border);
      border-radius: 0;
      color: var(--40c3-ink);
      background: var(--40c3-white);
      box-shadow: 0 0.25rem 0.9rem rgb(3 18 2 / 12%);
      font-size: 0.875rem;
      pointer-events: auto;
    }

    .toast--warning {
      border-color: var(--40c3-warning);
      background: var(--40c3-pale);
    }

    .toast--error {
      border-color: var(--40c3-error);
      background: var(--40c3-pale);
    }

    .toast-dismiss {
      display: grid;
      width: 1.6rem;
      min-height: 1.6rem;
      padding: 0;
      place-items: center;
      border: 0;
      border-radius: 0;
      color: var(--40c3-dark-green);
      background: transparent;
      font-size: 1.15rem;
      line-height: 1;
    }

    .toast-dismiss:hover {
      color: var(--40c3-ink);
      background: var(--40c3-pale);
    }

    a {
      color: var(--40c3-dark-green);
    }

    a:hover {
      color: var(--40c3-ink);
    }

    a:focus-visible,
    main:focus-visible,
    input:focus-visible,
    button:focus-visible {
      outline: 3px solid var(--40c3-ink);
      outline-offset: 3px;
    }

    main {
      width: min(64rem, calc(100% - 2rem));
      margin: 0 auto;
      padding-block: clamp(1rem, 4vh, 2.5rem);
    }

    .contacts-main {
      width: 100%;
      max-width: none;
      min-height: calc(100dvh - 4rem);
      margin: 0;
      padding: 0 0 calc(5.5rem + env(safe-area-inset-bottom));
    }

    .contacts-main > h1 {
      width: min(64rem, 100%);
      margin-inline: auto;
      padding: 1.15rem clamp(1rem, 4vw, 2rem) 0.65rem;
      font-size: clamp(1.6rem, 4vw, 2rem);
    }

    h1 {
      margin: 0;
      font-family: "Jersey 10", sans-serif;
      font-size: clamp(1.7rem, 4vw, 2.25rem);
      font-weight: 400;
      line-height: 1.2;
      text-transform: uppercase;
    }

    h2 {
      font-family: "Hack", monospace;
      font-weight: 700;
      text-decoration-line: underline;
      text-decoration-color: var(--40c3-green);
      text-decoration-thickness: 0.12em;
      text-underline-offset: 0.18em;
    }

    h3 {
      font-family: "Hack", monospace;
      font-weight: 700;
    }

    p {
      max-width: 42rem;
      margin-block: 1rem 0;
      color: var(--40c3-dark-green);
    }

    main > section,
    .contacts-toolbar {
      padding: clamp(1rem, 3vw, 1.5rem);
      border: 1px solid var(--40c3-border);
      background: var(--40c3-white);
    }

    main > section {
      margin-block-start: 1rem;
      border-radius: 0;
    }

    .contacts-toolbar {
      display: grid;
      align-items: center;
      gap: 0.75rem;
      margin: 0;
      padding: 0.65rem clamp(1rem, 4vw, 2rem);
      border: 0;
      border-block: 1px solid var(--40c3-pale);
      border-radius: 0;
      background: var(--40c3-white);
    }

    .contacts-toolbar label {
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

    .contacts-toolbar input {
      width: 100%;
      max-width: 64rem;
      min-height: 2.8rem;
      padding-inline: 1rem;
      border-color: var(--40c3-dark-green);
      border-radius: 0;
      background: var(--40c3-pale);
    }

    .contacts-section {
      width: 100%;
      margin: 0;
      padding: 0;
      border: 0;
      border-radius: 0;
      background: transparent;
    }

    .conversation-main {
      width: 100%;
      max-width: none;
      min-height: calc(100dvh - 4rem);
      margin: 0;
      padding: 0;
    }

    .conversation-main > h1 {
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

    .conversation-section {
      display: flex;
      min-height: calc(100dvh - 4rem);
      flex-direction: column;
      margin: 0;
      padding: 0 0 6.2rem;
      border: 0;
      border-radius: 0;
      background: var(--40c3-white);
    }

    .contacts-section > h2 {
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

    .auth-form {
      display: grid;
      gap: 0.6rem;
      max-width: 28rem;
      margin-block-start: 1.5rem;
    }

    input,
    textarea,
    button {
      min-height: 2.75rem;
      padding: 0.6rem 0.75rem;
      border: 1px solid var(--40c3-dark-green);
      border-radius: 0;
      font: inherit;
    }

    input::placeholder,
    textarea::placeholder {
      color: var(--40c3-dark-green);
      opacity: 1;
    }

    button {
      justify-self: start;
      color: var(--40c3-ink);
      background: var(--40c3-green);
      border-color: var(--40c3-dark-green);
      cursor: pointer;
    }

    button:hover:not(:disabled) {
      filter: brightness(0.94);
    }

    button:disabled {
      cursor: wait;
      opacity: 0.7;
    }

    button:focus-visible,
    input:focus-visible,
    textarea:focus-visible,
    a:focus-visible {
      outline: 3px solid var(--40c3-ink);
      outline-offset: 2px;
    }

    .account-status {
      margin-block-start: 1.5rem;
    }

    .conversation-list {
      display: grid;
      gap: 0;
      margin: 0;
      padding: 0;
      list-style: none;
      background: var(--40c3-white);
    }

    .conversation {
      display: block;
      padding: 0;
    }

    .conversation + .conversation {
      border-top: 1px solid var(--40c3-pale);
    }

    .conversation h3 {
      margin: 0;
    }

    .conversation-open {
      display: grid;
      grid-template-columns: 3.25rem minmax(0, 1fr) auto;
      align-items: center;
      gap: 0 0.9rem;
      width: 100%;
      min-height: 5.2rem;
      padding: 0.7rem clamp(1rem, 4vw, 2rem);
      border: 0;
      border-radius: 0;
      color: var(--40c3-ink);
      background: var(--40c3-white);
      font-weight: 400;
      text-align: start;
    }

    .conversation-open:hover {
      background: var(--40c3-pale);
    }

    .conversation-avatar {
      display: grid;
      place-items: center;
      width: 3.25rem;
      height: 3.25rem;
      border: 2px solid var(--40c3-green);
      border-radius: 0;
      color: var(--40c3-ink);
      background: var(--40c3-pale);
      font-size: 1.25rem;
      font-weight: 650;
    }

    .conversation-details {
      display: grid;
      min-width: 0;
      gap: 0.15rem;
    }

    .conversation-name {
      display: block;
      overflow: hidden;
      color: var(--40c3-ink);
      font-size: 1rem;
      font-weight: 650;
      line-height: 1.2;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .conversation-preview {
      display: block;
      max-width: 100%;
      margin: 0;
      overflow: hidden;
      color: var(--40c3-dark-green);
      font-size: 0.9rem;
      font-weight: 400;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .conversation-meta {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      justify-content: center;
      gap: 0.15rem;
      align-self: stretch;
      min-width: 3.2rem;
      padding-block: 0.1rem;
    }

    .conversation-time-and-delivery {
      display: flex;
      align-items: center;
      gap: 0.25rem;
    }

    .conversation-time {
      color: var(--40c3-dark-green);
      font-size: 0.75rem;
      white-space: nowrap;
    }

    .unread-indicator {
      display: grid;
      align-self: center;
      width: 1.1rem;
      height: 1.1rem;
      color: var(--40c3-dark-green);
      place-items: center;
    }

    .unread-indicator[hidden] {
      display: none;
    }

    .conversation-delivery {
      display: grid;
      width: 0.84rem;
      height: 0.84rem;
      color: var(--40c3-dark-green);
      place-items: center;
    }

    .conversation-delivery .messenger-icon {
      width: 0.84rem;
      height: 0.84rem;
    }

    .messenger-icon {
      display: block;
      width: 1.2rem;
      height: 1.2rem;
      flex: none;
      overflow: visible;
    }

    .delivery-status-icon {
      display: inline-grid;
      width: 0.84rem;
      height: 0.84rem;
      color: currentColor;
      place-items: center;
      vertical-align: middle;
    }

    .delivery-status-icon .messenger-icon {
      width: 0.84rem;
      height: 0.84rem;
    }

    .delivery-status-detail {
      display: block;
      margin-block-start: 0.2rem;
    }

    .delivery-status {
      color: var(--40c3-dark-green);
      font-size: 0.9rem;
    }

    .conversation-thread-header {
      display: flex;
      align-items: center;
      gap: 1rem;
      min-height: 4rem;
      margin: 0;
      padding: 0.5rem clamp(1rem, 4vw, 2rem);
      border-bottom: 1px solid var(--40c3-border);
      background: var(--40c3-white);
    }

    .conversation-thread-header h2 {
      margin: 0;
      font-size: 1.2rem;
    }

    .conversation-thread-header > button {
      display: grid;
      width: 2.75rem;
      min-height: 2.75rem;
      padding: 0.5rem;
      place-items: center;
      border: 1px solid transparent;
      color: var(--40c3-ink);
      background: transparent;
    }

    .conversation-thread-header > button:hover:not(:disabled) {
      border-color: var(--40c3-dark-green);
      color: var(--40c3-ink);
      background: var(--40c3-pale);
    }

    .conversation-thread-header > button .messenger-icon {
      width: 1.5rem;
      height: 0.9rem;
    }

    .conversation-name-button {
      display: inline-flex;
      align-items: center;
      gap: 0.45rem;
      min-height: 2.5rem;
      padding: 0;
      border: 0;
      color: var(--40c3-ink);
      background: transparent;
      font-weight: 700;
    }

    .conversation-name-button:hover {
      color: var(--40c3-dark-green);
      background: transparent;
    }

    .conversation-name-edit-icon {
      display: inline-grid;
      place-items: center;
      color: var(--40c3-dark-green);
    }

    .conversation-name-edit-icon svg {
      width: 0.9rem;
      height: 0.9rem;
      fill: none;
      stroke: currentColor;
      stroke-linecap: round;
      stroke-linejoin: round;
      stroke-width: 1.8;
    }

    .conversation-name-group {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 0.25rem 0.65rem;
    }

    .conversation-original-name {
      color: var(--40c3-dark-green);
      font-size: 0.9rem;
      font-weight: 400;
    }

    .conversation-nickname-input {
      min-height: 2.5rem;
      max-width: min(22rem, 55vw);
      border-radius: 0;
    }

    .conversation-messages {
      display: grid;
      gap: 0.6rem;
      width: 100%;
      max-height: calc(100dvh - 11rem);
      margin: 0 auto;
      padding: 1rem clamp(1rem, 4vw, 2rem);
      overflow-y: auto;
      list-style: none;
    }

    .conversation-messages li {
      width: fit-content;
      max-width: min(80%, 42rem);
      padding: 0.65rem 0.85rem;
      border-radius: 0;
      background: var(--40c3-pale);
      overflow-wrap: anywhere;
    }

    .conversation-messages li.sent {
      justify-self: end;
      border-radius: 0;
      color: var(--40c3-ink);
      background: var(--40c3-green);
    }

    .conversation-messages p {
      margin-block: 0.3rem 0;
      color: inherit;
    }

    .conversation-messages .message-time-status {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 0.25rem;
      margin-block-start: 0.35rem;
    }

    .conversation-messages time {
      display: block;
      color: var(--40c3-dark-green);
      font-size: 0.75rem;
      text-align: end;
    }

    .conversation-messages li.sent time,
    .conversation-messages li.sent .delivery-status {
      color: var(--40c3-ink);
    }

    .conversation-messages .delivery-status {
      margin-block-start: 0.45rem;
    }

    .conversation-empty,
    .empty-state {
      padding: 1rem;
      border-radius: 0;
      background: var(--40c3-pale);
    }

    .settings-grid {
      display: grid;
      gap: 1.25rem;
      margin-block-start: 1.25rem;
    }

    .settings-grid > section {
      display: grid;
      align-content: start;
      gap: 0.75rem;
      margin: 0;
      padding: clamp(1rem, 3vw, 1.5rem);
      border: 1px solid var(--40c3-border);
      border-radius: 0;
      background: var(--40c3-white);
    }

    .settings-grid > section h2 {
      margin: 0;
      font-size: 1.15rem;
      line-height: 1.3;
    }

    .settings-grid > section p {
      margin: 0;
    }

    .settings-grid .auth-form {
      gap: 0.75rem;
      margin-block-start: 0;
    }

    .settings-grid .account-status {
      display: grid;
      gap: 0.35rem;
      margin: 0;
    }

    .settings-grid > .app-update {
      width: auto;
      max-width: none;
    }

    .message-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.75rem;
      margin-block-start: 1rem;
    }

    .contacts-section > .message-actions {
      margin: 0;
      padding: 0.75rem clamp(1rem, 4vw, 2rem);
    }

    .message-form.conversation-composer {
      position: fixed;
      z-index: 4;
      inset-inline: 0;
      inset-block-end: 0;
      display: grid;
      gap: 0.35rem;
      margin: 0;
      padding: 0.6rem clamp(1rem, 4vw, 2rem)
        calc(0.6rem + env(safe-area-inset-bottom));
      border: 0;
      border-top: 1px solid var(--40c3-border);
      background: var(--40c3-white);
    }

    .message-composer-row {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 2.9rem;
      align-items: end;
      gap: 0.6rem;
      width: min(64rem, 100%);
      margin-inline: auto;
    }

    .message-composer-input {
      width: 100%;
      min-height: 2.9rem;
      max-height: 7rem;
      padding: 0.7rem 1rem;
      resize: none;
      border-color: var(--40c3-dark-green);
      border-radius: 0;
      background: var(--40c3-pale);
    }

    .message-composer-row > button {
      display: grid;
      width: 2.9rem;
      min-height: 2.9rem;
      padding: 0;
      place-items: center;
      justify-self: initial;
      border: 1px solid var(--40c3-dark-green);
      border-radius: 0;
      background: var(--40c3-green);
    }

    .message-composer-row > button:hover {
      color: var(--40c3-white);
      background: var(--40c3-dark-green);
    }

    .message-composer-row svg {
      width: 1.25rem;
      height: 1.25rem;
    }

    .message-composer-row .messenger-icon {
      width: 1.45rem;
      height: 1.45rem;
    }

    .new-chat-button {
      position: fixed;
      z-index: 5;
      inset-inline-start: clamp(1rem, 4vw, 2rem);
      inset-block-end: calc(1rem + env(safe-area-inset-bottom));
      display: grid;
      width: 3.5rem;
      height: 3.5rem;
      min-height: 3.5rem;
      padding: 0;
      place-items: center;
      border: 1px solid var(--40c3-dark-green);
      border-radius: 0;
      color: var(--40c3-ink);
      background: var(--40c3-green);
      box-shadow: 0 0.25rem 0.85rem rgb(3 18 2 / 24%);
      font-size: 2rem;
      font-weight: 300;
      line-height: 1;
    }

    .new-chat-button:hover {
      color: var(--40c3-white);
      background: var(--40c3-dark-green);
    }

    .new-chat-backdrop {
      position: fixed;
      z-index: 10;
      inset: 0;
      display: grid;
      place-items: center;
      padding: 1rem;
      background: rgb(3 18 2 / 48%);
    }

    .new-chat-dialog {
      width: min(28rem, 100%);
      margin: 0;
      padding: 1.5rem;
      border: 0;
      border-radius: 0;
      background: var(--40c3-white);
      box-shadow: 0 1rem 3rem rgb(0 0 0 / 24%);
    }

    .new-chat-dialog h2 {
      margin: 0 0 1rem;
      font-size: 1.25rem;
    }

    .new-chat-form {
      display: grid;
      gap: 0.6rem;
    }

    .new-chat-form label {
      color: var(--40c3-dark-green);
      font-size: 0.9rem;
      font-weight: 600;
    }

    .new-chat-form input {
      width: 100%;
      border-radius: 0;
    }

    .new-chat-actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.6rem;
      margin-block-start: 0.5rem;
    }

    .new-chat-cancel {
      border-color: transparent;
      color: var(--40c3-dark-green);
      background: transparent;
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
        padding-inline: 0.75rem;
      }

      .conversation-messages li {
        max-width: 90%;
      }

      .conversation-open {
        grid-template-columns: 3rem minmax(0, 1fr) auto;
        gap: 0 0.7rem;
        padding-inline: 0.75rem;
      }

      .conversation-avatar {
        width: 3rem;
        height: 3rem;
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
  declare private isNewContactDialogOpen: boolean;
  declare private newContactError: string;
  declare private isEditingNickname: boolean;
  declare private readStatus: string;
  declare private isMarkingMessagesRead: boolean;
  declare private toasts: AppToast[];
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
  private toastSequence: number;
  private toastTimers: Map<number, number>;
  private hasNotifiedPwaUpdate: boolean;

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
    this.isEditingNickname = false;
    this.readStatus = "";
    this.isMarkingMessagesRead = false;
    this.toasts = [];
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
    this.toastSequence = 0;
    this.toastTimers = new Map();
    this.hasNotifiedPwaUpdate = false;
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
    for (const timer of this.toastTimers.values()) {
      window.clearTimeout(timer);
    }
    this.toastTimers.clear();
    this.toasts = [];
    this.hasNotifiedPwaUpdate = false;
    this.cancelHistorySync();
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
    this.isEditingNickname = false;
    this.readStatus = "";
    await this.updateComplete;
    this.shadowRoot?.querySelector<HTMLElement>("main")?.focus();
    if (conversationKey) {
      void this.markConversationMessagesRead(conversationKey);
    }
  };

  private readonly handleShowSettings = (): void => {
    if (this.currentView === "settings") {
      window.history.back();
      return;
    }
    this.navigateToView("settings");
  };

  private readonly handleContactSearchInput = (event: Event): void => {
    this.contactSearch = (event.currentTarget as HTMLInputElement).value;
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

  private readonly handleNewContactDialogKeydown = (
    event: KeyboardEvent,
  ): void => {
    if (event.key === "Escape") {
      event.preventDefault();
      void this.handleCloseNewContactDialog();
      return;
    }
    if (event.key !== "Tab") return;

    const focusableElements = Array.from(
      this.shadowRoot?.querySelectorAll<HTMLElement>(
        ".new-chat-dialog input:not(:disabled), .new-chat-dialog button:not(:disabled)",
      ) ?? [],
    );
    const first = focusableElements[0];
    const last = focusableElements.at(-1);
    if (!first || !last) return;

    if (event.shiftKey && this.shadowRoot?.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && this.shadowRoot?.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  private readonly handleNewContactBackdropClick = (
    event: MouseEvent,
  ): void => {
    if (event.target === event.currentTarget) {
      void this.handleCloseNewContactDialog();
    }
  };

  private readonly handleNewContactInput = (): void => {
    this.newContactError = "";
  };

  private readonly handleSubmitNewContact = async (
    event: Event,
  ): Promise<void> => {
    event.preventDefault();
    if (this.isClearingData) return;

    const input = (event.currentTarget as HTMLFormElement).querySelector<
      HTMLInputElement
    >("#new-contact-username");
    const username = input?.value.trim();
    if (!username) {
      this.newContactError = "Enter a contact username.";
      input?.focus();
      return;
    }

    const existingConversation = this.getConversations().find(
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
      void this.markConversationMessagesRead(existingConversation.key);
    }
  };

  private readonly handleEditNickname = async (): Promise<void> => {
    if (this.isClearingData) return;
    this.isEditingNickname = true;
    await this.updateComplete;
    const input =
      this.shadowRoot?.querySelector<HTMLInputElement>(
        ".conversation-nickname-input",
      );
    input?.focus();
    input?.select();
  };

  private readonly handleNicknameEditKeydown = (
    event: KeyboardEvent,
  ): void => {
    const input = event.currentTarget as HTMLInputElement;
    if (event.key === "Escape") {
      const username = input.dataset.peer;
      input.value = username
        ? this.messageCache.nicknames[username] ?? ""
        : "";
      this.isEditingNickname = false;
    } else if (event.key === "Enter") {
      event.preventDefault();
      input.blur();
    }
  };

  private readonly handleNicknameEditBlur = (): void => {
    this.isEditingNickname = false;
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
    if (this.activeConversationKey) {
      await this.markConversationMessagesRead(this.activeConversationKey);
    }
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
                <div class="contacts-toolbar">
                  <label class="sr-only" for="contact-search">
                    Search Contacts
                  </label>
                  <input
                    id="contact-search"
                    type="search"
                    aria-label="Search Contacts"
                    .value=${this.contactSearch}
                    @input=${this.handleContactSearchInput}
                  />
                </div>
              `
            : ""}
          ${this.currentView !== "settings"
            ? html`
          <section
            class=${this.currentView === "contacts"
              ? "contacts-section"
              : "conversation-section"}
            aria-labelledby=${this.currentView === "conversation"
              ? "conversation-title"
              : "conversations-heading"}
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
                      ${messengerIcon("arrow-left")}
                      <span class="sr-only">Back to conversations</span>
                    </button>
                    <h2 id="conversation-title">
                      ${activeConversation
                        ? activeConversation.username
                          ? this.isEditingNickname
                            ? html`<div class="conversation-name-group">
                                <input
                                  class="conversation-nickname-input"
                                  aria-label="Nickname for ${activeConversation.username}"
                                  data-peer=${activeConversation.username}
                                  autocomplete="off"
                                  placeholder=${activeConversation.displayName}
                                  .value=${activeConversation.nickname}
                                  ?disabled=${this.isClearingData}
                                  @change=${this.handleNicknameChange}
                                  @blur=${this.handleNicknameEditBlur}
                                  @keydown=${this.handleNicknameEditKeydown}
                                />
                                ${activeConversation.nickname
                                  ? html`<span class="conversation-original-name">
                                      ${activeConversation.displayName}
                                    </span>`
                                  : ""}
                              </div>
                              `
                            : html`
                                <div class="conversation-name-group">
                                  <button
                                    class="conversation-name-button"
                                    type="button"
                                    aria-label="Edit nickname for ${activeConversation.displayName}"
                                    @click=${this.handleEditNickname}
                                  >
                                    <span>
                                      ${activeConversation.nickname ||
                                      activeConversation.displayName}
                                    </span>
                                    <span
                                      class="conversation-name-edit-icon"
                                      aria-hidden="true"
                                    >
                                      <svg viewBox="0 0 24 24">
                                        <path
                                          d="m16 4 4 4M4 20l4-.8L20 7.2 16.8 4 4.8 16Z"
                                        ></path>
                                      </svg>
                                    </span>
                                  </button>
                                  ${activeConversation.nickname
                                    ? html`<span
                                        class="conversation-original-name"
                                      >
                                        ${activeConversation.displayName}
                                      </span>`
                                    : ""}
                                </div>
                              `
                          : activeConversation.nickname ||
                            activeConversation.displayName
                        : "New Direct conversation"}
                    </h2>
                  </div>
                `
                : html`<h2 class="sr-only" id="conversations-heading">
                    Direct conversations
                  </h2>`}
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
                                  ${renderMessageStatus(message, "details")}
                                  <div class="message-time-status">
                                    <time datetime=${message.timestamp}>
                                      ${formatMessageTimestamp(message.timestamp)}
                                    </time>
                                    ${renderMessageStatus(message, "inline")}
                                  </div>
                                </li>
                              `,
                            )}
                        </ul>
                      `
                    : html`<p class="conversation-empty">
                        ${this.authResult?.canSend
                          ? "Send a Message to start this conversation."
                          : "Connect an account with Message access to start this conversation."}
                      </p>`}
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
                          const contactName = nickname || displayName;
                          const preview = latestMessage
                            ? `${latestMessage.direction === "sent" ? "You: " : ""}${latestMessage.body}`
                            : "No messages yet";
                          const deliveryStatus =
                            latestMessage?.direction === "sent"
                              ? conversationDeliveryStatus(latestMessage)
                              : null;
                          const deliveryIcon = latestMessage
                            ? messageStatusIcon(latestMessage)
                            : null;
                          const previewId = `conversation-preview-${encodeURIComponent(key)}`;
                          const metadataId = `conversation-metadata-${encodeURIComponent(key)}`;

                          return html`
                            <li class="conversation">
                              <h3>
                                <button
                                  type="button"
                                  class="conversation-open"
                                  aria-label="Open conversation with ${contactName}"
                                  aria-describedby="${previewId} ${metadataId}"
                                  ?disabled=${this.isClearingData ||
                                  this.isMarkingMessagesRead}
                                  @click=${() =>
                                    this.handleOpenConversation(key)}
                                >
                                  <span
                                    class="conversation-avatar"
                                    aria-hidden="true"
                                  >
                                    ${nameInitial(contactName)}
                                  </span>
                                  <span class="conversation-details">
                                    <span class="conversation-name">
                                      ${contactName}
                                    </span>
                                    <span
                                      class="conversation-preview"
                                      id=${previewId}
                                    >
                                      ${preview}
                                    </span>
                                  </span>
                                  <span
                                    class="conversation-meta"
                                    id=${metadataId}
                                  >
                                    <span class="conversation-time-and-delivery">
                                      ${latestMessage
                                        ? html`
                                            <time
                                              class="conversation-time"
                                              datetime=${latestMessage.timestamp}
                                            >
                                              ${formatShortMessageTimestamp(
                                                latestMessage.timestamp,
                                              )}
                                            </time>
                                          `
                                        : html`<span class="conversation-time"></span>`}
                                      ${deliveryStatus && deliveryIcon
                                        ? html`
                                            <span
                                              class="conversation-delivery"
                                              aria-label=${deliveryStatus}
                                              title=${deliveryStatus}
                                            >
                                              ${messengerIcon(deliveryIcon)}
                                              <span class="sr-only">
                                                ${deliveryStatus}
                                              </span>
                                            </span>
                                          `
                                        : ""}
                                    </span>
                                    <span
                                      class="unread-indicator"
                                      aria-label="${unreadCount} unread message${unreadCount === 1 ? "" : "s"}"
                                      ?hidden=${unreadCount === 0}
                                    >
                                      ${messengerIcon("star")}
                                    </span>
                                  </span>
                                </button>
                              </h3>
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
                              ${renderMessageStatus(
                                toConversationMessage(message),
                              )}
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
                <form
                  class="message-form conversation-composer"
                  aria-label="Message composer"
                  @submit=${this.handleSendMessage}
                >
                  <input
                    id="message-recipient"
                    name="recipient_username"
                    type="hidden"
                    .value=${activeConversation
                      ? activeConversation.username ?? ""
                      : this.draft.recipient}
                  />
                  <div class="message-composer-row">
                    <textarea
                      class="message-composer-input"
                      id="message-body"
                      name="body"
                      rows="1"
                      aria-label="Message"
                      placeholder="Message"
                      required
                      .value=${this.draft.body}
                      @input=${this.handleDraftInput}
                      ?disabled=${this.isSending ||
                      this.isClearingData ||
                      this.pwaUpdateApplying}
                    ></textarea>
                    <button
                      type="submit"
                      aria-label="Send message"
                      ?disabled=${this.isSending ||
                      this.isClearingData ||
                      !this.authResult.canSend}
                    >
                      ${messengerIcon("box-fairydust")}
                    </button>
                  </div>
                </form>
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
              <small>(needs scopes <span>profile,messages</span>)</small>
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
                      ? html`<p>
                          <a href="#account-heading">Review account access</a>
                        </p>`
                      : ""}
                    <p>
                      Sending:
                      ${this.authResult.canSend ? "Available" : "Unavailable"}
                    </p>
                  </div>
                `
              : ""}
          </section>
          ${this.pwaUpdateAvailable
            ? html`
                <section
                  class="app-update"
                  aria-labelledby="app-update-heading"
                >
                  <h2 id="app-update-heading">A new app version is ready</h2>
                  <button
                    type="button"
                    aria-label="Update Now"
                    ?disabled=${this.isSending ||
                    this.isSubmitting ||
                    this.isSynchronizingMessages ||
                    this.isClearingData ||
                    this.pwaUpdateApplying}
                    @click=${this.handleApplyPwaUpdate}
                  >
                    Update Now
                  </button>
                </section>
              `
            : ""}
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
        ${this.currentView === "contacts"
          ? html`
              <button
                class="new-chat-button"
                type="button"
                aria-label="Start a Direct conversation"
                ?disabled=${this.isClearingData}
                @click=${this.handleOpenNewContactDialog}
              >
                <span aria-hidden="true">+</span>
              </button>
            `
          : ""}
        ${this.isNewContactDialogOpen
          ? html`
              <div
                class="new-chat-backdrop"
                @click=${this.handleNewContactBackdropClick}
              >
                <section
                  class="new-chat-dialog"
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="new-chat-heading"
                  @keydown=${this.handleNewContactDialogKeydown}
                >
                  <h2 id="new-chat-heading">Start a new chat</h2>
                  <form
                    class="new-chat-form"
                    @submit=${this.handleSubmitNewContact}
                  >
                    <label for="new-contact-username">
                      Contact username
                    </label>
                    <input
                      id="new-contact-username"
                      name="contact_username"
                      type="text"
                      autocomplete="off"
                      placeholder="Enter a 40C3 username"
                      required
                      ?disabled=${this.isClearingData}
                      @input=${this.handleNewContactInput}
                    />
                    <div class="new-chat-actions">
                      <button
                        class="new-chat-cancel"
                        type="button"
                        @click=${this.handleCloseNewContactDialog}
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        ?disabled=${this.isClearingData}
                      >
                        Start chat
                      </button>
                    </div>
                  </form>
                </section>
              </div>
            `
          : ""}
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
      this.showToast(this.notificationSettingsStatus, "error");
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

  private readonly handleOpenConversation = async (key: string): Promise<void> => {
    const conversation = this.getConversations(true).find(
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
    await this.markConversationMessagesRead(key);
  };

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
      this.isEditingNickname = false;
      return;
    }

    try {
      await this.messageStore.save(this.messageCache);
      this.messagesStatus = nickname
        ? `Nickname saved for ${username}.`
        : `Nickname removed for ${username}.`;
    } catch (error) {
      this.messagesStatus = `Nickname could not be saved: ${errorMessage(error)}`;
    } finally {
      this.isEditingNickname = false;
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

function readMessengerRoute(url: URL): {
  view: MessengerView;
  username: string | null;
  conversationKey: string | null;
} {
  if (url.searchParams.has("settings")) {
    return { view: "settings", username: null, conversationKey: null };
  }

  const username = url.searchParams.get("conversation")?.trim() ?? "";
  if (username) {
    return {
      view: "conversation",
      username,
      conversationKey: `peer:${username}`,
    };
  }

  return { view: "contacts", username: null, conversationKey: null };
}

function updateMessengerUrl(
  url: URL,
  view: MessengerView,
  username: string | null,
): URL {
  const searchParams = new URLSearchParams(url.search);
  searchParams.delete("settings");
  searchParams.delete("conversation");
  if (view === "conversation" && username) {
    searchParams.set("conversation", username);
  }

  const search = searchParams.toString();
  url.search =
    view === "settings"
      ? `${search ? `?${search}&` : "?"}settings`
      : search
        ? `?${search}`
        : "";
  return url;
}

function isToastProgress(message: string): boolean {
  return /^(?:checking token|loading (?:recent|older) messages|synchronizing message history|sending message|queueing message|marking received messages as read|preparing notification previews|checking shared push access|removing relay access before clearing local data)/i.test(
    message,
  );
}

function shouldSuppressToast(message: string): boolean {
  return (
    isToastProgress(message) ||
    /^(?:\d+ messages synchronized\.|token validated and saved\.|saved token validated\.|showing saved messages\.)$/i.test(
      message,
    )
  );
}

function toastSeverity(message: string): ToastSeverity {
  if (/message access is unavailable/i.test(message)) return "warning";
  if (
    /\b(?:could not|cannot|failed|failure|error|unavailable|denied|blocked|incomplete|uncertain|forbidden|unauthorized|invalid|expired|not sent|not cleared|not configured|unable)\b/i.test(
      message,
    )
  ) {
    return "error";
  }
  if (
    /\b(?:offline|queued|wait for|enter |connect to|not checked|not supported|warning)\b/i.test(
      message,
    )
  ) {
    return "warning";
  }
  return "info";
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

function messageStatusIcon(
  message: ConversationMessage,
): MessengerIconName | null {
  if (message.deliveryStatus) {
    return message.deliveryStatus === "accepted" ? "square2" : "swirl";
  }

  const status = messageReadStatus(message);
  if (status === "Read") return "diamond";
  if (status === "Sent") return "square2";
  return null;
}

function renderMessageStatus(
  message: ConversationMessage,
  placement: "block" | "details" | "inline" = "block",
) {
  const label = message.deliveryStatus
    ? deliveryStatusLabel(message)
    : messageReadStatus(message);
  if (!label) return "";

  const icon = messageStatusIcon(message);
  if (!icon) {
    if (placement === "inline") return "";
    return html`<p class="delivery-status">${label}</p>`;
  }

  const hasDeliveryDetail =
    message.deliveryStatus === "uncertain" ||
    message.deliveryStatus === "rate-limited" ||
    message.deliveryStatus === "failed";
  if (placement === "inline") {
    return hasDeliveryDetail ? "" : renderDeliveryStatusIcon(label, icon);
  }
  if (placement === "details" && !hasDeliveryDetail) return "";

  return html`<p class="delivery-status">
    ${renderDeliveryStatusIcon(label, icon)}
    ${hasDeliveryDetail
      ? html`<span class="delivery-status-detail" aria-hidden="true">${label}</span>`
      : ""}
  </p>`;
}

function renderDeliveryStatusIcon(label: string, icon: MessengerIconName) {
  return html`<span
    class="delivery-status-icon"
    role="img"
    aria-label=${label}
    title=${label}
  >
    ${messengerIcon(icon)}
    <span class="sr-only">${label}</span>
  </span>`;
}

function messageReadStatus(message: ConversationMessage): string | null {
  if (message.read === true) return "Read";
  if (message.direction === "received" && message.read === false) {
    return "Unread";
  }
  if (message.direction === "sent" && message.read === false) return "Sent";
  return null;
}

function conversationDeliveryStatus(
  message: ConversationMessage,
): string | null {
  return message.deliveryStatus
    ? deliveryStatusLabel(message)
    : messageReadStatus(message);
}

function nameInitial(name: string): string {
  return Array.from(name.trim())[0]?.toLocaleUpperCase() ?? "?";
}

function formatShortMessageTimestamp(timestamp: string): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return timestamp;

  const today = new Date();
  const relativeTime = formatRecentMessageTimestamp(date, today);
  if (relativeTime) return relativeTime;
  const eventDay = formatEventDay(date);
  if (eventDay) return eventDay;

  const dateNumber = (value: Date): number =>
    Date.UTC(value.getFullYear(), value.getMonth(), value.getDate());
  const dayDifference = Math.round(
    (dateNumber(today) - dateNumber(date)) / 86_400_000,
  );
  const isSameDay = (left: Date, right: Date): boolean =>
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate();
  if (isSameDay(date, today)) {
    return new Intl.DateTimeFormat(undefined, {
      timeStyle: "short",
    }).format(date);
  }
  if (dayDifference === 1) return "Yesterday";
  if (dayDifference > 1 && dayDifference < 7) {
    return new Intl.DateTimeFormat(undefined, { weekday: "short" }).format(
      date,
    );
  }

  return new Intl.DateTimeFormat(
    undefined,
    date.getFullYear() === today.getFullYear()
      ? { month: "short", day: "numeric" }
      : { month: "short", day: "numeric", year: "numeric" },
  ).format(date);
}

function formatMessageTimestamp(timestamp: string): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return timestamp;

  const now = new Date();
  const relativeTime = formatRecentMessageTimestamp(date, now);
  if (relativeTime) return relativeTime;
  const eventDay = formatEventDay(date);
  if (eventDay) return eventDay;

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function formatRecentMessageTimestamp(date: Date, now: Date): string | null {
  const elapsedMilliseconds = now.getTime() - date.getTime();
  if (elapsedMilliseconds < 0 || elapsedMilliseconds > 12 * 60 * 60 * 1000) {
    return null;
  }

  const unit = elapsedMilliseconds < 60 * 60 * 1000 ? "minute" : "hour";
  const amount =
    unit === "minute"
      ? Math.max(1, Math.floor(elapsedMilliseconds / 60_000))
      : Math.floor(elapsedMilliseconds / 3_600_000);
  return new Intl.RelativeTimeFormat("en", { numeric: "always" }).format(
    -amount,
    unit,
  );
}

function formatEventDay(date: Date): string | null {
  const month = date.getMonth();
  const day = date.getDate();
  const dayOffset =
    month === 11 && day >= 23
      ? day - 27
      : month === 0 && day <= 3
        ? day + 4
        : null;
  if (dayOffset === null) return null;

  return `Day ${dayOffset < 0 ? dayOffset : dayOffset + 1}`;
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
