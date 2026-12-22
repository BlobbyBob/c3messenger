import { html, type TemplateResult } from "lit";
import { dispatchMessengerEvent } from "./messenger-events";

interface AppUpdateSettingsState {
  pwaUpdateAvailable: boolean;
  isSending: boolean;
  isSubmitting: boolean;
  isSynchronizingMessages: boolean;
  isClearingData: boolean;
  pwaUpdateApplying: boolean;
}

export function renderMessengerAppUpdateSettings(
  target: HTMLElement,
  state: AppUpdateSettingsState,
): TemplateResult {
  if (!state.pwaUpdateAvailable) return html``;

  return html`
    <section class="app-update" aria-labelledby="app-update-heading">
      <h2 id="app-update-heading">A new app version is ready</h2>
      <button
        type="button"
        aria-label="Update Now"
        ?disabled=${state.isSending ||
        state.isSubmitting ||
        state.isSynchronizingMessages ||
        state.isClearingData ||
        state.pwaUpdateApplying}
        @click=${() =>
          dispatchMessengerEvent(target, "apply-pwa-update", undefined)}
      >
        Update Now
      </button>
    </section>
  `;
}
