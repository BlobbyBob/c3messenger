# Push enrollment relay

The application serves the push enrollment API from the same origin as the
messenger UI. Configure the relay with:

- `PUSH_TOKEN_ENCRYPTION_KEY`: base64-encoded 32-byte key used to encrypt API
  tokens at rest. Generate one with `openssl rand -base64 32`; keep it outside
  the repository and back it up separately from the database.
- `PUSH_RELAY_DATABASE_PATH`: path to the durable SQLite file. The default is
  `data/40c3-push-relay.sqlite` in the project root. Mount that path on
  persistent storage in deployments.
- `PUSH_VAPID_PUBLIC_KEY`: URL-safe base64-encoded uncompressed P-256 public key
  used by browsers to create push subscriptions.
- `PUSH_VAPID_PRIVATE_KEY`: matching URL-safe base64-encoded private key used
  only by the relay to send Web Push.
- `PUSH_VAPID_SUBJECT`: a `mailto:` address or HTTPS URL identifying the VAPID
  sender.
- `PUSH_RELAY_BLOCKED_CIDRS` (optional): comma-separated IPv4 or IPv6 CIDRs
  for additional locally routed networks the relay must not contact.

Keep the encryption and VAPID private keys outside the repository. The three
VAPID settings must be configured together.

Without the encryption key, the app still starts but relay routes return
`503 Service Unavailable`. Without a VAPID public key, token status and removal
remain available but new enrollment is disabled. The relay validates the
participant's token and Message access with the 40C3 API before saving an
enrollment. Turning push off removes the token and every associated device
subscription. When all three VAPID settings are configured, the relay polls
each enrolled token about every 2.5 minutes with jitter, establishes a baseline
when the first device enrolls, and backs off after errors. Push payloads contain
only a generic new-message marker; message contents are read transiently and
never persisted by the relay. Expose the service through HTTPS in deployments.
Each webhook delivery resolves its hostname (IP literals are checked directly)
and rejects non-public or configured blocked addresses before connecting. DNS
results are validated by the HTTPS agent used for the connection and are not
persisted; each delivery resolves again. Configure
`PUSH_RELAY_BLOCKED_CIDRS` for organization-specific internal prefixes. Use
network egress controls as defense in depth for networks that route public
address space internally.

Changing the encryption key without re-encrypting the database makes stored
tokens unreadable. Keep the key stable for the lifetime of the database.
