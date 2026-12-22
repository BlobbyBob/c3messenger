import { html, type TemplateResult } from "lit";
import type { C3AuthResult } from "../c3/c3-auth";
import type { PushAccessState } from "../notifications/push-access";
import type { PwaCapabilities } from "../pwa/pwa";
import { dispatchMessengerEvent } from "./messenger-events";

interface PushSettingsState {
  authResult: C3AuthResult | null;
  pwaCapabilities: PwaCapabilities;
  notificationPreferencesAvailable: boolean;
  notificationPreviewsEnabled: boolean;
  canEnablePreviews: boolean;
  isSavingNotificationSettings: boolean;
  pushAccessState: PushAccessState;
  pushAccessAvailable: boolean;
  isChangingPushAccess: boolean;
  isClearingData: boolean;
}

export function renderMessengerPushSettings(
  target: HTMLElement,
  state: PushSettingsState,
): TemplateResult {
  return html`
    <section id="push-settings" aria-labelledby="push-settings-heading">
      <h2 id="push-settings-heading">Push notifications</h2>
      <p>
        When enabled, your 40C3 API token is stored by a relay server. The
        relay polls for new Messages about every 2.5 minutes. Message contents
        pass through the relay temporarily and are not stored. The relay keeps
        your token and subscription until you turn push off. Turning this off
        from any device removes access everywhere. Checking shared access sends
        your token to the relay only to read its status; it does not enroll
        this device. Changing your 40C3 token automatically sends both the old
        and new tokens to the relay to move any existing shared push access.
      </p>
      <label>
        <input
          type="checkbox"
          aria-label="Show message previews in notifications"
          .checked=${state.notificationPreviewsEnabled}
          ?disabled=${!state.notificationPreferencesAvailable ||
          state.isSavingNotificationSettings ||
          state.isClearingData ||
          (!state.notificationPreviewsEnabled && !state.canEnablePreviews)}
          @change=${(event: Event) =>
            dispatchMessengerEvent(
              target,
              "notification-previews-change",
              (event.currentTarget as HTMLInputElement).checked,
            )}
        />
        Show message previews in notifications
      </label>
      <p>
        When enabled, this device fetches unread Messages directly from 40C3
        for notification previews. The relay continues to send only a generic
        alert.
      </p>
      ${state.authResult
        ? html`
            ${!state.pushAccessState.localConsent &&
            state.pushAccessAvailable
              ? html`
                  <button
                    type="button"
                    aria-label="Check shared push access"
                    ?disabled=${state.isChangingPushAccess ||
                    state.isClearingData}
                    @click=${() =>
                      dispatchMessengerEvent(
                        target,
                        "check-push-access",
                        undefined,
                      )}
                  >
                    ${state.isChangingPushAccess
                      ? "Checking…"
                      : "Check shared push access"}
                  </button>
                `
              : ""}
            ${state.pushAccessState.enabled
              ? html`
                  <button
                    type="button"
                    aria-label="Turn off push notifications"
                    ?disabled=${state.isChangingPushAccess ||
                    state.isClearingData}
                    @click=${() =>
                      dispatchMessengerEvent(
                        target,
                        "disable-push-access",
                        undefined,
                      )}
                  >
                    Turn off push notifications
                  </button>
                `
              : ""}
            ${state.pwaCapabilities.pushSupported &&
            state.pushAccessAvailable
              ? html`
                  <button
                    type="button"
                    aria-label="Send access token to server for push notifications"
                    ?disabled=${state.isChangingPushAccess ||
                    state.isClearingData}
                    @click=${() =>
                      dispatchMessengerEvent(
                        target,
                        "enable-push-access",
                        undefined,
                      )}
                  >
                    ${state.isChangingPushAccess
                      ? "Enabling…"
                      : "Send access token to server for push notifications"}
                  </button>
                `
              : state.pushAccessState.enabled
                ? ""
                : html`<p>
                    Push notifications are not supported in this browser or
                    installation.
                  </p>`}
          `
        : html`<p>Connect an account to manage push notifications.</p>`}
    </section>
  `;
}
