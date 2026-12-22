const themePreferenceKey = "40c3-messenger-theme-preference";

export const themePreferences = ["system", "light", "dark"] as const;
export type ThemePreference = (typeof themePreferences)[number];

export interface ThemePreferenceStore {
  getPreference(): ThemePreference;
  setPreference(preference: ThemePreference): void;
}

export interface BrowserThemePreferenceStoreOptions {
  storage?: Pick<Storage, "getItem" | "setItem">;
}

export function isThemePreference(value: unknown): value is ThemePreference {
  return (
    typeof value === "string" &&
    themePreferences.some((preference) => preference === value)
  );
}

export function createBrowserThemePreferenceStore({
  storage = globalThis.localStorage,
}: BrowserThemePreferenceStoreOptions = {}): ThemePreferenceStore {
  return {
    getPreference() {
      const storedPreference = storage.getItem(themePreferenceKey);
      if (storedPreference === null) return "system";
      if (!isThemePreference(storedPreference)) {
        throw new Error("The stored color theme preference is invalid.");
      }
      return storedPreference;
    },

    setPreference(preference) {
      if (!isThemePreference(preference)) {
        throw new Error("The color theme preference is invalid.");
      }
      storage.setItem(themePreferenceKey, preference);
    },
  };
}
