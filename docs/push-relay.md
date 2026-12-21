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

Without the encryption key, the app still starts but relay routes return
`503 Service Unavailable`. Without a VAPID public key, token status and removal
remain available but new enrollment is disabled. The relay validates the
participant's token and Message access with the 40C3 API before saving an
enrollment. Turning push off removes the token and every associated device
subscription. Expose the service through HTTPS in deployments.

Changing the encryption key without re-encrypting the database makes stored
tokens unreadable. Keep the key stable for the lifetime of the database.
