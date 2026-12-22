import { html, type TemplateResult } from "lit";
import { dispatchMessengerEvent } from "./messenger-events";

interface DataSettingsState {
  isClearingData: boolean;
  isInitializing: boolean;
  isSending: boolean;
  isSubmitting: boolean;
  isSynchronizingMessages: boolean;
  isLoadingMessages: boolean;
  isMarkingMessagesRead: boolean;
  pwaUpdateApplying: boolean;
  isSavingNotificationSettings: boolean;
  isChangingPushAccess: boolean;
}

export function renderMessengerDataSettings(
  target: HTMLElement,
  state: DataSettingsState,
): TemplateResult {
  return html`
    <section aria-labelledby="clear-data-heading">
      <h2 id="clear-data-heading">Clear local and relay data</h2>
      <p>
        This permanently deletes this device's saved API token, Message
        history, Contacts and nicknames, drafts, queued Messages, and
        notification preferences. If a token is saved, relay access is
        removed first. Local data is kept if that removal cannot be confirmed.
      </p>
      <button
        type="button"
        aria-label="Clear local data and revoke relay access"
        ?disabled=${state.isClearingData ||
        state.isInitializing ||
        state.isSending ||
        state.isSubmitting ||
        state.isSynchronizingMessages ||
        state.isLoadingMessages ||
        state.isMarkingMessagesRead ||
        state.pwaUpdateApplying ||
        state.isSavingNotificationSettings ||
        state.isChangingPushAccess}
        @click=${() => dispatchMessengerEvent(target, "clear-data", undefined)}
      >
        ${state.isClearingData
          ? "Removing relay access before clearing local data…"
          : "Clear local and relay data"}
      </button>
    </section>
  `;
}
