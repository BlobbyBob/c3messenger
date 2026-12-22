import { html, type TemplateResult } from "lit";
import type { PwaCapabilities } from "../pwa/pwa";

interface DebugSettingsState {
  pwaCapabilities: PwaCapabilities;
}

export function renderMessengerDebugSettings(
  state: DebugSettingsState,
): TemplateResult {
  return html`
    <section class="pwa-status" aria-labelledby="debug-heading">
      <h2 id="debug-heading">Debug</h2>
      <p>
        App mode: ${state.pwaCapabilities.installed ? "standalone" : "browser"}.
        Service worker: ${state.pwaCapabilities.serviceWorkerSupported
          ? "available"
          : "unavailable"}.
        Notifications: ${state.pwaCapabilities.notificationsSupported
          ? "available"
          : "unavailable"}.
        Push: ${state.pwaCapabilities.pushSupported
          ? "available"
          : "unavailable"}.
      </p>
      ${state.pwaCapabilities.iosHomeScreenInstallRequired
        ? html`<p>
            Install to the Home Screen on iOS/iPadOS 16.4 or newer to enable
            push notifications.
          </p>`
        : ""}
    </section>
  `;
}
