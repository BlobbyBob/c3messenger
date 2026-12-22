import { html, type TemplateResult } from "lit";
import type { C3AuthResult } from "../c3/c3-auth";
import { dispatchMessengerEvent } from "./messenger-events";

interface AccountSettingsState {
  authResult: C3AuthResult | null;
  isSubmitting: boolean;
  isSending: boolean;
  isClearingData: boolean;
}

export function renderMessengerAccountSettings(
  target: HTMLElement,
  state: AccountSettingsState,
): TemplateResult {
  return html`
    <section aria-labelledby="account-heading">
      <h2 id="account-heading">Account</h2>
      <form
        class="auth-form"
        @submit=${(event: Event) => {
          event.preventDefault();
          const form = event.currentTarget as HTMLFormElement;
          const token = form
            .querySelector<HTMLInputElement>("#api-token")
            ?.value.trim();
          dispatchMessengerEvent(target, "connect-token", token ?? "");
        }}
      >
        <label for="api-token">40C3 Bearer token</label>
        <small>(needs scopes <span>openid,profile,messages</span>)</small>
        <input
          id="api-token"
          name="token"
          type="password"
          autocomplete="new-password"
          spellcheck="false"
          required
          ?disabled=${state.isSubmitting ||
          state.isSending ||
          state.isClearingData}
        />
        <button
          type="submit"
          ?disabled=${state.isSubmitting ||
          state.isSending ||
          state.isClearingData}
        >
          ${state.isSubmitting ? "Checking token…" : "Connect"}
        </button>
      </form>
      ${state.authResult
        ? html`
            <div class="account-status">
              <p>Signed in as ${state.authResult.username || "You"}</p>
              <p>
                Message access:
                ${state.authResult.canReadMessages
                  ? "Available"
                  : "Unavailable"}
              </p>
              ${!state.authResult.canReadMessages
                ? html`<p>
                    <a href="#account-heading">Review account access</a>
                  </p>`
                : ""}
              <p>
                Sending:
                ${state.authResult.canSend ? "Available" : "Unavailable"}
              </p>
            </div>
          `
        : ""}
    </section>
  `;
}
