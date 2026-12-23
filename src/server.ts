import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Database } from "bun:sqlite";
import * as webpush from "web-push";
import homepage from "../index.html";
import { createC3Transport } from "./c3/c3-transport";
import { createC3MessageClient } from "./c3/c3-messages";
import {
  createC3PushTokenVerifier,
  createPushAccessStore,
  createPushRelayApi,
  parsePushTokenEncryptionKey,
} from "./relay/push-relay";
import { createPushRelayWorker } from "./relay/push-relay-worker";
import { createValidatedPushSender } from "./relay/push-relay-network";

const serviceWorkerResponse = await createServiceWorkerResponse();
const pushRelayApi = await createPushRelayApiFromEnvironment();
const manifestResponse = new Response(
  Bun.file(new URL("../manifest.webmanifest", import.meta.url)),
  {
    headers: {
      "Cache-Control": "no-cache",
      "Content-Type": "application/manifest+json; charset=utf-8",
    },
  },
);
const iconResponse = new Response(
  Bun.file(new URL("../icon.svg", import.meta.url)),
  {
    headers: {
      "Cache-Control": "no-cache",
      "Content-Type": "image/svg+xml; charset=utf-8",
    },
  },
);
const logoResponse = new Response(
  Bun.file(new URL("../40c3-logo.svg", import.meta.url)),
  {
    headers: {
      "Cache-Control": "no-cache",
      "Content-Type": "image/svg+xml; charset=utf-8",
    },
  },
);
const appVersion = Bun.env.APP_VERSION || (await createAppVersion());
const server = Bun.serve({
  routes: {
    "/": homepage,
    "/manifest.webmanifest": manifestResponse,
    "/icon.svg": iconResponse,
    "/40c3-logo.svg": logoResponse,
    "/version.json": () =>
      Response.json(
        { version: appVersion },
        { headers: { "Cache-Control": "no-store" } },
      ),
    "/service-worker.js": serviceWorkerResponse,
    "/api/push-config": {
      GET: (request) => pushRelayApi(request),
    },
    "/api/push-access": {
      GET: (request) => pushRelayApi(request),
      PUT: (request) => pushRelayApi(request),
      DELETE: (request) => pushRelayApi(request),
    },
  },
});

console.log(`Listening at ${server.url}`);

async function createServiceWorkerResponse(): Promise<Response> {
  const localWorkerUrl = new URL("./service-worker.js", import.meta.url);
  const outputWorkerUrl = new URL("../dist/service-worker.js", import.meta.url);
  let builtWorker: Bun.BunFile;
  if (!import.meta.url.endsWith(".ts")) {
    builtWorker = Bun.file(localWorkerUrl);
    if (!(await builtWorker.exists())) {
      builtWorker = Bun.file(outputWorkerUrl);
    }
    if (await builtWorker.exists()) {
      return createServiceWorkerResponseFromFile(builtWorker);
    }
  }

  const build = await Bun.build({
    entrypoints: [new URL("./service-worker.ts", import.meta.url).pathname],
    target: "browser",
    outdir: new URL("../dist", import.meta.url).pathname,
  });
  if (!build.success || !build.outputs[0]) {
    throw new Error("Could not build the Message service worker.");
  }
  builtWorker = Bun.file(outputWorkerUrl);

  return createServiceWorkerResponseFromFile(builtWorker);
}

function createServiceWorkerResponseFromFile(worker: Bun.BunFile): Response {
  return new Response(worker, {
    headers: {
      "Cache-Control": "no-cache",
      "Content-Type": "text/javascript; charset=utf-8",
    },
  });
}

async function createPushRelayApiFromEnvironment(): Promise<
  (request: Request) => Promise<Response>
> {
  const encryptionKeyValue = Bun.env.PUSH_TOKEN_ENCRYPTION_KEY;
  if (!encryptionKeyValue) {
    return async () =>
      Response.json(
        { error: "Push relay storage is not configured." },
        { status: 503 },
      );
  }

  const databasePath =
    Bun.env.PUSH_RELAY_DATABASE_PATH ??
    fileURLToPath(new URL("../data/40c3-push-relay.sqlite", import.meta.url));
  if (databasePath !== ":memory:") {
    mkdirSync(dirname(resolve(databasePath)), { recursive: true });
  }
  const database = new Database(databasePath);
  const store = await createPushAccessStore(
    database,
    parsePushTokenEncryptionKey(encryptionKeyValue),
  );
  const transport = createC3Transport({
    baseUrl: "https://api.events.ccc.de/",
  });
  const vapidPublicKey = Bun.env.PUSH_VAPID_PUBLIC_KEY ?? null;
  const vapidPrivateKey = Bun.env.PUSH_VAPID_PRIVATE_KEY;
  const vapidSubject = Bun.env.PUSH_VAPID_SUBJECT;
  const vapidConfigured = Boolean(
    vapidPublicKey || vapidPrivateKey || vapidSubject,
  );
  if (
    vapidConfigured &&
    (!vapidPublicKey || !vapidPrivateKey || !vapidSubject)
  ) {
    throw new Error(
      "PUSH_VAPID_PUBLIC_KEY, PUSH_VAPID_PRIVATE_KEY, and PUSH_VAPID_SUBJECT must be configured together.",
    );
  }

  const messageClient = createC3MessageClient(transport);
  if (vapidPublicKey && vapidPrivateKey && vapidSubject) {
    webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);
  }
  const pushWorker =
    vapidPublicKey && vapidPrivateKey && vapidSubject
      ? createPushRelayWorker({
          store,
          messageClient,
          pushSender: createValidatedPushSender({
            blockedCidrs: (Bun.env.PUSH_RELAY_BLOCKED_CIDRS ?? "")
              .split(",")
              .map((cidr) => cidr.trim())
              .filter(Boolean),
          }),
        })
      : undefined;
  pushWorker?.start();
  return createPushRelayApi({
    store,
    verifyToken: createC3PushTokenVerifier(transport),
    vapidPublicKey,
    establishBaseline: pushWorker?.establishBaseline,
  });
}

async function createAppVersion(): Promise<string> {
  const versionParts = [
    await Bun.file(new URL(import.meta.url)).text(),
    await serviceWorkerResponse.clone().text(),
  ];

  if (import.meta.url.endsWith(".ts")) {
    const sourceRoot = new URL("../", import.meta.url).pathname;
    const sourcePaths = [
      "index.html",
      "manifest.webmanifest",
      "icon.svg",
      "40c3-logo.svg",
    ];
    for await (const sourcePath of new Bun.Glob("src/**/*").scan({
      cwd: sourceRoot,
    })) {
      if (
        sourcePath.endsWith(".test.ts") ||
        sourcePath.endsWith("/test-setup.ts") ||
        sourcePath.endsWith("/test-helpers.ts")
      ) {
        continue;
      }
      sourcePaths.push(sourcePath);
    }

    for (const sourcePath of sourcePaths.sort()) {
      const sourceFile = new URL(`../${sourcePath}`, import.meta.url);
      versionParts.push(`${sourcePath}\n${await Bun.file(sourceFile).text()}`);
    }
  }

  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(versionParts.join("\u0000")),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}
