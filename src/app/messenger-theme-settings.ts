import { html, type TemplateResult } from "lit";
import {
  isThemePreference,
  type ThemePreference,
} from "../storage/theme-preference";
import { dispatchMessengerEvent } from "./messenger-events";

interface ThemeSettingsState {
  themePreference: ThemePreference;
  themePreferenceAvailable: boolean;
  isClearingData: boolean;
}

export function renderMessengerThemeSettings(
  target: HTMLElement,
  state: ThemeSettingsState,
): TemplateResult {
  return html`
    <section aria-labelledby="appearance-heading">
      <h2 id="appearance-heading">Appearance</h2>
      <label for="color-theme">Color theme</label>
      <select
        id="color-theme"
        aria-label="Color theme"
        .value=${state.themePreference}
        ?disabled=${!state.themePreferenceAvailable || state.isClearingData}
        @change=${(event: Event) => {
          const preference = (event.currentTarget as HTMLSelectElement).value;
          if (isThemePreference(preference)) {
            dispatchMessengerEvent(
              target,
              "theme-preference-change",
              preference,
            );
          }
        }}
      >
        <option value="system">System</option>
        <option value="light">Light</option>
        <option value="dark">Dark</option>
      </select>
      ${state.themePreferenceAvailable
        ? ""
        : html`<p>Color theme settings are unavailable.</p>`}
    </section>
  `;
}
