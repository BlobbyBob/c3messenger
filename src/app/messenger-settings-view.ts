import { LitElement, html } from "lit";
import type { C3AuthResult } from "../c3/c3-auth";
import type { PushAccessState } from "../notifications/push-access";
import type { PwaCapabilities } from "../pwa/pwa";
import { renderMessengerAccountSettings } from "./messenger-account-settings";
import { renderMessengerAppUpdateSettings } from "./messenger-app-update-settings";
import { renderMessengerDataSettings } from "./messenger-data-settings";
import { renderMessengerDebugSettings } from "./messenger-debug-settings";
import { renderMessengerPushSettings } from "./messenger-push-settings";
import { renderMessengerThemeSettings } from "./messenger-theme-settings";
import type { ThemePreference } from "../storage/theme-preference";

export class MessengerSettingsView extends LitElement {
  static properties = {
    authResult: { attribute: false },
    pwaCapabilities: { attribute: false },
    pwaUpdateAvailable: { type: Boolean },
    isSubmitting: { type: Boolean },
    isSending: { type: Boolean },
    isSynchronizingMessages: { type: Boolean },
    isClearingData: { type: Boolean },
    pwaUpdateApplying: { type: Boolean },
    notificationPreferencesAvailable: { type: Boolean },
    notificationPreviewsEnabled: { type: Boolean },
    canEnablePreviews: { type: Boolean },
    isSavingNotificationSettings: { type: Boolean },
    pushAccessState: { attribute: false },
    pushAccessAvailable: { type: Boolean },
    isChangingPushAccess: { type: Boolean },
    isInitializing: { type: Boolean },
    isLoadingMessages: { type: Boolean },
    isMarkingMessagesRead: { type: Boolean },
    themePreference: { attribute: false },
    themePreferenceAvailable: { type: Boolean },
  };

  declare authResult: C3AuthResult | null;
  declare pwaCapabilities: PwaCapabilities;
  declare pwaUpdateAvailable: boolean;
  declare isSubmitting: boolean;
  declare isSending: boolean;
  declare isSynchronizingMessages: boolean;
  declare isClearingData: boolean;
  declare pwaUpdateApplying: boolean;
  declare notificationPreferencesAvailable: boolean;
  declare notificationPreviewsEnabled: boolean;
  declare canEnablePreviews: boolean;
  declare isSavingNotificationSettings: boolean;
  declare pushAccessState: PushAccessState;
  declare pushAccessAvailable: boolean;
  declare isChangingPushAccess: boolean;
  declare isInitializing: boolean;
  declare isLoadingMessages: boolean;
  declare isMarkingMessagesRead: boolean;
  declare themePreference: ThemePreference;
  declare themePreferenceAvailable: boolean;

  constructor() {
    super();
    this.authResult = null;
    this.pwaCapabilities = {
      installed: false,
      serviceWorkerSupported: false,
      notificationsSupported: false,
      pushSupported: false,
      iosHomeScreenInstallRequired: false,
    };
    this.pwaUpdateAvailable = false;
    this.isSubmitting = false;
    this.isSending = false;
    this.isSynchronizingMessages = false;
    this.isClearingData = false;
    this.pwaUpdateApplying = false;
    this.notificationPreferencesAvailable = false;
    this.notificationPreviewsEnabled = false;
    this.canEnablePreviews = false;
    this.isSavingNotificationSettings = false;
    this.pushAccessState = {
      enabled: false,
      deviceCount: 0,
      localConsent: false,
    };
    this.pushAccessAvailable = false;
    this.isChangingPushAccess = false;
    this.isInitializing = false;
    this.isLoadingMessages = false;
    this.isMarkingMessagesRead = false;
    this.themePreference = "system";
    this.themePreferenceAvailable = false;
  }

  protected createRenderRoot(): HTMLElement {
    return this;
  }

  protected render() {
    return html`
      <div class="settings-grid">
        ${renderMessengerThemeSettings(this, this)}
        ${renderMessengerAccountSettings(this, this)}
        ${renderMessengerAppUpdateSettings(this, this)}
        ${renderMessengerPushSettings(this, this)}
        ${renderMessengerDataSettings(this, this)}
        ${renderMessengerDebugSettings(this)}
      </div>
    `;
  }
}

if (!customElements.get("messenger-settings-view")) {
  customElements.define("messenger-settings-view", MessengerSettingsView);
}

declare global {
  interface HTMLElementTagNameMap {
    "messenger-settings-view": MessengerSettingsView;
  }
}
