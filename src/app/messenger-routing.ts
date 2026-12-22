import { isRecord } from "../guards";

export type MessengerView = "contacts" | "conversation" | "settings";

export const conversationHistoryStateKey =
  "fortyC3MessengerConversationKey";
export const messengerViewHistoryStateKey = "fortyC3MessengerView";

export function readConversationHistoryKey(state: unknown): string | null {
  const key = isRecord(state)
    ? state[conversationHistoryStateKey]
    : undefined;
  return typeof key === "string" ? key : null;
}

export function readMessengerView(state: unknown): MessengerView | null {
  const view = isRecord(state) ? state[messengerViewHistoryStateKey] : undefined;
  return view === "contacts" ||
    view === "conversation" ||
    view === "settings"
    ? view
    : null;
}

export function readMessengerRoute(url: URL): {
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

export function updateMessengerUrl(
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
