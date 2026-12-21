import homepage from "../index.html";

const serviceWorkerResponse = await createServiceWorkerResponse();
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
const appVersion = Bun.env.APP_VERSION || (await createAppVersion());
const server = Bun.serve({
  routes: {
    "/": homepage,
    "/manifest.webmanifest": manifestResponse,
    "/icon.svg": iconResponse,
    "/version.json": () =>
      Response.json(
        { version: appVersion },
        { headers: { "Cache-Control": "no-store" } },
      ),
    "/service-worker.js": serviceWorkerResponse,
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

async function createAppVersion(): Promise<string> {
  const versionParts = [
    await Bun.file(new URL(import.meta.url)).text(),
    await serviceWorkerResponse.clone().text(),
  ];

  if (import.meta.url.endsWith(".ts")) {
    const sourceRoot = new URL("../", import.meta.url).pathname;
    const sourcePaths = ["index.html", "manifest.webmanifest", "icon.svg"];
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
