# Use an opt-in polling relay for background push

The 40C3 API documents no message-notification webhook, so background push requires a relay to poll `/messages/` with each participant's API token; the response includes message bodies, which the relay necessarily receives transiently. We choose an explicit opt-in, a 2.5-minute per-token polling target with jitter and backoff, persistent token/subscription/cursor state in a single Bun/TypeScript service backed by SQLite, and generic Web Push that lets the service worker fetch previews directly from the API; the relay does not persist message bodies, and the official API remains the message source of truth.

## Considered options

- Omit the relay: avoids server-side token custody but cannot provide reliable background notifications while the app is closed.
- Wait for an event-only API notification hook: none is documented for the 40C3 API.

## Consequences

- The relay is trusted with message payloads in transit. Consent discloses token custody, polling, transient message access, retention, and removal, but does not name the operator.
- Polling is best-effort; the API documents no numeric inbox-poll quota or throttling scope. Disabling push from any device revokes the token and all device subscriptions.
- Clearing local data also removes the relay token and subscriptions; local erasure waits for a successful server response.
- After initial opt-in, changes to the client token are synchronized to the relay automatically. Stored tokens must be protected at rest and excluded from logs.
