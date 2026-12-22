# 40C3 Messenger

An installable web messenger for 40C3 participants, using the 40C3 API.

## Screenshots

| Mobile, light mode | Mobile, dark mode |
| --- | --- |
| ![Mobile contact list in light mode](docs/images/messenger-light.png) | ![Mobile contact list in dark mode](docs/images/messenger-dark.png) |

Screenshots use fictional contacts and messages to show unread, sent/read, and
queued states; they contain no real account data or credentials.

## Features

- Search contacts and exchange direct messages.
- Keep message history and drafts locally; queue messages while offline.
- Install as a PWA, choose a color theme, and optionally enable push notifications.

## Run locally

Requires [Bun](https://bun.sh/).

```sh
bun install
bun run dev
```

Open [http://localhost:3000](http://localhost:3000) and connect a 40C3 bearer
token with the `openid`, `profile`, and `messages` scopes.

Run the checks with `bun test`, `bun run typecheck`, and `bun run build`.
Optional push-relay setup is documented in [docs/push-relay.md](docs/push-relay.md).

## License

The original project source and documentation are MIT licensed; third-party
components and assets retain their respective licenses. See [LICENSE](LICENSE)
and the notices in `src/app/fonts/`.
